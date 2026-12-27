-- 128_rol_deposito.sql: plan 57 (27/12/2026). Rol `deposito`: quien trabaja en el depósito con el WMS (otra app,
-- misma base y mismo login) y en DisT-At solo existe para tener cuenta. No se rastrea y no ve ventas, precios,
-- clientes ni pedidos. Qué puede hacer en el depósito lo decide `wms.asignaciones`, no este rol: el esquema `wms`
-- no se toca (el WMS ya acepta cualquier rol activo que no sea marketing).
--
-- 1. `perfiles.rol` admite 'deposito'.
-- 2. Una política RESTRICTIVE `<tabla>_no_deposito` en cada tabla de `public` con RLS. Se combina con AND sobre las
--    permisivas, así que no hay que tocar ninguna (mismo mecanismo que db/82). Las tablas salen del catálogo y no de
--    una lista escrita: con una lista, la que alguien se olvide de anotar queda abierta.
--    Lista blanca: `perfiles` (ya da solo la fila propia), `empresas` (solo la suya), `app_config` (la versión mínima)
--    y `aceptaciones_legales` (las propias).
-- 3. Esas cuatro quedan de solo lectura para este rol. Lo que hace cualquiera con su cuenta pasa por funciones
--    SECURITY DEFINER (`actualizar_mi_perfil`, `aceptar_documento`, `marcar_contrasena_cambiada`) y sigue igual.
-- 4. Alcance por persona: `ids_a_cargo_de` no le devuelve nadie, ni a sí mismo. De ahí cuelgan las métricas propias,
--    `oportunidades_vendedor` y las consultas `wa_*` del asistente.
-- 5. Las demás funciones SECURITY DEFINER que no miraban el rol se cortan una por una (saltean la RLS).
-- 6. Al pasar a 'deposito' se revoca la llave de GPS y se apaga su número del asistente de WhatsApp.
--
-- ⚠️ Una tabla que se cree DESPUÉS no queda cubierta: volver a correr este archivo o sumarle su política.
--
-- Sin begin/commit: probar en una copia descartable (nunca en `supabase-db`) con
-- `docs/seguridad/pruebas/128-rol-deposito.sql`; aplicar con `psql -1 -v ON_ERROR_STOP=1 -f`.
-- Se puede correr dos veces. Toma un bloqueo corto en cada tabla: si no los consigue en 3 s, corta sin dejar nada a
-- medias y se reintenta.
-- Orden de publicación: primero esta migración; después la función `crear-usuario` y la web.
--
-- Volver atrás: el bloque comentado al pie.

set local lock_timeout = '3s';

-- Permisos de cada función antes de reemplazarla: los compara el autochequeo del final.
drop table if exists pg_temp.db128_antes;
create temporary table db128_antes as
  select p.oid, p.proacl::text as acl
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('crm_acceso_de', 'ids_a_cargo_de', 'mi_token_ingesta', 'mis_permisos',
                       'perfiles_llave_gps_segun_activo', 'sello_clientes');

-- ── 1. El rol ────────────────────────────────────────────────────────────────────────────────────

alter table public.perfiles drop constraint if exists perfiles_rol_check;
alter table public.perfiles add constraint perfiles_rol_check
  check (rol = any (array['superadmin', 'admin', 'encargado', 'vendedor', 'repartidor', 'marketing', 'deposito']));

-- ── 2 y 3. Políticas restrictivas ────────────────────────────────────────────────────────────────
-- El rol va como `(select …)` para que se evalúe una vez por sentencia y no una por fila.

do $$
declare
  v_blanca constant text[] := array['perfiles', 'empresas', 'app_config', 'aceptaciones_legales'];
  v_cond   constant text := '(select public.mi_rol()) is distinct from ''deposito''';
  t   text;
  v_p text;
begin
  for t in
    select c.relname from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and c.relrowsecurity
       and c.relname::text <> all (v_blanca)
     order by c.relname
  loop
    v_p := t || '_no_deposito';
    -- Postgres recorta en silencio los nombres de más de 63 bytes: dos tablas podrían terminar con el mismo.
    if octet_length(v_p) > 63 then
      raise exception 'db/128: el nombre de política % supera los 63 caracteres', v_p;
    end if;
    execute format('drop policy if exists %I on public.%I', v_p, t);
    execute format('create policy %I on public.%I as restrictive for all to authenticated using (%s) with check (%s)',
                   v_p, t, v_cond, v_cond);
  end loop;

  foreach t in array v_blanca loop
    execute format('drop policy if exists %I on public.%I', t || '_no_deposito_ins', t);
    execute format('create policy %I on public.%I as restrictive for insert to authenticated with check (%s)',
                   t || '_no_deposito_ins', t, v_cond);
    execute format('drop policy if exists %I on public.%I', t || '_no_deposito_upd', t);
    execute format('create policy %I on public.%I as restrictive for update to authenticated using (%s) with check (%s)',
                   t || '_no_deposito_upd', t, v_cond, v_cond);
    execute format('drop policy if exists %I on public.%I', t || '_no_deposito_del', t);
    execute format('create policy %I on public.%I as restrictive for delete to authenticated using (%s)',
                   t || '_no_deposito_del', t, v_cond);
  end loop;
end $$;

-- ── 4. Alcance por persona ───────────────────────────────────────────────────────────────────────
-- Mismo cuerpo que la definición vigente más la condición del rol, acá y en lo que sigue. CREATE OR REPLACE conserva
-- los permisos.

-- Cuerpo de db/102. `is distinct from`: una cuenta pendiente (rol null) se sigue devolviendo a sí misma.
create or replace function public.ids_a_cargo_de(p_perfil uuid)
returns setof uuid
language sql
stable
security definer
set search_path to 'public'
as $function$
  with yo as (select y.rol, y.id_empresa, coalesce(y.nivel, 0) as nivel from perfiles y where y.id = p_perfil)
  select p.id
  from perfiles p
  where (p.id = p_perfil                    -- a uno mismo SIEMPRE
     or case (select rol from yo)
          when 'superadmin' then true
          when 'admin'      then p.id_empresa = (select id_empresa from yo)
          -- `greatest(nivel, 1)`: un encargado en nivel 0 se comporta como uno de nivel 1 (db/40).
          when 'encargado'  then p.id_empresa = (select id_empresa from yo)
                                 and coalesce(p.nivel, 0) < greatest((select nivel from yo), 1)
          else false                        -- vendedor, repartidor, marketing: solo a sí mismos
        end)
     -- db/128: depósito no tiene a nadie a cargo, ni a sí mismo (lo que vendió con otro rol tampoco se lee).
     and (select rol from yo) is distinct from 'deposito'
$function$;

-- ── 5. Funciones SECURITY DEFINER que no pasan por ese alcance ───────────────────────────────────

-- Cuerpo de db/125. CRM: sin acceso, aunque tenga el permiso `crm`.
create or replace function public.crm_acceso_de(p_perfil uuid)
returns text
language sql stable security definer set search_path = public as $$
  select case
           when p.rol = 'superadmin' then 'operar'
           when p.rol in ('marketing', 'deposito') then null
           when 'crm' = any (p.permisos) then 'operar'
           when 'crm_ver' = any (p.permisos) then 'ver'
         end
    from public.perfiles p
   where p.id = p_perfil and p.activo
     and (p.rol = 'superadmin'
          or (p.id_empresa = any (array(select e.id from public.empresas e where not e.activo))) is not true)
$$;

-- Cuerpo de db/125. Sin permisos extra: uno que haya quedado cargado no abre nada (catálogo, fotos de productos, CRM).
-- La subconsulta es a propósito: sin fila, una función sql devuelve null y no '{}'.
create or replace function public.mis_permisos()
returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce((
    select p.permisos from public.perfiles p
     where p.id = (select auth.uid()) and p.activo and p.rol is distinct from 'deposito'
       and (p.rol = 'superadmin'
            or (p.id_empresa = any (array(select e.id from public.empresas e where not e.activo))) is not true)
  ), '{}');
$$;

-- Cuerpo de db/125. Sin llave de GPS. La de precios ya pide rol o el permiso `catalogo`, que arriba quedó vacío.
create or replace function public.mi_token_ingesta(p_proposito text default 'gps'::text)
returns uuid
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_token uuid;
  v_empresa uuid;
  v_rol text;
  v_activo boolean;
begin
  if p_proposito not in ('gps', 'precios') then
    raise exception 'proposito invalido: %', p_proposito;
  end if;

  select id_empresa, rol, activo into v_empresa, v_rol, v_activo from public.perfiles where id = auth.uid();
  -- Se corta acá porque el `on conflict` de abajo revive una llave revocada.
  if v_activo is false then
    raise exception 'cuenta-inactiva';
  end if;
  if v_empresa is null then
    raise exception 'sin empresa';
  end if;
  -- Vale también para el superadmin: la llave es de la empresa, y una empresa apagada no entrega llaves.
  if exists (select 1 from public.empresas e where e.id = v_empresa and not e.activo) then
    raise exception 'cuenta-inactiva';
  end if;

  -- db/82 y db/128: marketing y depósito NO se trackean. Un token 'gps' es el permiso para escribir posiciones.
  if p_proposito = 'gps' and v_rol in ('marketing', 'deposito') then
    raise exception 'sin permiso para un token de gps';
  end if;

  if p_proposito = 'precios'
     and not coalesce(v_rol in ('admin', 'encargado', 'marketing', 'superadmin')
                      or 'catalogo' = any(public.mis_permisos()), false) then
    raise exception 'sin permiso para un token de precios';
  end if;

  insert into public.ingesta_tokens (id_usuario, id_empresa, proposito)
  values (auth.uid(), v_empresa, p_proposito)
  on conflict (id_usuario, proposito)
    do update set id_empresa = excluded.id_empresa, revocado = false, suspendido = false
  returning token into v_token;
  return v_token;
end;
$function$;

-- Cuerpo de db/92. Excluía solo a marketing: depósito tampoco ve la cartera, ni cuándo cambió.
create or replace function public.sello_clientes()
returns timestamptz
language sql
stable
security definer
set search_path = public
as $$
  select greatest(max(c.created_at), max(c.codigo_reasignado_ts))
    from public.clientes c
   where c.id_empresa = (select mi_empresa())
     and (select mi_rol()) is distinct from 'marketing'
     and (select mi_rol()) is distinct from 'deposito';
$$;

-- ── 6. Al pasar a depósito: llave de GPS y WhatsApp ──────────────────────────────────────────────
-- Cuerpo de db/125 más el rol. Con rol 'deposito' la llave queda revocada y NO suspendida: así no la revive ni la
-- reactivación de la cuenta ni la de la empresa. Al salir de 'deposito' vale la regla de siempre.
-- Además se apaga su número del asistente de WhatsApp, que contesta precios y catálogo sin mirar el alcance. Al
-- volver a otro rol NO se prende solo: lo hace una persona.
create or replace function public.perfiles_llave_gps_segun_activo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.ingesta_tokens t
     set revocado = new.rol is not distinct from 'deposito' or not new.activo
                    or exists (select 1 from public.empresas e where e.id = t.id_empresa and not e.activo),
         suspendido = new.rol is distinct from 'deposito' and new.activo
                    and exists (select 1 from public.empresas e where e.id = t.id_empresa and not e.activo)
   where t.id_usuario = new.id
     and t.proposito = 'gps';

  if new.rol = 'deposito' and old.rol is distinct from new.rol then
    update public.wa_asistente_usuarios set activo = false where id_perfil = new.id and activo;
  end if;
  return null;
end $$;

-- Por el rol dispara solo si 'deposito' es el viejo o el nuevo: con otro cambio de rol reviviría una llave revocada
-- a mano.
drop trigger if exists perfiles_llave_gps_segun_activo on public.perfiles;
create trigger perfiles_llave_gps_segun_activo
  after update of activo, rol on public.perfiles
  for each row when (old.activo is distinct from new.activo
                     or (old.rol is distinct from new.rol and 'deposito' in (old.rol, new.rol)))
  execute function public.perfiles_llave_gps_segun_activo();

-- ── Autochequeo: si algo no quedó, la migración falla en vez de decir que anduvo ─────────────────

do $$
declare
  v_blanca constant text[] := array['perfiles', 'empresas', 'app_config', 'aceptaciones_legales'];
  v_mal text;
begin
  select string_agg(x.politica, ', ') into v_mal
    from (
      select c.oid as tabla, c.relname::text || '_no_deposito' as politica
        from pg_class c
       where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and c.relrowsecurity
         and c.relname::text <> all (v_blanca)
      union all
      select to_regclass('public.' || b.t)::oid, b.t || '_no_deposito_' || s.op
        from unnest(v_blanca) b(t) cross join unnest(array['ins', 'upd', 'del']) s(op)
    ) x
   where not exists (select 1 from pg_policy p
                      where p.polrelid = x.tabla and p.polname = x.politica and not p.polpermissive);
  if v_mal is not null then
    raise exception 'db/128: faltan políticas restrictivas: %', v_mal;
  end if;

  -- Sin RLS encendida, las políticas de la lista blanca no frenan nada.
  select string_agg(c.relname, ', ') into v_mal
    from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relname::text = any (v_blanca) and not c.relrowsecurity;
  if v_mal is not null then
    raise exception 'db/128: tablas de la lista blanca sin RLS: %', v_mal;
  end if;

  if not exists (select 1 from pg_constraint where conrelid = 'public.perfiles'::regclass
                  and conname = 'perfiles_rol_check' and pg_get_constraintdef(oid) like '%deposito%') then
    raise exception 'db/128: perfiles_rol_check no admite deposito';
  end if;

  select string_agg(p.oid::regprocedure::text, ', ') into v_mal
    from db128_antes a join pg_proc p using (oid)
   where p.proacl::text is distinct from a.acl;
  if v_mal is not null then
    raise exception 'db/128: cambiaron los permisos de: %', v_mal;
  end if;
  -- Una firma cambiada no reemplaza: crea otra función al lado, ejecutable por todos.
  if (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace
        and p.proname in ('crm_acceso_de', 'ids_a_cargo_de', 'mi_token_ingesta', 'mis_permisos',
                          'perfiles_llave_gps_segun_activo', 'sello_clientes'))
     <> (select count(*) from db128_antes) then
    raise exception 'db/128: alguna función quedó con una firma nueva';
  end if;

  if not exists (select 1 from pg_trigger g
                   join pg_attribute a on a.attrelid = g.tgrelid and a.attnum = any (g.tgattr)
                  where g.tgrelid = 'public.perfiles'::regclass and g.tgname = 'perfiles_llave_gps_segun_activo'
                    and g.tgfoid = 'public.perfiles_llave_gps_segun_activo()'::regprocedure
                    and g.tgenabled <> 'D' and a.attname = 'rol') then
    raise exception 'db/128: el disparador de la llave de GPS no escucha el rol';
  end if;
end $$;

drop table pg_temp.db128_antes;

notify pgrst, 'reload schema';

-- ─────────────────────────────────────────────────────────────────────────────────────────────
-- VOLVER ATRÁS (descomentar y correr). Corta si todavía hay personas con el rol: antes hay que pasarlas a otro.
--
-- do $$
-- declare
--   p record;
-- begin
--   if exists (select 1 from public.perfiles where rol = 'deposito') then
--     raise exception 'db/128: todavía hay cuentas con rol deposito';
--   end if;
--   for p in select tablename, policyname from pg_policies
--             where schemaname = 'public' and policyname ~ '_no_deposito(_ins|_upd|_del)?$' loop
--     execute format('drop policy %I on public.%I', p.policyname, p.tablename);
--   end loop;
--   alter table public.perfiles drop constraint if exists perfiles_rol_check;
--   alter table public.perfiles add constraint perfiles_rol_check
--     check (rol = any (array['superadmin', 'admin', 'encargado', 'vendedor', 'repartidor', 'marketing']));
-- end $$;
--
-- drop trigger if exists perfiles_llave_gps_segun_activo on public.perfiles;
-- create trigger perfiles_llave_gps_segun_activo
--   after update of activo on public.perfiles
--   for each row when (old.activo is distinct from new.activo)
--   execute function public.perfiles_llave_gps_segun_activo();
--
-- Funciones: volver a correr solo su definición (con `create or replace`) de db/102 (`ids_a_cargo_de`), db/125
-- (`crm_acceso_de`, `mis_permisos`, `mi_token_ingesta`, `perfiles_llave_gps_segun_activo`) y db/92 (`sello_clientes`).
-- Los números de WhatsApp que se apagaron se prenden a mano.
-- ─────────────────────────────────────────────────────────────────────────────────────────────
