import { describe, expect, it } from 'vitest'
import { leerRetornoAuth } from './retornoAuth'

describe('leerRetornoAuth', () => {
  it('devuelve el código PKCE', () => {
    expect(leerRetornoAuth('com.launion.app://auth?code=abc123')).toEqual({ code: 'abc123', error: null })
  })

  it('devuelve el error del proveedor', () => {
    expect(leerRetornoAuth('com.launion.app://auth?error=access_denied&error_description=Email+link+is+invalid').error)
      .toBe('Email link is invalid')
    expect(leerRetornoAuth('com.launion.app://auth?error=access_denied').error).toBe('access_denied')
  })

  // V-08: cualquier página o app podía armar este enlace y cambiar la cuenta del teléfono.
  it('ignora los tokens sueltos', () => {
    for (const url of [
      'com.launion.app://auth#access_token=aaa&refresh_token=bbb&token_type=bearer',
      'com.launion.app://auth?access_token=aaa&refresh_token=bbb',
    ]) {
      const r = leerRetornoAuth(url)
      expect(r).toEqual({ code: null, error: null })
      expect(JSON.stringify(r)).not.toContain('aaa')
    }
  })
})
