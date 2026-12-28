/** A dónde lleva cada frase según quién la dice, y qué frases son de Reparto del día. */
import { describe, expect, it } from 'vitest'
import { destinosDe, entenderPantalla, esDeReparto, hayNumero, siONo, sugeridos } from './navegacion'

const claves = (rol, permisos) => destinosDe(rol, permisos).map((d) => d.clave)
const de = (rol) => destinosDe(rol, [])
const ir = (texto, { rol = 'superadmin', actual = 'clientes' } = {}) => entenderPantalla(texto, de(rol), actual)?.clave ?? null

describe('cada persona va sólo a lo que ya ve', () => {
  it('las pantallas salen de la tabla de Gestión, más el mapa y el dashboard', () => {
    expect(claves('superadmin')).toEqual(expect.arrayContaining(['empresas', 'salud', 'reparto', 'mapa', 'dash']))
    expect(claves('admin')).toContain('respaldo')
    expect(claves('admin')).not.toContain('empresas')
    expect(claves('encargado')).not.toContain('respaldo')
    expect(claves('encargado')).toContain('usuarios')
  })

  it.each(['empresas', 'abrí el respaldo', 'llevame a salud del parque'])('«%s» de un encargado: no está en su menú', (frase) => {
    expect(entenderPantalla(frase, de('encargado'), 'pedidos')).toEqual({ sinAcceso: true })
  })

  it('el nombre lo pone la tabla, o la supervisión en la que está', () => {
    expect(entenderPantalla('equipo', de('admin'), 'pedidos')).toEqual({ clave: 'usuarios', nombre: 'Equipo' })
    expect(entenderPantalla('resumen', destinosDe('admin', [], { dash: 'Resumen' }), 'pedidos')).toEqual({ clave: 'dash', nombre: 'Resumen' })
  })
})

describe('las frases, con y sin tildes', () => {
  it.each([
    ['llevame a pedidos', 'pedidos'],
    ['Llévame a Pedidos', 'pedidos'],
    ['abrí clientes', 'clientes'],
    ['abri clientes', 'clientes'],
    ['mapa', 'mapa'],
    ['el mapa, por favor', 'mapa'],
    ['equipo', 'usuarios'],
    ['andá a Reparto del día', 'reparto'],
    ['anda a reparto del dia', 'reparto'],
    ['quiero ver el catálogo', 'catalogo'],
    ['catalogo', 'catalogo'],
    ['ABRÍ ZONAS', 'zonas'],
    ['vamos a reportes', 'reportes'],
    ['invitar por QR', 'invitar'],
    ['revisar repetidos', 'duplicados'],
    ['dashboard', 'dash'],
    ['abrí clintes', 'clientes'],
  ])('«%s» → %s', (frase, clave) => {
    expect(ir(frase)).toBe(clave)
  })

  it.each([
    'mostrame los de Gaona',
    'clientes sin comprar hace 30 días',
    'abrí el 677',
    'qué lleva Gabriel',
    'sacá el pedido 677',
    'ventas de hoy',
    '',
  ])('«%s» no es pedir una pantalla', (frase) => {
    expect(ir(frase)).toBeNull()
  })

  it('en Reparto del día, «mostrame los pedidos» habla de la lista a la vista', () => {
    expect(ir('mostrame los pedidos', { actual: 'reparto' })).toBeNull()
    expect(ir('ver el reparto', { actual: 'reparto' })).toBeNull()
    expect(ir('llevame a pedidos', { actual: 'reparto' })).toBe('pedidos')
    expect(ir('mostrame el mapa', { actual: 'reparto' })).toBe('mapa')
    expect(ir('mostrame los pedidos', { actual: 'clientes' })).toBe('pedidos')
  })
})

describe('las frases de Reparto dichas en otra pantalla', () => {
  it.each([
    'asigná los de Quebrachal a Gabriel',
    'asigna los de quebrachal a gabriel',
    'sacá el 677',
    'saca el 11677, no entró',
    'sin repartidor',
    'los que faltan asignar',
    'los de prioridad',
    'descargar para preparar',
    'cambiale el repartidor al 677',
    'el 677 no va',
    'deshacer',
  ])('«%s» se hace en Reparto del día', (frase) => {
    expect(esDeReparto(frase)).toBe(true)
  })

  it.each([
    'ventas de hoy',
    'clientes sin comprar hace 30 días',
    'precio de la yerba',
    'quiero dar de alta un cliente',
    'pedido 677',
    'el 677',
    'hola',
  ])('«%s» no', (frase) => {
    expect(esDeReparto(frase)).toBe(false)
  })

  it('el número se mira aparte: así no le gana a la búsqueda del pedido', () => {
    for (const texto of ['el 677', '677', 'seis, siete, siete', 'pedido 000845']) expect(hayNumero(texto)).toBe(true)
    for (const texto of ['el 77', 'sin comprar hace 30 días', 'hola']) expect(hayNumero(texto)).toBe(false)
  })
})

describe('la respuesta a «¿Vamos?» y lo que se ofrece', () => {
  it('entiende sí y no escritos', () => {
    for (const texto of ['sí', 'Si', 'dale', 'vamos', 'ok']) expect(siONo(texto)).toBe('si')
    for (const texto of ['no', 'Ahora no', 'mejor no', 'cancelar']) expect(siONo(texto)).toBe('no')
    expect(siONo('mostrame los de Gaona')).toBeNull()
  })

  it('los botones: los de todos los días, sin la pantalla que ya está a la vista', () => {
    expect(sugeridos(de('admin'), 'reportes').map((d) => d.clave)).toEqual(['reparto', 'pedidos', 'clientes', 'mapa'])
    expect(sugeridos(de('admin'), 'reparto').map((d) => d.clave)).toEqual(['pedidos', 'clientes', 'mapa', 'reportes'])
  })
})
