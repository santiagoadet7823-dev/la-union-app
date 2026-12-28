-- 134_asistente_equipo.sql: plan 59, ventana flotante, parte 3 (28/12/2026).
--
-- Cinco consultas del equipo para la ventana del asistente: rendimiento, control de visitas, zonas, entregas e
-- incidentes del reparto. Son envoltorios de las `wa_*` del asistente de WhatsApp (db/103, db/117 y db/130), que ya
-- hacen la cuenta: así la app y WhatsApp dan el mismo número. Las `wa_*` siguen siendo solo de service_role; el
-- envoltorio resuelve empresa y permiso como db/68 y pasa `auth.uid()` como `p_perfil`.
--
-- Ojo si un día se da de baja WhatsApp: mientras esta migración esté puesta no se pueden borrar esas `wa_*`, ni
-- `wa_ve_todo`, `wa_pedidos_visibles`, `wa_coincide` y `wa_parametros`. Postgres deja borrarlas sin avisar (plpgsql no
-- registra la dependencia) y la ventana empieza a fallar.
--
-- Sin begin/commit: probar en una copia descartable (nunca en `supabase-db`) con
-- `docs/seguridad/pruebas/134-asistente-equipo.sql`; aplicar con `psql -1 -v ON_ERROR_STOP=1 -f`. Se puede correr
-- dos veces.
-- Orden de publicación: primero esta migración; después la web.
-- Volver atrás: el bloque comentado al pie.

set local lock_timeout = '3s';

-- ── 1. Rendimiento contra las 4 semanas anteriores ───────────────────────────────────────────────

create or replace function public.asistente_rendimiento(
  p_desde date, p_hasta date, p_persona uuid default null, p_empresa uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_empresa uuid := _dash_empresa(p_empresa, p_desde, p_hasta);
begin
  if p_hasta - p_desde > 61 then
    raise exception 'El rango no puede pasar de 62 días.' using errcode = '22023';
  end if;
  return public.wa_rendimiento(v_empresa, p_desde, p_hasta, auth.uid(), p_persona);
end;
$$;

-- ── 2. Control de visitas ────────────────────────────────────────────────────────────────────────
-- Para el encargado hace falta recortar: `wa_control_visitas` arranca de `wa_pedidos_visibles`, que le da los pedidos
-- que entrega un repartidor suyo aunque los haya tomado un vendedor que no está a su cargo. Sin el recorte recibiría
-- los km, horas, paradas y distancias de esa persona, y `pct_equipo` la contaría.

create or replace function public.asistente_control_visitas(
  p_desde date, p_hasta date, p_persona uuid default null, p_empresa uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_empresa uuid := _dash_empresa(p_empresa, p_desde, p_hasta);
  v_todo    jsonb;
begin
  if p_hasta - p_desde > 61 then
    raise exception 'El rango no puede pasar de 62 días.' using errcode = '22023';
  end if;
  if mi_rol() <> 'encargado' then
    return public.wa_control_visitas(v_empresa, p_desde, p_hasta, auth.uid(), p_persona);
  end if;
  -- Sin persona: la mediana es la de todo su equipo, aunque se pregunte por uno solo.
  v_todo := public.wa_control_visitas(v_empresa, p_desde, p_hasta, auth.uid(), null);
  return (
    with mio as (
      select e.v, e.o
        from jsonb_array_elements(v_todo->'personas') with ordinality e(v, o)
       where (e.v->>'id')::uuid in (select ids_a_mi_cargo())
    )
    -- La mediana se rehace con la misma cuenta de `wa_control_visitas`.
    select v_todo || jsonb_build_object(
             'pct_equipo', (select round(percentile_cont(0.5) within group (
                                     order by 100.0 * (v->>'lejos')::bigint / (v->>'con_dato')::bigint))
                              from mio where (v->>'con_dato')::bigint >= (v_todo->>'min_pedidos')::int),
             'personas', coalesce((select jsonb_agg(v order by o) from mio
                                    where p_persona is null or v->>'id' = p_persona::text), '[]'::jsonb))
  );
end;
$$;

-- ── 3. Zonas (últimos 30 días) ───────────────────────────────────────────────────────────────────

create or replace function public.asistente_zonas(p_empresa uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  -- `_dash_empresa` pide fechas y acá no hay: se le pasa hoy solo para resolver empresa y permiso.
  v_empresa uuid := _dash_empresa(p_empresa, current_date, current_date);
begin
  -- La app no recibe costos, tampoco `orden` (con costos cargados es costo sobre venta): de ahí se despeja cuánto
  -- cuesta la hora de un vendedor.
  return (
    select jsonb_build_object('zonas', coalesce(jsonb_agg(
             z - array['costo', 'costo_sobre_venta', 'ahorro', 'orden']
             order by (z->>'monto')::numeric desc, z->>'nombre', z->>'id'), '[]'::jsonb))
      from jsonb_array_elements(public.wa_zonas(v_empresa, auth.uid(), '')->'zonas') z
  );
end;
$$;

-- ── 4. Entregas del reparto ──────────────────────────────────────────────────────────────────────

create or replace function public.asistente_entregas(
  p_desde date, p_hasta date, p_persona uuid default null, p_empresa uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_empresa uuid := _dash_empresa(p_empresa, p_desde, p_hasta);
begin
  if p_hasta - p_desde > 61 then
    raise exception 'El rango no puede pasar de 62 días.' using errcode = '22023';
  end if;
  return public.wa_entregas_reparto(v_empresa, p_desde, p_hasta, auth.uid(), p_persona);
end;
$$;

-- ── 5. Incidentes del reparto ────────────────────────────────────────────────────────────────────

create or replace function public.asistente_incidentes(
  p_desde date, p_hasta date, p_persona uuid default null, p_solo_graves boolean default false,
  p_empresa uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_empresa uuid := _dash_empresa(p_empresa, p_desde, p_hasta);
begin
  if p_hasta - p_desde > 61 then
    raise exception 'El rango no puede pasar de 62 días.' using errcode = '22023';
  end if;
  return public.wa_novedades_reparto(v_empresa, p_desde, p_hasta, auth.uid(), p_persona, p_solo_graves);
end;
$$;

-- ── 6. Permisos (regla 7-bis: revocar de los tres y después conceder) ────────────────────────────

revoke execute on function public.asistente_rendimiento(date, date, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.asistente_control_visitas(date, date, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.asistente_zonas(uuid) from public, anon, authenticated;
revoke execute on function public.asistente_entregas(date, date, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.asistente_incidentes(date, date, uuid, boolean, uuid) from public, anon, authenticated;
grant  execute on function public.asistente_rendimiento(date, date, uuid, uuid) to authenticated, service_role;
grant  execute on function public.asistente_control_visitas(date, date, uuid, uuid) to authenticated, service_role;
grant  execute on function public.asistente_zonas(uuid) to authenticated, service_role;
grant  execute on function public.asistente_entregas(date, date, uuid, uuid) to authenticated, service_role;
grant  execute on function public.asistente_incidentes(date, date, uuid, boolean, uuid) to authenticated, service_role;

comment on function public.asistente_rendimiento(date, date, uuid, uuid) is
  'Plan 59: `wa_rendimiento` para la ventana (db/134). Hasta 62 días; alcance adentro, como db/68.';
comment on function public.asistente_control_visitas(date, date, uuid, uuid) is
  'Plan 59: `wa_control_visitas` para la ventana (db/134). Hasta 62 días; el encargado, solo su gente.';
comment on function public.asistente_zonas(uuid) is
  'Plan 59: `wa_zonas` para la ventana (db/134), sin costos. Últimos 30 días; alcance adentro, como db/68.';
comment on function public.asistente_entregas(date, date, uuid, uuid) is
  'Plan 59: `wa_entregas_reparto` para la ventana (db/134). Hasta 62 días; alcance adentro, como db/68.';
comment on function public.asistente_incidentes(date, date, uuid, boolean, uuid) is
  'Plan 59: `wa_novedades_reparto` para la ventana (db/134). Hasta 62 días; alcance adentro, como db/68.';

notify pgrst, 'reload schema';

-- Vuelta atrás. Primero la web y después la base: descomentar lo que sigue y correrlo con
-- `psql -1 -v ON_ERROR_STOP=1`.
--
-- set local lock_timeout = '3s';
-- drop function if exists public.asistente_rendimiento(date, date, uuid, uuid);
-- drop function if exists public.asistente_control_visitas(date, date, uuid, uuid);
-- drop function if exists public.asistente_zonas(uuid);
-- drop function if exists public.asistente_entregas(date, date, uuid, uuid);
-- drop function if exists public.asistente_incidentes(date, date, uuid, boolean, uuid);
-- notify pgrst, 'reload schema';
