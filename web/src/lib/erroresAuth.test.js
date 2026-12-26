import { describe, expect, it } from 'vitest'
import { CLAVE_CORTA, SIN_CONEXION, textoErrorCodigo, textoErrorContrasena } from './erroresAuth'
import { TEXTO_LIMITE } from './limiteIntentos'

describe('textos de error de recuperar la contraseña', () => {
  it('el código equivocado, vencido o de un email sin cuenta dicen lo mismo', () => {
    const t = textoErrorCodigo({ code: 'otp_expired', message: 'Token has expired or is invalid' })
    expect(t).toMatch(/no es correcto o ya venció/)
    expect(textoErrorCodigo({ message: 'User not found' })).toBe(t)
  })
  it('límite de intentos y falta de red', () => {
    expect(textoErrorCodigo({ code: 'over_request_rate_limit' })).toBe(TEXTO_LIMITE)
    expect(textoErrorCodigo({ name: 'AuthRetryableFetchError' })).toBe(SIN_CONEXION)
    expect(textoErrorContrasena({ message: 'Failed to fetch' })).toBe(SIN_CONEXION)
  })
  it('contraseña repetida, corta y sin segundo factor', () => {
    expect(textoErrorContrasena({ code: 'same_password' })).toMatch(/distinta/)
    expect(textoErrorContrasena({ message: 'Password should be at least 8 characters.' })).toBe(CLAVE_CORTA)
    expect(textoErrorContrasena({ code: 'insufficient_aal' })).toMatch(/app autenticadora/)
  })
})
