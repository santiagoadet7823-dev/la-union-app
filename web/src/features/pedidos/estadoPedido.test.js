import { describe, expect, it } from 'vitest'
import { anulaSoloGestion } from './estadoPedido'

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
