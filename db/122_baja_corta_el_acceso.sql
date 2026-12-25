-- 122_baja_corta_el_acceso.sql — plan 57 (25/12/2026). Hallazgo G-01 de la auditoría del backend.
--
-- Dar de baja pone `perfiles.activo = false` y la app muestra "Pendiente", pero la base no lo miraba: la
-- cuenta seguía leyendo y escribiendo clientes, pedidos y precios, y su llave de GPS seguía vigente.
--
-- 1. Los seis helpers de las políticas suman `activo`: una cuenta de baja se queda sin empresa, sin rol y
--    sin permisos, y las políticas se cierran sin tocarlas.
-- 2. `mi_token_ingesta`, `generar_codigo_registro` y `monitoreo_marcar` leen `perfiles` por su cuenta:
--    llevan el mismo control. `novedad_ajustar_grave` y `clientes_dormidos_empresa` pasan a rechazar un rol
--    nulo, y `ingesta_tokens_sel` deja de mostrarle a la cuenta de baja sus llaves del ERP.
-- 3. Un trigger: la baja revoca la llave de GPS y la reactivación la devuelve.
-- 4. Limpieza única de las llaves de GPS de las cuentas que ya están de baja.
--
-- NO mira `empresas.activo` (queda para otra migración) ni toca `perfiles_guarda_cambios` u otras políticas. Las funciones que ya existían conservan sus permisos (reglas 7-bis y 8).
--
-- Sin begin/commit: probar con `begin; \i …; rollback;`, aplicar con `psql -1 -f`.
--
-- Volver atrás: reponer las once funciones y la política (`using (id_usuario = auth.uid())`) sin estos
-- controles, y borrar el trigger y la función `perfiles_llave_gps_segun_activo`. Las llaves revocadas no
-- hay que reponerlas: el `mi_token_ingesta` anterior las revive cuando la app las pide.

-- ── 1. Helpers de las políticas ──────────────────────────────────────────────────────────────────

create or replace function public.mi_empresa()
returns uuid
language sql stable security definer set search_path = public as $$
  select id_empresa from public.perfiles where id = auth.uid() and activo;
$$;

create or replace function public.mi_rol()
returns text
language sql stable security definer set search_path = public as $$
  select rol from public.perfiles where id = auth.uid() and activo;
$$;

create or replace function public.es_superadmin()
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfiles where id = auth.uid() and activo and rol = 'superadmin');
$$;

create or replace function public.es_admin()
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfiles where id = auth.uid() and activo and rol in ('admin','superadmin'));
$$;

create or replace function public.mi_nivel()
returns smallint
language sql stable security definer set search_path = public as $$
  select coalesce((select p.nivel from perfiles p where p.id = (select auth.uid()) and p.activo), 0)::smallint
$$;

-- La subconsulta es a propósito: sin fila, una función sql devuelve null y no '{}'.
create or replace function public.mis_permisos()
returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce((select permisos from public.perfiles where id = auth.uid() and activo), '{}');
$$;

-- ── 2. Funciones que leen `perfiles` por su cuenta ───────────────────────────────────────────────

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
    do update set id_empresa = excluded.id_empresa, revocado = false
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
  select rol into v_rol from public.perfiles where id = auth.uid() and activo;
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

create or replace function public.monitoreo_marcar(p_tipo text, p_abierta boolean, p_bateria integer default null::integer, p_detalle jsonb default null::jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_uid uuid := auth.uid();
  v_emp uuid;
begin
  if v_uid is null then raise exception 'sin-sesion'; end if;
  if p_tipo not in ('bateria_critica', 'ahorro', 'ubicacion_apagada', 'permiso_ubicacion', 'sin_subir',
                    'version_vieja', 'temperatura') then
    raise exception 'tipo-invalido';
  end if;
  if not public.monitoreo_vigente(v_uid) then return 'no-monitoreado'; end if;
  select id_empresa into v_emp from public.perfiles where id = v_uid and activo;
  -- `found` y no `v_emp is null`: lo que corta es la baja, no la falta de empresa.
  if not found then return 'no-monitoreado'; end if;

  if p_abierta then
    insert into public.dispositivo_alertas (id_usuario, id_empresa, tipo, origen, bateria_pct, detalle)
    values (v_uid, v_emp, p_tipo, 'telefono', p_bateria, p_detalle)
    on conflict (id_usuario, tipo) where cerrada_ts is null do nothing;
    return 'abierta';
  end if;

  update public.dispositivo_alertas
     set cerrada_ts = now(), bateria_cierre = p_bateria
   where id_usuario = v_uid and tipo = p_tipo and cerrada_ts is null;
  return 'cerrada';
end $function$;

-- Estas dos no rechazaban un rol nulo: `not (null)` da null y el `if` no entra. Con la sección 1, una
-- cuenta de baja llega justamente con el rol nulo.

CREATE OR REPLACE FUNCTION public.novedad_ajustar_grave(p_id uuid, p_grave boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_nov public.entrega_novedades%rowtype;
  v_rol text := public.mi_rol();
begin
  select * into v_nov from public.entrega_novedades where id = p_id;
  if not found then
    raise exception 'novedad-inexistente';
  end if;
  if not coalesce(
    public.es_superadmin()
    or (v_nov.id_empresa = public.mi_empresa() and v_rol = 'admin')
    or (v_nov.id_empresa = public.mi_empresa() and v_rol = 'encargado'
        and v_nov.id_repartidor in (select public.ids_a_mi_cargo()))
  , false) then
    raise exception 'sin-permiso';
  end if;
  update public.entrega_novedades
     set grave_ajuste = p_grave, grave_ajuste_por = auth.uid(), grave_ajuste_ts = now()
   where id = p_id;
  return (select grave from public.entrega_novedades where id = p_id);
end
$function$;

CREATE OR REPLACE FUNCTION public.clientes_dormidos_empresa(p_dias integer DEFAULT 30, p_limite integer DEFAULT 300, p_empresa uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id_cliente uuid, ultima_compra timestamp with time zone, dias_sin_comprar integer, compras bigint, monto_historico numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_rol     text := (select mi_rol());
  v_empresa uuid;
begin
  if v_rol is null or v_rol not in ('superadmin', 'admin', 'encargado') then
    raise exception 'Sin permiso para ver los clientes dormidos de la empresa';
  end if;

  v_empresa := case
    when (select es_superadmin()) and p_empresa is not null then p_empresa
    else (select mi_empresa())
  end;

  return query
  with compras as (
    select p.id_cliente,
           max(p.created_at)  as ultima,
           count(*)::bigint   as veces,
           sum(p.monto_total) as total
      from public.pedidos p
     where p.id_empresa = v_empresa
       and p.estado <> 'Anulado'
       and p.id_cliente is not null
     group by p.id_cliente
  ),
  ultimo_vendedor as (
    select distinct on (p.id_cliente) p.id_cliente, p.id_vendedor
      from public.pedidos p
     where p.id_empresa = v_empresa
       and p.estado <> 'Anulado'
       and p.id_cliente is not null
     order by p.id_cliente, p.created_at desc
  )
  select
    c.id_cliente,
    c.ultima                                        as ultima_compra,
    (extract(day from (now() - c.ultima)))::integer as dias_sin_comprar,
    c.veces                                         as compras,
    c.total                                         as monto_historico
  from compras c
  join public.clientes cl on cl.id = c.id_cliente
  left join ultimo_vendedor uv on uv.id_cliente = c.id_cliente
  where c.ultima < now() - make_interval(days => greatest(1, coalesce(p_dias, 30)))
    and coalesce(cl.activo, true)
    and (v_rol <> 'encargado' or uv.id_vendedor in (select ids_a_mi_cargo()))
  order by c.total desc nulls last, c.ultima asc
  limit greatest(1, least(coalesce(p_limite, 300), 500));
end;
$function$;

-- Los dueños de las llaves del ERP las leen por esta política: de baja, ya no.
alter policy ingesta_tokens_sel on public.ingesta_tokens
  using (id_usuario = (select auth.uid()) and (select public.mi_empresa()) is not null);

-- ── 3. La llave de GPS sigue a `activo` ──────────────────────────────────────────────────────────
-- Al reactivar vuelve la misma: la app la guarda en memoria toda la sesión, y revocada dejaría el GPS
-- mudo hasta reiniciarla.
-- SOLO 'gps'. 'precios', 'pedidos', 'clientes' y 'agente' son las llaves del ERP: cortarlas al dar de baja
-- a su dueño frenaría los pedidos de toda la empresa.

create or replace function public.perfiles_llave_gps_segun_activo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.ingesta_tokens
     set revocado = not new.activo
   where id_usuario = new.id
     and proposito = 'gps';
  return null;
end $$;

revoke all on function public.perfiles_llave_gps_segun_activo() from public, anon, authenticated;

drop trigger if exists perfiles_llave_gps_segun_activo on public.perfiles;
create trigger perfiles_llave_gps_segun_activo
  after update of activo on public.perfiles
  for each row when (old.activo is distinct from new.activo)
  execute function public.perfiles_llave_gps_segun_activo();

-- ── 4. Limpieza única: las cuentas que ya estaban de baja ────────────────────────────────────────

update public.ingesta_tokens t
   set revocado = true
  from public.perfiles p
 where p.id = t.id_usuario
   and p.activo is false
   and t.proposito = 'gps'
   and not t.revocado;
