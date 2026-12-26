import { describe, expect, it } from 'vitest'
import { RETOMAR_MS, decidirActivacion } from './mfaActivacion'

const AHORA = Date.parse('2026-12-26T12:00:00Z')
const factor = (id, status, hace, factor_type = 'totp') => ({ id, status, factor_type, created_at: new Date(AHORA - hace).toISOString() })

describe('decidirActivacion', () => {
  it('sin factores, genera uno nuevo', () => {
    expect(decidirActivacion([], AHORA)).toEqual({ accion: 'nuevo' })
    expect(decidirActivacion(undefined, AHORA)).toEqual({ accion: 'nuevo' })
  })

  // El caso del superadmin: salió a la app autenticadora, Android reinició DisT-At y volvió a abrir.
  it('retoma el factor sin verificar recién creado en vez de generar otro QR', () => {
    expect(decidirActivacion([factor('a', 'unverified', 40_000)], AHORA)).toEqual({ accion: 'retomar', factorId: 'a' })
  })

  it('sigue retomando pasados los 300 s que Auth le garantiza: mientras exista, su código vale', () => {
    expect(decidirActivacion([factor('a', 'unverified', 6 * 60_000)], AHORA).accion).toBe('retomar')
    expect(decidirActivacion([factor('a', 'unverified', RETOMAR_MS - 1000)], AHORA).accion).toBe('retomar')
  })

  it('uno viejo no se retoma', () => {
    expect(decidirActivacion([factor('a', 'unverified', RETOMAR_MS)], AHORA)).toEqual({ accion: 'nuevo' })
    expect(decidirActivacion([factor('a', 'unverified', 24 * 3600_000)], AHORA)).toEqual({ accion: 'nuevo' })
  })

  it('entre varios sin verificar elige el más nuevo', () => {
    const lista = [factor('viejo', 'unverified', 600_000), factor('nuevo', 'unverified', 10_000)]
    expect(decidirActivacion(lista, AHORA).factorId).toBe('nuevo')
  })

  it('con un TOTP verificado no hay nada que activar, aunque haya otro a medias', () => {
    const lista = [factor('a', 'unverified', 1000), factor('b', 'verified', 999_000_000)]
    expect(decidirActivacion(lista, AHORA)).toEqual({ accion: 'verificado' })
  })

  it('un factor que no es TOTP no se retoma', () => {
    expect(decidirActivacion([factor('a', 'unverified', 1000, 'phone')], AHORA)).toEqual({ accion: 'nuevo' })
  })

  it('con el reloj del teléfono atrasado (edad negativa) también retoma', () => {
    expect(decidirActivacion([factor('a', 'unverified', -3600_000)], AHORA).accion).toBe('retomar')
  })

  it('sin fecha de creación no retoma', () => {
    expect(decidirActivacion([{ id: 'a', status: 'unverified', factor_type: 'totp' }], AHORA)).toEqual({ accion: 'nuevo' })
  })
})
