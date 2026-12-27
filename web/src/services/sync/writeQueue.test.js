import { beforeEach, describe, expect, it, vi } from 'vitest'

// Regla 19-ter: un rechazo desconocido tapaba la cola casi 4 horas; sin red nada se aparta.
const guardado = new Map()
const hechas = []
let responder = () => ({ error: null })

vi.mock('../persistence', () => ({
  persistence: {
    get: async (k, def) => (guardado.has(k) ? structuredClone(guardado.get(k)) : def),
    getEstricto: async (k, def) => (guardado.has(k) ? structuredClone(guardado.get(k)) : def),
    set: async (k, v) => { guardado.set(k, structuredClone(v)); return true },
  },
}))
vi.mock('../supabase', () => ({
  hasSupabase: true,
  supabase: {
    from: (table) => ({
      upsert: async (payload) => {
        const r = responder({ table, payload })
        if (!r.error) hechas.push(payload.id)
        return r
      },
    }),
  },
}))

const alta = (id) => ({ op_uid: `op-${id}`, op: 'insert', table: 'pedidos', id, payload: { id } })
const enCola = () => (guardado.get('lu-write-queue') || []).map((m) => m.id)
const aislados = () => (guardado.get('lu-write-cuarentena') || []).map((m) => m.id)

let cola
beforeEach(async () => {
  guardado.clear()
  hechas.length = 0
  responder = () => ({ error: null })
  vi.resetModules()
  cola = await import('./writeQueue')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('cola de cambios', () => {
  it('un rechazo de regla de negocio (P0001) se aparta y los de atrás salen', async () => {
    await cola.enqueueMutacion(alta('a'))
    await cola.enqueueMutacion(alta('b'))
    responder = ({ payload }) => (payload.id === 'a' ? { error: { code: 'P0001', message: 'no' } } : { error: null })
    await cola.flushMutaciones()
    expect(hechas).toEqual(['b'])
    expect(aislados()).toEqual(['a'])
    expect(enCola()).toEqual([])
  })

  it('un código desconocido que se repite se aparta a los 20 intentos, no antes', async () => {
    await cola.enqueueMutacion(alta('a'))
    await cola.enqueueMutacion(alta('b'))
    responder = ({ payload }) => (payload.id === 'a' ? { error: { code: 'XX000', message: '?' } } : { error: null })
    for (let i = 0; i < 19; i++) await cola.flushMutaciones()
    expect(enCola()).toEqual(['a', 'b'])
    await cola.flushMutaciones()
    expect(aislados()).toEqual(['a'])
    expect(hechas).toEqual(['b'])
  })

  it('sin señal no suma intentos: nada se aparta por estar desconectado', async () => {
    await cola.enqueueMutacion(alta('a'))
    responder = () => ({ error: { message: 'TypeError: Failed to fetch' } })
    for (let i = 0; i < 60; i++) await cola.flushMutaciones()
    expect(enCola()).toEqual(['a'])
    expect(aislados()).toEqual([])
    responder = () => ({ error: null })
    await cola.flushMutaciones()
    expect(hechas).toEqual(['a'])
  })

  it('muestra los cambios sin subir de una tabla, en orden y sin tocar la cola', async () => {
    await cola.enqueueMutacion(alta('a'))
    await cola.enqueueMutacion({ op_uid: '1', op: 'updateMany', table: 'pedidos', ids: ['a', 'b'], payload: { id_repartidor: 'r1' } })
    await cola.enqueueMutacion({ op_uid: '2', op: 'update', table: 'clientes', id: 'c', payload: {} })
    await cola.enqueueMutacion({ op_uid: '3', op: 'update', table: 'pedidos', id: 'b', payload: { id_repartidor: null } })
    expect(await cola.cambiosPendientesDe('pedidos')).toEqual([
      { ids: ['a', 'b'], payload: { id_repartidor: 'r1' } },
      { ids: ['b'], payload: { id_repartidor: null } },
    ])
    expect(await cola.pendingMutaciones()).toBe(4)
  })
})
