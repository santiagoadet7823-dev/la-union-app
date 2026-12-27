-- 131_asistente_reparto.sql: plan 59, etapa 1 (27/12/2026).
--
-- La base del asistente de Reparto del día:
-- 1. `empresas.asistente`: lo abre a admin y encargados de esa empresa, sin publicar. Nace cerrado: solo superadmin.
-- 2. `asistente_pueblos(p_empresa)`: los pueblos que salen del nombre de las zonas, con su centro.
-- 3. `reparto_quitados`: un pedido que se sacó del reparto de un día, con el motivo.
-- 4. `asistente_registro`: una fila por cada pedido hecho al asistente. Solo se agrega.
-- 5. La frase escrita o hablada se borra a los 30 días (pg_cron).
--
-- En las dos tablas escriben admin, encargado y superadmin. Los demás roles no ven ni escriben nada.
--
-- Sin begin/commit: probar en una copia descartable (nunca en `supabase-db`) con
-- `docs/seguridad/pruebas/131-asistente.sql`; aplicar con `psql -1 -v ON_ERROR_STOP=1 -f`. Se puede correr dos veces.
-- Orden de publicación: primero esta migración; después la web.
-- Volver atrás: el bloque comentado al pie.

set local lock_timeout = '3s';

-- ── 1. El interruptor ────────────────────────────────────────────────────────────────────────────

alter table public.empresas add column if not exists asistente boolean not null default false;
comment on column public.empresas.asistente is
  'Abre el asistente de Reparto del día a los admin y encargados de la empresa (plan 59). Con false lo usa solo el superadmin y los demás ven la demostración. Lo escribe solo el superadmin (política empresas_all).';

-- ── 2. Los pueblos ───────────────────────────────────────────────────────────────────────────────
-- SECURITY INVOKER: qué zonas y clientes entran lo decide la RLS de quien llama.

create or replace function public.asistente_pueblos(p_empresa uuid) returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with zona as (
    -- El pueblo es el nombre de la zona sin el número final ("X 1" y "X 2" son X). Si la zona es solo un número,
    -- se queda con él.
    select z.id, t.entero,
           coalesce(nullif(btrim(regexp_replace(t.entero, '[0-9]+$', '')), ''), t.entero) as nombre
      from public.zonas z
     cross join lateral (select btrim(regexp_replace(z.nombre, '\s+', ' ', 'g')) as entero) t
     where z.id_empresa = p_empresa
  ),
  pueblo as (
    select lower(nombre) as clave, min(nombre) as nombre, jsonb_agg(id order by entero, id) as zonas
      from zona
     group by lower(nombre)
  ),
  ubicado as (
    select lower(zona.nombre) as clave, c.lat, c.lng
      from zona
      join public.clientes c on c.id_zona = zona.id
     where c.id_empresa = p_empresa and c.archivado_ts is null and c.lat is not null and c.lng is not null
  ),
  centro as (
    select clave,
           percentile_cont(0.5) within group (order by lat) as lat,
           percentile_cont(0.5) within group (order by lng) as lng
      from ubicado
     group by clave
  ),
  medida as (
    -- Cuántos hay y qué parte está a 5 km o menos del centro (haversine). `least` ignora los null y daría 1: acá no
    -- hay, porque `ubicado` ya filtró lat y lng; solo recorta el redondeo.
    select c.clave, c.lat, c.lng, count(*) as n,
           avg((2 * 6371 * asin(least(1, sqrt(
                  power(sin(radians(u.lat - c.lat) / 2), 2)
                  + cos(radians(c.lat)) * cos(radians(u.lat)) * power(sin(radians(u.lng - c.lng) / 2), 2)
                ))) <= 5)::int) as cerca
      from centro c
      join ubicado u using (clave)
     group by c.clave, c.lat, c.lng
  )
  -- Con menos de 3 ubicados, o menos del 60 % cerca, el pueblo no tiene un centro que sirva.
  select coalesce(jsonb_agg(jsonb_build_object(
           'nombre', p.nombre,
           'zonas', p.zonas,
           'lat', case when m.n >= 3 and m.cerca >= 0.6 then round(m.lat::numeric, 6) end,
           'lng', case when m.n >= 3 and m.cerca >= 0.6 then round(m.lng::numeric, 6) end
         ) order by p.clave), '[]'::jsonb)
    from pueblo p
    left join medida m using (clave)
$$;

comment on function public.asistente_pueblos(uuid) is
  'Plan 59: pueblos de la empresa (zonas agrupadas por nombre sin el número final) y su centro, o null si no sirve. SECURITY INVOKER.';

revoke all on function public.asistente_pueblos(uuid) from public, anon, authenticated, service_role;
grant execute on function public.asistente_pueblos(uuid) to authenticated;

-- ── 3. Pedidos sacados del reparto ───────────────────────────────────────────────────────────────

create table if not exists public.reparto_quitados (
  id            uuid primary key default gen_random_uuid(),
  id_empresa    uuid not null references public.empresas(id),
  id_pedido     uuid not null references public.pedidos(id) on delete cascade,
  dia           date not null,
  motivo        text not null,
  detalle       text,
  id_repartidor uuid references public.perfiles(id) on delete set null,
  quitado_por   uuid default auth.uid() references public.perfiles(id) on delete set null,
  quitado_ts    timestamptz not null default now(),
  deshecho_ts   timestamptz,
  constraint reparto_quitados_motivo_check check (motivo in ('no_entro', 'falta_mercaderia', 'pidio_cliente', 'otro')),
  constraint reparto_quitados_detalle_check check (char_length(detalle) <= 200)
);

create index if not exists reparto_quitados_empresa_dia_idx on public.reparto_quitados (id_empresa, dia);
create index if not exists reparto_quitados_pedido_idx on public.reparto_quitados (id_pedido);

comment on table public.reparto_quitados is
  'Plan 59: pedidos sacados del reparto de un día (`dia`), con el motivo y a quién se le sacó. `deshecho_ts` si se volvió atrás.';

alter table public.reparto_quitados enable row level security;

-- La app inserta con `on conflict (id) do nothing` (cola sin señal): la fila nueva tiene que pasar también la de leer.
drop policy if exists reparto_quitados_sel on public.reparto_quitados;
create policy reparto_quitados_sel on public.reparto_quitados for select to authenticated
using (
  (select public.es_superadmin())
  or (id_empresa = (select public.mi_empresa())
      and (select public.mi_rol()) in ('admin', 'encargado')
      and exists (select 1 from public.pedidos p where p.id = reparto_quitados.id_pedido))
);

-- El pedido tiene que verse (RLS de pedidos) y ser de la empresa de la fila, también para el superadmin.
drop policy if exists reparto_quitados_ins on public.reparto_quitados;
create policy reparto_quitados_ins on public.reparto_quitados for insert to authenticated
with check (
  quitado_por = (select auth.uid())
  and ((select public.es_superadmin())
       or (id_empresa = (select public.mi_empresa()) and (select public.mi_rol()) in ('admin', 'encargado')))
  and exists (select 1 from public.pedidos p
               where p.id = reparto_quitados.id_pedido and p.id_empresa = reparto_quitados.id_empresa)
);

-- Solo para deshacer: el permiso de columna deja cambiar `deshecho_ts` y nada más.
drop policy if exists reparto_quitados_upd on public.reparto_quitados;
create policy reparto_quitados_upd on public.reparto_quitados for update to authenticated
using (
  (select public.es_superadmin())
  or (id_empresa = (select public.mi_empresa())
      and (select public.mi_rol()) in ('admin', 'encargado')
      and exists (select 1 from public.pedidos p where p.id = reparto_quitados.id_pedido))
)
with check (
  (select public.es_superadmin())
  or (id_empresa = (select public.mi_empresa())
      and (select public.mi_rol()) in ('admin', 'encargado')
      and exists (select 1 from public.pedidos p where p.id = reparto_quitados.id_pedido))
);

-- Como las demás tablas (db/125): a quién se le sacó tiene que ser de la misma empresa.
drop trigger if exists reparto_quitados_misma_empresa on public.reparto_quitados;
create trigger reparto_quitados_misma_empresa before insert or update on public.reparto_quitados
  for each row execute function public.exigir_misma_empresa('id_repartidor', 'perfiles');

-- ── 4. Registro de lo pedido al asistente ────────────────────────────────────────────────────────

create table if not exists public.asistente_registro (
  id         uuid primary key default gen_random_uuid(),
  id_empresa uuid not null references public.empresas(id),
  id_usuario uuid not null default auth.uid() references public.perfiles(id) on delete cascade,
  creado_ts  timestamptz not null default now(),
  origen     text,
  frase      text,
  entendio   jsonb not null default '{}'::jsonb,
  resultado  text,
  eligio     text,
  id_pedidos uuid[] not null default '{}',
  constraint asistente_registro_origen_check check (origen in ('texto', 'boton', 'voz')),
  constraint asistente_registro_frase_check check (char_length(frase) <= 300),
  constraint asistente_registro_entendio_check check (char_length(entendio::text) <= 4000),
  constraint asistente_registro_resultado_check check (
    resultado in ('ok', 'pregunto', 'no_entendio', 'confirmado', 'cancelado', 'deshecho', 'rechazado')),
  constraint asistente_registro_eligio_check check (char_length(eligio) <= 80),
  constraint asistente_registro_pedidos_check check (cardinality(id_pedidos) <= 1000)
);

create index if not exists asistente_registro_empresa_ts_idx on public.asistente_registro (id_empresa, creado_ts desc);

comment on table public.asistente_registro is
  'Plan 59: una fila por pedido hecho al asistente (qué entendió, qué eligió la persona, si confirmó). Solo se agrega; `frase` se borra a los 30 días.';

alter table public.asistente_registro enable row level security;

-- El admin lee lo de su empresa; el encargado, lo propio (lo necesita el `on conflict (id) do nothing`).
drop policy if exists asistente_registro_sel on public.asistente_registro;
create policy asistente_registro_sel on public.asistente_registro for select to authenticated
using (
  (select public.es_superadmin())
  or (id_empresa = (select public.mi_empresa())
      and ((select public.mi_rol()) = 'admin'
           or ((select public.mi_rol()) = 'encargado' and id_usuario = (select auth.uid()))))
);

drop policy if exists asistente_registro_ins on public.asistente_registro;
create policy asistente_registro_ins on public.asistente_registro for insert to authenticated
with check (
  id_usuario = (select auth.uid())
  and ((select public.es_superadmin())
       or (id_empresa = (select public.mi_empresa()) and (select public.mi_rol()) in ('admin', 'encargado')))
);

-- db/128: toda tabla nueva de `public` con RLS lleva su política contra el rol `deposito`.
drop policy if exists reparto_quitados_no_deposito on public.reparto_quitados;
create policy reparto_quitados_no_deposito on public.reparto_quitados as restrictive for all to authenticated
  using ((select public.mi_rol()) is distinct from 'deposito')
  with check ((select public.mi_rol()) is distinct from 'deposito');
drop policy if exists asistente_registro_no_deposito on public.asistente_registro;
create policy asistente_registro_no_deposito on public.asistente_registro as restrictive for all to authenticated
  using ((select public.mi_rol()) is distinct from 'deposito')
  with check ((select public.mi_rol()) is distinct from 'deposito');

-- Supabase les da todo por defecto a anon y authenticated, incluido truncate (que no mira la RLS).
revoke all on public.reparto_quitados, public.asistente_registro from public, anon, authenticated;
grant select, insert on public.reparto_quitados, public.asistente_registro to authenticated;
grant update (deshecho_ts) on public.reparto_quitados to authenticated;

-- ── 5. La frase se borra a los 30 días ───────────────────────────────────────────────────────────
-- 03:45 UTC = 00:45 en Salta. pg_cron agenda por nombre: volver a correrlo reemplaza el trabajo, no suma otro.

select cron.schedule('asistente-frases-30d', '45 3 * * *',
  $$ update public.asistente_registro set frase = null where frase is not null and creado_ts < now() - interval '30 days'; $$);

notify pgrst, 'reload schema';

-- Vuelta atrás. Primero la web y después la base: descomentar lo que sigue y correrlo con
-- `psql -1 -v ON_ERROR_STOP=1`. Borrar las tablas pierde lo registrado y la columna, en qué empresas estaba prendido.
--
-- set local lock_timeout = '3s';
-- select cron.unschedule(jobid) from cron.job where jobname = 'asistente-frases-30d';
-- drop table if exists public.asistente_registro;
-- drop table if exists public.reparto_quitados;
-- drop function if exists public.asistente_pueblos(uuid);
-- alter table public.empresas drop column if exists asistente;
-- notify pgrst, 'reload schema';
