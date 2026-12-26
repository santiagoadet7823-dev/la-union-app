/**
 * Qué hacer al abrir la activación del segundo factor, según `listFactors().data.all`.
 *
 * El caso que resuelve: al salir a la app autenticadora, Android reinicia DisT-At. Si al volver se
 * genera otro QR, el código que la persona acaba de cargar ya no sirve.
 *
 * Cuánto vive en Auth (v2.197.0, `DeleteExpiredFactors`) un factor sin verificar: se borra solo si
 * pasaron 300 s, no tiene ningún intento de código y alguien enrola otro. `challenge` y `verify` no
 * miran la edad: mientras siga en el servidor, su código vale. Por eso el umbral es más largo que
 * esos 300 s y cubre instalar la app autenticadora en el medio.
 */
export const RETOMAR_MS = 30 * 60 * 1000

export function decidirActivacion(factores, ahora = Date.now()) {
  const todos = factores || []
  if (todos.some((f) => f.factor_type === 'totp' && f.status === 'verified')) return { accion: 'verificado' }

  const sinVerificar = todos.filter((f) => f.status !== 'verified')
  // Una edad negativa (reloj del teléfono atrasado) cuenta como recién creado. Sin fecha, no se retoma.
  const reciente = sinVerificar
    .filter((f) => f.factor_type === 'totp' && ahora - Date.parse(f.created_at) < RETOMAR_MS)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0]

  if (reciente) return { accion: 'retomar', factorId: reciente.id }
  return { accion: 'nuevo' }
}
