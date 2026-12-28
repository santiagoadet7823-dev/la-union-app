/** De qué lado va el botón, y cuándo un gesto es arrastre y cuándo un toque. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { costado, esArrastre, guardarLados, ladoDe, ladoSegun, leerLados, UMBRAL_ARRASTRE } from './boton'
import { crearTienda, ladoActual, rinconDe } from './tienda'

function almacen() {
  const datos = new Map()
  return { getItem: (k) => datos.get(k) ?? null, setItem: (k, v) => datos.set(k, String(v)) }
}

beforeEach(() => vi.stubGlobal('localStorage', almacen()))

describe('arrastre contra toque', () => {
  it('un toque con la mano temblorosa no mueve el botón', () => {
    expect(esArrastre(0, 0)).toBe(false)
    expect(esArrastre(7, -6)).toBe(false)
    expect(esArrastre(UMBRAL_ARRASTRE, 0)).toBe(false)
  })

  it('pasado el umbral es arrastre, en cualquier dirección', () => {
    expect(esArrastre(UMBRAL_ARRASTRE + 1, 0)).toBe(true)
    expect(esArrastre(-9, 9)).toBe(true)
    expect(esArrastre(-200, 0)).toBe(true)
  })

  it('el lado sale de dónde se lo suelta', () => {
    expect(ladoSegun(10, 360)).toBe('izq')
    expect(ladoSegun(300, 360)).toBe('der')
    expect(ladoSegun(180, 360)).toBe('der')
  })
})

describe('de qué lado va', () => {
  it('sin nada guardado: a la derecha, y en el mapa a la izquierda', () => {
    expect(ladoDe({}, 'general')).toBe('der')
    expect(ladoDe({}, 'mapa')).toBe('izq')
    expect(ladoDe({ general: 'arriba' }, 'general')).toBe('der')
  })

  it('el lado elegido queda guardado en el equipo, cada rincón por su lado', () => {
    guardarLados({ general: 'izq' })
    expect(leerLados()).toEqual({ general: 'izq' })
    expect(ladoDe(leerLados(), 'general')).toBe('izq')
    expect(ladoDe(leerLados(), 'mapa')).toBe('izq')
  })

  it('con el almacenamiento roto o sin él no falla', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('no') }, setItem: () => { throw new Error('no') } })
    expect(leerLados()).toEqual({})
    expect(() => guardarLados({ general: 'izq' })).not.toThrow()
  })

  it('cambiarlo en el mapa no cambia el de las demás pantallas, y al revés', () => {
    const tienda = crearTienda()
    const id = {}
    tienda.ponerLugar(id, { clave: 'mapa', nombre: 'Mapa', rincon: 'mapa', ir: () => {} })
    expect(ladoActual(tienda.leer())).toBe('izq')
    tienda.ponerLado('der')
    expect(ladoActual(tienda.leer())).toBe('der')
    tienda.ponerLugar(id, { clave: 'clientes', nombre: 'Clientes', rincon: 'general', ir: () => {} })
    expect(ladoActual(tienda.leer())).toBe('der')
    tienda.ponerLado('izq')
    tienda.ponerLugar(id, { clave: 'mapa', nombre: 'Mapa', rincon: 'mapa', ir: () => {} })
    expect(ladoActual(tienda.leer())).toBe('der')
    expect(crearTienda().leer().lados).toEqual({ mapa: 'der', general: 'izq' })
  })

  it('la pestaña Ruta de la jornada cuenta como mapa', () => {
    const tienda = crearTienda()
    const sacar = tienda.enMapa()
    expect(rinconDe(tienda.leer())).toBe('mapa')
    sacar()
    expect(rinconDe(tienda.leer())).toBe('general')
  })

  it('el borde: en el escritorio pasa la barra lateral y en el mapa no queda sobre los controles', () => {
    expect(costado({ lado: 'izq', margenIzq: 72 }).left).toContain('84px')
    expect(costado({ lado: 'der', columnaDerecha: 56 }).right).toContain('68px')
    expect(costado({ lado: 'der' }).right).toContain('12px')
  })
})
