import { describe, expect, it } from 'vitest'
import fixture from '../../../../scripts/fixtures/dia-de-reparto.json'
import {
  agruparPorZona, cargaPorRepartidor, contarEtapas, diaDeReparto, elegibleReparto, etapaDe, ETAPAS,
  faltanAsignar, filtroDelDia, filtroEntreDias, inicioEnSalta, nombreZona, rangoAtrasados,
  resumenRepartidores, sinFecha, sumarDias, superponerAsignaciones,
} from './etapas'

const pedido = (id, extra) => ({ id, estado: 'Pendiente', id_repartidor: null, exportado_ts: null, ...extra })

describe('diaDeReparto', () => {
  // Los mismos casos que prueba `dia_de_reparto` (db/130).
  for (const c of fixture.casos) {
    it(c.que, () => expect(diaDeReparto(c)).toBe(c.dia))
  }

  it('la ventana que se le pide a la base cubre lo mismo que la regla', () => {
    for (const c of fixture.casos.filter((x) => !x.fecha_entrega)) {
      const toma = Date.parse(c.created_at)
      expect(toma).toBeGreaterThanOrEqual(Date.parse(inicioEnSalta(sumarDias(c.dia, -1))))
      expect(toma).toBeLessThan(Date.parse(inicioEnSalta(c.dia)))
    }
  })

  it('marca lo que no tiene fecha', () => {
    expect(sinFecha({ fecha_entrega: null })).toBe(true)
    expect(sinFecha({ fecha_entrega: '2026-12-29' })).toBe(false)
  })
})

describe('filtros de la consulta', () => {
  it('un día: con esa fecha, o sin fecha y tomado el día anterior en Salta', () => {
    expect(filtroDelDia('2027-01-01')).toBe(
      'fecha_entrega.eq.2027-01-01,and(fecha_entrega.is.null,created_at.gte."2026-12-31T03:00:00.000Z",created_at.lt."2027-01-01T03:00:00.000Z")',
    )
  })

  it('un rango de días', () => {
    expect(filtroEntreDias('2026-12-21', '2026-12-27')).toBe(
      'and(fecha_entrega.gte.2026-12-21,fecha_entrega.lte.2026-12-27),and(fecha_entrega.is.null,created_at.gte."2026-12-20T03:00:00.000Z",created_at.lt."2026-12-27T03:00:00.000Z")',
    )
  })

  it('atrasados: desde el arranque, con tope de 7 días, hasta ayer', () => {
    expect(rangoAtrasados(null, '2026-12-28')).toBeNull()
    expect(rangoAtrasados('2026-12-28', '2026-12-28')).toBeNull()
    expect(rangoAtrasados('2027-01-05', '2026-12-28')).toBeNull()
    expect(rangoAtrasados('2026-12-26', '2026-12-28')).toEqual({ desde: '2026-12-26', hasta: '2026-12-27' })
    expect(rangoAtrasados('2026-11-01', '2026-12-28')).toEqual({ desde: '2026-12-21', hasta: '2026-12-27' })
  })
})

describe('etapas', () => {
  it('cada estado cae en su etapa', () => {
    expect(etapaDe(pedido('a'))).toBe('cargado')
    expect(etapaDe(pedido('a', { exportado_ts: '2026-12-28T10:00:00Z' }))).toBe('en_erp')
    expect(etapaDe(pedido('a', { estado: 'En camino' }))).toBe('en_camino')
    expect(etapaDe(pedido('a', { estado: 'Entregado' }))).toBe('entregado')
    expect(etapaDe(pedido('a', { estado: 'No entregado' }))).toBe('no_entregado')
    expect(etapaDe(pedido('a', { estado: 'Anulado' }))).toBeNull()
  })

  it('la suma de las etapas da el total', () => {
    const filas = [
      pedido('a'), pedido('b'), pedido('c', { exportado_ts: 'x' }), pedido('d', { estado: 'En camino' }),
      pedido('e', { estado: 'Entregado' }), pedido('f', { estado: 'No entregado' }),
    ]
    const cuentas = contarEtapas(filas)
    expect(ETAPAS.reduce((s, e) => s + cuentas[e.k], 0)).toBe(cuentas.total)
    expect(cuentas).toMatchObject({ cargado: 2, en_erp: 1, en_camino: 1, entregado: 1, no_entregado: 1, total: 6 })
  })

  it('lo que está En camino o Entregado no se reasigna', () => {
    expect(elegibleReparto(pedido('a', { estado: 'En camino' }))).toBe(false)
    expect(elegibleReparto(pedido('a', { estado: 'Entregado' }))).toBe(false)
    expect(elegibleReparto(pedido('a'))).toBe(true)
    expect(elegibleReparto(pedido('a', { estado: 'No entregado' }))).toBe(true)
    expect(elegibleReparto(pedido('a', { sinSubir: true }))).toBe(false)
  })

  it('cuenta como faltante solo lo elegible sin repartidor', () => {
    const filas = [pedido('a'), pedido('b', { id_repartidor: 'r1' }), pedido('c', { estado: 'Entregado' })]
    expect(faltanAsignar(filas).map((p) => p.id)).toEqual(['a'])
  })
})

describe('zonas y repartidores', () => {
  const zona = (numero, nombre) => ({ id: nombre, numero, nombre, abrev: null })

  it('agrupa por zona, en orden de número, con "Sin zona" al final', () => {
    const filas = [
      pedido('a'), pedido('b', { zona: zona(10, 'Diez') }), pedido('c', { zona: zona(2, 'Dos') }),
      pedido('d', { zona: zona(null, 'Sin número') }), pedido('e', { zona: zona(2, 'Dos') }),
    ]
    const grupos = agruparPorZona(filas)
    expect(grupos.map((g) => nombreZona(g.zona))).toEqual(['#2 · Dos', '#10 · Diez', 'Sin número', 'Sin zona'])
    expect(grupos[0].pedidos.map((p) => p.id)).toEqual(['c', 'e'])
  })

  it('dice quién lleva un grupo partido, con lo sin repartidor al final', () => {
    const grupo = { pedidos: [pedido('a'), pedido('b', { id_repartidor: 'r2' }), pedido('c', { id_repartidor: 'r1' }), pedido('d', { id_repartidor: 'r1' })] }
    expect(resumenRepartidores(grupo, new Map([['r1', 'Ana'], ['r2', 'Beto']]))).toEqual([
      { id: 'r1', n: 2, nombre: 'Ana' }, { id: 'r2', n: 1, nombre: 'Beto' }, { id: null, n: 1, nombre: null },
    ])
  })

  it('la carga incluye a los activos con 0 y a quien ya no está activo', () => {
    const filas = [pedido('a', { id_repartidor: 'r3', repartidor: { id: 'r3', nombre: 'Carla' } }), pedido('b', { id_repartidor: 'r1' }), pedido('c')]
    expect(cargaPorRepartidor(filas, [{ id: 'r1', nombre: 'Ana' }, { id: 'r2', nombre: 'Beto' }])).toEqual([
      { id: 'r1', nombre: 'Ana', n: 1, activo: true },
      { id: 'r2', nombre: 'Beto', n: 0, activo: true },
      { id: 'r3', nombre: 'Carla', n: 1, activo: false },
    ])
  })
})

describe('superponerAsignaciones', () => {
  const asignar = (ids, idRepartidor) => ({ ids, payload: { id_repartidor: idRepartidor } })

  it('pone encima lo que la base no tiene todavía; la última asignación gana', () => {
    const filas = [pedido('a', { id_repartidor: 'r0', repartidor: { id: 'r0', nombre: 'Viejo' } }), pedido('b'), pedido('c')]
    const salida = superponerAsignaciones(filas, [asignar(['a', 'b'], 'r1'), asignar(['b'], 'r2'), { ids: ['c'], payload: { estado: 'En camino' } }])
    expect(salida.map((p) => p.id_repartidor)).toEqual(['r1', 'r2', null])
    expect(salida[0].repartidor).toBeNull()
    expect(salida[2]).toBe(filas[2])
  })

  it('también saca el repartidor', () => {
    expect(superponerAsignaciones([pedido('a', { id_repartidor: 'r1' })], [asignar(['a'], null)])[0].id_repartidor).toBeNull()
  })

  it('sin nada que cambiar devuelve el mismo array', () => {
    const filas = [pedido('a', { id_repartidor: 'r1' })]
    expect(superponerAsignaciones(filas, [asignar(['a'], 'r1'), asignar(['z'], 'r2')])).toBe(filas)
  })
})
