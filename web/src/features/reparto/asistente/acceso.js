/**
 * QUIÉN USA EL ASISTENTE DE VERDAD (27/12/2026). El superadmin siempre; admin y encargado sólo si la
 * empresa lo tiene abierto (`empresas.asistente`, db/131); el resto ve la demostración.
 *
 * `encendido` que no se pudo leer cuenta como false.
 */
export function accesoAsistente({ rol, encendido }) {
  if (rol === 'superadmin') return 'real'
  return (rol === 'admin' || rol === 'encargado') && encendido === true ? 'real' : 'demo'
}
