import { beforeEach, describe, expect, it, vi } from 'vitest'

// Reglas 19 a 21: la cola de GPS es del teléfono, nunca se borra un punto; la cuenta es "no se pierde ni uno".
const guardado = new Map()
const subidos = []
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
    from: () => ({
      upsert: async (filas) => {
        const r = responder(filas)
        if (!r.error) subidos.push(...filas)
        return r
      },
    }),
  },
}))

const punto = (usuario, i) => ({ id_usuario: usuario, lat: -24, lng: -65, ts: i, client_uid: `${usuario}-${i}` })
const enCola = () => guardado.get('lu-pos-queue') || []
const aislados = () => guardado.get('lu-pos-cuarentena') || []

let cola
beforeEach(async () => {
  guardado.clear()
  subidos.length = 0
  responder = () => ({ error: null })
  vi.resetModules() // usuario actual y candado viven en el módulo
  cola = await import('./queue')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('cola de posiciones', () => {
  it('sin señal no sube nada y no pierde ni un punto', async () => {
    cola.setUsuarioCola('ana')
    for (let i = 0; i < 450; i++) await cola.enqueuePosicion(punto('ana', i))
    responder = () => ({ error: { message: 'TypeError: Failed to fetch' } })
    await cola.flushPosiciones()
    expect(subidos).toHaveLength(0)
    expect(enCola()).toHaveLength(450)
    expect(aislados()).toHaveLength(0)
  })

  it('un rechazo permanente va a cuarentena y el resto sigue subiendo', async () => {
    cola.setUsuarioCola('ana')
    for (let i = 0; i < 450; i++) await cola.enqueuePosicion(punto('ana', i))
    let llamada = 0
    responder = () => (++llamada === 1 ? { error: { code: '42501', message: 'RLS' } } : { error: null })
    await cola.flushPosiciones()
    expect(subidos.length + aislados().length + enCola().length).toBe(450)
    expect(subidos).toHaveLength(250)
    expect(aislados()).toHaveLength(200)
  })

  it('al cambiar de cuenta, los puntos de la otra esperan y suben cuando vuelve', async () => {
    for (let i = 0; i < 3; i++) await cola.enqueuePosicion(punto('ana', i))
    for (let i = 0; i < 2; i++) await cola.enqueuePosicion(punto('beto', i))

    cola.setUsuarioCola('beto')
    await cola.flushPosiciones()
    expect(subidos.map((p) => p.id_usuario)).toEqual(['beto', 'beto'])
    expect(aislados()).toHaveLength(3)
    expect(await cola.pendientesCuarentena()).toBe(3)

    cola.setUsuarioCola('ana')
    await cola.flushPosiciones()
    expect(subidos).toHaveLength(5)
    expect(aislados()).toHaveLength(0)
    expect(enCola()).toHaveLength(0)
    expect(subidos.every((p) => !('_motivo' in p))).toBe(true)
  })
})
