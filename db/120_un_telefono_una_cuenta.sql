-- 120_un_telefono_una_cuenta.sql — plan 57 (24/12/2026). Reporte del usuario: los avisos llegan sin
-- respetar empresa ni rol.
--
-- La regla de destinatarios estaba bien (`alertas-equipo` replica `ids_a_cargo_de()`). El error estaba en
-- la dirección: `estado_dispositivo` tiene una fila por USUARIO y `fcm_token` identifica un TELÉFONO. Al
-- entrar otra persona en el mismo teléfono, la fila anterior conservaba el token y ese teléfono seguía
-- recibiendo los avisos de las dos cuentas. Medido: 5 teléfonos vinculados a 2 o 3 cuentas, siempre de
-- empresas distintas; uno, a la vez al superadmin (que recibe los de todas) y a un encargado de la otra.
--
-- 1. Un trigger: cuando una cuenta sube su token, se lo saca a cualquier otra que lo tuviera. No hace
--    falta publicar la app, porque el latido ya manda el token (al menos cada 10 min con la app viva).
-- 2. Limpieza de lo que hay: cada token queda en la cuenta con el latido más nuevo, y se saca de las
--    cuentas desactivadas. Si la limpieza se equivoca de cuenta, el próximo latido del teléfono lo corrige.
--
-- LÍMITE: si alguien cierra sesión y no entra nadie más, el teléfono sigue recibiendo los avisos de esa
-- cuenta. No se resuelve en `registrar_cierre_sesion` porque la fila es por usuario: cerrar en la web de la
-- PC dejaría sin avisos (y sin watchdog de GPS) al teléfono, que sigue en uso. Necesita un cambio en la app.
--
-- Sin begin/commit: probar con `begin; \i …; rollback;`, aplicar con `psql -1 -f`.

create or replace function public.estado_dispositivo_token_unico() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.estado_dispositivo
     set fcm_token = null
   where fcm_token = new.fcm_token
     and id_usuario <> new.id_usuario;
  return null;
end $$;

revoke all on function public.estado_dispositivo_token_unico() from public, anon, authenticated;

drop trigger if exists estado_dispositivo_token_unico on public.estado_dispositivo;
create trigger estado_dispositivo_token_unico
  after insert or update of fcm_token on public.estado_dispositivo
  for each row when (new.fcm_token is not null)
  execute function public.estado_dispositivo_token_unico();

update public.estado_dispositivo e
   set fcm_token = null
  from public.perfiles p
 where p.id = e.id_usuario and p.activo is false and e.fcm_token is not null;

update public.estado_dispositivo e
   set fcm_token = null
 where e.fcm_token is not null
   and exists (select 1 from public.estado_dispositivo o
                where o.fcm_token = e.fcm_token
                  and (coalesce(o.ts, '-infinity'), o.id_usuario) > (coalesce(e.ts, '-infinity'), e.id_usuario));
