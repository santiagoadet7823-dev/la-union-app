-- 135_reparto_superadmin.sql: el superadmin ve el reparto organizado completo (28/12/2026).
--
-- En db/132 el candado del módulo valía también para el superadmin, para que viera lo mismo que el cliente. El dueño de
-- la app pidió lo contrario: que a él no se le bloquee. Cambia solo `propuesta_de_reparto`:
-- 1. Al superadmin le devuelve `detalle` siempre, con `modulo` en true.
-- 2. Suma la clave `contratado`: si la empresa tiene el módulo de verdad. La app la usa para avisarle que el cliente
--    la sigue viendo borrosa.
-- A un admin o un encargado les contesta lo mismo que antes, más `contratado`.
--
-- Sin begin/commit: probar en una copia descartable con `docs/seguridad/pruebas/135-reparto-superadmin.sql`; aplicar con
-- `psql -v ON_ERROR_STOP=1 -1 -f`. Se puede correr dos veces. No depende de la web: sirve apenas se aplica.
-- Volver atrás: correr de nuevo el bloque 4 de db/132 (la función `propuesta_de_reparto`).

set local lock_timeout = '3s';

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
  v_contratado boolean;
  v_completa boolean;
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

  v_contratado := public.empresa_tiene_modulo(v_emp, 'reparto');
  v_completa := v_contratado or v_super;
  return jsonb_build_object('dia', v_fila.dia, 'armado_ts', v_fila.armado_ts, 'modulo', v_completa,
                            'contratado', v_contratado, 'silueta', v_fila.silueta)
         || case when v_completa then jsonb_build_object('detalle', v_fila.detalle) else '{}'::jsonb end;
end
$$;

comment on function public.propuesta_de_reparto(date, uuid) is
  'Plan 63: la propuesta de reparto de un día. Superadmin (siempre con detalle, db/135), o admin o encargado con el permiso reparto_organizado (en su empresa); el resto, sin-permiso. `detalle` para el cliente solo con el módulo reparto vigente; `contratado` dice si lo tiene.';

revoke all on function public.propuesta_de_reparto(date, uuid) from public, anon;
grant execute on function public.propuesta_de_reparto(date, uuid) to authenticated;
