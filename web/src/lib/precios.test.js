import { describe, expect, it } from 'vitest'
import { parseNumero, precioPara, totalesDeCarrito } from './precios'

// Regla 52: el precio se pregunta en un solo lugar; el total del carrito es lo que se guarda como monto del pedido.
const producto = { price: 1000, kg: 1, escalas: [{ desde: 6, precio: 900 }, { desde: 12, precio: 850 }] }

describe('precioPara', () => {
  it('aplica el escalón que corresponde a la cantidad', () => {
    expect(precioPara(producto, 5).precio).toBe(1000)
    expect(precioPara(producto, 6).precio).toBe(900)
    expect(precioPara(producto, 11.5).precio).toBe(900)
    expect(precioPara(producto, 12).precio).toBe(850)
  })

  it('con oferta y escala gana el precio más bajo, no la suma de descuentos', () => {
    const enOferta = { ...producto, oferta: true, precioOferta: 880 }
    expect(precioPara(enOferta, 6)).toMatchObject({ precio: 880, motivo: 'oferta' })
    expect(precioPara(enOferta, 12)).toMatchObject({ precio: 850, motivo: 'escala' })
  })

  it('avisa cuánto falta para el siguiente escalón', () => {
    expect(precioPara(producto, 4).siguiente).toMatchObject({ desde: 6, faltan: 2, precio: 900 })
  })

  it('el total del carrito suma los mismos precios que muestra cada renglón', () => {
    const t = totalesDeCarrito({ a: 12, b: 2 }, (id) => ({ a: producto, b: { price: 50, kg: 0.5 } })[id])
    expect(t.total).toBe(12 * 850 + 2 * 50)
    expect(t.unidades).toBe(14)
    expect(t.kg).toBe(13)
  })
})

describe('parseNumero', () => {
  it('lee decimales con punto y con coma (antes "1450.50" entraba como 145050)', () => {
    expect(parseNumero('1450.50').valor).toBe(1450.5)
    expect(parseNumero('1450,50').valor).toBe(1450.5)
    expect(parseNumero('1.450,50').valor).toBe(1450.5)
    expect(parseNumero('1,450.50').valor).toBe(1450.5)
  })

  it('no adivina los ambiguos', () => {
    expect(parseNumero('1.450')).toMatchObject({ valor: null, ambiguo: true })
    expect(parseNumero('12,500')).toMatchObject({ valor: null, ambiguo: true })
  })
})
