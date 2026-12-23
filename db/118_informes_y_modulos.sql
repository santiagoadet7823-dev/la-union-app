-- 118_informes_y_modulos.sql — plan 56 (22/12/2026).
--
-- Módulo "Informes" pago por empresa: el informe quincenal/mensual deja de pasarse por fuera de la app.
-- Se genera solo en el servidor (cola + worker, sin LLM) y el admin/encargado lo baja desde la app.
--
-- 1. `suscripciones` (entitlements por empresa, y por vendedor para el add-on futuro de USD 10).
--    Escribe solo el superadmin (cobro manual en el MVP).
-- 2. `empresa_tiene_modulo` (interna), `tiene_modulo` (para RLS y la app) y `mis_modulos` (para el front).
-- 3. `informes`: cola + historial (pendiente → generando → listo | error). Los clientes solo leen;
--    piden por `solicitar_informe` y el worker escribe con service_role.
-- 4. RPC: `solicitar_informe` (app), `encolar_informe_servicio` / `tomar_informe_pendiente` /
--    `cerrar_informe` (solo service_role: CLI, tarea programada y worker).
-- 5. Bucket privado `informes`, ruta `{id_empresa}/{periodo}/…`; lee admin/encargado de la empresa con el
--    módulo, o el superadmin. Sube solo service_role (sin policy de insert/update).
-- 6. `app_config.whatsapp_ventas`: número de ventas de DisT-At para el cartel "Pedir el servicio".
-- 7. Alta inicial: `informes` activa para LA UNIÓN desde el 01/12/2026, sin vencimiento.
--
-- Sin begin/commit: probar con `begin; \i …; rollback;`, aplicar con `psql -1 -f`.

-- ── 1 ─────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.suscripciones (
  id          uuid primary key default gen_random_uuid(),
  id_empresa  uuid not null references public.empresas(id) on delete cascade,
  modulo      text not null,
  id_perfil   uuid references public.perfiles(id) on delete cascade,
  estado      text not null default 'activa',
  desde       date not null default current_date,
  hasta       date,
  precio_usd  numeric(10, 2),
  notas       text,
  creado_por  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint suscripciones_modulo_check check (modulo in ('informes', 'analisis_vendedor')),
  constraint suscripciones_estado_check check (estado in ('activa', 'prueba', 'vencida', 'cancelada')),
  constraint suscripciones_fechas_check check (hasta is null or hasta >= desde),
  -- El add-on va por vendedor; el módulo de informes, por empresa.
  constraint suscripciones_perfil_check check ((modulo = 'analisis_vendedor') = (id_perfil is not null))
);

-- Una sola vigente (activa o prueba) por empresa + módulo (+ vendedor).
create unique index if not exists suscripciones_vigente_uk on public.suscripciones
  (id_empresa, modulo, coalesce(id_perfil, '00000000-0000-0000-0000-000000000000'::uuid))
  where estado in ('activa', 'prueba');

alter table public.suscripciones enable row level security;

drop policy if exists suscripciones_sel on public.suscripciones;
create policy suscripciones_sel on public.suscripciones for select to authenticated
using (
  public.es_superadmin()
  or (id_empresa = public.mi_empresa() and public.mi_rol() in ('admin', 'encargado'))
);

drop policy if exists suscripciones_wr on public.suscripciones;
create policy suscripciones_wr on public.suscripciones for all to authenticated
using (public.es_superadmin()) with check (public.es_superadmin());

drop policy if exists suscripciones_no_marketing on public.suscripciones;
create policy suscripciones_no_marketing on public.suscripciones as restrictive
  for all to authenticated
  using ((select public.mi_rol()) is distinct from 'marketing')
  with check ((select public.mi_rol()) is distinct from 'marketing');

grant select, insert, update, delete on public.suscripciones to authenticated;
revoke all on public.suscripciones from anon;

comment on table public.suscripciones is
  'Plan 56: módulos pagos por empresa (informes) y por vendedor (analisis_vendedor, USD 10). Vigente = activa|prueba con hasta nulo o >= hoy (Salta). Escribe solo el superadmin.';

-- ── 2 ─────────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.empresa_tiene_modulo(p_empresa uuid, p_modulo text, p_perfil uuid default null)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.suscripciones s
     where s.id_empresa = p_empresa
       and s.modulo = p_modulo
       and s.estado in ('activa', 'prueba')
       and s.desde <= (now() at time zone 'America/Argentina/Salta')::date
       and (s.hasta is null or s.hasta >= (now() at time zone 'America/Argentina/Salta')::date)
       and (p_perfil is null or s.id_perfil = p_perfil)
  );
$$;

revoke all on function public.empresa_tiene_modulo(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.empresa_tiene_modulo(uuid, text, uuid) to service_role;

create or replace function public.tiene_modulo(p_modulo text, p_perfil uuid default null)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.es_superadmin(), false)
      or public.empresa_tiene_modulo(public.mi_empresa(), p_modulo, p_perfil);
$$;

revoke all on function public.tiene_modulo(text, uuid) from public, anon;
grant execute on function public.tiene_modulo(text, uuid) to authenticated, service_role;

-- Para el front: {"informes": bool, "analisis_vendedor": [id_perfil…]}. Del superadmin, lo de la empresa
-- que mira (p_empresa) para que el cartel y el bloque "Módulos" muestren la realidad del cliente.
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
    return jsonb_build_object('informes', coalesce(public.es_superadmin(), false), 'analisis_vendedor', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'informes', public.empresa_tiene_modulo(v_emp, 'informes'),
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

-- ── 3 ─────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.informes (
  id               uuid primary key default gen_random_uuid(),
  id_empresa       uuid not null references public.empresas(id) on delete cascade,
  tipo             text not null,
  periodo          text not null,
  desde            date not null,
  hasta            date not null,
  id_perfil        uuid references public.perfiles(id) on delete set null,
  estado           text not null default 'pendiente',
  programado_para  timestamptz not null default now(),
  origen           text not null default 'app',
  solicitado_por   uuid references public.perfiles(id) on delete set null,
  ruta_pdf         text,
  ruta_html        text,
  bytes            bigint,
  sha256           text,
  error            text,
  intentos         smallint not null default 0,
  iniciado_en      timestamptz,
  terminado_en     timestamptz,
  created_at       timestamptz not null default now(),
  constraint informes_tipo_check check (tipo in ('quincena', 'mes', 'cierre', 'rango', 'vendedor')),
  constraint informes_estado_check check (estado in ('pendiente', 'generando', 'listo', 'error')),
  constraint informes_origen_check check (origen in ('app', 'cli', 'cron')),
  constraint informes_fechas_check check (hasta >= desde and hasta - desde <= 92),
  constraint informes_periodo_check check (periodo ~ '^([0-9]{4}-[0-9]{2}(-q[12])?|r-[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{4}-[0-9]{2}-[0-9]{2})$'),
  constraint informes_vendedor_check check ((tipo = 'vendedor') = (id_perfil is not null)),
  constraint informes_listo_check check (estado <> 'listo' or ruta_pdf is not null)
);

create index if not exists informes_empresa_idx on public.informes (id_empresa, created_at desc);
create index if not exists informes_cola_idx on public.informes (programado_para) where estado = 'pendiente';
-- No dos iguales en curso (mismo tipo y período, y vendedor si corresponde).
create unique index if not exists informes_en_curso_uk on public.informes
  (id_empresa, tipo, periodo, coalesce(id_perfil, '00000000-0000-0000-0000-000000000000'::uuid))
  where estado in ('pendiente', 'generando');

alter table public.informes enable row level security;

drop policy if exists informes_sel on public.informes;
create policy informes_sel on public.informes for select to authenticated
using (
  public.es_superadmin()
  or (id_empresa = public.mi_empresa() and public.mi_rol() in ('admin', 'encargado')
      and public.tiene_modulo('informes'))
);

drop policy if exists informes_no_marketing on public.informes;
create policy informes_no_marketing on public.informes as restrictive
  for all to authenticated
  using ((select public.mi_rol()) is distinct from 'marketing')
  with check ((select public.mi_rol()) is distinct from 'marketing');

-- Sin insert/update/delete para clientes: se pide por RPC y el worker escribe con service_role.
revoke all on public.informes from anon, authenticated;
grant select on public.informes to authenticated;

comment on table public.informes is
  'Plan 56: cola + historial de informes (pendiente → generando → listo | error). Se pide con solicitar_informe; el worker (informe-mensual/worker_informes.sh) toma con tomar_informe_pendiente y cierra con cerrar_informe.';

-- ── 4 ─────────────────────────────────────────────────────────────────────────────────────────────
-- Período canónico (el mismo identificador que usa sacar_datos.sh). Valida que las fechas encajen con el tipo.
create or replace function public.informe_periodo(p_tipo text, p_desde date, p_hasta date)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  v_fin date := (date_trunc('month', p_desde) + interval '1 month - 1 day')::date;
begin
  if p_desde is null or p_hasta is null or p_hasta < p_desde then
    raise exception 'rango-invalido';
  end if;
  if p_tipo = 'quincena' then
    if extract(day from p_desde) = 1 and p_hasta = p_desde + 14 then
      return to_char(p_desde, 'YYYY-MM') || '-q1';
    elsif extract(day from p_desde) = 16 and p_hasta = v_fin then
      return to_char(p_desde, 'YYYY-MM') || '-q2';
    end if;
    raise exception 'quincena-invalida';
  elsif p_tipo in ('mes', 'cierre') then
    if extract(day from p_desde) = 1 and p_hasta = v_fin then
      return to_char(p_desde, 'YYYY-MM');
    end if;
    raise exception 'mes-invalido';
  elsif p_tipo in ('rango', 'vendedor') then
    if p_hasta - p_desde > 91 then
      raise exception 'rango-largo';
    end if;
    return 'r-' || to_char(p_desde, 'YYYY-MM-DD') || '_' || to_char(p_hasta, 'YYYY-MM-DD');
  end if;
  raise exception 'tipo-invalido';
end
$$;

revoke all on function public.informe_periodo(text, date, date) from public, anon;
grant execute on function public.informe_periodo(text, date, date) to authenticated, service_role;

-- Desde la app. Devuelve el id (si ya había uno igual en curso, ese mismo).
create or replace function public.solicitar_informe(p_tipo text, p_desde date, p_hasta date, p_empresa uuid default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_super boolean := coalesce(public.es_superadmin(), false);
  v_emp uuid := case when v_super then coalesce(p_empresa, public.mi_empresa()) else public.mi_empresa() end;
  v_hoy date := (now() at time zone 'America/Argentina/Salta')::date;
  v_per text;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'sin-sesion';
  end if;
  if not v_super and coalesce(public.mi_rol(), '') not in ('admin', 'encargado') then
    raise exception 'sin-permiso';
  end if;
  if v_emp is null then
    raise exception 'sin-empresa';
  end if;
  if not v_super and not public.empresa_tiene_modulo(v_emp, 'informes') then
    raise exception 'sin-modulo';
  end if;
  if p_tipo not in ('quincena', 'mes', 'cierre', 'rango') then
    raise exception 'tipo-invalido';   -- 'vendedor' es el add-on (plan aparte)
  end if;
  v_per := public.informe_periodo(p_tipo, p_desde, p_hasta);
  if p_hasta >= v_hoy then
    raise exception 'periodo-no-terminado';
  end if;

  select id into v_id from public.informes
   where id_empresa = v_emp and tipo = p_tipo and periodo = v_per and id_perfil is null
     and estado in ('pendiente', 'generando')
   limit 1;
  if v_id is not null then
    return v_id;
  end if;

  -- Freno contra el botón apretado de más: 20 pedidos por empresa en 24 h.
  if not v_super and (select count(*) from public.informes
                       where id_empresa = v_emp and origen = 'app' and created_at > now() - interval '24 hours') >= 20 then
    raise exception 'demasiados-pedidos';
  end if;

  insert into public.informes (id_empresa, tipo, periodo, desde, hasta, origen, solicitado_por)
  values (v_emp, p_tipo, v_per, p_desde, p_hasta, 'app', auth.uid())
  returning id into v_id;
  return v_id;
end
$$;

revoke all on function public.solicitar_informe(text, date, date, uuid) from public, anon;
grant execute on function public.solicitar_informe(text, date, date, uuid) to authenticated;

-- CLI y tarea programada (service_role o postgres). No exige el módulo: lo decide quien encola
-- (la tarea programada solo encola empresas con empresa_tiene_modulo; el CLI es del superadmin).
create or replace function public.encolar_informe_servicio(
  p_empresa uuid, p_tipo text, p_desde date, p_hasta date,
  p_para timestamptz default now(), p_origen text default 'cli', p_perfil uuid default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_per text := public.informe_periodo(p_tipo, p_desde, p_hasta);
  v_id uuid;
begin
  if not exists (select 1 from public.empresas where id = p_empresa) then
    raise exception 'empresa-inexistente';
  end if;
  select id into v_id from public.informes
   where id_empresa = p_empresa and tipo = p_tipo and periodo = v_per
     and id_perfil is not distinct from p_perfil and estado in ('pendiente', 'generando')
   limit 1;
  if v_id is not null then
    return v_id;
  end if;
  insert into public.informes (id_empresa, tipo, periodo, desde, hasta, id_perfil, programado_para, origen)
  values (p_empresa, p_tipo, v_per, p_desde, p_hasta, p_perfil, coalesce(p_para, now()), p_origen)
  returning id into v_id;
  return v_id;
end
$$;

revoke all on function public.encolar_informe_servicio(uuid, text, date, date, timestamptz, text, uuid) from public, anon, authenticated;
grant execute on function public.encolar_informe_servicio(uuid, text, date, date, timestamptz, text, uuid) to service_role;

-- Worker: toma el próximo pendiente (un solo worker gana cada fila: skip locked). Antes devuelve a la cola
-- los "generando" colgados (> 30 min): con menos de 3 intentos vuelven a pendiente; si no, error.
create or replace function public.tomar_informe_pendiente()
returns setof public.informes
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  update public.informes
     set estado = case when intentos < 3 then 'pendiente' else 'error' end,
         error = 'quedó colgado generando más de 30 minutos',
         terminado_en = case when intentos < 3 then null else now() end
   where estado = 'generando' and iniciado_en < now() - interval '30 minutes';

  return query
  update public.informes i
     set estado = 'generando', intentos = i.intentos + 1, iniciado_en = now(), error = null
   where i.id = (select id from public.informes
                  where estado = 'pendiente' and programado_para <= now()
                  order by programado_para, created_at
                  limit 1
                  for update skip locked)
  returning i.*;
end
$$;

revoke all on function public.tomar_informe_pendiente() from public, anon, authenticated;
grant execute on function public.tomar_informe_pendiente() to service_role;

-- Worker: cierra. Un error con menos de 3 intentos vuelve a la cola en 15 minutos (p_reintentar).
create or replace function public.cerrar_informe(
  p_id uuid, p_estado text, p_ruta_pdf text default null, p_ruta_html text default null,
  p_bytes bigint default null, p_sha256 text default null, p_error text default null, p_reintentar boolean default true)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v public.informes%rowtype;
begin
  select * into v from public.informes where id = p_id for update;
  if not found then
    raise exception 'informe-inexistente';
  end if;
  if v.estado <> 'generando' then
    raise exception 'informe-no-generando: %', v.estado;
  end if;
  if p_estado = 'listo' then
    if p_ruta_pdf is null or p_ruta_pdf not like v.id_empresa::text || '/%' then
      raise exception 'ruta-invalida';
    end if;
    update public.informes
       set estado = 'listo', ruta_pdf = p_ruta_pdf, ruta_html = p_ruta_html, bytes = p_bytes,
           sha256 = p_sha256, error = null, terminado_en = now()
     where id = p_id;
  elsif p_estado = 'error' then
    update public.informes
       set estado = case when p_reintentar and v.intentos < 3 then 'pendiente' else 'error' end,
           programado_para = case when p_reintentar and v.intentos < 3 then now() + interval '15 minutes' else programado_para end,
           error = left(coalesce(p_error, 'error sin detalle'), 500),
           terminado_en = case when p_reintentar and v.intentos < 3 then null else now() end
     where id = p_id;
  else
    raise exception 'estado-invalido';
  end if;
  return (select estado from public.informes where id = p_id);
end
$$;

revoke all on function public.cerrar_informe(uuid, text, text, text, bigint, text, text, boolean) from public, anon, authenticated;
grant execute on function public.cerrar_informe(uuid, text, text, text, bigint, text, text, boolean) to service_role;

-- ── 5 ─────────────────────────────────────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('informes', 'informes', false, 20971520, array['application/pdf', 'text/html'])
on conflict (id) do nothing;

drop policy if exists informes_obj_sel on storage.objects;
create policy informes_obj_sel on storage.objects for select to authenticated
using (
  bucket_id = 'informes'
  and (
    public.es_superadmin()
    or ((storage.foldername(name))[1] = public.mi_empresa()::text
        and public.mi_rol() in ('admin', 'encargado')
        and public.tiene_modulo('informes'))
  )
);
-- Sin policy de insert/update/delete: sube solo el worker con service_role.

-- ── 6 ─────────────────────────────────────────────────────────────────────────────────────────────
alter table public.app_config add column if not exists whatsapp_ventas text;
comment on column public.app_config.whatsapp_ventas is
  'Plan 56: número de ventas de DisT-At (solo dígitos, con país) para el cartel "Pedir el servicio por WhatsApp". Vacío: se usa telefono_soporte.';

-- ── 7 ─────────────────────────────────────────────────────────────────────────────────────────────
insert into public.suscripciones (id_empresa, modulo, estado, desde, notas, creado_por)
select '645aa685-2949-484c-bfe8-9eca57abc8b1', 'informes', 'activa', date '2026-12-01',
       'Javier — cliente inicial (plan 56)', null
 where exists (select 1 from public.empresas where id = '645aa685-2949-484c-bfe8-9eca57abc8b1')
   and not exists (select 1 from public.suscripciones
                    where id_empresa = '645aa685-2949-484c-bfe8-9eca57abc8b1' and modulo = 'informes'
                      and estado in ('activa', 'prueba'));
