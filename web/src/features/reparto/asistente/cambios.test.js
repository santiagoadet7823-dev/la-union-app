import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  pendientesDeRecordar, planAsignar, planDeshacer, planSacar, quitadosParaRecordar, sacadosDelDia, superponerQuitados,
  textoMostrar, textoRecordatorio, vistaAsignar,
} from './cambios'
import { FILAS, HOY, PUEBLOS } from './datosDePrueba'

// La cola de verdad, con el almacenamiento y el servidor simulados: el servidor nunca contesta.
const guardado = new Map()
vi.mock('../../../services/persistence', () => ({
  persistence: {
    get: async (k, def) => (guardado.has(k) ? structuredClone(guardado.get(k)) : def),
    getEstricto: async (k, def) => (guardado.has(k) ? structuredClone(guardado.get(k)) : def),
    set: async (k, v) => { guardado.set(k, structuredClone(v)); return true },
  },
}))
vi.mock('../../../services/supabase', () => {
  const sinRed = { error: { message: 'TypeError: Failed to fetch' } }
  const consulta = () => ({
    upsert: async () => sinRed,
    update: () => ({ eq: () => ({ select: async () => sinRed }), in: () => ({ select: async () => sinRed }) }),
  })
  return { hasSupabase: true, supabase: { from: consulta } }
})

const DE_AYER = '2027-03-14'
const quitado = (id, idPedido, extra = {}) => ({
  id, id_empresa: 'emp', id_pedido: idPedido, dia: HOY, motivo: 'no_entro', id_repartidor: null,
  quitado_ts: '2027-03-15T10:00:00.000Z', deshecho_ts: null, ...extra,
})
const de = (id) => FILAS.find((p) => p.id === id)

describe('lo sacado sin señal', () => {
  let datos
  beforeEach(async () => {
    guardado.clear()
    vi.resetModules()
    datos = await import('./datos')
  })

  const verAlVolver = async (leidoDeLaBase = []) => {
    const cola = await datos.quitadosEnCola('emp')
    return sacadosDelDia(superponerQuitados(leidoDeLaBase, cola.altas, cola.cambios), FILAS, HOY)
  }

  it('queda en la cola y se ve igual al volver a entrar', async () => {
    await datos.anotarQuitados([quitado('q1', 'p2'), quitado('q2', 'p3')])
    expect([...(await verAlVolver()).keys()]).toEqual(['p2', 'p3'])
    expect(guardado.get('lu-write-queue')).toHaveLength(1) // una sola entrada para los dos
  })

  it('lo de otra empresa no se mezcla', async () => {
    await datos.anotarQuitados([quitado('q1', 'p2', { id_empresa: 'otra' })])
    expect((await verAlVolver()).size).toBe(0)
  })

  it('deshecho sin señal deja de verse, también si la base todavía lo devuelve', async () => {
    await datos.anotarQuitados([quitado('q1', 'p2')])
    await datos.marcarDeshechos(['q1'], '2027-03-15T11:00:00.000Z')
    expect((await verAlVolver()).size).toBe(0)
    expect((await verAlVolver([quitado('q1', 'p2')])).size).toBe(0)
  })

  it('sacar, deshacer y volver a sacar deja dos renglones y vale el último', async () => {
    await datos.anotarQuitados([quitado('q1', 'p2')])
    await datos.marcarDeshechos(['q1'], '2027-03-15T11:00:00.000Z')
    await datos.anotarQuitados([quitado('q2', 'p2', { motivo: 'otro', quitado_ts: '2027-03-15T12:00:00.000Z' })])
    expect((await verAlVolver()).get('p2')).toMatchObject({ id: 'q2', motivo: 'otro' })
  })

  it('ya subido y todavía en la cola no se duplica', () => {
    expect(superponerQuitados([quitado('q1', 'p2')], [quitado('q1', 'p2')], [])).toHaveLength(1)
  })

  it('el registro que no se puede guardar no rompe nada', async () => {
    await expect(datos.registrar({ id: 'r1' })).resolves.toBeUndefined()
  })
})

describe('sacados', () => {
  it('sólo sin deshacer, del mismo día y sin repartidor', () => {
    const filas = [de('p1'), de('p2'), de('p3'), de('p6')]
    const sacados = sacadosDelDia([
      quitado('a', 'p1'), // tiene repartidor: lo volvieron a asignar
      quitado('b', 'p2'),
      quitado('c', 'p3', { dia: DE_AYER }),
      quitado('d', 'p6', { deshecho_ts: 'x' }),
    ], filas, HOY)
    expect([...sacados.keys()]).toEqual(['p2'])
  })
})

describe('cuántos hay', () => {
  const cuando = { corto: 'lunes 15/03', enFrase: 'el lunes 15/03' }
  const libres = (n) => Array.from({ length: n }, (_, i) => ({ id: String(i), estado: 'Pendiente', id_repartidor: null }))
  const de_alguien = { id: 'x', estado: 'Pendiente', id_repartidor: 'r' }

  it.each([
    [libres(87), 'Lunes 15/03: 87 pedidos, todos sin repartidor.'],
    [libres(1), 'Lunes 15/03: 1 pedido, sin repartidor.'],
    [[...libres(2), de_alguien], 'Lunes 15/03: 3 pedidos, 2 sin repartidor.'],
    [[de_alguien], 'Lunes 15/03: 1 pedido.'],
  ])('lo dice sin repetir el número', (filas, texto) => {
    expect(textoMostrar(filas, null, cuando)).toBe(texto)
  })
})

describe('recordatorio', () => {
  const ayer = (id, idPedido, extra = {}) => quitado(id, idPedido, { dia: DE_AYER, ...extra })

  it('los 7 días anteriores, sin deshacer, sin repartidor y todavía para entregar', () => {
    const lista = [
      ayer('a', 'p2'),
      ayer('b', 'p1'), // con repartidor
      ayer('c', 'p5'), // entregado
      ayer('d', 'p3', { deshecho_ts: 'x' }),
      quitado('e', 'p6'), // de hoy
      quitado('f', 'p7', { dia: '2027-03-07' }), // hace 8 días
      quitado('g', 'p10', { dia: '2027-03-08' }), // hace 7: entra
    ]
    expect(pendientesDeRecordar(lista, FILAS, HOY).map((x) => x.pedido.id)).toEqual(['p2', 'p10'])
    expect(quitadosParaRecordar(lista, HOY).map((q) => q.id_pedido)).toEqual(['p2', 'p1', 'p5', 'p10'])
  })

  it('lo dice en singular, en plural y con varios días o motivos', () => {
    const x = (dia, motivo) => ({ quitado: { dia, motivo } })
    expect(textoRecordatorio([x(DE_AYER, 'no_entro')], HOY)).toBe('Quedó 1 de ayer que no entró en el camión.')
    expect(textoRecordatorio([x(DE_AYER, 'no_entro'), x(DE_AYER, 'no_entro')], HOY)).toBe('Quedaron 2 de ayer que no entraron en el camión.')
    expect(textoRecordatorio([x('2027-03-12', 'falta_mercaderia')], HOY)).toBe('Quedó 1 del viernes 12/03 por falta de mercadería.')
    expect(textoRecordatorio([x(DE_AYER, 'no_entro'), x('2027-03-12', 'otro')], HOY)).toBe('Quedaron 2 de días anteriores que se sacaron del reparto.')
  })
})

describe('asignar y sacar', () => {
  const zona = ['p1', 'p2', 'p4', 'p5', 'p8'].map(de)

  it('cuenta lo que cambia, lo que ya era de él y lo que queda afuera', () => {
    const plan = planAsignar(zona, 'r-gab', new Map([['p8', quitado('a', 'p8')]]))
    expect(plan.cambian.map((p) => p.id)).toEqual(['p2'])
    expect(plan).toMatchObject({ yaSon: 1, otros: 0, afuera: { salieron: 1, entregados: 1, sacados: 1, otros: 0 } })
    expect(vistaAsignar(plan, { destino: 'r-gab', nombre: 'Gabriel Medina', pueblos: PUEBLOS })).toEqual({
      titulo: 'Asignar a Gabriel Medina',
      confirmar: 'Asignar 1',
      lineas: [
        '1 pedido: El Quebrachal.',
        '1 ya es de Gabriel Medina.',
        'Quedan afuera: 1 ya salió, 1 ya entregado, 1 sacado de ese día (no entró en el camión).',
      ],
    })
  })

  it('avisa cuántos cambian de repartidor', () => {
    expect(planAsignar(zona, 'r-paz').otros).toBe(1)
  })

  it('sacar el repartidor no deja afuera a los sacados', () => {
    const plan = planAsignar(zona, 'sin', new Map([['p8', quitado('a', 'p8')]]))
    expect(plan.cambian.map((p) => p.id)).toEqual(['p1'])
    expect(plan.afuera.sacados).toBe(0)
  })

  it('En camino, Entregado y lo ya sacado no se sacan', () => {
    const plan = planSacar(zona, new Map([['p8', quitado('a', 'p8')]]))
    expect(plan.van.map((p) => p.id)).toEqual(['p1', 'p2'])
    expect([plan.enCamino, plan.entregados, plan.yaSacados].map((l) => l.map((p) => p.id))).toEqual([['p4'], ['p5'], ['p8']])
  })

  it('deshacer devuelve cada uno a su repartidor y no pisa lo que cambió después', () => {
    const antes = [
      { id: 'a', estado: 'Pendiente', id_repartidor: null },
      { id: 'b', estado: 'Pendiente', id_repartidor: 'r-paz' },
      { id: 'c', estado: 'Pendiente', id_repartidor: null },
      { id: 'd', estado: 'Pendiente', id_repartidor: null },
    ]
    const actuales = [
      { id: 'a', estado: 'Pendiente', id_repartidor: 'r-gab' },
      { id: 'b', estado: 'Pendiente', id_repartidor: 'r-gab' },
      { id: 'c', estado: 'En camino', id_repartidor: 'r-gab' },
      { id: 'd', estado: 'Pendiente', id_repartidor: 'r-mar' },
    ]
    const { grupos, omitidos } = planDeshacer(antes, actuales, 'r-gab')
    expect(grupos.map(([id, filas]) => [id, filas.map((p) => p.id)])).toEqual([[null, ['a']], ['r-paz', ['b']]])
    expect(omitidos).toBe(2)
  })
})
