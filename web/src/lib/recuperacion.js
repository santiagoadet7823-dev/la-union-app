/**
 * Recuperar la contraseña con el código del correo (V-04): lo que hay que recordar en el equipo y
 * las reglas que no dependen de la red.
 *
 * Se guarda para que, si la persona sale a leer el correo y Android reinicia la app, pueda escribir el
 * código sin pedir otro. Solo el email, la hora y el paso: nunca el código ni la contraseña.
 *   - `paso: 'codigo'`: se pidió el correo y falta escribir el código.
 *   - `paso: 'clave'`: ya hay sesión de recuperación (`uid`) y falta la contraseña nueva.
 */
export const CLAVE_RECUPERACION = 'lu-recuperacion'
export const LARGO_CODIGO = 8 // GOTRUE_MAILER_OTP_LENGTH
export const VIGENCIA_MS = 60 * 60 * 1000 // GOTRUE_MAILER_OTP_EXP = 3600
export const REENVIO_MS = 60 * 1000 // Auth no manda dos correos al mismo email antes de 60 s

/** Un usuario sin `@`, o el email interno de las cuentas sin correo real (dominio `.invalid`). */
export function esEmailSinCorreo(texto) {
  const t = (texto || '').trim().toLowerCase()
  return !t.includes('@') || /\.invalid$/.test(t)
}

const almacen = () => (typeof localStorage === 'undefined' ? null : localStorage)

export function leerRecuperacion(storage = almacen(), ahora = Date.now()) {
  try {
    const r = JSON.parse(storage.getItem(CLAVE_RECUPERACION) || 'null')
    if (!r || typeof r.ts !== 'number' || (r.paso !== 'codigo' && r.paso !== 'clave')) return null
    // Vencido. El tope también vale para `paso: 'clave'`: esa pantalla pide red y no puede dejar a
    // nadie afuera de la app más que eso.
    return Math.abs(ahora - r.ts) < VIGENCIA_MS ? r : null
  } catch (_) {
    return null
  }
}

function guardar(r, storage) {
  try { storage.setItem(CLAVE_RECUPERACION, JSON.stringify(r)) } catch (_) { /* sin storage: el paso vive en memoria */ }
  return r
}

export function anotarPedido(email, storage = almacen(), ahora = Date.now()) {
  return guardar({ email: (email || '').trim().toLowerCase(), ts: ahora, paso: 'codigo' }, storage)
}

export function anotarSesionDeRecuperacion(uid, email, storage = almacen(), ahora = Date.now()) {
  const previo = leerRecuperacion(storage, ahora)
  return guardar({ email: email || previo?.email || '', ts: ahora, paso: 'clave', uid }, storage)
}

export function olvidarRecuperacion(storage = almacen()) {
  try { storage.removeItem(CLAVE_RECUPERACION) } catch (_) { /* nada */ }
}

/** ¿La sesión `uid` está a mitad de una recuperación y todavía no puso la contraseña nueva? */
export const faltaClaveNueva = (r, uid) => !!uid && r?.paso === 'clave' && r.uid === uid

export function segundosParaReenviar(r, email, ahora = Date.now()) {
  if (r?.paso !== 'codigo' || r.email !== (email || '').trim().toLowerCase()) return 0
  return Math.max(0, Math.ceil((r.ts + REENVIO_MS - ahora) / 1000))
}
