-- 124_segundo_factor_en_el_servidor.sql: plan 57 (25/12/2026). Hallazgo G-03 de la auditoría del backend.
--
-- ╔══════════════════════════════════════════════════════════════════════════════════════════════╗
-- ║  🔴 NO APLICAR HASTA QUE EL SUPERADMIN TENGA EL SEGUNDO FACTOR ACTIVADO.                       ║
-- ║  Si se aplica antes, se queda afuera: sin cambiar la configuración, sin altas, sin bajas y     ║
-- ║  sin resetear contraseñas. Se activa en Mi cuenta → Verificación en dos pasos.                 ║
-- ╚══════════════════════════════════════════════════════════════════════════════════════════════╝
-- Control previo (tiene que dar 1 o más):
--   select count(*) from auth.mfa_factors f join public.perfiles p on p.id = f.user_id
--    where p.rol = 'superadmin' and p.activo and f.status = 'verified';
--
-- La pantalla pedía el segundo factor y el servidor no lo miraba. Desde acá:
-- 1. `falta_segundo_factor()`: false si la sesión ya lo verificó (aal2). Si no, true para un superadmin y,
--    para el resto, solo si la cuenta tiene un factor verificado. Quien no lo activó sigue igual.
-- 2. `app_config` no se escribe mientras falte (`requiere-aal2`). Va en un trigger y no en la política
--    porque una política filtra la fila: PostgREST responde 204 y la pantalla diría "guardado".
--    Sin usuario (psql, que es como se publica una versión) pasa.
-- Las funciones `crear-usuario`, `eliminar-usuario` y `resetear-contrasena` preguntan lo mismo y
-- DEPENDEN de esta migración: desplegadas sin ella, rechazan todo.
--
-- Sin begin/commit: probar con `begin; \i …; rollback;`, aplicar con `psql -1 -f`.
--
-- Volver atrás: borrar el trigger `app_config_exige_segundo_factor`, su función y
-- `falta_segundo_factor()` (antes hay que volver a las tres funciones anteriores).

create or replace function public.falta_segundo_factor() returns boolean
language sql stable security definer set search_path = '' as $$
  select case
           when coalesce(auth.jwt() ->> 'aal', '') = 'aal2' then false
           when public.es_superadmin() then true
           else exists (select 1 from auth.mfa_factors f
                         where f.user_id = auth.uid() and f.status = 'verified')
         end
$$;

revoke all on function public.falta_segundo_factor() from public, anon, authenticated;
grant execute on function public.falta_segundo_factor() to authenticated, service_role;

create or replace function public.app_config_exige_segundo_factor() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and public.falta_segundo_factor() then
    raise exception 'requiere-aal2'
      using errcode = '42501',
            hint = 'Para cambiar la configuración hace falta la verificación en dos pasos: activala en Mi cuenta, o cerrá sesión y volvé a entrar con el código.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

revoke all on function public.app_config_exige_segundo_factor() from public, anon, authenticated;

drop trigger if exists app_config_exige_segundo_factor on public.app_config;
create trigger app_config_exige_segundo_factor
  before insert or update or delete on public.app_config
  for each row execute function public.app_config_exige_segundo_factor();
