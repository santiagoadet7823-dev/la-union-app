import { describe, expect, it } from 'vitest'
import { anulaSoloGestion, estadoDePedido } from './estadoPedido'

const AHORA = Date.parse('2026-12-27T15:00:00Z')
const hace = (horas) => new Date(AHORA - horas * 3600 * 1000).toISOString()
const conRepartidor = (extra) => ({ estado: 'Pendiente', id_repartidor: 'r1', ...extra })
const clave = (p) => estadoDePedido(p, AHORA).clave

// La misma regla que `crm_pedidos_cliente` (db/129).
describe('estadoDePedido', () => {
  it('con repartidor y bajado al ERP no está en camino', () => {
    expect(clave(conRepartidor({ exportado_ts: hace(1) }))).toBe('pronto_despacho')
    expect(clave(conRepartidor({ exportado_ts: hace(72) }))).toBe('en_erp')
  })

  it('está en camino solo si el repartidor lo marcó', () => {
    expect(clave(conRepartidor({ estado: 'En camino' }))).toBe('en_camino')
    expect(clave(conRepartidor({ estado: 'En camino', exportado_ts: hace(1) }))).toBe('en_camino')
  })

  it('lo ya cerrado no cambia por tener repartidor', () => {
    for (const [estado, esperada] of [['Entregado', 'entregado'], ['No entregado', 'no_entregado'], ['Anulado', 'anulado']]) {
      expect(clave(conRepartidor({ estado, exportado_ts: hace(1) }))).toBe(esperada)
    }
  })

  it('con repartidor y sin bajar sigue pendiente y se puede corregir', () => {
    expect(estadoDePedido(conRepartidor(), AHORA)).toMatchObject({ clave: 'pendiente', corregible: true })
  })

  it('con repartidor manda lo que confirmó el ERP', () => {
    expect(clave(conRepartidor({ exportado_ts: hace(1), erp_estado: 'igual' }))).toBe('erp_igual')
    expect(clave(conRepartidor({ exportado_ts: hace(1), erp_estado: 'modificado' }))).toBe('erp_modificado')
  })
})

// db/126 rechaza con `entrega-solo-repartidor` lo que acá se deja de ofrecer.
describe('anulaSoloGestion', () => {
  it('en reparto, quien no es gestión no puede anular', () => {
    for (const estado of ['En camino', 'Entregado', 'No entregado']) {
      expect(anulaSoloGestion({ estado }, 'vendedor')).toBe(true)
      expect(anulaSoloGestion({ estado }, 'repartidor')).toBe(true)
      for (const rol of ['admin', 'encargado', 'superadmin']) expect(anulaSoloGestion({ estado }, rol)).toBe(false)
    }
  })

  it('un pendiente lo sigue anulando quien lo tomó', () => {
    expect(anulaSoloGestion({ estado: 'Pendiente' }, 'vendedor')).toBe(false)
  })
})
