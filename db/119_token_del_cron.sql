-- 119_token_del_cron.sql — plan 57, falla F-01 (24/12/2026).
--
-- `alertas-equipo`, `monitoreo-dispositivos`, `push-actualizacion` y `push-heartbeat` no controlaban quién
-- las llamaba. Con `verify_jwt` alcanza la clave `anon`, que es pública (viaja en el bundle): cualquiera
-- podía leer los datos de los teléfonos monitoreados y disparar avisos. Probado contra producción con
-- `monitoreo-dispositivos?probar=1`: 200 con la clave `anon`.
--
-- Mismo arreglo que `wa-auditor` (db/106 §5): un token en Vault que solo conocen el cron y la base. El
-- cron lo manda en `x-cron-token` y cada función lo valida contra `cron_token_valido()`.
--
-- ORDEN: primero esta migración y después las funciones. Al revés, las funciones nuevas rechazan al cron
-- hasta que se aplique. Las viejas ignoran la cabecera, así que aplicar esto solo no corta nada.
--
-- `_cron_llamar_funcion` existía en la base (infra/selfhost/cron_jobs.sql) y no en `db/`: queda acá.
-- Sin begin/commit: probar con `begin; \i …; rollback;`, aplicar con `psql -1 -f`.

select vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'cron_token',
                           'Token con que pg_cron llama a las funciones de avisos (plan 57)')
 where not exists (select 1 from vault.secrets where name = 'cron_token');

create or replace function public.cron_token_valido(p_token text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_token, '') <> ''
     and exists (select 1 from vault.decrypted_secrets where name = 'cron_token' and decrypted_secret = p_token)
$$;

create or replace function public._cron_llamar_funcion(ruta text) returns bigint
language sql security definer set search_path = '' as $$
  select net.http_post(
    url := 'http://api-gw:8000/functions/v1/' || ruta,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_anon_key'),
      'x-cron-token', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_token')
    ),
    timeout_milliseconds := 60000
  );
$$;

revoke all on function public.cron_token_valido(text) from public, anon, authenticated;
revoke all on function public._cron_llamar_funcion(text) from public, anon, authenticated;
grant execute on function public.cron_token_valido(text) to service_role;
