/** LAS LECTURAS DEL EQUIPO: siempre de la empresa que se mira, y el historial sólo de quien pregunta. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as lecturas from './datosEquipo'

const base = vi.hoisted(() => ({ pedidas: [] }))

vi.mock('../../services/supabase', () => {
  const consulta = (pedida) => {
    base.pedidas.push(pedida)
    const q = new Proxy({}, {
      get: (_, metodo) => (metodo === 'then'
        ? (bien, mal) => Promise.resolve({ data: [], error: null }).then(bien, mal)
        : (...args) => { pedida.pasos.push([metodo, ...args]); return q }),
    })
    return q
  }
  return { supabase: { from: (tabla) => consulta({ tabla, pasos: [] }), rpc: (funcion, args) => consulta({ funcion, args, pasos: [] }) } }
})

const paso = (pedida, metodo) => pedida.pasos.filter(([m]) => m === metodo).map(([, ...args]) => args)
const PEDIDO = { desde: '2027-03-15', hasta: '2027-03-17', persona: null }

beforeEach(() => { base.pedidas.length = 0 })

describe('las funciones de la base', () => {
  it.each([
    ['ultimo_punto_equipo', () => lecturas.ultimoPunto('emp', '2027-03-17'), { p_desde: '2027-03-17T03:00:00.000Z' }],
    ['asistente_rendimiento', () => lecturas.rendimiento('emp', PEDIDO), { p_desde: '2027-03-15', p_hasta: '2027-03-17', p_persona: null }],
    ['asistente_control_visitas', () => lecturas.controlVisitas('emp', { ...PEDIDO, persona: 'u' }), { p_persona: 'u' }],
    ['asistente_zonas', () => lecturas.zonas('emp'), {}],
    ['asistente_entregas', () => lecturas.entregas('emp', PEDIDO), { p_persona: null }],
    ['asistente_incidentes', () => lecturas.incidentes('emp', { ...PEDIDO, soloGraves: true }), { p_solo_graves: true }],
    ['asistente_incidentes', () => lecturas.incidentes('emp', PEDIDO), { p_solo_graves: false }],
  ])('%s recibe p_empresa', async (funcion, leer, args) => {
    await leer()
    expect(base.pedidas[0]).toMatchObject({ funcion, args: { p_empresa: 'emp', ...args } })
  })
})

describe('las tablas', () => {
  it('los avisos abiertos, los de la empresa y sin resolver', async () => {
    await lecturas.alertasAbiertas('emp')
    const [p] = base.pedidas
    expect(p.tabla).toBe('alertas_equipo')
    expect(paso(p, 'eq')).toEqual([['id_empresa', 'emp']])
    expect(paso(p, 'is')).toEqual([['resuelta_ts', null]])
    expect(paso(p, 'range')).toEqual([[0, 999]])
  })

  it('los de un período, por cuándo empezaron y en hora de Salta', async () => {
    await lecturas.alertasEntre('emp', '2027-03-15', '2027-03-16')
    const [p] = base.pedidas
    expect(paso(p, 'eq')).toEqual([['id_empresa', 'emp']])
    expect(paso(p, 'gte')).toEqual([['desde', '2027-03-15T03:00:00.000Z']])
    expect(paso(p, 'lt')).toEqual([['desde', '2027-03-17T03:00:00.000Z']])
  })

  it('el historial: sólo lo escrito por esa persona en esa empresa', async () => {
    await lecturas.historial('emp', 'u1', '2027-02-15T00:00:00.000Z')
    const [p] = base.pedidas
    expect(p.tabla).toBe('asistente_registro')
    expect(paso(p, 'select')).toEqual([['frase, creado_ts']])
    expect(paso(p, 'eq')).toEqual([['id_empresa', 'emp'], ['id_usuario', 'u1']])
    expect(paso(p, 'in')).toEqual([['origen', ['texto', 'voz']]])
    expect(paso(p, 'not')).toEqual([['frase', 'is', null]])
    expect(paso(p, 'neq')).toEqual([['frase', '']])
    expect(paso(p, 'gte')).toEqual([['creado_ts', '2027-02-15T00:00:00.000Z']])
    expect(paso(p, 'order')).toEqual([['creado_ts', { ascending: false }]])
  })
})
