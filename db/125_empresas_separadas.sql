-- 125_empresas_separadas.sql: plan 57 (26/12/2026). Hallazgos G-07, G-11, G-12 y G-13 de la auditoría del backend.
--
-- 1. G-07: nadie sube archivos al bucket `firmas` (la app todavía no sube firmas), que además queda con
--    tope de 1 MB y solo imágenes.
-- 2. G-11: apagar una empresa (`empresas.activo = false`) le corta el acceso. Los helpers de las políticas
--    la tratan como una cuenta de baja, sus llaves quedan suspendidas (vuelven al prenderla) y sus admin
--    no generan códigos de registro. El superadmin no se corta. `es_superadmin()` no cambia.
--    ⚠️ El WMS (`wms.*`) tiene sus propios helpers y migraciones: NO mira `empresas.activo`.
-- 3. G-12: no se puede apuntar a datos de otra empresa (cliente, producto, vendedor, repartidor, zona,
--    visita). El teléfono, las visitas y los tramos propios tienen que ser de la empresa de uno.
-- 4. G-13: las cuentas pendientes (sin empresa) las ve y las adopta solo el superadmin, y el admin de la
--    empresa de quien generó el código con el que se dieron de alta. El encargado deja de verlas.
--
-- Sin begin/commit: probar con `begin; \i …; rollback;`, aplicar con `psql -1 -v ON_ERROR_STOP=1 -f`.
-- Se puede correr dos veces. Toma bloqueos exclusivos cortos (políticas y triggers): si no los consigue
-- en 3 s corta sin dejar nada a medias y se reintenta.
--
-- Volver atrás:
--  · G-07: `create policy firmas_ins on storage.objects for insert to authenticated with check (bucket_id = 'firmas');`
--    y `file_size_limit`/`allowed_mime_types` en null.
--  · G-11: prender las empresas apagadas; reponer los seis helpers y `generar_codigo_registro` como en db/122
--    (`crm_acceso_de`: sin la condición de empresa), `mi_token_ingesta` y `perfiles_llave_gps_segun_activo`
--    como en db/122; borrar el trigger `empresas_llaves_segun_activo` con su función y la columna
--    `ingesta_tokens.suspendido` (antes, poner `revocado = false` en las que tengan `suspendido`).
--  · G-12: borrar los triggers `*_misma_empresa` y `exigir_misma_empresa()`; reponer `estado_disp_upd`,
--    `visitas_upd` y `tramos_upd` sin la condición de empresa. La limpieza de `estado_dispositivo` no se deshace.
--  · G-13: en `perfiles_sel` y `perfiles_upd`, volver a `id_empresa is null` (también para el encargado en
--    la primera) y borrar `pendientes_de_mi_empresa()`.

set local lock_timeout = '3s';

-- ── G-07. Firmas ─────────────────────────────────────────────────────────────────────────────────

drop policy if exists firmas_ins on storage.objects;

update storage.buckets
   set file_size_limit = 1048576,
       allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp']
 where id = 'firmas';

-- ── G-11. Empresa apagada ────────────────────────────────────────────────────────────────────────
-- Las políticas llaman a estos helpers fila por fila, así que la forma importa:
--  · `(select auth.uid())` se evalúa una sola vez por llamada y no por cada perfil recorrido.
--  · La lista de apagadas va como arreglo: con un `not exists` correlacionado, contar los pedidos tardaba
--    cerca de un 30 % más.
-- Una cuenta sin empresa sigue como antes, y al superadmin no lo corta ninguna.

create or replace function public.mi_empresa()
returns uuid
language sql stable security definer set search_path = public as $$
  select p.id_empresa from public.perfiles p
   where p.id = (select auth.uid()) and p.activo
     and (p.rol = 'superadmin'
          or (p.id_empresa = any (array(select e.id from public.empresas e where not e.activo))) is not true);
$$;

create or replace function public.mi_rol()
returns text
language sql stable security definer set search_path = public as $$
  select p.rol from public.perfiles p
   where p.id = (select auth.uid()) and p.activo
     and (p.rol = 'superadmin'
          or (p.id_empresa = any (array(select e.id from public.empresas e where not e.activo))) is not true);
$$;

create or replace function public.es_admin()
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.perfiles p
     where p.id = (select auth.uid()) and p.activo and p.rol in ('admin', 'superadmin')
       and (p.rol = 'superadmin'
            or (p.id_empresa = any (array(select e.id from public.empresas e where not e.activo))) is not true));
$$;

create or replace function public.mi_nivel()
returns smallint
language sql stable security definer set search_path = public as $$
  select coalesce((
    select p.nivel from public.perfiles p
     where p.id = (select auth.uid()) and p.activo
       and (p.rol = 'superadmin'
            or (p.id_empresa = any (array(select e.id from public.empresas e where not e.activo))) is not true)
  ), 0)::smallint
$$;

-- La subconsulta es a propósito: sin fila, una función sql devuelve null y no '{}'.
create or replace function public.mis_permisos()
returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce((
    select p.permisos from public.perfiles p
     where p.id = (select auth.uid()) and p.activo
       and (p.rol = 'superadmin'
            or (p.id_empresa = any (array(select e.id from public.empresas e where not e.activo))) is not true)
  ), '{}');
$$;

create or replace function public.crm_acceso_de(p_perfil uuid)
returns text
language sql stable security definer set search_path = public as $$
  select case
           when p.rol = 'superadmin' then 'operar'
           when p.rol = 'marketing' then null
           when 'crm' = any (p.permisos) then 'operar'
           when 'crm_ver' = any (p.permisos) then 'ver'
         end
    from public.perfiles p
   where p.id = p_perfil and p.activo
     and (p.rol = 'superadmin'
          or (p.id_empresa = any (array(select e.id from public.empresas e where not e.activo))) is not true)
$$;

-- ── Llaves de una empresa apagada ──
-- `suspendido` distingue las que apagó la empresa (vuelven solas) de las revocadas a propósito (no vuelven).
-- El ERP y el GPS no cambian: ya miran `revocado`.

alter table public.ingesta_tokens add column if not exists suspendido boolean not null default false;
comment on column public.ingesta_tokens.suspendido is
  'Revocada porque se apagó su empresa (db/125): se repone al prenderla.';

create or replace function public.empresas_llaves_segun_activo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not new.activo then
    update public.ingesta_tokens
       set revocado = true, suspendido = true
     where id_empresa = new.id and not revocado;
  else
    -- La de GPS de una cuenta de baja no vuelve acá: la devuelve la reactivación de la cuenta.
    update public.ingesta_tokens t
       set suspendido = false
      from public.perfiles p
     where t.id_empresa = new.id and t.suspendido and t.proposito = 'gps'
       and p.id = t.id_usuario and not p.activo;
    update public.ingesta_tokens
       set revocado = false, suspendido = false
     where id_empresa = new.id and suspendido;
  end if;
  return null;
end $$;

revoke all on function public.empresas_llaves_segun_activo() from public, anon, authenticated;

drop trigger if exists empresas_llaves_segun_activo on public.empresas;
create trigger empresas_llaves_segun_activo
  after update of activo on public.empresas
  for each row when (old.activo is distinct from new.activo)
  execute function public.empresas_llaves_segun_activo();

-- La baja y la reactivación de una cuenta no pueden revivir la llave de una empresa apagada.
create or replace function public.perfiles_llave_gps_segun_activo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.ingesta_tokens t
     set revocado = not new.activo
                    or exists (select 1 from public.empresas e where e.id = t.id_empresa and not e.activo),
         suspendido = new.activo
                    and exists (select 1 from public.empresas e where e.id = t.id_empresa and not e.activo)
   where t.id_usuario = new.id
     and t.proposito = 'gps';
  return null;
end $$;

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

  -- db/82: marketing NO se trackea (db/38). Un token 'gps' es el permiso para escribir posiciones.
  if p_proposito = 'gps' and v_rol = 'marketing' then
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

create or replace function public.generar_codigo_registro(p_nota text default null::text, p_dias_validez integer default 7)
returns table(codigo text, expira_ts timestamp with time zone)
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_rol text;
  v_codigo text;
begin
  select p.rol into v_rol from public.perfiles p
   where p.id = auth.uid() and p.activo
     and (p.rol = 'superadmin'
          or (p.id_empresa = any (array(select e.id from public.empresas e where not e.activo))) is not true);
  if v_rol is distinct from 'admin' and v_rol is distinct from 'superadmin' then
    raise exception 'sin-permiso';
  end if;
  if p_dias_validez is null or p_dias_validez < 1 or p_dias_validez > 30 then
    raise exception 'dias-invalidos';
  end if;

  loop
    v_codigo := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5)) || '-' ||
                upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5));
    exit when not exists (select 1 from public.codigos_registro c where c.codigo = v_codigo);
  end loop;

  insert into public.codigos_registro (codigo, creado_por, expira_ts, nota)
  values (v_codigo, auth.uid(), now() + (p_dias_validez || ' days')::interval, p_nota);

  codigo := v_codigo;
  select c.expira_ts into expira_ts from public.codigos_registro c where c.codigo = v_codigo;
  return next;
end;
$function$;

-- ── G-12. Referencias entre empresas ─────────────────────────────────────────────────────────────
-- Argumentos del trigger: de a pares, columna y tabla referenciada.
-- No controla sin usuario (service role, cron, psql). En un UPDATE mira solo lo que cambió, para que las
-- filas viejas de quien se pasó de empresa se sigan pudiendo editar. 42501 es, para la cola del teléfono,
-- un rechazo permanente.

create or replace function public.exigir_misma_empresa() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_new     jsonb;
  v_old     jsonb;
  v_clave   text;    -- de dónde sale la empresa de la fila: si cambia, se vuelve a controlar todo
  v_empresa uuid;
  v_ref     uuid;
  v_de      uuid;
  i         integer := 0;
begin
  if auth.uid() is null then return new; end if;

  v_new := to_jsonb(new);
  if tg_op = 'UPDATE' then v_old := to_jsonb(old); end if;
  v_clave := case when tg_table_name = 'pedido_items' then 'id_pedido' else 'id_empresa' end;

  while i < tg_nargs loop
    v_ref := (v_new ->> tg_argv[i])::uuid;
    if v_ref is not null
       and (tg_op = 'INSERT'
            or v_new -> tg_argv[i] is distinct from v_old -> tg_argv[i]
            or v_new -> v_clave is distinct from v_old -> v_clave) then
      execute format('select id_empresa from public.%I where id = $1', tg_argv[i + 1]) into v_de using v_ref;
      -- Si la fila no existe decide la FK (la visita la crea `pedidos_asegurar_visita`).
      if v_de is not null then
        if v_clave = 'id_pedido' then -- el renglón no tiene empresa propia: es la de su pedido
          select p.id_empresa into v_empresa from public.pedidos p where p.id = (v_new ->> 'id_pedido')::uuid;
        else
          v_empresa := (v_new ->> 'id_empresa')::uuid;
        end if;
        if v_de <> v_empresa then
          raise exception 'referencia-de-otra-empresa' using errcode = '42501',
            hint = format('%s.%s apunta a datos de otra empresa.', tg_table_name, tg_argv[i]);
        end if;
      end if;
    end if;
    i := i + 2;
  end loop;

  return new;
end $$;

revoke all on function public.exigir_misma_empresa() from public, anon, authenticated;

-- Los BEFORE corren por orden alfabético y el nombre decide: estos van después de los triggers que
-- cambian la referencia (redirigir el cliente duplicado, heredar el vendedor de la zona, la guarda de
-- cartera, sellar la empresa fiscal) y antes de los que ya dan el dato por bueno.

drop trigger if exists pedidos_ab_misma_empresa on public.pedidos;
create trigger pedidos_ab_misma_empresa before insert or update on public.pedidos
  for each row execute function public.exigir_misma_empresa(
    'id_cliente', 'clientes', 'id_vendedor', 'perfiles', 'id_repartidor', 'perfiles', 'id_visita', 'visitas');

drop trigger if exists items_misma_empresa on public.pedido_items;
create trigger items_misma_empresa before insert or update on public.pedido_items
  for each row execute function public.exigir_misma_empresa('id_producto', 'productos');

drop trigger if exists visitas_ab_misma_empresa on public.visitas;
create trigger visitas_ab_misma_empresa before insert or update on public.visitas
  for each row execute function public.exigir_misma_empresa('id_cliente', 'clientes');

drop trigger if exists clientes_yz_misma_empresa on public.clientes;
create trigger clientes_yz_misma_empresa before insert or update on public.clientes
  for each row execute function public.exigir_misma_empresa('id_vendedor', 'perfiles', 'id_zona', 'zonas');

drop trigger if exists clientes_fiscal_zz_misma_empresa on public.clientes_fiscal;
create trigger clientes_fiscal_zz_misma_empresa before insert or update on public.clientes_fiscal
  for each row execute function public.exigir_misma_empresa('id_cliente', 'clientes');

drop trigger if exists zonas_misma_empresa on public.zonas;
create trigger zonas_misma_empresa before insert or update on public.zonas
  for each row execute function public.exigir_misma_empresa('id_vendedor', 'perfiles');

drop trigger if exists coberturas_zona_misma_empresa on public.coberturas_zona;
create trigger coberturas_zona_misma_empresa before insert or update on public.coberturas_zona
  for each row execute function public.exigir_misma_empresa('id_zona', 'zonas');

drop trigger if exists rutas_misma_empresa on public.rutas;
create trigger rutas_misma_empresa before insert or update on public.rutas
  for each row execute function public.exigir_misma_empresa('id_usuario', 'perfiles');

-- ── Lo propio tiene que ser de la empresa de uno ──

alter policy estado_disp_upd on public.estado_dispositivo
  with check (id_usuario = auth.uid() and id_empresa = (select public.mi_empresa()));

alter policy visitas_upd on public.visitas
  with check (
    (select public.es_superadmin())
    or (id_usuario = (select auth.uid()) and id_empresa = (select public.mi_empresa()))
    or (id_empresa = (select public.mi_empresa()) and (select public.mi_rol()) = 'admin')
    or (id_empresa = (select public.mi_empresa()) and (select public.mi_rol()) = 'encargado'
        and id_usuario in (select public.ids_a_mi_cargo())));

alter policy tramos_upd on public.tramos_transporte
  with check (
    (select public.es_superadmin())
    or (id_usuario = (select auth.uid()) and id_empresa = (select public.mi_empresa()))
    or (id_empresa = (select public.mi_empresa()) and (select public.mi_rol()) = 'admin')
    or (id_empresa = (select public.mi_empresa()) and (select public.mi_rol()) = 'encargado'
        and id_usuario in (select public.ids_a_mi_cargo())));

-- Limpieza única: teléfonos que quedaron con la empresa anterior de su dueño. Sin tocar `updated_at`.
update public.estado_dispositivo d
   set id_empresa = p.id_empresa
  from public.perfiles p
 where p.id = d.id_usuario
   and p.id_empresa is not null
   and d.id_empresa is distinct from p.id_empresa;

-- ── G-13. Cuentas pendientes ─────────────────────────────────────────────────────────────────────
-- Las del admin que mira: se registraron con un código que generó alguien de su empresa. Vale el último
-- uso de ese nombre de usuario (el de una cuenta borrada se puede volver a registrar).

create or replace function public.pendientes_de_mi_empresa() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.id
    from public.perfiles p
   cross join lateral (
     select c.creado_por from public.codigos_registro c
      where c.usuario_registrado = p.usuario
      order by c.usado_ts desc nulls last
      limit 1) ult
    join public.perfiles q on q.id = ult.creado_por
   where p.id_empresa is null
     and public.mi_rol() = 'admin'
     and q.id_empresa = public.mi_empresa()
$$;

-- También para `anon`, como los otros helpers: la política corre con el rol que consulta, y sin este permiso leer
-- `perfiles` con la sesión vencida daba un error en vez de cero filas. Sin sesión no devuelve nada.
revoke all on function public.pendientes_de_mi_empresa() from public, anon, authenticated;
grant execute on function public.pendientes_de_mi_empresa() to anon, authenticated;

alter policy perfiles_sel on public.perfiles
  using (
    id = (select auth.uid())
    or (select public.es_superadmin())
    or ((select public.mi_rol()) = 'admin'
        and (id_empresa = (select public.mi_empresa()) or id in (select public.pendientes_de_mi_empresa())))
    or ((select public.mi_rol()) = 'encargado'
        and id_empresa = (select public.mi_empresa())
        and coalesce(nivel, 0) < greatest((select public.mi_nivel()), 1)));

alter policy perfiles_upd on public.perfiles
  using (
    public.es_superadmin()
    or (public.mi_rol() = 'admin'
        and (id_empresa = public.mi_empresa() or id in (select public.pendientes_de_mi_empresa()))));
