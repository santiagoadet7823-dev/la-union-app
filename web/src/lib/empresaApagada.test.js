import { describe, expect, it } from 'vitest'
import { consultarEmpresaApagada, veredictoEmpresa } from './empresaApagada'

const perfil = { activo: true, rol: 'vendedor', id_empresa: 'e1' }

describe('veredictoEmpresa', () => {
  it('apagada: el perfil se lee y la empresa propia contesta vacía sin error', () => {
    expect(veredictoEmpresa({ perfil, empresa: null })).toBe(true)
  })
  it('activa', () => {
    expect(veredictoEmpresa({ perfil, empresa: { id: 'e1' } })).toBe(false)
  })
  it('sin red o con error no se sabe: nunca aparece por falta de señal', () => {
    expect(veredictoEmpresa({ perfil: null, errorPerfil: { message: 'Failed to fetch' } })).toBeNull()
    expect(veredictoEmpresa({ perfil, empresa: null, errorEmpresa: { message: 'timeout 10000ms' } })).toBeNull()
  })
  it('sin perfil (sesión anónima o caída) no se sabe', () => {
    expect(veredictoEmpresa({ perfil: null, empresa: null })).toBeNull()
  })
  it('el superadmin, la cuenta sin empresa, sin rol o de baja no cuentan', () => {
    for (const cambio of [{ rol: 'superadmin' }, { id_empresa: null }, { rol: null }, { activo: false }]) {
      expect(veredictoEmpresa({ perfil: { ...perfil, ...cambio }, empresa: null })).toBe(false)
    }
  })
})

describe('consultarEmpresaApagada', () => {
  const cliente = (respuestas) => ({
    from: (tabla) => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => { const r = respuestas[tabla]; if (r instanceof Error) throw r; return r } }) }),
    }),
  })

  it('lee el perfil y después la empresa', async () => {
    const r = await consultarEmpresaApagada(cliente({ perfiles: { data: perfil, error: null }, empresas: { data: null, error: null } }), 'u1')
    expect(r).toBe(true)
  })
  it('no consulta la empresa de una cuenta que no tiene', async () => {
    const r = await consultarEmpresaApagada(cliente({ perfiles: { data: { ...perfil, id_empresa: null }, error: null } }), 'u1')
    expect(r).toBe(false)
  })
  it('una excepción es "no se sabe"', async () => {
    expect(await consultarEmpresaApagada(cliente({ perfiles: new Error('boom') }), 'u1')).toBeNull()
  })
})
