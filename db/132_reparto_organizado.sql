-- 132_reparto_organizado.sql: plan 63, etapa 2 (27/12/2026).
--
-- La base del reparto organizado. Cada mañana el servidor arma una propuesta de recorridos por empresa y la app la
-- muestra: nítida con el módulo pago `reparto`, y sin él solo una silueta.
-- 1. `empresas.reparto_recorridos`: cuántos recorridos (camiones) se arman, de 1 a 12. Nace en 3.
-- 2. Módulo `reparto` en `suscripciones`, y su clave en `mis_modulos`.
-- 3. `reparto_propuestas`: una propuesta por empresa y día. Nadie la lee ni la escribe directo desde la app.
-- 4. `propuesta_de_reparto`: la única puerta de lectura, para el superadmin, o un admin o encargado con el
--    permiso `reparto_organizado`. El candado del módulo va acá y no en la pantalla, y vale también para el superadmin.
-- 5. `reparto_para_organizar`: los datos del día que necesita el programa. Solo para el servidor.
-- 6. Dos trabajos de pg_cron: armar la propuesta (06:50 de Salta) y borrar las de más de 30 días.
--
-- No carga datos de ninguna empresa: el punto de salida (`base_lat` y `base_lng`), la cantidad de recorridos, el permiso
-- y la suscripción se cargan a mano.
--
-- Sin begin/commit: probar en una copia descartable (nunca en `supabase-db`) con
-- `docs/seguridad/pruebas/132-reparto-organizado.sql`; aplicar con `psql -v ON_ERROR_STOP=1 -1 -f`. Se puede correr
-- dos veces.
-- Orden de publicación: primero esta migración, después la función `reparto-organizar` y después la web. Mientras la
-- función no exista, el pedido de las 6:50 recibe un 404 y no pasa nada más.
-- Volver atrás: el bloque comentado al pie.

set local lock_timeout = '3s';

-- ── 1. Cuántos recorridos usa cada empresa ───────────────────────────────────────────────────────

alter table public.empresas add column if not exists reparto_recorridos smallint not null default 3;
alter table public.empresas drop constraint if exists empresas_reparto_recorridos_check;
alter table public.empresas add constraint empresas_reparto_recorridos_check check (reparto_recorridos between 1 and 12);
comment on column public.empresas.reparto_recorridos is
  'En cuántos recorridos (camiones) se organiza el reparto de cada día (plan 63). Lo escribe solo el superadmin (política empresas_all).';

-- ── 2. El módulo pago ────────────────────────────────────────────────────────────────────────────
-- `suscripciones_perfil_check` (db/118) no cambia: `reparto` va por empresa, sin `id_perfil`.

alter table public.suscripciones drop constraint if exists suscripciones_modulo_check;
alter table public.suscripciones add constraint suscripciones_modulo_check
  check (modulo in ('informes', 'analisis_vendedor', 'reparto'));

comment on table public.suscripciones is
  'Plan 56: módulos pagos por empresa (informes, reparto) y por vendedor (analisis_vendedor, USD 10). Vigente = activa|prueba con hasta nulo o >= hoy (Salta). Escribe solo el superadmin.';

-- Cuerpo de db/118 más la clave `reparto`. Sin empresa a la vista no hay módulo que valga, tampoco para el superadmin:
-- es el mismo candado que pone `propuesta_de_reparto`.
create or replace function public.mis_modulos(p_empresa uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_emp uuid := case when public.es_superadmin() then coalesce(p_empresa, public.mi_empresa()) else public.mi_empresa() end;
begin
  if v_emp is null then
    return jsonb_build_object('informes', coalesce(public.es_superadmin(), false), 'analisis_vendedor', '[]'::jsonb,
                              'reparto', false);
  end if;
  return jsonb_build_object(
    'informes', public.empresa_tiene_modulo(v_emp, 'informes'),
    'reparto', public.empresa_tiene_modulo(v_emp, 'reparto'),
    'analisis_vendedor', coalesce((
      select jsonb_agg(distinct s.id_perfil)
        from public.suscripciones s
       where s.id_empresa = v_emp and s.modulo = 'analisis_vendedor'
         and public.empresa_tiene_modulo(v_emp, 'analisis_vendedor', s.id_perfil)
         -- el vendedor solo se ve a sí mismo; admin/encargado/superadmin, a todos
         and (public.mi_rol() in ('admin', 'encargado') or public.es_superadmin() or s.id_perfil = auth.uid())
    ), '[]'::jsonb)
  );
end
$$;

revoke all on function public.mis_modulos(uuid) from public, anon;
grant execute on function public.mis_modulos(uuid) to authenticated;

-- ── 3. Las propuestas ────────────────────────────────────────────────────────────────────────────

create table if not exists public.reparto_propuestas (
  id_empresa uuid        not null references public.empresas(id) on delete cascade,
  dia        date        not null,
  armado_ts  timestamptz not null default now(),
  silueta    jsonb       not null,
  detalle    jsonb       not null,
  constraint reparto_propuestas_pkey primary key (id_empresa, dia)
);

comment on table public.reparto_propuestas is
  'Plan 63: la propuesta de recorridos de cada empresa y día. La escribe la función reparto-organizar (service_role) y la app la lee solo por propuesta_de_reparto. `silueta` se entrega sin el módulo pago: no lleva coordenadas reales, zonas, nombres, importes, tiempos ni números de pedido. Se borra a los 30 días.';

-- RLS prendida y sin ninguna política que abra: aunque alguien devuelva el permiso de tabla, no se ve nada.
alter table public.reparto_propuestas enable row level security;

-- db/128: toda tabla nueva de `public` con RLS lleva su política contra el rol `deposito`.
drop policy if exists reparto_propuestas_no_deposito on public.reparto_propuestas;
create policy reparto_propuestas_no_deposito on public.reparto_propuestas as restrictive for all to authenticated
  using ((select public.mi_rol()) is distinct from 'deposito')
  with check ((select public.mi_rol()) is distinct from 'deposito');

-- Supabase les da todo por defecto a anon y authenticated, incluido truncate (que no mira la RLS).
revoke all on public.reparto_propuestas from public, anon, authenticated;
grant select, insert, update, delete on public.reparto_propuestas to service_role;

-- ── 4. La lectura desde la app ───────────────────────────────────────────────────────────────────
-- Devuelve null si no hay propuesta para ese día. Sin el módulo, la respuesta no trae la clave `detalle`; `modulo`
-- le dice a la app cuál de las dos cosas dibujar.

create or replace function public.propuesta_de_reparto(p_dia date, p_empresa uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_super boolean := coalesce(public.es_superadmin(), false);
  v_emp uuid := public.mi_empresa();
  v_fila public.reparto_propuestas%rowtype;
  v_modulo boolean;
begin
  if v_super then
    v_emp := coalesce(p_empresa, v_emp);   -- `p_empresa` solo lo usa el superadmin
    if v_emp is null then
      raise exception 'sin-empresa';
    end if;
  -- Los ayudantes de la sesión no le dan empresa, rol ni permisos a una cuenta de baja o de una empresa apagada.
  -- El detalle es de toda la empresa: el permiso vale solo en un admin o un encargado, aunque lo tenga cargado otro.
  elsif v_emp is null
     or coalesce(p_empresa, v_emp) <> v_emp
     or coalesce(public.mi_rol(), '') not in ('admin', 'encargado')
     or not ('reparto_organizado' = any (public.mis_permisos())) then
    raise exception 'sin-permiso';
  end if;

  select * into v_fila from public.reparto_propuestas r where r.id_empresa = v_emp and r.dia = p_dia;
  if not found then
    return null;
  end if;

  v_modulo := public.empresa_tiene_modulo(v_emp, 'reparto');   -- también para el superadmin: ve lo que ve el cliente
  return jsonb_build_object('dia', v_fila.dia, 'armado_ts', v_fila.armado_ts, 'modulo', v_modulo, 'silueta', v_fila.silueta)
         || case when v_modulo then jsonb_build_object('detalle', v_fila.detalle) else '{}'::jsonb end;
end
$$;

comment on function public.propuesta_de_reparto(date, uuid) is
  'Plan 63: la propuesta de reparto de un día. Superadmin, o admin o encargado con el permiso reparto_organizado (en su empresa); el resto, sin-permiso. `detalle` solo con el módulo reparto vigente.';

revoke all on function public.propuesta_de_reparto(date, uuid) from public, anon;
grant execute on function public.propuesta_de_reparto(date, uuid) to authenticated;

-- ── 5. Los datos para armarla ────────────────────────────────────────────────────────────────────
-- Devuelve jsonb y no una tabla porque PostgREST corta en 1.000 filas. Es la misma consulta, y con la misma forma, que
-- usa el reparto diario del repo de operación (`reparto-diario/consulta.sql`): si cambia una, cambia la otra.
-- El huso va fijo para que "los 30 días anteriores" se corten a la medianoche de Salta y no a la de quien llama.

create or replace function public.reparto_para_organizar(p_empresa uuid, p_dia date)
returns jsonb
language sql
stable
security definer
set search_path = public
set timezone = 'America/Argentina/Salta'
as $$
  with emp as (
    select id, nombre from public.empresas where id = p_empresa
  ),
  del_dia as (
    select p.id, p.numero, p.estado, p.monto_total, p.id_cliente, p.id_repartidor, p.exportado_ts
      from public.pedidos p
      join emp on emp.id = p.id_empresa
     where p.created_at >= (p_dia - 30)::timestamptz
       and p.created_at < (p_dia + 1)::timestamptz
       and public.dia_de_reparto(p.fecha_entrega, p.created_at) = p_dia
       and p.anulado_ts is null
       and p.estado in ('Pendiente', 'No entregado')
  )
  select jsonb_build_object(
    'empresa', (select nombre from emp),
    'pedidos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', d.id, 'numero', d.numero, 'estado', d.estado, 'monto_total', d.monto_total,
               'id_cliente', d.id_cliente, 'id_repartidor', d.id_repartidor, 'repartidor', r.nombre,
               'exportado_ts', d.exportado_ts) order by d.numero, d.id)
        from del_dia d
        left join public.perfiles r on r.id = d.id_repartidor), '[]'::jsonb),
    'clientes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', c.id, 'codigo', c.codigo, 'nombre_comercio', c.nombre_comercio, 'localidad', c.localidad,
               'direccion', c.direccion, 'lat', c.lat, 'lng', c.lng, 'id_zona', c.id_zona,
               'archivado_ts', c.archivado_ts, 'activo', c.activo) order by c.id)
        from public.clientes c
       where c.id_empresa = p_empresa and c.id in (select id_cliente from del_dia)), '[]'::jsonb),
    -- De cada zona van los puntos de todos sus comercios no archivados (no solo los del día): con eso se calcula el
    -- centro.
    'zonas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', z.id, 'numero', z.numero, 'abrev', z.abrev, 'nombre', z.nombre,
               'puntos', coalesce((
                 select jsonb_agg(jsonb_build_object('id', c.id, 'lat', c.lat, 'lng', c.lng) order by c.id)
                   from public.clientes c
                  where c.id_zona = z.id and c.id_empresa = z.id_empresa and c.archivado_ts is null
                    and c.lat is not null and c.lng is not null), '[]'::jsonb)) order by z.numero, z.id)
        from public.zonas z
        join emp on emp.id = z.id_empresa), '[]'::jsonb)
  )
$$;

comment on function public.reparto_para_organizar(uuid, date) is
  'Plan 63: pedidos sin entregar de un día de reparto, sus clientes y las zonas, para armar la propuesta. Solo service_role.';

revoke all on function public.reparto_para_organizar(uuid, date) from public, anon, authenticated;
grant execute on function public.reparto_para_organizar(uuid, date) to service_role;

-- ── 6. Los trabajos programados ──────────────────────────────────────────────────────────────────
-- pg_cron corre en UTC y agenda por nombre: volver a correrlo reemplaza el trabajo, no suma otro.

-- 09:50 UTC = 06:50 en Salta. `_cron_llamar_funcion` (db/119) manda la clave pública y `x-cron-token`: la función tiene
-- que validar ese token con `cron_token_valido`.
select cron.schedule('reparto-organizar', '50 9 * * *',
  $$ select public._cron_llamar_funcion('reparto-organizar'); $$);

-- 03:55 UTC = 00:55 en Salta.
select cron.schedule('reparto-propuestas-30d', '55 3 * * *',
  $$ delete from public.reparto_propuestas where dia < (now() at time zone 'America/Argentina/Salta')::date - 30; $$);

notify pgrst, 'reload schema';

-- Vuelta atrás. Primero la web y la función, y después la base: descomentar lo que sigue y correrlo con
-- `psql -1 -v ON_ERROR_STOP=1`. Para frenar solo el armado alcanza con las dos líneas del `cron.unschedule`.
-- Borra las propuestas, la cantidad de recorridos de cada empresa y las suscripciones al módulo `reparto` (la
-- restricción anterior no las admite). El permiso `reparto_organizado` que haya quedado en las cuentas no abre nada.
-- Deja `mis_modulos` como en db/118.
--
-- set local lock_timeout = '3s';
-- select cron.unschedule(jobid) from cron.job
--  where jobname in ('reparto-organizar', 'reparto-propuestas-30d');
-- drop function if exists public.reparto_para_organizar(uuid, date);
-- drop function if exists public.propuesta_de_reparto(date, uuid);
-- drop table if exists public.reparto_propuestas;
-- create or replace function public.mis_modulos(p_empresa uuid default null)
-- returns jsonb
-- language plpgsql
-- stable
-- security definer
-- set search_path = public
-- as $$
-- declare
--   v_emp uuid := case when public.es_superadmin() then coalesce(p_empresa, public.mi_empresa()) else public.mi_empresa() end;
-- begin
--   if v_emp is null then
--     return jsonb_build_object('informes', coalesce(public.es_superadmin(), false), 'analisis_vendedor', '[]'::jsonb);
--   end if;
--   return jsonb_build_object(
--     'informes', public.empresa_tiene_modulo(v_emp, 'informes'),
--     'analisis_vendedor', coalesce((
--       select jsonb_agg(distinct s.id_perfil)
--         from public.suscripciones s
--        where s.id_empresa = v_emp and s.modulo = 'analisis_vendedor'
--          and public.empresa_tiene_modulo(v_emp, 'analisis_vendedor', s.id_perfil)
--          -- el vendedor solo se ve a sí mismo; admin/encargado/superadmin, a todos
--          and (public.mi_rol() in ('admin', 'encargado') or public.es_superadmin() or s.id_perfil = auth.uid())
--     ), '[]'::jsonb)
--   );
-- end
-- $$;
-- delete from public.suscripciones where modulo = 'reparto';
-- alter table public.suscripciones drop constraint if exists suscripciones_modulo_check;
-- alter table public.suscripciones add constraint suscripciones_modulo_check
--   check (modulo in ('informes', 'analisis_vendedor'));
-- comment on table public.suscripciones is
--   'Plan 56: módulos pagos por empresa (informes) y por vendedor (analisis_vendedor, USD 10). Vigente = activa|prueba con hasta nulo o >= hoy (Salta). Escribe solo el superadmin.';
-- alter table public.empresas drop column if exists reparto_recorridos;
-- notify pgrst, 'reload schema';
