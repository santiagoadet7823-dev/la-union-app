-- 130_dia_de_reparto.sql: plan 58 §6 (27/12/2026).
--
-- Un pedido sin fecha de entrega pasa a ser del día siguiente al que se tomó, en hora de Salta; antes se suponía el
-- mismo día. Agrega `dia_de_reparto`, la usa en `wa_entregas_reparto` (único cambio respecto de db/117) y suma
-- `empresas.reparto_desde`, que nace vacía.
--
-- Sin begin/commit: probar en una copia descartable (nunca en `supabase-db`) con
-- `docs/seguridad/pruebas/130-dia-de-reparto.sql`; aplicar con `psql -1 -v ON_ERROR_STOP=1 -f`. Se puede correr dos veces.
-- Orden de publicación: primero esta migración; después la web.
-- Volver atrás: el bloque comentado al pie.

set local lock_timeout = '3s';

-- Sin `set search_path` a propósito: con él no se expande en línea, y el cuerpo con `return` ya deja fijados los
-- operadores de `pg_catalog` al crearla, así que el search_path de quien la llama no los cambia.
create or replace function public.dia_de_reparto(p_fecha_entrega date, p_created_at timestamptz) returns date
language sql immutable
return coalesce(p_fecha_entrega, (p_created_at at time zone 'America/Argentina/Salta')::date + 1);

comment on function public.dia_de_reparto(date, timestamptz) is
  'Día de reparto de un pedido (plan 58): la fecha de entrega o, sin fecha, el día siguiente al de toma en Salta. Otras copias de la regla: web/src/features/reparto/etapas.js (mismos casos de prueba) e informe-mensual/consultas.sql (sigue con la regla vieja hasta después del 01/01/2027).';

revoke all on function public.dia_de_reparto(date, timestamptz) from public, anon, authenticated;
grant execute on function public.dia_de_reparto(date, timestamptz) to service_role;

-- El día de un pedido del reparto: el de la entrega si se entregó; si no, `dia_de_reparto`.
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
           coalesce((p.ts_entregado at time zone 'America/Argentina/Salta')::date,
                    public.dia_de_reparto(p.fecha_entrega, p.created_at)) as d,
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

-- La escribe solo el superadmin (`empresas_all`) y la lee cualquiera de la empresa (`empresas_sel`).
alter table public.empresas add column if not exists reparto_desde date;
comment on column public.empresas.reparto_desde is
  'Desde qué día se reparte con la app (plan 58). Vacío: todavía no arrancó.';

notify pgrst, 'reload schema';

-- Vuelta atrás. Primero la web y después la base: descomentar lo que sigue y correrlo con
-- `psql -1 -v ON_ERROR_STOP=1`. Deja `wa_entregas_reparto` como en db/117. Borrar la columna pierde la fecha de
-- arranque que se haya cargado.
--
-- set local lock_timeout = '3s';
-- create or replace function public.wa_entregas_reparto(p_empresa uuid, p_desde date, p_hasta date, p_perfil uuid, p_persona uuid)
-- returns jsonb
-- language sql
-- stable
-- set search_path = public
-- as $$
--   with gente as (
--     select pf.id, pf.nombre from public.perfiles pf
--      where pf.id_empresa = p_empresa and pf.activo and not coalesce(pf.sistema, false)
--        and pf.rol = 'repartidor'
--        and (p_persona is null or pf.id = p_persona)
--        and ((select public.wa_ve_todo(p_perfil)) or pf.id in (select public.ids_a_cargo_de(p_perfil)))
--   ),
--   ped as (
--     select p.id, p.id_repartidor, p.estado,
--            coalesce((p.ts_entregado at time zone 'America/Argentina/Salta')::date, p.fecha_entrega,
--                     (p.created_at at time zone 'America/Argentina/Salta')::date) as d,
--            exists (select 1 from public.pedido_items i
--                     where i.id_pedido = p.id and i.cantidad_entregada is not null
--                       and i.cantidad_entregada < i.cantidad) as faltante,
--            exists (select 1 from public.entrega_comprobantes c where c.id_pedido = p.id and c.foto is not null) as con_foto,
--            exists (select 1 from public.entrega_comprobantes c where c.id_pedido = p.id and c.foto is null) as sin_foto
--       from public.pedidos p
--      where p.id_empresa = p_empresa and p.estado <> 'Anulado'
--        and p.id_repartidor in (select id from gente)
--   ),
--   por as (
--     select g.nombre as repartidor,
--            count(p.id) as asignados,
--            count(p.id) filter (where p.estado = 'Entregado') as entregados,
--            count(p.id) filter (where p.estado = 'No entregado') as no_entregados,
--            count(p.id) filter (where p.estado in ('Pendiente', 'En camino')) as pendientes,
--            count(p.id) filter (where p.faltante) as con_faltante,
--            count(p.id) filter (where p.estado = 'Entregado' and p.con_foto) as con_comprobante,
--            count(p.id) filter (where p.estado = 'Entregado' and not p.con_foto) as sin_comprobante
--       from gente g
--       join ped p on p.id_repartidor = g.id and p.d between p_desde and p_hasta
--      group by g.nombre
--   )
--   select jsonb_build_object(
--     'desde', p_desde, 'hasta', p_hasta,
--     'repartidores', coalesce((select jsonb_agg(to_jsonb(x) order by x.entregados desc, x.repartidor) from por x), '[]'::jsonb)
--   )
-- $$;
-- revoke all on function public.wa_entregas_reparto(uuid, date, date, uuid, uuid) from public, anon, authenticated;
-- grant execute on function public.wa_entregas_reparto(uuid, date, date, uuid, uuid) to service_role;
-- drop function if exists public.dia_de_reparto(date, timestamptz);
-- alter table public.empresas drop column if exists reparto_desde;
-- notify pgrst, 'reload schema';
