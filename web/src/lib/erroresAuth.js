import { esLimiteDeIntentos, TEXTO_LIMITE } from './limiteIntentos'

/** Los errores de Auth llegan en inglés. Acá, los de recuperar y cambiar la contraseña. */
export const SIN_CONEXION = 'No hay conexión. Probá de nuevo cuando vuelva.'
export const CLAVE_CORTA = 'La contraseña es muy corta (mínimo 8 caracteres).'

export const esFalloDeRed = (error) =>
  error?.name === 'AuthRetryableFetchError' || /failed to fetch|network|load failed|timeout \d+ms/i.test(error?.message || '')

export function textoErrorCodigo(error) {
  if (esLimiteDeIntentos(error)) return TEXTO_LIMITE
  if (esFalloDeRed(error)) return SIN_CONEXION
  // El mismo texto para código equivocado, vencido o email sin cuenta: no delata quién tiene cuenta.
  return 'El código no es correcto o ya venció. Usá el del último correo, o pedí otro.'
}

export function textoErrorContrasena(error) {
  if (esLimiteDeIntentos(error)) return TEXTO_LIMITE
  if (esFalloDeRed(error)) return SIN_CONEXION
  const m = error?.message || ''
  if (error?.code === 'same_password' || /different from the old/i.test(m)) return 'Tiene que ser distinta de la que tenías.'
  if (error?.code === 'weak_password' || /weak|short|at least/i.test(m)) return CLAVE_CORTA
  if (error?.code === 'insufficient_aal' || /aal2/i.test(m)) return 'Falta el código de tu app autenticadora. Cerrá sesión y volvé a entrar.'
  if (error?.code === 'session_not_found' || /session/i.test(m)) return 'Tu sesión venció. Cerrá sesión y volvé a empezar.'
  return m || 'No se pudo cambiar la contraseña.'
}
