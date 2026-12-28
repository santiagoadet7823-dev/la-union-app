/** DE LOS DATOS A LA RESPUESTA, con datos inventados (el repo es público). */
import { describe, expect, it } from 'vitest'
import * as R from './respuestas'

const HOY = '2027-03-17' // miércoles
const hoy = { clave: 'hoy', desde: HOY, hasta: HOY }
const semana = { clave: 'semana', desde: '2027-03-15', hasta: HOY }
const mes = { clave: 'mes', desde: '2027-03-01', hasta: HOY }
const PAZ = { id: 'v-paz', nombre: 'Juan Paz' }
const nombres = new Map([['v-paz', 'Juan Paz'], ['v-vera', 'Agustín Vera']])
/** La hora local de un día, para que las pruebas no dependan de la zona de la máquina. */
const a = (dia, hora = '10:00') => new Date(`${dia}T${hora}:00`).toISOString()

const dia = (d, idVendedor, monto, pedidos, anulados = 0) => ({ dia: d, id_vendedor: idVendedor, monto, pedidos, anulados })
const FILAS = [
  dia('2027-03-11', 'v-paz', 1000, 1),
  dia('2027-03-15', 'v-paz', '2000.40', '2'),
  dia(HOY, 'v-paz', 3000.3, 3, 1),
  dia(HOY, 'v-vera', 5000, 1),
  dia(HOY, 'v-x', 100, 1),
  dia(HOY, 'v-visita', 0, 0),
]

describe('las cantidades van con punto de miles; los números de pedido y los códigos, no', () => {
  it('pedidos, comercios y los que quedan', () => {
    const r = R.ventas([dia(HOY, 'v-paz', 5000000, 1110)], { periodo: hoy, hoy: HOY })
    expect(r.texto).toBe('Hoy (17/03): $ 5.000.000 en 1.110 pedidos.')
    const visitas = R.sinVisitar({
      tocaban: 1040, sin_visitar: 1029, sin_dias: 1200,
      vendedores: [{ id: 'a', nombre: 'Juan Paz', tocaban: 1040, sin_visitar: 1029, lista: Array.from({ length: 15 }, (_, i) => ({ nombre: `C${i}` })) }],
    }, { periodo: hoy, hoy: HOY })
    expect(visitas.texto).toBe('Hoy (17/03): 1.029 comercios sin visitar de 1.040 que tocaban.')
    expect(visitas.lineas).toContain('y 1.021 más.')
    expect(visitas.lineas).toContain('1.200 comercios no tienen días de visita cargados y no entran en la cuenta.')
    const muchos = Array.from({ length: 1500 }, (_, i) => ({ id: `${i}`, codigo: '1234', name: 'Kiosco Sol', loc: '' }))
    expect(R.cualComercio(muchos, 'sol')).toMatchObject({ texto: 'Hay 1.500 comercios con «sol». ¿Cuál?', lineas: ['y 1.494 más. Escribí el nombre más completo o el código.'] })
    expect(R.pedidosDeComercio(muchos[0], [], { hoy: HOY }).texto).toBe('Kiosco Sol (cód. 1234) no tiene pedidos cargados.')
    expect(R.pedido(null, '001520', { hoy: HOY }).texto).toBe('No encontré el pedido 001520.')
  })
})

describe('el nombre de un mes', () => {
  it('terminado va del 1 al último día, y el que corre hasta hoy', () => {
    const nov = { clave: 'mes_dicho', desde: '2026-11-01', hasta: '2026-11-30' }
    expect(R.nombrePeriodo(nov, '2026-12-28')).toBe('Noviembre (01/11 al 30/11)')
    expect(R.nombrePeriodo({ clave: 'mes_dicho', desde: '2026-12-01', hasta: '2026-12-28' }, '2026-12-28')).toBe('Diciembre (01/12 a hoy)')
    expect(R.ventas([], { periodo: nov, hoy: '2026-12-28' }).texto).toBe('Sin ventas en noviembre (01/11 al 30/11).')
  })
})

describe('ventas', () => {
  it('dice el período, el total redondeado como el Dashboard y los anulados', () => {
    const r = R.ventas(FILAS.filter((f) => f.dia === HOY), { periodo: hoy, hoy: HOY })
    expect(r.texto).toBe('Hoy (17/03): $ 8.100 en 5 pedidos.')
    expect(r.lineas).toEqual(['1 anulado, no suma.'])
    expect(r.seguir.map((s) => s.etiqueta)).toEqual(['Por vendedor', 'Por rubro', 'Lo más vendido'])
    expect(r.seguir[2].consulta).toMatchObject({ tipo: 'mas_vendido', periodo: hoy })
  })

  it('con «esta semana» suma desde el lunes y agrega el número del Dashboard', () => {
    expect(R.rangoAPedir(semana, HOY)).toEqual({ desde: '2027-03-11', hasta: HOY })
    const r = R.ventas(FILAS, { periodo: semana, hoy: HOY })
    expect(r.texto).toBe('Esta semana (lunes 15/03 a hoy): $ 10.101 en 7 pedidos.')
    expect(r.lineas).toContain('Últimos 7 días, como en el Dashboard: $ 11.101.')
  })

  it('con «este mes» pide los 30 días que muestra el Dashboard', () => {
    expect(R.rangoAPedir(mes, HOY)).toEqual({ desde: '2027-02-16', hasta: HOY })
    expect(R.ventas(FILAS, { periodo: mes, hoy: HOY }).lineas).toContain('Últimos 30 días, como en el Dashboard: $ 11.101.')
  })

  it('de una persona, y sin ventas', () => {
    expect(R.ventas(FILAS, { periodo: hoy, hoy: HOY, persona: PAZ }).texto).toBe('Juan Paz, hoy (17/03): $ 3.000 en 3 pedidos.')
    const nada = R.ventas([], { periodo: hoy, hoy: HOY })
    expect(nada.texto).toBe('Sin ventas hoy (17/03).')
    expect(nada.seguir).toEqual([])
    expect(R.ventas([], { periodo: hoy, hoy: HOY, persona: PAZ }).texto).toBe('Juan Paz: sin ventas hoy (17/03).')
  })

  it('por vendedor: quién más, quién menos y «Sin nombre» como en el Dashboard', () => {
    const del = FILAS.filter((f) => f.dia === HOY)
    const r = R.vendedores(del, { periodo: hoy, hoy: HOY, nombres })
    expect(r.texto).toBe('Hoy (17/03): vendió más Agustín Vera, $ 5.000 en 1 pedido.')
    expect(r.lineas).toEqual([
      '1. Agustín Vera: $ 5.000 (1 pedido)', '2. Juan Paz: $ 3.000 (3 pedidos)', '3. Sin nombre: $ 100 (1 pedido)', 'Total: $ 8.100 en 5 pedidos.',
    ])
    const menos = R.vendedores(del, { periodo: semana, hoy: HOY, nombres, orden: 'menos' })
    expect(menos.texto).toContain('vendió menos Sin nombre')
    expect(menos.lineas).toContain('Cuentan sólo quienes tomaron pedidos.')
    expect(menos.lineas).toContain('El Dashboard cuenta los últimos 7 días.')
    expect(R.vendedores([], { periodo: hoy, hoy: HOY, nombres }).texto).toBe('Sin ventas hoy (17/03).')
  })

  it('más de ocho vendedores se cortan y se dice cuántos quedan', () => {
    const muchos = Array.from({ length: 11 }, (_, i) => dia(HOY, `v${i}`, 100 + i, 1))
    expect(R.vendedores(muchos, { periodo: hoy, hoy: HOY, nombres }).lineas).toContain('y 3 más.')
  })
})

describe('rubros y marcas', () => {
  const POR = [
    { categoria: 'Bebidas', marca: 'Del Valle', monto: 6000 },
    { categoria: 'Almacén', marca: 'Girasol', monto: 3000 },
    { categoria: 'Manaos 2L', marca: null, monto: 700 },
    { categoria: 'Manaos 500', marca: null, monto: 300 },
  ]
  const pedir = (extra) => R.rubros(POR, { periodo: hoy, hoy: HOY, por: 'categoria', ...extra })

  it('el que más se vendió y la lista', () => {
    const r = pedir({})
    expect(r.texto).toBe('Hoy (17/03): el rubro que más se vendió es Bebidas, $ 6.000.')
    expect(r.lineas.slice(0, 2)).toEqual(['1. Bebidas: $ 6.000', '2. Almacén: $ 3.000'])
    expect(pedir({ por: 'marca' }).texto).toContain('la marca que más se vendió es Del Valle')
    expect(pedir({ orden: 'menos' }).texto).toContain('menos se vendió es Manaos 500')
  })

  it('uno pedido por su nombre, por la marca o por varias categorías', () => {
    expect(pedir({ buscado: 'bebida', por: null }).texto).toBe('Hoy (17/03): $ 6.000 de Bebidas.')
    expect(pedir({ buscado: 'girasol', por: null }).texto).toBe('Hoy (17/03): $ 3.000 de Girasol.')
    expect(pedir({ buscado: 'manaos', por: null }).texto).toBe('Hoy (17/03): $ 1.000 de Manaos 2L y Manaos 500.')
    expect(pedir({ buscado: 'almacen', por: null }).lineas).toContain('Es el 30 % de $ 10.000 vendidos.')
  })

  it('lo que no está no se contesta con el total', () => {
    for (const buscado of ['Ramiro', 'sin bebidas']) {
      const r = pedir({ buscado, por: null })
      expect(r.texto).toBe(`No encontré «${buscado}» en tu equipo ni entre los rubros y marcas vendidos en ese período.`)
      expect(r.resultado).toBe('rechazado')
    }
    expect(pedir({ buscado: 'sin', por: null })).toMatchObject({ texto: 'No entendí «sin».', resultado: 'rechazado' })
  })
})

describe('lo más vendido', () => {
  const productos = Array.from({ length: 20 }, (_, i) => ({ codigo: `${i}`, descripcion: `Artículo ${i + 1}`, cantidad: 2.5, monto: 1000 - i }))
  const datos = { total: 45, monto_total: 12345.6, productos }

  it('ocho por defecto y cuántos quedan', () => {
    const r = R.masVendido({ ...datos, productos: productos.slice(0, 8) }, { periodo: hoy, hoy: HOY })
    expect(r.texto).toBe('Hoy (17/03): lo más vendido es Artículo 1.')
    expect(r.lineas[0]).toBe('1. Artículo 1: 2,5 u. · $ 1.000')
    expect(r.lineas).toContain('y 37 productos más.')
    expect(r.lineas).toContain('Total vendido: $ 12.346.')
  })

  it('si pidió veinte van los veinte', () => {
    const r = R.masVendido(datos, { periodo: hoy, hoy: HOY, limite: 20, orden: 'menos', persona: PAZ })
    expect(r.texto).toBe('Hoy (17/03): lo menos vendido de Juan Paz es Artículo 1.')
    expect(r.lineas.filter((l) => /^\d+\. /.test(l))).toHaveLength(20)
    expect(r.lineas).toContain('Cuentan sólo los productos que se vendieron al menos una vez.')
  })

  it('sin ventas', () => {
    expect(R.masVendido({ total: 0, monto_total: 0, productos: [] }, { periodo: hoy, hoy: HOY }).texto).toBe('Sin ventas de productos hoy (17/03).')
  })
})

describe('lo que la app no tiene', () => {
  it.each([
    ['stock', 'El stock no está en la app.'],
    ['cobranzas', 'Las cobranzas no están en la app.'],
    ['sueldos', 'Los sueldos y comisiones no están en la app.'],
  ])('%s: se dice, sin cifras ni botones', (dato, texto) => {
    expect(R.noEstaEnLaApp(dato)).toEqual({ texto, lineas: [], seguir: [], resultado: 'rechazado' })
  })
})

describe('un pedido', () => {
  const fila = {
    id: 'p1', numero: '000677', estado: 'Pendiente', monto_total: 1500.5, created_at: a('2027-03-15', '10:32'), fecha_entrega: '2027-03-18',
    cliente: { id: 'c1', codigo: '12', nombre_comercio: 'Almacén La Loma', localidad: 'Gaona' },
    vendedor: { nombre: 'Juan Paz' },
  }

  it('dice en qué anda, sin emojis ni «se puede corregir»', () => {
    const r = R.pedido(fila, '000677', { hoy: HOY })
    expect(r.texto).toBe('Pedido 000677: Pendiente.')
    expect(r.lineas).toEqual(['Almacén La Loma (cód. 12) · Gaona', '$ 1.501 · tomado el 15/03 a las 10:32 por Juan Paz.', 'Entrega pedida: 18/03.'])
    expect(r.seguir[0]).toMatchObject({ etiqueta: 'Pedidos de este comercio', consulta: { tipo: 'cliente', comercio: { id: 'c1', name: 'Almacén La Loma' } } })
    expect(R.pedido({ ...fila, estado: 'Entregado' }, '000677', { hoy: HOY }).texto).toBe('Pedido 000677: Entregado.')
    expect(R.pedido({ ...fila, erp_estado: 'igual' }, '000677', { hoy: HOY }).texto).toBe('Pedido 000677: Confirmado por el ERP.')
    expect(R.pedido({ ...fila, estado: 'Anulado' }, '000677', { hoy: HOY }).texto).toBe('Pedido 000677: Anulado.')
  })

  it('el que no está', () => {
    expect(R.pedido(null, '000999', { hoy: HOY })).toMatchObject({ texto: 'No encontré el pedido 000999.', resultado: 'rechazado' })
  })
})

const COMERCIOS = [
  { id: 'c1', codigo: '12', name: 'Almacén La Loma', loc: 'Gaona' },
  { id: 'c2', codigo: '0130', name: 'Kiosco La Loma', loc: 'Gaona' },
  { id: 'c3', codigo: '200', name: 'Despensa 130', loc: '' },
  { id: 'c4', codigo: null, name: 'Supermercado Olmo', loc: 'El Quemado' },
]

describe('un comercio', () => {
  const ids = (buscado) => R.buscarComercios(COMERCIOS, buscado).map((c) => c.id)

  it('el código exacto gana; si no, las palabras; si no, lo parecido', () => {
    expect(ids('130')).toEqual(['c2'])
    expect(ids('la loma')).toEqual(['c1', 'c2'])
    expect(ids('kiosco loma')).toEqual(['c2'])
    expect(ids('supermercdo olmo')).toEqual(['c4'])
    expect(ids('nadie')).toEqual([])
  })

  it('con varios pregunta, hasta seis botones', () => {
    const muchos = Array.from({ length: 9 }, (_, i) => ({ id: `m${i}`, codigo: `${i + 1}`, name: 'Kiosco Sol', loc: '' }))
    const r = R.cualComercio(muchos, 'sol')
    expect(r.texto).toBe('Hay 9 comercios con «sol». ¿Cuál?')
    expect(r.seguir).toHaveLength(6)
    expect(r.seguir[0].etiqueta).toBe('Kiosco Sol (1)')
    expect(r.lineas).toEqual(['y 3 más. Escribí el nombre más completo o el código.'])
    expect(r.resultado).toBe('pregunto')
  })

  it('dos iguales sin código ni localidad no repiten la etiqueta', () => {
    const r = R.cualComercio([{ id: 'a', name: 'Sol' }, { id: 'b', name: 'Sol' }], 'sol')
    expect(new Set(r.seguir.map((s) => s.etiqueta)).size).toBe(2)
  })

  it('cuándo compró por última vez, salteando los anulados', () => {
    const r = R.pedidosDeComercio(COMERCIOS[0], [
      { numero: '000900', estado: 'Anulado', monto_total: 50, created_at: a('2027-03-16') },
      { numero: '000880', estado: 'Entregado', monto_total: 900, created_at: a('2027-03-09') },
    ], { hoy: HOY })
    expect(r.texto).toBe('Almacén La Loma (cód. 12) compró por última vez el 09/03 (hace 8 días), $ 900.')
    expect(r.lineas).toEqual(['000900 · 16/03 · $ 50 · Anulado', '000880 · 09/03 · $ 900 · Entregado'])
  })

  it('sin pedidos, todos anulados, con fecha pedida, sin señal y no encontrado', () => {
    expect(R.pedidosDeComercio(COMERCIOS[3], [], { hoy: HOY }).texto).toBe('Supermercado Olmo no tiene pedidos cargados.')
    const anulado = [{ numero: '000001', estado: 'Anulado', monto_total: 1, created_at: a(HOY) }]
    expect(R.pedidosDeComercio(COMERCIOS[3], anulado, { hoy: HOY, conFecha: true })).toMatchObject({
      texto: 'Supermercado Olmo: su único pedido está anulado.',
      lineas: [expect.any(String), 'No filtro por fecha: son sus últimos pedidos.'],
    })
    expect(R.comercioSinSenal(COMERCIOS[0])).toMatchObject({ texto: 'Almacén La Loma (cód. 12) · Gaona.', lineas: ['Sin señal: no pude leer sus pedidos.'] })
    const no = R.sinComercio('juan', [PAZ], { hoy: HOY })
    expect(no.texto).toBe('No encontré ningún comercio con «juan».')
    expect(no.seguir[0]).toMatchObject({ etiqueta: 'Ventas de Juan Paz hoy', consulta: { tipo: 'ventas', persona: PAZ, periodo: hoy } })
    expect(R.sinComercio('', [], { hoy: HOY }).resultado).toBe('pregunto')
  })
})

describe('el primer pedido del día', () => {
  const fila = (idVendedor, nombre, hora, numero, comercio) => ({
    id_vendedor: idVendedor, created_at: a(HOY, hora), numero, cliente: { nombre_comercio: comercio }, vendedor: { nombre },
  })
  const DEL_DIA = [
    fila('v-vera', 'Agustín Vera', '08:05', '000001', 'Kiosco La Loma'),
    fila('v-paz', 'Juan Paz', '08:40', '000002', 'Almacén La Loma'),
    fila('v-vera', 'Agustín Vera', '09:00', '000003', 'Supermercado Olmo'),
  ]

  it('el de cada uno, con hora, comercio, número y cuántos lleva', () => {
    const r = R.primero(DEL_DIA, { periodo: hoy, hoy: HOY })
    expect(r.texto).toBe('Hoy (17/03): el primero fue Agustín Vera, a las 08:05.')
    expect(r.lineas).toEqual([
      'Agustín Vera: 08:05 · Kiosco La Loma · 000001 · 2 pedidos',
      'Juan Paz: 08:40 · Almacén La Loma · 000002 · 1 pedido',
      'La hora es la del primer pedido tomado.',
    ])
  })

  it('el de una persona, y el que no tiene', () => {
    expect(R.primero(DEL_DIA, { periodo: hoy, hoy: HOY, persona: PAZ }).texto).toBe('Juan Paz arrancó hoy (17/03) a las 08:40.')
    expect(R.primero([], { periodo: hoy, hoy: HOY, persona: PAZ }).texto).toBe('Juan Paz no tiene pedidos hoy (17/03).')
    expect(R.primero([], { periodo: hoy, hoy: HOY }).texto).toBe('Sin pedidos hoy (17/03).')
    expect(R.primero([], { periodo: semana, hoy: HOY }).resultado).toBe('rechazado')
  })
})

describe('sin comprar', () => {
  const dormido = (id, dias) => ({ id_cliente: id, dias_sin_comprar: dias })

  it('cuenta sólo los comercios vigentes', () => {
    const r = R.sinComprar([dormido('c1', 45), dormido('archivado', 90), dormido('c4', 31)], COMERCIOS, { dias: 30 })
    expect(r.texto).toBe('2 comercios sin comprar hace 30 días o más.')
    expect(r.lineas.slice(0, 2)).toEqual(['Almacén La Loma · Gaona · hace 45 días', 'Supermercado Olmo · El Quemado · hace 31 días'])
  })

  it('con el tope de la base dice «o más»', () => {
    const lista = Array.from({ length: 500 }, (_, i) => ({ id: `n${i}`, name: `Comercio ${i}`, loc: '' }))
    const r = R.sinComprar(lista.map((c) => dormido(c.id, 40)), lista, { dias: 30 })
    expect(r.texto).toBe('500 o más comercios sin comprar hace 30 días o más.')
    expect(r.lineas).toContain('y 492 más.')
  })

  it('ninguno', () => {
    expect(R.sinComprar([], COMERCIOS, { dias: 60 }).texto).toBe('Ningún comercio lleva 60 días o más sin comprar.')
  })
})

describe('sin visitar', () => {
  const lista = (n) => Array.from({ length: n }, (_, i) => ({ codigo: `${i}`, nombre: `Comercio ${i}`, localidad: 'Gaona' }))
  const DATOS = {
    tocaban: 40, visitados: 15, sin_visitar: 25, sin_dias: 3,
    vendedores: [
      { id: 'v-paz', nombre: 'Juan Paz', tocaban: 30, visitados: 10, sin_visitar: 20, lista: lista(15) },
      { id: 'v-vera', nombre: 'Agustín Vera', tocaban: 10, visitados: 5, sin_visitar: 5, lista: lista(5) },
    ],
  }
  const NOTA = '3 comercios no tienen días de visita cargados y no entran en la cuenta.'

  it('por vendedor, con un botón para ver la lista de cada uno', () => {
    const r = R.sinVisitar(DATOS, { periodo: semana, hoy: HOY })
    expect(r.texto).toBe('Esta semana (lunes 15/03 a hoy): 25 comercios sin visitar de 40 que tocaban.')
    expect(r.lineas).toEqual(['Juan Paz: 20 de 30', 'Agustín Vera: 5 de 10', NOTA])
    expect(r.seguir[0]).toMatchObject({ etiqueta: 'Los de Juan Paz', consulta: { tipo: 'sin_visitar', periodo: semana, persona: PAZ } })
  })

  it('de una persona: la lista, y el resto contado sobre el total y no sobre lo que llegó', () => {
    const r = R.sinVisitar({ ...DATOS, sin_dias: 0, tocaban: 30, sin_visitar: 20, vendedores: [DATOS.vendedores[0]] }, { periodo: hoy, hoy: HOY, persona: PAZ })
    expect(r.texto).toBe('Juan Paz, hoy (17/03): 20 comercios sin visitar de 30 que tocaban.')
    expect(r.lineas).toHaveLength(9)
    expect(r.lineas[0]).toBe('Comercio 0 · Gaona')
    expect(r.lineas[8]).toBe('y 12 más.')
  })

  it('nadie tocaba, o se visitaron todos', () => {
    expect(R.sinVisitar({ tocaban: 0, sin_visitar: 0, sin_dias: 1, vendedores: [] }, { periodo: hoy, hoy: HOY })).toMatchObject({
      texto: 'No tocaba visitar a nadie hoy (17/03).',
      lineas: ['1 comercio no tiene días de visita cargados y no entra en la cuenta.'],
    })
    expect(R.sinVisitar({ tocaban: 8, sin_visitar: 0, vendedores: [] }, { periodo: hoy, hoy: HOY }).texto).toBe('Hoy (17/03): se visitaron los 8 comercios que tocaban.')
  })
})

describe('precios', () => {
  const articulo = (codigo, name, price, extra = {}) => ({ id: codigo, codigo, name, price, marca: null, oferta: false, precioOferta: null, escalas: [], descontinuado: false, ...extra })
  const PRODUCTOS = [
    articulo('0041', 'GASEOSA COLA 2,25 LT', 2500),
    articulo('42', 'Gaseosa cola 500 cc', 900),
    articulo('50', 'Yerba Del Norte 1kg', 4000, { oferta: true, precioOferta: 3600 }),
    articulo('51', 'Yerba Del Norte 500g', 2100.5, { escalas: [{ desde: 6, precio: 2000 }, { desde: 12, precio: 1900 }] }),
    articulo('60', 'Galletita surtida', 800, { marca: 'La Loma' }),
    articulo('61', 'Aceite viejo 900 ml', 1000, { descontinuado: true }),
    articulo('70', 'Té en saquitos', 700),
  ]
  const precio = (buscado, extra) => R.precios(PRODUCTOS, { buscado, ...extra })

  it('por código o por las palabras de la descripción y la marca', () => {
    expect(precio('41').texto).toBe('GASEOSA COLA 2,25 LT: $ 2.500.')
    expect(precio('cola 2 litros').texto).toBe('GASEOSA COLA 2,25 LT: $ 2.500.')
    expect(precio('galletitas la loma').texto).toBe('Galletita surtida: $ 800.')
    expect(precio('te').texto).toBe('Té en saquitos: $ 700.')
    expect(precio('gaseosa cola').texto).toBe('2 artículos con «gaseosa cola».')
  })

  it('con oferta o por cantidad, lo dice', () => {
    expect(precio('yerba 1 kilo').lineas).toEqual(['En oferta (lista $ 4.000).'])
    expect(precio('yerba 500').lineas).toEqual(['Por cantidad, desde 6: $ 2.000 · desde 12: $ 1.900.'])
    expect(precio('yerba 500').texto).toBe('Yerba Del Norte 500g: $ 2.100,5.')
    expect(precio('yerba', { oferta: true }).lineas).toEqual([
      'Yerba Del Norte 1kg: $ 3.600 (en oferta, lista $ 4.000)',
      'Yerba Del Norte 500g: $ 2.100,5 · desde 6: $ 2.000 · desde 12: $ 1.900',
    ])
    expect(precio('galletita', { oferta: true }).texto).toBe('No hay ofertas en «galletita».')
  })

  it('dado de baja no es «no existe»', () => {
    expect(precio('aceite viejo').texto).toBe('Aceite viejo 900 ml está dado de baja.')
    expect(precio('aceite de oliva')).toMatchObject({ texto: 'No encontré ningún artículo con «aceite de oliva».', resultado: 'rechazado' })
    expect(precio('').resultado).toBe('pregunto')
    expect(precio('41', { conFecha: true }).lineas).toEqual(['No guardo precios anteriores: es el de hoy.'])
  })

  it('qué ofertas hay: los vigentes en oferta, y cuántos quedan', () => {
    expect(precio('', { oferta: true })).toMatchObject({ texto: '1 artículo en oferta.', lineas: ['Yerba Del Norte 1kg: $ 3.600 (en oferta, lista $ 4.000)'] })
    const muchos = Array.from({ length: 11 }, (_, i) => articulo(`8${i}`, `Fideo ${i}`, 100, { oferta: true, precioOferta: 90 }))
    const r = R.precios([...muchos, articulo('99', 'De baja', 100, { oferta: true, precioOferta: 1, descontinuado: true })], { buscado: '', oferta: true })
    expect(r.texto).toBe('11 artículos en oferta.')
    expect(r.lineas).toHaveLength(9)
    expect(r.lineas[8]).toBe('y 3 más.')
    expect(R.precios([], { buscado: '', oferta: true }).texto).toBe('No hay artículos en oferta.')
  })

  it('más de ocho: se dice cuántos quedan', () => {
    const muchos = Array.from({ length: 12 }, (_, i) => articulo(`9${i}`, `Fideo ${i}`, 100))
    const r = R.precios(muchos, { buscado: 'fideos' })
    expect(r.texto).toBe('12 artículos con «fideos».')
    expect(r.lineas[8]).toBe('y 4 más. Escribí un nombre más exacto.')
  })
})
