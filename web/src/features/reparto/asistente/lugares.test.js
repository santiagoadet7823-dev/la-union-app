import { describe, expect, it } from 'vitest'
import { accesoAsistente } from './acceso'
import { FILAS, PUEBLOS, Z, fila } from './datosDePrueba'
import {
  dudososDe, filtroVacio, nombreParaMostrar, nombrePueblo, normalizarPueblos, pasaFiltro, pertenece, pueblosConPedidos,
  pueblosDeZonas, textoFiltro,
} from './lugares'

const de = (id) => FILAS.find((p) => p.id === id)
const filtro = (extra) => ({ ...filtroVacio(), ...extra })
const quebrachal = filtro({ pueblos: ['El Quebrachal'] })
const entran = (f, pueblos = PUEBLOS) => FILAS.filter((p) => pasaFiltro(p, f, pueblos)).map((p) => p.id)

describe('pueblos', () => {
  it('junta las zonas numeradas en un pueblo y le saca el número', () => {
    const salida = normalizarPueblos([
      { nombre: 'El Quebrachal 1', zonas: ['a'], lat: null, lng: null },
      { nombre: 'El Quebrachal 2', zonas: ['b'], lat: -10, lng: -50 },
      { nombre: '', zonas: ['c'] },
    ])
    expect(salida).toEqual([{ nombre: 'El Quebrachal', zonas: ['a', 'b'], lat: -10, lng: -50 }])
  })

  it('sin la función de la base los arma con las zonas de las filas, sin centro', () => {
    const salida = pueblosDeZonas([de('p1'), de('p2'), de('p8')])
    expect(salida).toEqual([{ nombre: 'El Quebrachal', zonas: ['z-q1', 'z-q2'], lat: null, lng: null }])
  })

  it('entran los de sus zonas y los sin zona a menos de 5 km del centro', () => {
    expect(entran(quebrachal)).toEqual(['p1', 'p2', 'p4', 'p8'])
  })

  it('el ubicado ahí con zona de otro pueblo es dudoso: se dice aparte y se puede sumar', () => {
    expect(pertenece(de('p9'), 'El Quebrachal', PUEBLOS)).toBe('dudoso')
    expect(dudososDe(FILAS, quebrachal, PUEBLOS).map((p) => p.id)).toEqual(['p9'])
    const sumado = filtro({ pueblos: ['El Quebrachal'], sumados: ['p9'] })
    expect(entran(sumado)).toEqual(['p1', 'p2', 'p4', 'p8', 'p9'])
    expect(dudososDe(FILAS, sumado, PUEBLOS)).toEqual([])
  })

  it('el dudoso tiene que cumplir el resto del filtro', () => {
    expect(dudososDe(FILAS, filtro({ pueblos: ['El Quebrachal'], etapa: 'entregado' }), PUEBLOS)).toEqual([])
  })

  it('sin zona y lejos de todo no se adivina', () => {
    const lejos = fila('x', 1, 'Kiosco Lejos', null, { comercio: { name: 'Kiosco Lejos', lat: -10.2, lng: -50 } })
    const sinPunto = fila('y', 2, 'Kiosco Sin Punto', null)
    for (const p of [lejos, sinPunto]) {
      expect(pertenece(p, 'El Quebrachal', PUEBLOS)).toBe('no')
      expect(nombrePueblo(p, PUEBLOS)).toBe('sin pueblo')
    }
  })

  it('sin centros no hay dudosos ni entran los sin zona', () => {
    const sinCentro = pueblosDeZonas(FILAS)
    expect(entran(quebrachal, sinCentro)).toEqual(['p1', 'p2', 'p4'])
    expect(dudososDe(FILAS, quebrachal, sinCentro)).toEqual([])
  })

  it('cuenta los pedidos de cada pueblo, sin los dudosos', () => {
    expect(pueblosConPedidos(FILAS, PUEBLOS)[0]).toEqual({ nombre: 'El Quebrachal', n: 4 })
  })
})

describe('el nombre del pueblo en los textos', () => {
  it.each([
    ['EL QUEBRACHAL', 'El Quebrachal'],
    ['JOAQUIN V. GONZALES', 'Joaquin V. Gonzales'],
    ['RIO DEL VALLE', 'Rio del Valle'],
    ['J.V. GONZALES', 'J.V. Gonzales'],
    ['EL QUEBRACHAL II', 'El Quebrachal II'],
    ['San José del Boquerón', 'San José del Boquerón'],
  ])('%s → %s', (cargado, mostrado) => {
    expect(nombreParaMostrar(cargado)).toBe(mostrado)
  })

  it('cambia lo que se lee, no lo que se compara', () => {
    const pueblos = [{ nombre: 'EL QUEBRACHAL', zonas: ['z-q1', 'z-q2'], lat: null, lng: null }]
    const f = filtro({ pueblos: ['EL QUEBRACHAL'], zonas: [{ pueblo: 'EL QUEBRACHAL', n: 2 }] })
    expect(textoFiltro(f)).toBe('El Quebrachal · El Quebrachal 2')
    expect(nombrePueblo(de('p1'), pueblos)).toBe('El Quebrachal')
    expect(entran(filtro({ pueblos: ['EL QUEBRACHAL'] }), pueblos)).toEqual(['p1', 'p2', 'p4'])
  })
})

describe('filtro', () => {
  it('los lugares suman entre sí y lo demás recorta', () => {
    expect(entran(filtro({ pueblos: ['Gaona', 'Taco Pozo'] }))).toEqual(['p6', 'p7'])
    expect(entran(filtro({ pueblos: ['El Quebrachal'], sinRepartidor: true }))).toEqual(['p2', 'p8'])
    expect(entran(filtro({ repartidores: ['r-paz'] }))).toEqual(['p4'])
    expect(entran(filtro({ etapa: 'no_entregado' }))).toEqual(['p10'])
  })

  it('zona por nombre, por número y por abreviatura', () => {
    expect(entran(filtro({ zonas: [{ pueblo: 'El Quebrachal', n: 2 }] }))).toEqual(['p2'])
    expect(entran(filtro({ zonasNum: [Z.lj.numero] }))).toEqual(['p3', 'p9'])
    expect(entran(filtro({ zonasAbrev: ['gn'] }))).toEqual(['p6'])
  })

  it('el texto de la píldora', () => {
    const nombres = new Map([['r-gab', 'Daniel Medina']])
    expect(textoFiltro(filtro({ pueblos: ['Gaona'], repartidores: ['r-gab'], sinRepartidor: true, etapa: 'en_erp' }), nombres))
      .toBe('Gaona · reparte Daniel Medina · sin repartidor · en el erp')
  })

  it('un filtro nuevo no comparte listas con otro', () => {
    filtroVacio().pueblos.push('Gaona')
    expect(filtroVacio().pueblos).toEqual([])
  })
})

describe('quién usa el asistente de verdad', () => {
  it.each([
    ['superadmin', false, 'real'],
    ['superadmin', true, 'real'],
    ['superadmin', undefined, 'real'],
    ['admin', true, 'real'],
    ['admin', false, 'demo'],
    ['admin', undefined, 'demo'],
    ['encargado', true, 'real'],
    ['encargado', false, 'demo'],
    ['vendedor', true, 'real'],
    ['vendedor', false, 'demo'],
    ['vendedor', undefined, 'demo'],
    ['repartidor', true, 'real'],
    ['repartidor', false, 'demo'],
    ['repartidor', undefined, 'demo'],
    ['marketing', true, 'demo'],
    ['marketing', false, 'demo'],
    ['deposito', true, 'demo'],
    [null, true, 'demo'],
  ])('%s con la empresa %s → %s', (rol, encendido, esperado) => {
    expect(accesoAsistente({ rol, encendido })).toBe(esperado)
  })
})
