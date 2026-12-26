-- 127_canal_privado_de_alertas.sql: plan 57 (26/12/2026). V-09 de la auditoría del frontend (G-06 del backend).
--
-- El aviso de GPS apagado nunca llegaba: el teléfono publicaba en `alertas-<empresa>` y el panel escuchaba
-- en `alertas-sub-<empresa>`. Ahora los dos usan `alertas-gps-<empresa>`, como canal PRIVADO de Realtime, y
-- estas políticas de `realtime.messages` deciden quién entra (antes no había ninguna: nadie podía usar un
-- canal privado):
--   · mandar: cualquier cuenta activa de esa empresa;
--   · escuchar: admin y encargado de esa empresa, y el superadmin.
-- `mi_empresa()` y `mi_rol()` ya devuelven null para una cuenta de baja o una empresa apagada (db/122, db/125).
-- Los canales públicos (posiciones en vivo, teléfonos con versiones viejas) no pasan por acá.
--
-- Orden: primero esta migración, después la web y la OTA. Publicadas sin ella, el aviso se rechaza, que es lo
-- mismo que pasa hoy. Sin begin/commit: probar en una copia descartable (nunca en `supabase-db`) con
-- `docs/seguridad/pruebas/127-canal-de-alertas.sql`; aplicar con `psql -1 -v ON_ERROR_STOP=1 -f`.
-- Se puede correr dos veces. Toma un bloqueo corto sobre `realtime.messages`: si no lo consigue en 3 s,
-- corta sin dejar nada a medias y se reintenta.
--
-- Volver atrás:
--   drop policy if exists alertas_gps_mandar on realtime.messages;
--   drop policy if exists alertas_gps_escuchar on realtime.messages;

set local lock_timeout = '3s';

-- Cada `(select …)` se evalúa una sola vez por consulta.
drop policy if exists alertas_gps_mandar on realtime.messages;
create policy alertas_gps_mandar on realtime.messages
  for insert to authenticated
  with check (
    extension = 'broadcast'
    and (select realtime.topic()) = 'alertas-gps-' || (select public.mi_empresa())::text
  );

drop policy if exists alertas_gps_escuchar on realtime.messages;
create policy alertas_gps_escuchar on realtime.messages
  for select to authenticated
  using (
    extension = 'broadcast'
    and (
      ((select realtime.topic()) = 'alertas-gps-' || (select public.mi_empresa())::text
        and (select public.mi_rol()) in ('admin', 'encargado'))
      or ((select public.es_superadmin()) and (select realtime.topic()) like 'alertas-gps-%')
    )
  );
