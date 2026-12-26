-- 126_cuentas_y_reparto.sql: plan 57 (26/12/2026). Hallazgo G-10 de la auditoría del backend y los huecos de
-- entregas y totales que dejó anotados db/123.
--
-- 1. A los admin y al superadmin los maneja solo el superadmin: un admin no nombra admins, no le cambia a
--    otro admin el acceso, los permisos ni los datos de la cuenta, y a un superadmin no le cambia nada.
--    Sobre vendedores, repartidores, encargados, marketing y su propia cuenta sigue igual.
-- 2. Altas, bajas y cambios de cuentas quedan en `auditoria_seguridad` (`cuenta_creada`, `cuenta_cambiada`,
--    `cuenta_eliminada`). El registro nunca frena la operación.
-- 3. Asignar repartidor es de gestión, y el estado de la entrega lo mueven gestión o el repartidor asignado.
-- 4. `pedidos_a_revisar`: pedidos cuyo total no coincide con sus renglones o que tienen un renglón sin
--    producto. No rechaza nada.
--
-- Sin begin/commit: probar con `begin; \i …; rollback;`, aplicar con `psql -1 -v ON_ERROR_STOP=1 -f`.
-- Se puede correr dos veces. No depende de db/125, pero va después.
--
-- Volver atrás: reponer `perfiles_guarda_cambios` sin los dos bloques marcados G-10 (la definición anterior
-- es la de db/78); borrar los triggers `perfiles_registro_altas_bajas`, `perfiles_registro_cambios` y
-- `pedidos_ac_guarda_entrega` con sus funciones, y la vista `pedidos_a_revisar`. Lo ya registrado queda.

set local lock_timeout = '3s';

-- ── 1. Solo el superadmin maneja a los admin ─────────────────────────────────────────────────────

create or replace function public.perfiles_guarda_cambios()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_uid   uuid := auth.uid();
  v_rol   text;
  v_emp   uuid;
  v_sensible boolean;
begin
  -- Service role (crear-usuario, eliminar-usuario, resetear-contrasena, crons): no hay persona a
  -- quien limitar.
  if v_uid is null then return new; end if;

  select rol, id_empresa into v_rol, v_emp from public.perfiles where id = v_uid;

  -- G-10: la cuenta de otro admin o de un superadmin. Va antes del corte de "nada sensible" porque
  -- nombre, email y teléfono no lo son y se escapaban.
  if v_rol = 'admin' and old.id <> v_uid then
    if old.rol = 'superadmin' and to_jsonb(new) is distinct from to_jsonb(old)
       -- Borrar una zona deja `id_zona` en null por la FK: eso no puede trabar el borrado.
       and not (new.id_zona is null and old.id_zona is not null
                and to_jsonb(new) - 'id_zona' = to_jsonb(old) - 'id_zona'
                and not exists (select 1 from public.zonas z where z.id = old.id_zona)) then
      raise exception 'sin-permiso-superadmin';
    end if;
    -- De otro admin quedan libres los datos operativos: número, código ERP, zona y horario de rastreo.
    if old.rol = 'admin'
       and (new.rol        is distinct from old.rol
         or new.activo     is distinct from old.activo
         or new.id_empresa is distinct from old.id_empresa
         or new.nivel      is distinct from old.nivel
         or new.permisos   is distinct from old.permisos
         or new.usuario    is distinct from old.usuario
         or new.email      is distinct from old.email
         or new.nombre     is distinct from old.nombre
         or new.telefono   is distinct from old.telefono
         or new.debe_cambiar_contrasena is distinct from old.debe_cambiar_contrasena) then
      raise exception 'solo-superadmin';
    end if;
  end if;

  v_sensible :=
       new.rol                  is distinct from old.rol
    or new.activo               is distinct from old.activo
    or new.id_empresa           is distinct from old.id_empresa
    or new.nivel                is distinct from old.nivel
    or new.numero               is distinct from old.numero
    or new.codigo_erp           is distinct from old.codigo_erp
    or new.permisos             is distinct from old.permisos
    or new.id_categoria_rastreo is distinct from old.id_categoria_rastreo
    or new.color_trazo          is distinct from old.color_trazo
    or new.gps_perfil           is distinct from old.gps_perfil
    or new.sistema              is distinct from old.sistema
    or new.usuario              is distinct from old.usuario;
  if not v_sensible then return new; end if;

  -- El marcador "Usuario eliminado" no se edita desde la app.
  if old.sistema or new.sistema then
    raise exception 'perfil-de-sistema';
  end if;

  -- La propia cuenta: ni desactivarse ni cambiarse el rol (brief v1.5 §6 P5).
  if old.id = v_uid and (new.activo is distinct from old.activo or new.rol is distinct from old.rol) then
    raise exception 'propia-cuenta';
  end if;

  if v_rol = 'superadmin' then
    null;
  elsif v_rol = 'admin' then
    if old.rol = 'superadmin' or new.rol = 'superadmin' then
      raise exception 'sin-permiso-superadmin';
    end if;
    -- G-10: nombrar un admin es del superadmin.
    if new.rol = 'admin' and old.rol is distinct from 'admin' then
      raise exception 'solo-superadmin';
    end if;
    if new.color_trazo is distinct from old.color_trazo or new.gps_perfil is distinct from old.gps_perfil then
      raise exception 'solo-superadmin';
    end if;
    -- Mover de empresa es del superadmin. La única excepción es adoptar un pendiente que entró con
    -- Google y todavía no tiene empresa (la RLS ya exige que el destino sea la del admin).
    if new.id_empresa is distinct from old.id_empresa
       and not (old.id_empresa is null and new.id_empresa = v_emp) then
      raise exception 'solo-superadmin';
    end if;
  else
    raise exception 'sin-permiso';
  end if;

  -- Nunca dejar el sistema sin un superadmin activo.
  if old.rol = 'superadmin' and old.activo
     and (new.rol is distinct from 'superadmin' or not new.activo)
     and not exists (select 1 from public.perfiles p
                      where p.rol = 'superadmin' and p.activo and p.id <> old.id) then
    raise exception 'ultimo-superadmin';
  end if;

  return new;
end;
$function$;

-- ── 2. Registro de altas, bajas y cambios de cuentas ─────────────────────────────────────────────
-- Quién: el de la sesión. Las Edge Functions entran con service role y mandan la cabecera `x-actor` con
-- el uid que ya verificaron; de cualquier otra sesión esa cabecera se ignora.

create or replace function public.perfiles_registrar_cambios() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_old     jsonb;
  v_new     jsonb;
  v_fila    jsonb;
  v_cambios jsonb := '{}';
  v_campo   text;
  v_actor   uuid;
  v_texto   text;
  v_detalle jsonb;
begin
  begin
    if tg_op <> 'INSERT' then v_old := to_jsonb(old); end if;
    if tg_op <> 'DELETE' then v_new := to_jsonb(new); end if;
    v_fila := coalesce(v_new, v_old);

    foreach v_campo in array array['rol', 'activo', 'id_empresa', 'nivel', 'permisos', 'usuario'] loop
      if coalesce(v_old -> v_campo, 'null') is distinct from coalesce(v_new -> v_campo, 'null') then
        v_cambios := v_cambios || jsonb_build_object(
          v_campo, jsonb_build_object('antes', v_old -> v_campo, 'despues', v_new -> v_campo));
      end if;
    end loop;

    v_actor := auth.uid();
    if v_actor is null and auth.role() = 'service_role' then
      v_texto := nullif(current_setting('request.headers', true), '')::json ->> 'x-actor';
      if v_texto ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        v_actor := v_texto::uuid;
      end if;
    end if;
    -- Solo alguien que exista. En una baja, quien se borra a sí mismo ya no está.
    v_actor := (select p.id from public.perfiles p where p.id = v_actor);

    v_detalle := jsonb_build_object(
      'cuenta', v_fila -> 'id',
      'id_empresa', v_fila -> 'id_empresa',
      'rol', v_fila -> 'rol',
      'origen', case when auth.uid() is null then 'servidor' else 'app' end,
      'cambios', v_cambios);
    if tg_op = 'DELETE' then
      v_detalle := v_detalle || jsonb_build_object('nombre', v_fila -> 'nombre', 'usuario', v_fila -> 'usuario');
    end if;

    insert into public.auditoria_seguridad (id_usuario, id_actor, accion, detalle)
    values (
      -- La FK apunta a `auth.users`: en la baja la cuenta se está borrando y el id queda en `detalle`.
      case when tg_op <> 'DELETE' then (v_fila ->> 'id')::uuid end,
      v_actor,
      case tg_op when 'INSERT' then 'cuenta_creada' when 'UPDATE' then 'cuenta_cambiada' else 'cuenta_eliminada' end,
      v_detalle);
  exception when others then
    raise warning 'no se pudo registrar el cambio de la cuenta: %', sqlerrm;
  end;
  return null;
end $$;

revoke all on function public.perfiles_registrar_cambios() from public, anon, authenticated;

drop trigger if exists perfiles_registro_altas_bajas on public.perfiles;
create trigger perfiles_registro_altas_bajas
  after insert or delete on public.perfiles
  for each row execute function public.perfiles_registrar_cambios();

drop trigger if exists perfiles_registro_cambios on public.perfiles;
create trigger perfiles_registro_cambios
  after update on public.perfiles
  for each row
  when (old.rol is distinct from new.rol or old.activo is distinct from new.activo
        or old.id_empresa is distinct from new.id_empresa or old.nivel is distinct from new.nivel
        or old.permisos is distinct from new.permisos or old.usuario is distinct from new.usuario)
  execute function public.perfiles_registrar_cambios();

-- ── 3. Entregas ──────────────────────────────────────────────────────────────────────────────────
-- Gestión hace todo. El resto no asigna repartidor, y solo el repartidor asignado mueve la entrega.
-- Anular un pedido que está en reparto es sacarlo de ese estado: cae en la misma regla.

create or replace function public.pedidos_guarda_entrega() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  yo      uuid := auth.uid();
  reparto constant text[] := array['En camino', 'Entregado', 'No entregado'];
begin
  -- Sin usuario (service role, cron, psql) o gestión. Un rol nulo cae del lado estricto.
  if yo is null or coalesce(public.mi_rol() in ('admin', 'encargado', 'superadmin'), false) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.estado = any (reparto) or new.id_repartidor is not null
       or new.ts_en_camino is not null or new.ts_entregado is not null then
      raise exception 'pedido-no-nace-en-reparto' using errcode = '42501',
        hint = 'Un pedido nuevo entra pendiente y sin repartidor.';
    end if;
    return new;
  end if;

  if new.id_repartidor is distinct from old.id_repartidor then
    raise exception 'repartidor-solo-gestion' using errcode = '42501',
      hint = 'El repartidor lo asigna un admin o un encargado.';
  end if;

  if old.id_repartidor is distinct from yo
     and ((new.estado is distinct from old.estado and (new.estado = any (reparto) or old.estado = any (reparto)))
          or new.ts_en_camino is distinct from old.ts_en_camino
          or new.ts_entregado is distinct from old.ts_entregado) then
    raise exception 'entrega-solo-repartidor' using errcode = '42501',
      hint = 'La entrega la marca el repartidor asignado, un admin o un encargado.';
  end if;

  return new;
end $$;

revoke all on function public.pedidos_guarda_entrega() from public, anon, authenticated;

drop trigger if exists pedidos_ac_guarda_entrega on public.pedidos;
create trigger pedidos_ac_guarda_entrega
  before insert or update on public.pedidos
  for each row execute function public.pedidos_guarda_entrega();

-- ── 4. Pedidos para revisar ──────────────────────────────────────────────────────────────────────
-- Una fila por pedido y motivo. $1 de margen: el total del teléfono no redondea igual que la suma.
-- `security_invoker`: cada uno ve los pedidos que ya le deja ver la RLS.

create or replace view public.pedidos_a_revisar with (security_invoker = true) as
  select p.id as id_pedido, p.numero, p.id_empresa, p.id_vendedor, p.id_cliente, p.estado, p.created_at,
         m.motivo, p.monto_total, r.total_renglones
    from public.pedidos p
   cross join lateral (
     select coalesce(sum(i.cantidad * i.precio_unitario), 0) as total_renglones,
            coalesce(bool_or(i.id_producto is null), false) as sin_producto
       from public.pedido_items i
      where i.id_pedido = p.id) r
   cross join lateral (values
     ('total-distinto', abs(coalesce(p.monto_total, 0) - r.total_renglones) > 1),
     ('renglon-sin-producto', r.sin_producto)) m(motivo, aplica)
   where p.estado <> 'Anulado' and m.aplica;

revoke all on public.pedidos_a_revisar from public, anon, authenticated;
grant select on public.pedidos_a_revisar to authenticated, service_role;
