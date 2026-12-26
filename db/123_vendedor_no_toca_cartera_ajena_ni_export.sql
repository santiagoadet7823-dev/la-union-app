-- 123_vendedor_no_toca_cartera_ajena_ni_export.sql: plan 57 (25/12/2026). Hallazgo G-04 de la auditoría del backend.
--
-- Tres reglas que cumplía la app y desde acá las hace cumplir la base:
--
-- 1. El vendedor de un cliente lo cambian un admin, un encargado o un superadmin. El resto solo puede
--    quedarse con un cliente sin dueño (ni propio ni de la zona, el criterio de `lib/carteraDe.js`).
--    Cualquier otro cambio de `id_vendedor` se ignora SIN error: la cola sin señal manda
--    `{lat, lng, id_vendedor}` junto, y un error se llevaría puesta la ubicación. Cambiarle la zona a un
--    cliente de otro vendedor sí es un error (`cliente-ajeno`).
-- 2. El cursor de exportación (`exportado_ts`, `export_lote`) lo mueven solo las funciones del export,
--    esté o no descargado el pedido. Un pedido nuevo nace sin cursor y sin la confirmación del ERP.
-- 3. Cada renglón guarda el precio de lista del momento en `precio_lista`, calculado por la base con la
--    regla de `web/src/lib/precios.js` (`precioPara`). El pedido NO se rechaza ni se le pisa el precio:
--    la diferencia queda a la vista en `pedido_items_precio_distinto`. Es una vista y no una columna
--    generada porque esa obligaría a reescribir toda la tabla con un bloqueo exclusivo.
--    🔴 La regla del precio queda en DOS lugares: si cambia `precioPara`, cambia `precio_vigente`.
--
-- ⚠️ Una carga de datos que tenga que conservar `exportado_ts` o las columnas `erp_*` prende antes
-- `distat.export_bypass` y `distat.erp_bypass`; si no, quedan en null sin aviso.
--
-- Sin begin/commit: probar con `begin; \i …; rollback;`, aplicar con `psql -1 -f`.
--
-- Volver atrás: borrar los triggers `clientes_yy_guarda_vendedor`, `pedidos_nace_sin_exportar` e
-- `items_precio_lista` con sus funciones, la vista, `precio_vigente`, `numero_de_jsonb` y la columna
-- `pedido_items.precio_lista`; en `pedido_exportado_congelado`, devolver
-- `if old.exportado_ts is null then return new; end if;` antes de los controles.

-- ── 1. Vendedor de un cliente ────────────────────────────────────────────────────────────────────
-- El nombre ordena el trigger: los BEFORE corren por orden alfabético y este tiene que ir después de
-- `clientes_hereda_vendedor_de_zona` (que pisa `id_vendedor`) y antes de `clientes_zz_export_control`.

create or replace function public.clientes_guarda_vendedor() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  yo uuid := auth.uid();
begin
  -- Sin usuario (service role, cron, psql) o gestión. Un rol nulo cae del lado estricto.
  if yo is null or coalesce(public.mi_rol() in ('admin', 'encargado', 'superadmin'), false) then
    return new;
  end if;

  -- El dueño es el de ANTES (propio, o el de su zona): el de la zona nueva ya pisó `new`.
  if new.id_zona is distinct from old.id_zona
     and coalesce(old.id_vendedor, (select z.id_vendedor from public.zonas z where z.id = old.id_zona)) <> yo then
    raise exception 'cliente-ajeno'
      using hint = 'Este cliente es de otro vendedor: no podés cambiarle la zona.';
  end if;

  -- Lo único permitido: quedarme con uno sin dueño. Cualquier otro cambio se descarta en silencio.
  if new.id_vendedor is distinct from old.id_vendedor
     and not coalesce(old.id_vendedor is null and new.id_vendedor = yo
                      and not exists (select 1 from public.zonas z
                                       where z.id in (old.id_zona, new.id_zona) and z.id_vendedor <> yo), false) then
    new.id_vendedor := old.id_vendedor;
  end if;

  return new;
end $$;

revoke all on function public.clientes_guarda_vendedor() from public, anon, authenticated;

drop trigger if exists clientes_yy_guarda_vendedor on public.clientes;
create trigger clientes_yy_guarda_vendedor
  before update on public.clientes
  for each row execute function public.clientes_guarda_vendedor();

-- ── 2. Cursor de exportación ─────────────────────────────────────────────────────────────────────
-- Antes salía apenas `old.exportado_ts` era null. Conserva sus permisos (es la misma función).

create or replace function public.pedido_exportado_congelado()
 returns trigger
 language plpgsql
as $function$
begin
  if coalesce(current_setting('distat.export_bypass', true), '') = 'on' then return new; end if;
  if old.exportado_ts is not null
     and (new.monto_total   is distinct from old.monto_total
       or new.peso_total    is distinct from old.peso_total
       or new.id_cliente    is distinct from old.id_cliente
       or new.id_vendedor   is distinct from old.id_vendedor
       or new.forma_pago    is distinct from old.forma_pago
       or new.fecha_entrega is distinct from old.fecha_entrega
       or new.observaciones is distinct from old.observaciones
       or (new.estado = 'Anulado' and old.estado is distinct from 'Anulado'))
  then
    raise exception 'pedido-ya-exportado'
      using hint = 'Este pedido ya se envió a facturación. La corrección se hace en el sistema de gestión.';
  end if;
  if new.exportado_ts is distinct from old.exportado_ts
  or new.export_lote  is distinct from old.export_lote
  then
    raise exception 'cursor-de-exportacion-no-editable';
  end if;
  return new;
end $function$;

create or replace function public.pedido_nace_sin_exportar() returns trigger
language plpgsql set search_path = '' as $$
begin
  if coalesce(current_setting('distat.export_bypass', true), '') <> 'on' then
    new.exportado_ts := null;
    new.export_lote  := null;
  end if;
  if coalesce(current_setting('distat.erp_bypass', true), '') <> 'on' then
    new.erp_estado        := null;
    new.erp_confirmado_ts := null;
    new.erp_total         := null;
    new.erp_comprobantes  := null;
    new.erp_diferencias   := null;
  end if;
  return new;
end $$;

revoke all on function public.pedido_nace_sin_exportar() from public, anon, authenticated;

drop trigger if exists pedidos_nace_sin_exportar on public.pedidos;
create trigger pedidos_nace_sin_exportar
  before insert on public.pedidos
  for each row execute function public.pedido_nace_sin_exportar();

-- ── 3. Precio de lista en el renglón ─────────────────────────────────────────────────────────────

-- >>> precio_vigente (la prueba de paridad con precios.js carga solo este tramo)

-- Un número de `productos.escalas`. Lo que no se entiende es null: una escala mal cargada no puede
-- tirar error. Como `parseNumero`, "1.450" en texto es ambiguo y no se adivina.
create or replace function public.numero_de_jsonb(p jsonb) returns numeric
language sql immutable set search_path = '' as $$
  select case
    when jsonb_typeof(p) = 'number' then (p #>> '{}')::numeric
    when jsonb_typeof(p) = 'string'
     and (p #>> '{}') ~ '^\s*-?\d+([.,]\d+)?\s*$'
     and (p #>> '{}') !~ '^\s*-?\d{1,3}[.,]\d{3}\s*$'
    then replace(p #>> '{}', ',', '.')::numeric
  end
$$;

create or replace function public.precio_vigente(p_producto uuid, p_cantidad numeric) returns numeric
language sql stable set search_path = '' as $$
  with pr as (
    select greatest(0, coalesce(p.precio_unitario, 0)) as base,
           case when p.oferta and p.precio_oferta is not null then greatest(0, p.precio_oferta) end as oferta,
           case when jsonb_typeof(p.escalas) = 'array' then p.escalas else '[]'::jsonb end as escalas
      from public.productos p
     where p.id = p_producto
  ),
  -- Como `normalizarEscalas`: `desde` entero y mayor que 1, precio no negativo, un tramo por `desde`
  -- (gana el primero que aparece) y los 5 más bajos.
  tramos as (
    select distinct on (t.desde) t.desde, t.precio
      from pr
     cross join lateral (
       select round(public.numero_de_jsonb(e.v -> 'desde')) as desde,
              public.numero_de_jsonb(e.v -> 'precio') as precio,
              e.n
         from jsonb_array_elements(pr.escalas) with ordinality e(v, n)) t
     where t.desde > 1 and t.precio >= 0
     order by t.desde, t.n
     limit 5
  )
  -- `least` ignora los null: sin tramo vale la oferta, sin oferta el tramo, sin ninguno la base.
  select coalesce(
           least((select t.precio from tramos t
                   where t.desde <= greatest(0, round(coalesce(p_cantidad, 0), 2))
                   order by t.desde desc
                   limit 1),
                 pr.oferta),
           pr.base)
    from pr
$$;

-- <<< precio_vigente

-- Solo el servidor. Los tres roles: Supabase les da EXECUTE explícito a las funciones nuevas.
revoke all on function public.numero_de_jsonb(jsonb) from public, anon, authenticated;
revoke all on function public.precio_vigente(uuid, numeric) from public, anon, authenticated;
grant execute on function public.numero_de_jsonb(jsonb) to service_role;
grant execute on function public.precio_vigente(uuid, numeric) to service_role;

-- Sin default: no reescribe la tabla. Queda null en lo anterior y en los renglones sin producto.
alter table public.pedido_items add column if not exists precio_lista numeric(12,2);
comment on column public.pedido_items.precio_lista is
  'Precio de lista al tomar el renglón, calculado por la base (db/123). No se recalcula al cambiar la cantidad.';

-- SECURITY DEFINER: lee `productos` sin depender de la RLS de quien inserta.
create or replace function public.pedido_item_precio_lista() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Se congela con el renglón: lo que mande el cliente en esta columna no cuenta.
  if tg_op = 'UPDATE' and new.id_producto is not distinct from old.id_producto then
    new.precio_lista := old.precio_lista;
    return new;
  end if;
  begin
    new.precio_lista := public.precio_vigente(new.id_producto, new.cantidad);
  exception when others then
    new.precio_lista := null; -- no poder calcular el precio nunca tira la venta
  end;
  return new;
end $$;

revoke all on function public.pedido_item_precio_lista() from public, anon, authenticated;

drop trigger if exists items_precio_lista on public.pedido_items;
create trigger items_precio_lista
  before insert or update on public.pedido_items
  for each row execute function public.pedido_item_precio_lista();

-- `security_invoker`: cada uno ve los renglones que ya le deja ver la RLS de `pedido_items`.
create or replace view public.pedido_items_precio_distinto with (security_invoker = true) as
  select i.id, i.id_pedido, i.id_producto, i.codigo_producto, i.descripcion, i.cantidad,
         i.precio_unitario, i.precio_lista, i.precio_unitario - i.precio_lista as diferencia
    from public.pedido_items i
   where i.precio_lista is not null
     and i.precio_unitario is distinct from i.precio_lista;

revoke all on public.pedido_items_precio_distinto from public, anon, authenticated;
grant select on public.pedido_items_precio_distinto to authenticated, service_role;
