import { describe, expect, it, vi } from 'vitest'

// `guardarLote` importa el cliente de Supabase; acá solo se prueba la traducción del borrador, sin red.
vi.mock('../../../services/supabase', () => ({ supabase: null }))

import { ROLE_COLOR, ROLE_LABEL, esRastreado } from '../../../lib/roles'
import { ORDEN_ROLES, ROL_GRUPO, ROL_UNO, ROLES_ADMIN, ROLES_SUPER, ofreceCatalogo, tituloCrear } from './modelo'
import { camposParaRpc } from './guardarLote'

describe('cada rol está en todas las tablas', () => {
  it.each(ROLES_SUPER)('%s tiene nombre, color, grupo y lugar en el orden', (rol) => {
    expect(ROLE_LABEL[rol]).toBeTruthy()
    expect(ROLE_COLOR[rol]).toMatch(/^var\(--/)
    expect(ROL_UNO[rol]).toBeTruthy()
    expect(ROL_GRUPO[rol]).toBeTruthy()
    expect(ORDEN_ROLES).toContain(rol)
  })
})

describe('rol deposito', () => {
  it('lo crea un admin y no se rastrea', () => {
    expect(ROLES_ADMIN).toContain('deposito')
    expect(esRastreado('deposito')).toBe(false)
  })

  it('no se le ofrece el permiso de catálogo; a un vendedor sí', () => {
    expect(ofreceCatalogo('deposito')).toBe(false)
    expect(ofreceCatalogo('vendedor')).toBe(true)
    expect(ofreceCatalogo('marketing')).toBe(false)
    expect(ofreceCatalogo('')).toBe(false)
  })

  it('el botón de alta no dice «crear depósito»', () => {
    expect(tituloCrear('deposito')).toBe('Crear usuario de depósito')
    expect(tituloCrear('vendedor')).toBe('Crear vendedor')
  })
})

describe('guardar: permisos extra al pasar a deposito', () => {
  const vendedor = { id: 'p1', rol: 'vendedor', permisos: ['catalogo', 'crm'] }

  it('se limpian todos, también los que la pantalla no muestra', () => {
    expect(camposParaRpc(vendedor, { rol: 'deposito' })).toEqual({ rol: 'deposito', permisos: [] })
  })

  it('un cambio de catálogo que quedó en el borrador no se guarda', () => {
    expect(camposParaRpc(vendedor, { rol: 'deposito', catalogo: true })).toEqual({ rol: 'deposito', permisos: [] })
    expect(camposParaRpc({ ...vendedor, permisos: [] }, { rol: 'deposito', catalogo: true })).toEqual({ rol: 'deposito' })
  })

  it('pasar a otro rol no toca los permisos', () => {
    expect(camposParaRpc(vendedor, { rol: 'repartidor' })).toEqual({ rol: 'repartidor' })
  })
})
