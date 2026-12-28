/**
 * QUIÉN USA EL ASISTENTE DE VERDAD (27/12/2026). El superadmin siempre; admin, encargado, vendedor y
 * repartidor sólo si la empresa lo tiene abierto (`empresas.asistente`, db/131); el resto ve la
 * demostración. Vendedor y repartidor (28/12/2026) consultan sólo lo suyo (asistente/roles.js).
 *
 * `encendido` que no se pudo leer cuenta como false.
 */
/** Los que dependen de que la empresa lo tenga abierto. Marketing y depósito no figuran: nunca. */
export const CON_ENCENDIDO = new Set(['admin', 'encargado', 'vendedor', 'repartidor'])

export function accesoAsistente({ rol, encendido }) {
  if (rol === 'superadmin') return 'real'
  return CON_ENCENDIDO.has(rol) && encendido === true ? 'real' : 'demo'
}
