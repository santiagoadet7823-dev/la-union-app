-- 117_reparto_comprobantes_y_graves.sql — plan 55 (06/12/2026).
--
-- Reportes no mostraba NADA del repartidor (solo GPS y pedidos tomados por vendedor): 37 entregas de
-- repartidor3 en 30 días y ni una en pantalla. Y el pedido del usuario: foto del comprobante de pago o
-- del ticket en CADA entrega (obligatoria), observación libre, y que lo grave llegue al informe
-- quincenal y al bot de Javier.
--
-- 1. `entrega_comprobantes`: una fila por foto de comprobante (pago | ticket). Va APARTE de
--    `entrega_novedades` a propósito: si el comprobante fuera una novedad, cada entrega contaría como
--    "incidente" en el informe. Sin foto solo con `sin_foto_motivo` ("No puedo sacar la foto"), que
--    además genera una novedad `sin_comprobante` (grave).
-- 2. `entrega_novedades`: tipos `diferencia_cobro`, `producto_distinto` y `sin_comprobante`; gravedad
--    = ajuste del encargado/admin si lo hay, si no (tipo grave por sí solo o tilde del repartidor).
--    Tipos graves solos (decisión del usuario 06/12): rotura, rechazo del cliente, devolución,
--    diferencia de cobro, producto distinto. Más `sin_comprobante` (la salida de la foto obligatoria).
--    `algo_check` acepta una novedad con solo fotos (el cliente la aceptaba y la base la rebotaba a
--    cuarentena). Hasta 3 fotos.
-- 3. `novedad_ajustar_grave`: el encargado (de ese repartidor), el admin o el superadmin corrigen la
--    gravedad; queda quién y cuándo.
-- 4. Storage: UPDATE en `novedades-entrega` (el cliente sube con upsert: un reintento sobre un archivo
--    que ya subió rebotaba). Los comprobantes van al mismo bucket (`<empresa>/<pedido>/comp-…`).
-- 5. `app_config.comprobante_obligatorio`: apaga la obligación sin publicar una OTA si algún teléfono
--    no puede sacar fotos.
-- 6. Bot (solo service_role): `wa_entregas_reparto` y `wa_novedades_reparto`, con el alcance de
--    siempre (db/102): el admin ve la empresa, el encargado a su gente.
-- 7. Las dos tablas con su `<tabla>_no_marketing` RESTRICTIVE (regla de db/82; db/114 no la había puesto).
--
-- Sin begin/commit: probar con `begin; \i …; rollback;`, aplicar con `psql -1 -f`.

-- ── 1 ─────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.entrega_comprobantes (
  id               uuid primary key default gen_random_uuid(),
  id_empresa       uuid not null references public.empresas(id),
  id_pedido        uuid not null references public.pedidos(id) on delete cascade,
  id_repartidor    uuid references public.perfiles(id),
  tipo             text not null default 'pago',
  foto             text,
  sin_foto_motivo  text,
  created_at       timestamptz not null default now(),
  constraint entrega_comprobantes_tipo_check check (tipo in ('pago', 'ticket')),
  constraint entrega_comprobantes_algo_check check (
    coalesce(btrim(foto), '') <> '' or coalesce(btrim(sin_foto_motivo), '') <> ''),
  constraint entrega_comprobantes_motivo_check check (char_length(coalesce(sin_foto_motivo, '')) <= 500)
);

create index if not exists entrega_comprobantes_pedido_idx on public.entrega_comprobantes (id_pedido);
create index if not exists entrega_comprobantes_empresa_ts_idx on public.entrega_comprobantes (id_empresa, created_at desc);

alter table public.entrega_comprobantes enable row level security;

drop policy if exists entrega_comprobantes_sel on public.entrega_comprobantes;
create policy entrega_comprobantes_sel on public.entrega_comprobantes for select to authenticated
using (exists (select 1 from public.pedidos p where p.id = entrega_comprobantes.id_pedido));

drop policy if exists entrega_comprobantes_ins on public.entrega_comprobantes;
create policy entrega_comprobantes_ins on public.entrega_comprobantes for insert to authenticated
with check (
  public.es_superadmin()
  or (
    id_empresa = public.mi_empresa()
    and exists (select 1 from public.pedidos p
                where p.id = entrega_comprobantes.id_pedido
                  and p.id_empresa = public.mi_empresa()
                  and p.id_repartidor in (select public.ids_a_mi_cargo()))
  )
);

drop policy if exists entrega_comprobantes_no_marketing on public.entrega_comprobantes;
create policy entrega_comprobantes_no_marketing on public.entrega_comprobantes as restrictive
  for all to authenticated
  using ((select public.mi_rol()) is distinct from 'marketing')
  with check ((select public.mi_rol()) is distinct from 'marketing');

grant select, insert on public.entrega_comprobantes to authenticated;
revoke all on public.entrega_comprobantes from anon;

comment on table public.entrega_comprobantes is
  'Plan 55: foto del comprobante de pago o del ticket de cada entrega (obligatoria según app_config.comprobante_obligatorio). Sin foto: sin_foto_motivo.';

-- ── 2 ─────────────────────────────────────────────────────────────────────────────────────────────
alter table public.entrega_novedades drop constraint if exists entrega_novedades_tipos_check;
alter table public.entrega_novedades add constraint entrega_novedades_tipos_check check (
  tipos <@ array['pago_mixto','devolucion','rotura','cambio_cliente','otro',
                 'diferencia_cobro','producto_distinto','sin_comprobante',
                 'no_entregado_cerrado','no_entregado_ausente','no_entregado_rechazo','no_entregado_otro']::text[]);

alter table public.entrega_novedades drop constraint if exists entrega_novedades_algo_check;
alter table public.entrega_novedades add constraint entrega_novedades_algo_check check (
  cardinality(tipos) > 0 or coalesce(btrim(detalle), '') <> '' or cardinality(fotos) > 0);

alter table public.entrega_novedades drop constraint if exists entrega_novedades_fotos_check;
alter table public.entrega_novedades add constraint entrega_novedades_fotos_check check (cardinality(fotos) <= 3);

alter table public.entrega_novedades add column if not exists grave_marcado    boolean not null default false;
alter table public.entrega_novedades add column if not exists grave_ajuste     boolean;
alter table public.entrega_novedades add column if not exists grave_ajuste_por uuid references public.perfiles(id);
alter table public.entrega_novedades add column if not exists grave_ajuste_ts  timestamptz;

-- La lista de tipos graves está también en `web/src/features/repartidor/novedades.js` (TIPOS_GRAVES):
-- si cambia una, cambia la otra.
alter table public.entrega_novedades add column if not exists grave boolean generated always as (
  coalesce(grave_ajuste,
           grave_marcado
           or tipos && array['rotura','devolucion','diferencia_cobro','producto_distinto',
                             'no_entregado_rechazo','sin_comprobante']::text[])
) stored;

create index if not exists entrega_novedades_graves_idx
  on public.entrega_novedades (id_empresa, created_at desc) where grave;

-- El repartidor solo completa fotos por UPDATE (db/114); la gravedad ajustada va por la RPC.
revoke update on public.entrega_novedades from authenticated;
grant update (fotos) on public.entrega_novedades to authenticated;

drop policy if exists entrega_novedades_no_marketing on public.entrega_novedades;
create policy entrega_novedades_no_marketing on public.entrega_novedades as restrictive
  for all to authenticated
  using ((select public.mi_rol()) is distinct from 'marketing')
  with check ((select public.mi_rol()) is distinct from 'marketing');

-- ── 3 ─────────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.novedad_ajustar_grave(p_id uuid, p_grave boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nov public.entrega_novedades%rowtype;
  v_rol text := public.mi_rol();
begin
  select * into v_nov from public.entrega_novedades where id = p_id;
  if not found then
    raise exception 'novedad-inexistente';
  end if;
  if not (
    public.es_superadmin()
    or (v_nov.id_empresa = public.mi_empresa() and v_rol = 'admin')
    or (v_nov.id_empresa = public.mi_empresa() and v_rol = 'encargado'
        and v_nov.id_repartidor in (select public.ids_a_mi_cargo()))
  ) then
    raise exception 'sin-permiso';
  end if;
  update public.entrega_novedades
     set grave_ajuste = p_grave, grave_ajuste_por = auth.uid(), grave_ajuste_ts = now()
   where id = p_id;
  return (select grave from public.entrega_novedades where id = p_id);
end
$$;

revoke all on function public.novedad_ajustar_grave(uuid, boolean) from public;
revoke all on function public.novedad_ajustar_grave(uuid, boolean) from anon;
grant execute on function public.novedad_ajustar_grave(uuid, boolean) to authenticated;

-- ── 4 ─────────────────────────────────────────────────────────────────────────────────────────────
drop policy if exists novedades_entrega_upd on storage.objects;
create policy novedades_entrega_upd on storage.objects for update to authenticated
  using (bucket_id = 'novedades-entrega' and public.puede_ver_novedad_objeto(name))
  with check (bucket_id = 'novedades-entrega' and public.puede_ver_novedad_objeto(name));

-- ── 5 ─────────────────────────────────────────────────────────────────────────────────────────────
alter table public.app_config add column if not exists comprobante_obligatorio boolean not null default true;

-- ── 6 ─────────────────────────────────────────────────────────────────────────────────────────────
-- El día de un pedido del reparto: el de la entrega si se entregó, si no la fecha de entrega pedida,
-- si no el día que se tomó (igual que la hoja del repartidor, `useEntregas.js`).
create or replace function public.wa_entregas_reparto(p_empresa uuid, p_desde date, p_hasta date, p_perfil uuid, p_persona uuid)
returns jsonb
language sql
stable
set search_path = public
as $$
  with gente as (
    select pf.id, pf.nombre from public.perfiles pf
     where pf.id_empresa = p_empresa and pf.activo and not coalesce(pf.sistema, false)
       and pf.rol = 'repartidor'
       and (p_persona is null or pf.id = p_persona)
       and ((select public.wa_ve_todo(p_perfil)) or pf.id in (select public.ids_a_cargo_de(p_perfil)))
  ),
  ped as (
    select p.id, p.id_repartidor, p.estado,
           coalesce((p.ts_entregado at time zone 'America/Argentina/Salta')::date, p.fecha_entrega,
                    (p.created_at at time zone 'America/Argentina/Salta')::date) as d,
           exists (select 1 from public.pedido_items i
                    where i.id_pedido = p.id and i.cantidad_entregada is not null
                      and i.cantidad_entregada < i.cantidad) as faltante,
           exists (select 1 from public.entrega_comprobantes c where c.id_pedido = p.id and c.foto is not null) as con_foto,
           exists (select 1 from public.entrega_comprobantes c where c.id_pedido = p.id and c.foto is null) as sin_foto
      from public.pedidos p
     where p.id_empresa = p_empresa and p.estado <> 'Anulado'
       and p.id_repartidor in (select id from gente)
  ),
  por as (
    select g.nombre as repartidor,
           count(p.id) as asignados,
           count(p.id) filter (where p.estado = 'Entregado') as entregados,
           count(p.id) filter (where p.estado = 'No entregado') as no_entregados,
           count(p.id) filter (where p.estado in ('Pendiente', 'En camino')) as pendientes,
           count(p.id) filter (where p.faltante) as con_faltante,
           count(p.id) filter (where p.estado = 'Entregado' and p.con_foto) as con_comprobante,
           count(p.id) filter (where p.estado = 'Entregado' and not p.con_foto) as sin_comprobante
      from gente g
      join ped p on p.id_repartidor = g.id and p.d between p_desde and p_hasta
     group by g.nombre
  )
  select jsonb_build_object(
    'desde', p_desde, 'hasta', p_hasta,
    'repartidores', coalesce((select jsonb_agg(to_jsonb(x) order by x.entregados desc, x.repartidor) from por x), '[]'::jsonb)
  )
$$;

revoke all on function public.wa_entregas_reparto(uuid, date, date, uuid, uuid) from public, anon, authenticated;
grant execute on function public.wa_entregas_reparto(uuid, date, date, uuid, uuid) to service_role;

create or replace function public.wa_novedades_reparto(p_empresa uuid, p_desde date, p_hasta date, p_perfil uuid, p_persona uuid, p_solo_graves boolean)
returns jsonb
language sql
stable
set search_path = public
as $$
  with gente as (
    select pf.id, pf.nombre from public.perfiles pf
     where pf.id_empresa = p_empresa and not coalesce(pf.sistema, false)
       and (p_persona is null or pf.id = p_persona)
       and ((select public.wa_ve_todo(p_perfil)) or pf.id in (select public.ids_a_cargo_de(p_perfil)))
  ),
  nov as (
    select n.created_at, n.grave, n.tipos, left(coalesce(n.detalle, ''), 200) as detalle,
           cardinality(n.fotos) as fotos, n.monto_efectivo, n.monto_transferencia,
           p.numero, c.nombre_comercio as cliente, g.nombre as repartidor
      from public.entrega_novedades n
      join gente g on g.id = n.id_repartidor
      join public.pedidos p on p.id = n.id_pedido
      left join public.clientes c on c.id = p.id_cliente
     where n.id_empresa = p_empresa
       and n.created_at >= p_desde::timestamp at time zone 'America/Argentina/Salta'
       and n.created_at <  (p_hasta + 1)::timestamp at time zone 'America/Argentina/Salta'
       and (not coalesce(p_solo_graves, false) or n.grave)
  )
  select jsonb_build_object(
    'desde', p_desde, 'hasta', p_hasta,
    'total', (select count(*) from nov),
    'graves', (select count(*) from nov where grave),
    'lista', coalesce((select jsonb_agg(jsonb_build_object(
                'fecha', to_char(x.created_at at time zone 'America/Argentina/Salta', 'DD/MM HH24:MI'),
                'grave', x.grave, 'tipos', x.tipos, 'detalle', x.detalle, 'fotos', x.fotos,
                'efectivo', x.monto_efectivo, 'transferencia', x.monto_transferencia,
                'pedido', x.numero, 'cliente', x.cliente, 'repartidor', x.repartidor)
              order by x.grave desc, x.created_at desc)
              from (select * from nov order by grave desc, created_at desc limit 15) x), '[]'::jsonb)
  )
$$;

revoke all on function public.wa_novedades_reparto(uuid, date, date, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.wa_novedades_reparto(uuid, date, date, uuid, uuid, boolean) to service_role;

notify pgrst, 'reload schema';
