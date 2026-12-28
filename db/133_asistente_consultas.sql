-- 133_asistente_consultas.sql: plan 59, ventana flotante, parte 2 (28/12/2026).
--
-- Dos consultas de toda la empresa que la app no tenía y la ventana del asistente necesita:
-- 1. `asistente_mas_vendido`: ranking de productos, de más a menos o al revés, con persona opcional.
-- 2. `asistente_sin_visitar`: comercios que tocaban en el rango y no tuvieron visita ni pedido, por persona.
-- Las de WhatsApp (`wa_productos_ranking`, db/110; `wa_clientes_sin_visitar`, db/115) son solo de service_role.
--
-- Alcance como en db/68: admin, encargado y superadmin; `p_empresa` vale solo para el superadmin y el encargado ve a
-- su gente. Devuelven jsonb porque PostgREST corta los `returns table` en 1.000 filas.
--
-- Sin begin/commit: probar en una copia descartable (nunca en `supabase-db`) con
-- `docs/seguridad/pruebas/133-asistente-consultas.sql`; aplicar con `psql -1 -v ON_ERROR_STOP=1 -f`. Se puede correr
-- dos veces.
-- Orden de publicación: primero esta migración; después la web.
-- Volver atrás: el bloque comentado al pie.

set local lock_timeout = '3s';

-- ── 1. Lo más (o menos) vendido ──────────────────────────────────────────────────────────────────
-- Los filtros son los de `ventas_por_categoria` (db/68): sin `p_persona`, `monto_total` es la suma de esa función.
-- "Menos vendido" es entre lo que se vendió: lo que no salió nunca no tiene renglón.

create or replace function public.asistente_mas_vendido(
  p_desde date, p_hasta date, p_persona uuid default null, p_orden text default 'mas',
  p_limite int default 10, p_empresa uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_empresa uuid := _dash_empresa(p_empresa, p_desde, p_hasta);
  v_rol     text := mi_rol();
  v_desde   timestamptz := (p_desde::timestamp)       at time zone 'America/Argentina/Salta';
  v_hasta   timestamptz := ((p_hasta + 1)::timestamp) at time zone 'America/Argentina/Salta';
  v_menos   boolean := coalesce(p_orden = 'menos', false);
  v_limite  int := least(greatest(coalesce(p_limite, 10), 1), 50);
begin
  return (
    with renglon as (
      -- Sin ficha en el catálogo, quedan el código y la descripción copiados en el renglón.
      select pr.id as id_producto,
             case when pr.id is null then i.codigo_producto else pr.codigo end as codigo,
             case when pr.id is null then coalesce(nullif(btrim(i.descripcion), ''), 'Sin descripción')
                  else pr.descripcion end as descripcion,
             i.cantidad,
             i.cantidad * i.precio_unitario as monto
        from public.pedidos p
        join public.pedido_items i on i.id_pedido = p.id
        left join public.productos pr on pr.id = i.id_producto
       where p.id_empresa = v_empresa
         and p.created_at >= v_desde and p.created_at < v_hasta
         and p.estado <> 'Anulado'
         and (v_rol <> 'encargado' or p.id_vendedor in (select ids_a_mi_cargo()))
         and (p_persona is null or p.id_vendedor = p_persona)
    ),
    producto as (
      select id_producto, max(codigo) as codigo, descripcion,
             coalesce(sum(cantidad), 0) as cantidad, coalesce(sum(monto), 0) as monto
        from renglon
       group by id_producto, descripcion
    ),
    orden as (
      select codigo, descripcion, cantidad, monto,
             row_number() over (order by case when v_menos then monto end,
                                         case when not v_menos then monto end desc,
                                         descripcion, codigo, id_producto) as n
        from producto
    )
    -- El total se redondea después de sumar: redondear cada producto lo correría contra db/68.
    select jsonb_build_object(
             'total', count(*),
             'monto_total', round(coalesce(sum(monto), 0), 2),
             'productos', coalesce(jsonb_agg(jsonb_build_object('codigo', codigo, 'descripcion', descripcion,
                                     'cantidad', cantidad, 'monto', round(monto, 2)) order by n)
                                     filter (where n <= v_limite), '[]'::jsonb))
      from orden
  );
end;
$$;

-- ── 2. Los que tocaban y no se visitaron ─────────────────────────────────────────────────────────
-- Por comercio y no por día: el que tocaba lunes y jueves cuenta una vez, y alcanza con una visita o un pedido en
-- cualquier día del rango. Vale el de cualquier persona de la empresa.

create or replace function public.asistente_sin_visitar(
  p_desde date, p_hasta date, p_persona uuid default null, p_empresa uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_empresa uuid := _dash_empresa(p_empresa, p_desde, p_hasta);
  v_rol     text := mi_rol();
  -- El último día que se cuenta: los que todavía no llegaron no son visitas perdidas.
  v_ultimo  date := least(p_hasta, (now() at time zone 'America/Argentina/Salta')::date);
  v_desde   timestamptz := (p_desde::timestamp) at time zone 'America/Argentina/Salta';
  v_hasta   timestamptz;
  v_dias    text;
begin
  if p_hasta - p_desde > 30 then
    raise exception 'El rango no puede pasar de 31 días.' using errcode = '22023';
  end if;
  v_hasta := ((v_ultimo + 1)::timestamp) at time zone 'America/Argentina/Salta';

  -- Los días contados como palabra entera dentro de `dias_visita` («LU · JU»). Null si no se cuenta ninguno.
  select '(^|[^A-Z])('
         || string_agg(distinct (array['LU','MA','MI','JU','VI','SA','DO'])[extract(isodow from d)::int], '|')
         || ')([^A-Z]|$)'
    into v_dias
    from generate_series(p_desde::timestamp, v_ultimo::timestamp, interval '1 day') d;

  return (
    with persona as (
      select pf.id, pf.nombre
        from public.perfiles pf
       where pf.id_empresa = v_empresa
         and pf.activo and not coalesce(pf.sistema, false)
         and pf.rol in ('vendedor', 'encargado')
         and (p_persona is null or pf.id = p_persona)
         and (v_rol <> 'encargado' or pf.id in (select ids_a_mi_cargo()))
    ),
    -- Un solo barrido de visitas y otro de pedidos del rango; abajo se consultan por hash.
    atendido as (
      select vi.id_cliente
        from public.visitas vi
       where vi.id_empresa = v_empresa
         and vi.check_in_ts >= v_desde and vi.check_in_ts < v_hasta
         and vi.estado <> 'cancelado'
      union
      select pd.id_cliente
        from public.pedidos pd
       where pd.id_empresa = v_empresa
         and pd.created_at >= v_desde and pd.created_at < v_hasta
         and pd.estado <> 'Anulado'
         and pd.id_cliente is not null
    ),
    comercio as (
      select c.id, c.id_vendedor, c.codigo, c.nombre_comercio, c.localidad, c.dias_visita
        from public.clientes c
        join persona pe on pe.id = c.id_vendedor
       where c.id_empresa = v_empresa and c.archivado_ts is null
    ),
    tocaba as (
      select c.*, c.id in (select a.id_cliente from atendido a) as visitado
        from comercio c
       where upper(c.dias_visita) ~ v_dias
    ),
    numerado as (
      -- `n` corre aparte entre los visitados y los que no: corta la lista en 15.
      select t.*, row_number() over (partition by t.id_vendedor, t.visitado
                                     order by t.nombre_comercio, t.codigo, t.id) as n
        from tocaba t
    ),
    vendedor as (
      select pe.id, pe.nombre,
             count(*) as tocaban,
             count(*) filter (where t.visitado) as visitados,
             count(*) filter (where not t.visitado) as sin_visitar,
             coalesce(jsonb_agg(jsonb_build_object('codigo', t.codigo, 'nombre', t.nombre_comercio,
                        'localidad', t.localidad) order by t.n)
                        filter (where not t.visitado and t.n <= 15), '[]'::jsonb) as lista
        from numerado t
        join persona pe on pe.id = t.id_vendedor
       group by pe.id, pe.nombre
    )
    select jsonb_build_object(
             'desde', p_desde,
             'hasta', case when v_ultimo >= p_desde then v_ultimo end,
             'tocaban', coalesce(sum(tocaban), 0),
             'visitados', coalesce(sum(visitados), 0),
             'sin_visitar', coalesce(sum(sin_visitar), 0),
             'sin_dias', (select count(*) from comercio where nullif(btrim(dias_visita), '') is null),
             'vendedores', coalesce(jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre, 'tocaban', tocaban,
                             'visitados', visitados, 'sin_visitar', sin_visitar, 'lista', lista)
                             order by sin_visitar desc, nombre, id), '[]'::jsonb))
      from vendedor
  );
end;
$$;

-- ── 3. Permisos (regla 7-bis: revocar de los tres y después conceder) ────────────────────────────

revoke execute on function public.asistente_mas_vendido(date, date, uuid, text, int, uuid) from public, anon, authenticated;
revoke execute on function public.asistente_sin_visitar(date, date, uuid, uuid) from public, anon, authenticated;
grant  execute on function public.asistente_mas_vendido(date, date, uuid, text, int, uuid) to authenticated, service_role;
grant  execute on function public.asistente_sin_visitar(date, date, uuid, uuid) to authenticated, service_role;

comment on function public.asistente_mas_vendido(date, date, uuid, text, int, uuid) is
  'Plan 59: ranking de productos vendidos en el rango (db/133). Excluye anulados; alcance adentro, como db/68.';
comment on function public.asistente_sin_visitar(date, date, uuid, uuid) is
  'Plan 59: comercios que tocaban en el rango y no tuvieron visita ni pedido, por persona (db/133). Alcance adentro.';

notify pgrst, 'reload schema';

-- Vuelta atrás. Primero la web y después la base: descomentar lo que sigue y correrlo con
-- `psql -1 -v ON_ERROR_STOP=1`.
--
-- set local lock_timeout = '3s';
-- drop function if exists public.asistente_mas_vendido(date, date, uuid, text, int, uuid);
-- drop function if exists public.asistente_sin_visitar(date, date, uuid, uuid);
-- notify pgrst, 'reload schema';
