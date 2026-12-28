-- 136_asistente_propio.sql: plan 59, ventana flotante, parte 4 (28/12/2026). La ventana se abre a vendedores y
-- repartidores, y cada uno ve SOLO lo suyo.
--
-- Ninguna función de acá recibe persona ni empresa: la persona sale siempre de `auth.uid()` y la empresa de
-- `mi_empresa()`, así que no hay nada que falsificar. Solo admiten el rol que les toca, con la cuenta activa y la
-- empresa encendida; a los demás les devuelven 42501. Contestan con la misma forma que las de admin y encargado.
--   Vendedor: `asistente_mis_ventas` (ventas y visitas por día), `asistente_mis_productos`,
--             `asistente_mis_sin_visitar` y `asistente_mis_dormidos` (sin comprar).
--   Repartidor: `asistente_mis_entregas`.
-- Además, `asistente_registro` deja que cada uno de los dos agregue y lea lo propio. A los demás no les cambia nada.
--
-- Para que el número sea el mismo que ya ve cada uno, lo más vendido y sin comprar salen de `productos_del_vendedor` y
-- `clientes_dormidos`, las de Mi tablero; las ventas usan los filtros de `metricas_venta`, y las entregas de hoy, los
-- de la hoja de entregas (`useEntregas`).
--
-- Ojo si un día se da de baja WhatsApp: `asistente_mis_entregas` llama a `wa_entregas_reparto`, como las de db/134.
--
-- Sin begin/commit: probar en una copia descartable (nunca en `supabase-db`) con
-- `docs/seguridad/pruebas/136-asistente-propio.sql`; aplicar con `psql -1 -v ON_ERROR_STOP=1 -f`. Se puede correr
-- dos veces.
-- Orden de publicación: primero esta migración; después la web.
-- Volver atrás: el bloque comentado al pie.

set local lock_timeout = '3s';

-- ── 0. Quién puede ──────────────────────────────────────────────────────────────────────────────

create or replace function public._asistente_propio(p_rol text, p_desde date, p_hasta date)
returns uuid
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_empresa uuid := mi_empresa();
begin
  -- `mi_rol()` da null con la cuenta de baja o la empresa apagada.
  if mi_rol() is distinct from p_rol or v_empresa is null then
    raise exception 'Sin permiso para leer esto.' using errcode = '42501';
  end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde or (p_hasta - p_desde) > 400 then
    raise exception 'Rango de fechas inválido.' using errcode = '22023';
  end if;
  return v_empresa;
end;
$$;

-- ── 1. Vendedor: ventas y visitas por día ───────────────────────────────────────────────────────
-- Las columnas de `metricas_venta_equipo`, con los filtros de `metricas_venta`.

create or replace function public.asistente_mis_ventas(p_desde date, p_hasta date)
returns table (dia date, id_vendedor uuid, monto numeric, pedidos bigint, clientes bigint, visitas bigint,
               visitas_con_pedido bigint, anulados bigint)
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_empresa uuid := _asistente_propio('vendedor', p_desde, p_hasta);
  v_yo      uuid := auth.uid();
  v_desde   timestamptz := (p_desde::timestamp)       at time zone 'America/Argentina/Salta';
  v_hasta   timestamptz := ((p_hasta + 1)::timestamp) at time zone 'America/Argentina/Salta';
begin
  return query
  with ped as (
    select (p.created_at at time zone 'America/Argentina/Salta')::date as d, p.id_cliente, p.monto_total, p.estado
      from public.pedidos p
     where p.id_empresa = v_empresa and p.id_vendedor = v_yo
       and p.created_at >= v_desde and p.created_at < v_hasta
  ),
  vis as (
    select (v.check_in_ts at time zone 'America/Argentina/Salta')::date as d, v.estado
      from public.visitas v
     where v.id_empresa = v_empresa and v.id_usuario = v_yo
       and v.check_in_ts >= v_desde and v.check_in_ts < v_hasta
       and v.estado <> 'cancelado'
  ),
  ped_agg as (
    select d,
           coalesce(sum(monto_total) filter (where estado <> 'Anulado'), 0) as monto,
           count(*) filter (where estado <> 'Anulado')                      as pedidos,
           count(distinct id_cliente) filter (where estado <> 'Anulado')    as clientes,
           count(*) filter (where estado = 'Anulado')                       as anulados
      from ped group by d
  ),
  vis_agg as (
    select d,
           count(*)                                    as visitas,
           count(*) filter (where estado = 'visitado') as visitas_con_pedido
      from vis group by d
  )
  select coalesce(a.d, b.d), v_yo, coalesce(a.monto, 0), coalesce(a.pedidos, 0), coalesce(a.clientes, 0),
         coalesce(b.visitas, 0), coalesce(b.visitas_con_pedido, 0), coalesce(a.anulados, 0)
    from ped_agg a
    full outer join vis_agg b on b.d = a.d
   order by 1;
end;
$$;

-- ── 2. Vendedor: lo más (o menos) vendido ───────────────────────────────────────────────────────
-- La forma de `asistente_mas_vendido` (db/133), sobre los productos de Mi tablero.

create or replace function public.asistente_mis_productos(
  p_desde date, p_hasta date, p_orden text default 'mas', p_limite int default 10)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_menos  boolean := coalesce(p_orden = 'menos', false);
  v_limite int := least(greatest(coalesce(p_limite, 10), 1), 50);
begin
  perform _asistente_propio('vendedor', p_desde, p_hasta);
  return (
    with orden as (
      select pr.codigo, r.descripcion, r.unidades, r.monto,
             row_number() over (order by case when v_menos then r.monto end,
                                         case when not v_menos then r.monto end desc,
                                         r.descripcion, r.id_producto) as n
        from public.productos_del_vendedor(auth.uid(), p_desde, p_hasta) r
        left join public.productos pr on pr.id = r.id_producto
    )
    select jsonb_build_object(
             'total', count(*),
             'monto_total', round(coalesce(sum(monto), 0), 2),
             'productos', coalesce(jsonb_agg(jsonb_build_object('codigo', codigo, 'descripcion', descripcion,
                                     'cantidad', unidades, 'monto', round(monto, 2)) order by n)
                                     filter (where n <= v_limite), '[]'::jsonb))
      from orden
  );
end;
$$;

-- ── 3. Vendedor: los que le tocaban y no se visitaron ───────────────────────────────────────────
-- La misma cuenta y la misma forma que `asistente_sin_visitar` (db/133), con una sola persona.

create or replace function public.asistente_mis_sin_visitar(p_desde date, p_hasta date)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_empresa uuid := _asistente_propio('vendedor', p_desde, p_hasta);
  v_yo      uuid := auth.uid();
  v_ultimo  date := least(p_hasta, (now() at time zone 'America/Argentina/Salta')::date);
  v_desde   timestamptz := (p_desde::timestamp) at time zone 'America/Argentina/Salta';
  v_hasta   timestamptz;
  v_dias    text;
begin
  if p_hasta - p_desde > 30 then
    raise exception 'El rango no puede pasar de 31 días.' using errcode = '22023';
  end if;
  v_hasta := ((v_ultimo + 1)::timestamp) at time zone 'America/Argentina/Salta';

  select '(^|[^A-Z])('
         || string_agg(distinct (array['LU','MA','MI','JU','VI','SA','DO'])[extract(isodow from d)::int], '|')
         || ')([^A-Z]|$)'
    into v_dias
    from generate_series(p_desde::timestamp, v_ultimo::timestamp, interval '1 day') d;

  return (
    with atendido as (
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
       where c.id_empresa = v_empresa and c.id_vendedor = v_yo and c.archivado_ts is null
    ),
    tocaba as (
      select c.*, c.id in (select a.id_cliente from atendido a) as visitado
        from comercio c
       where upper(c.dias_visita) ~ v_dias
    ),
    numerado as (
      select t.*, row_number() over (partition by t.visitado order by t.nombre_comercio, t.codigo, t.id) as n
        from tocaba t
    ),
    vendedor as (
      select pf.id, pf.nombre,
             count(*) as tocaban,
             count(*) filter (where t.visitado) as visitados,
             count(*) filter (where not t.visitado) as sin_visitar,
             coalesce(jsonb_agg(jsonb_build_object('codigo', t.codigo, 'nombre', t.nombre_comercio,
                        'localidad', t.localidad) order by t.n)
                        filter (where not t.visitado and t.n <= 15), '[]'::jsonb) as lista
        from numerado t
        join public.perfiles pf on pf.id = t.id_vendedor
       group by pf.id, pf.nombre
    )
    select jsonb_build_object(
             'desde', p_desde,
             'hasta', case when v_ultimo >= p_desde then v_ultimo end,
             'tocaban', coalesce(sum(tocaban), 0),
             'visitados', coalesce(sum(visitados), 0),
             'sin_visitar', coalesce(sum(sin_visitar), 0),
             'sin_dias', (select count(*) from comercio where nullif(btrim(dias_visita), '') is null),
             'vendedores', coalesce(jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre, 'tocaban', tocaban,
                             'visitados', visitados, 'sin_visitar', sin_visitar, 'lista', lista)), '[]'::jsonb))
      from vendedor
  );
end;
$$;

-- ── 4. Vendedor: sin comprar ────────────────────────────────────────────────────────────────────
-- Las columnas de `clientes_dormidos_empresa`, sobre `clientes_dormidos`: hasta 50, que es su tope.

create or replace function public.asistente_mis_dormidos(p_dias int default 30)
returns table (id_cliente uuid, ultima_compra timestamptz, dias_sin_comprar integer, compras bigint,
               monto_historico numeric)
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  perform _asistente_propio('vendedor', current_date, current_date);
  return query
  select d.id_cliente, d.ultima_compra, d.dias_sin_comprar, d.compras, d.monto_historico
    from public.clientes_dormidos(auth.uid(), p_dias, 50) d
   order by d.monto_historico desc nulls last, d.ultima_compra;
end;
$$;

-- ── 5. Repartidor: sus entregas ─────────────────────────────────────────────────────────────────
-- De otro día o de varios, la cuenta de WhatsApp: el mismo número que ve quien supervisa. De hoy solo, lo que tiene en
-- su hoja (con lo que quedó de días anteriores), para que coincida con la pantalla: la regla es la de `useEntregas` y,
-- si cambia allá, cambia acá.

create or replace function public.asistente_mis_entregas(p_desde date, p_hasta date)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_empresa uuid := _asistente_propio('repartidor', p_desde, p_hasta);
  v_yo      uuid := auth.uid();
  v_hoy     date := (now() at time zone 'America/Argentina/Salta')::date;
  v_ayer    timestamptz := ((v_hoy - 1)::timestamp) at time zone 'America/Argentina/Salta';
  v_ini     timestamptz := (v_hoy::timestamp)       at time zone 'America/Argentina/Salta';
  v_fin     timestamptz := ((v_hoy + 1)::timestamp) at time zone 'America/Argentina/Salta';
  v_piso    timestamptz := ((v_hoy - 7)::timestamp) at time zone 'America/Argentina/Salta';
begin
  if p_hasta - p_desde > 61 then
    raise exception 'El rango no puede pasar de 62 días.' using errcode = '22023';
  end if;
  if p_desde <> v_hoy or p_hasta <> v_hoy then
    return public.wa_entregas_reparto(v_empresa, p_desde, p_hasta, v_yo, v_yo);
  end if;

  return (
    with ped as (
      select p.estado,
             public.dia_de_reparto(p.fecha_entrega, p.created_at) as d,
             exists (select 1 from public.pedido_items i
                      where i.id_pedido = p.id and i.cantidad_entregada is not null
                        and i.cantidad_entregada < i.cantidad) as faltante,
             exists (select 1 from public.entrega_comprobantes c where c.id_pedido = p.id and c.foto is not null) as con_foto
        from public.pedidos p
       where p.id_empresa = v_empresa and p.id_repartidor = v_yo and p.estado <> 'Anulado'
         and (p.fecha_entrega = v_hoy
              or (p.fecha_entrega is null and p.created_at >= v_ini and p.created_at < v_fin)
              or (p.estado in ('Pendiente', 'En camino', 'No entregado')
                  and p.fecha_entrega >= v_hoy - 7 and p.fecha_entrega < v_hoy)
              or (p.estado in ('Pendiente', 'En camino', 'No entregado')
                  and p.fecha_entrega is null and p.created_at >= v_piso and p.created_at < v_ini)
              or (p.estado = 'Entregado' and p.fecha_entrega is null and p.created_at >= v_ayer and p.created_at < v_ini
                  and p.ts_entregado >= v_ini and p.ts_entregado < v_fin))
    ),
    por as (
      select (select pf.nombre from public.perfiles pf where pf.id = v_yo) as repartidor,
             count(*) as asignados,
             count(*) filter (where estado = 'Entregado') as entregados,
             count(*) filter (where estado = 'No entregado') as no_entregados,
             count(*) filter (where estado in ('Pendiente', 'En camino')) as pendientes,
             count(*) filter (where faltante) as con_faltante,
             count(*) filter (where estado = 'Entregado' and con_foto) as con_comprobante,
             count(*) filter (where estado = 'Entregado' and not con_foto) as sin_comprobante,
             count(*) filter (where estado in ('Pendiente', 'En camino') and d < v_hoy) as de_otro_dia
        from ped
    )
    select jsonb_build_object(
             'desde', p_desde, 'hasta', p_hasta, 'hoja', true,
             'repartidores', coalesce((select jsonb_agg(to_jsonb(por)) from por where por.asignados > 0), '[]'::jsonb))
  );
end;
$$;

-- ── 6. El registro: lo propio ───────────────────────────────────────────────────────────────────
-- Aparte de las políticas de db/131, que no se tocan.

drop policy if exists asistente_registro_ins_propio on public.asistente_registro;
create policy asistente_registro_ins_propio on public.asistente_registro
  for insert to authenticated
  with check (id_usuario = (select auth.uid())
              and id_empresa = (select public.mi_empresa())
              and (select public.mi_rol()) in ('vendedor', 'repartidor'));

drop policy if exists asistente_registro_sel_propio on public.asistente_registro;
create policy asistente_registro_sel_propio on public.asistente_registro
  for select to authenticated
  using (id_usuario = (select auth.uid())
         and id_empresa = (select public.mi_empresa())
         and (select public.mi_rol()) in ('vendedor', 'repartidor'));

-- ── 7. Permisos (regla 7-bis: revocar de los tres y después conceder) ───────────────────────────

revoke execute on function public._asistente_propio(text, date, date) from public, anon, authenticated;
revoke execute on function public.asistente_mis_ventas(date, date) from public, anon, authenticated;
revoke execute on function public.asistente_mis_productos(date, date, text, int) from public, anon, authenticated;
revoke execute on function public.asistente_mis_sin_visitar(date, date) from public, anon, authenticated;
revoke execute on function public.asistente_mis_dormidos(int) from public, anon, authenticated;
revoke execute on function public.asistente_mis_entregas(date, date) from public, anon, authenticated;
grant  execute on function public._asistente_propio(text, date, date) to service_role;
grant  execute on function public.asistente_mis_ventas(date, date) to authenticated, service_role;
grant  execute on function public.asistente_mis_productos(date, date, text, int) to authenticated, service_role;
grant  execute on function public.asistente_mis_sin_visitar(date, date) to authenticated, service_role;
grant  execute on function public.asistente_mis_dormidos(int) to authenticated, service_role;
grant  execute on function public.asistente_mis_entregas(date, date) to authenticated, service_role;

comment on function public._asistente_propio(text, date, date) is
  'Plan 59: empresa de quien pregunta, si su rol es el pedido y está activo (db/136). Solo para las `asistente_mis_*`.';
comment on function public.asistente_mis_ventas(date, date) is
  'Plan 59: ventas y visitas por día del vendedor que pregunta (db/136).';
comment on function public.asistente_mis_productos(date, date, text, int) is
  'Plan 59: lo más o menos vendido por el vendedor que pregunta, sobre `productos_del_vendedor` (db/136).';
comment on function public.asistente_mis_sin_visitar(date, date) is
  'Plan 59: comercios del vendedor que pregunta que tocaban y no tuvieron visita ni pedido (db/136).';
comment on function public.asistente_mis_dormidos(int) is
  'Plan 59: comercios que no le compran al vendedor que pregunta, sobre `clientes_dormidos` (db/136).';
comment on function public.asistente_mis_entregas(date, date) is
  'Plan 59: entregas del repartidor que pregunta; de hoy, las de su hoja (db/136).';

notify pgrst, 'reload schema';

-- Vuelta atrás. Primero la web y después la base: descomentar lo que sigue y correrlo con
-- `psql -1 -v ON_ERROR_STOP=1`. El registro que hayan dejado vendedores y repartidores queda.
--
-- set local lock_timeout = '3s';
-- drop policy if exists asistente_registro_ins_propio on public.asistente_registro;
-- drop policy if exists asistente_registro_sel_propio on public.asistente_registro;
-- drop function if exists public.asistente_mis_ventas(date, date);
-- drop function if exists public.asistente_mis_productos(date, date, text, int);
-- drop function if exists public.asistente_mis_sin_visitar(date, date);
-- drop function if exists public.asistente_mis_dormidos(int);
-- drop function if exists public.asistente_mis_entregas(date, date);
-- drop function if exists public._asistente_propio(text, date, date);
-- notify pgrst, 'reload schema';
