import { beforeEach, describe, expect, it } from 'vitest'
import {
  CLAVE_RECUPERACION, REENVIO_MS, VIGENCIA_MS, anotarPedido, anotarSesionDeRecuperacion, esEmailSinCorreo,
  faltaClaveNueva, leerRecuperacion, olvidarRecuperacion, segundosParaReenviar,
} from './recuperacion'

const datos = new Map()
const storage = {
  getItem: (k) => (datos.has(k) ? datos.get(k) : null),
  setItem: (k, v) => datos.set(k, String(v)),
  removeItem: (k) => datos.delete(k),
}
const T = 1_000_000_000_000

beforeEach(() => datos.clear())

describe('esEmailSinCorreo', () => {
  it('usuarios y emails internos no reciben correo', () => {
    expect(esEmailSinCorreo('juan.perez')).toBe(true)
    expect(esEmailSinCorreo('juan@usuarios.dist-at.invalid')).toBe(true)
    expect(esEmailSinCorreo(' Ana@DIST-AT.INVALID ')).toBe(true)
    expect(esEmailSinCorreo('')).toBe(true)
    expect(esEmailSinCorreo('juan@gmail.com')).toBe(false)
  })
})

describe('registro de la recuperación', () => {
  it('guarda solo email, hora y paso: nunca el código ni la contraseña', () => {
    anotarPedido(' Juan@Gmail.com ', storage, T)
    expect(JSON.parse(datos.get(CLAVE_RECUPERACION))).toEqual({ email: 'juan@gmail.com', ts: T, paso: 'codigo' })
  })

  // La app se reinició mientras la persona leía el correo.
  it('sobrevive a releerlo dentro de la hora del código y vence después', () => {
    anotarPedido('juan@gmail.com', storage, T)
    expect(leerRecuperacion(storage, T + VIGENCIA_MS - 1)?.email).toBe('juan@gmail.com')
    expect(leerRecuperacion(storage, T + VIGENCIA_MS)).toBeNull()
    expect(leerRecuperacion(storage, T - VIGENCIA_MS)).toBeNull()
  })

  it('con sesión de recuperación pide la contraseña nueva solo a esa cuenta', () => {
    anotarPedido('juan@gmail.com', storage, T)
    anotarSesionDeRecuperacion('uid-1', undefined, storage, T + 1000)
    const r = leerRecuperacion(storage, T + 2000)
    expect(r).toMatchObject({ paso: 'clave', uid: 'uid-1', email: 'juan@gmail.com' })
    expect(faltaClaveNueva(r, 'uid-1')).toBe(true)
    expect(faltaClaveNueva(r, 'uid-2')).toBe(false)
    expect(faltaClaveNueva(r, undefined)).toBe(false)
    expect(faltaClaveNueva(anotarPedido('x@y.com', storage, T), 'uid-1')).toBe(false)
  })

  it('basura o falta de storage no rompen nada', () => {
    datos.set(CLAVE_RECUPERACION, '{no es json')
    expect(leerRecuperacion(storage, T)).toBeNull()
    datos.set(CLAVE_RECUPERACION, JSON.stringify({ paso: 'otro', ts: T }))
    expect(leerRecuperacion(storage, T)).toBeNull()
    expect(leerRecuperacion(null, T)).toBeNull()
    expect(() => olvidarRecuperacion(null)).not.toThrow()
    expect(anotarPedido('a@b.com', null, T).email).toBe('a@b.com')
  })

  it('cuenta la espera para pedir otro código, solo para ese email', () => {
    const r = anotarPedido('juan@gmail.com', storage, T)
    expect(segundosParaReenviar(r, 'JUAN@gmail.com', T)).toBe(60)
    expect(segundosParaReenviar(r, 'juan@gmail.com', T + REENVIO_MS)).toBe(0)
    expect(segundosParaReenviar(r, 'otro@gmail.com', T)).toBe(0)
    expect(segundosParaReenviar(null, 'juan@gmail.com', T)).toBe(0)
  })
})
