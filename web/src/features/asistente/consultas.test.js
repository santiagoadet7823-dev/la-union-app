/**
 * DE UNA FRASE A UNA CONSULTA: las preguntas de todos los días, las que son de Reparto y las que no
 * hay que contestar. Personas y comercios inventados (el repo es público).
 */
import { describe, expect, it } from 'vitest'
import { entenderConsulta, pideCambio } from './consultas'

const HOY = '2027-03-17' // miércoles
const PERSONAS = [
  { id: 'v-paz', nombre: 'Juan Paz', rol: 'vendedor' },
  { id: 'v-per', nombre: 'Juan Pérez', rol: 'vendedor' },
  { id: 'v-agu', nombre: 'Agustín Vera', rol: 'vendedor' },
  { id: 'v-orl', nombre: 'Orlando Sosa', rol: 'vendedor' },
  { id: 'v-mar', nombre: 'Marta Gonzales', rol: 'encargado' },
]
const de = (frase, extra) => entenderConsulta(frase, { hoy: HOY, personas: PERSONAS, ...extra })
const periodo = (frase, hoy = HOY) => de(frase, { hoy })?.periodo

describe('las preguntas de todos los días', () => {
  it.each([
    ['cuanto vendimos hoy', 'ventas', 'hoy'],
    ['cuánto se vendió ayer', 'ventas', 'ayer'],
    ['como venimos con las ventas esta semana', 'ventas', 'semana'],
    ['total del mes', 'ventas', 'mes'],
    ['cuanto facturamos el mes pasado', 'ventas', 'mes_pasado'],
    ['cuántos pedidos entraron hoy', 'ventas', 'hoy'],
    ['como cerro la semana pasada', 'ventas', 'semana_pasada'],
    ['cuanto vendimo oi', 'ventas', 'hoy'],
    ['cuanto vendimos en los ultimos 30 dias', 'ventas', 'ultimos_30'],
    ['ventas', 'ventas', 'hoy'],
    ['cuanto vendio cada uno hoy', 'vendedores', 'hoy'],
    ['ventas por persona', 'vendedores', 'hoy'],
    ['ventas de la distribuidora hoy', 'ventas', 'hoy'],
    ['que productos vendimos ayer', 'mas_vendido', 'ayer'],
    ['pedidos de hoy', 'ventas', 'hoy'],
    ['quién vendió más esta semana', 'vendedores', 'semana'],
    ['ranking de vendedores del mes', 'vendedores', 'mes'],
    ['ranking del mes', 'vendedores', 'mes'],
    ['cuanto vendio cada vendedor hoy', 'vendedores', 'hoy'],
    ['ventas por vendedor', 'vendedores', 'hoy'],
    ['quien vendio menos ayer', 'vendedores', 'ayer'],
    ['ranking de vendedores de los ultimos 15 dias', 'vendedores', 'ultimos_15'],
    ['que rubro se vende mas', 'rubros', 'ultimos_30'],
    ['ventas por categoria del mes', 'rubros', 'mes'],
    ['ventas por rubro', 'rubros', 'ultimos_30'],
    ['ventas por marca', 'rubros', 'ultimos_30'],
    ['que productos se vendieron mas este mes', 'mas_vendido', 'mes'],
    ['que es lo que mas sale', 'mas_vendido', 'ultimos_30'],
    ['lo más vendido del mes', 'mas_vendido', 'mes'],
    ['el producto estrella de la semana', 'mas_vendido', 'semana'],
    ['Dame un ranking de todos los productos vendidos en los últimos 30 días', 'mas_vendido', 'ultimos_30'],
  ])('«%s» → %s de %s', (frase, tipo, clave) => {
    const c = de(frase)
    expect(c).toMatchObject({ tipo, buscado: '', persona: null })
    expect(c.periodo.clave).toBe(clave)
  })

  it.each([
    ['cuánto vendió Agustín en los últimos 7 días', 'ventas', 'v-agu'],
    ['cuanto lleva vendido agustin esta semana', 'ventas', 'v-agu'],
    ['cuanto vendio marta gonzalez ayer', 'ventas', 'v-mar'],
    ['cuanto vendio orlando sosa ayer', 'ventas', 'v-orl'],
    ['cuántos pedidos tomó orlando hoy', 'ventas', 'v-orl'],
    ['pedidos de orlando de hoy', 'ventas', 'v-orl'],
    ['Cuáles son los productos menos vendidos por agustin vera', 'mas_vendido', 'v-agu'],
    ['el producto mas vendido de orlando', 'mas_vendido', 'v-orl'],
    ['que vende mas orlando', 'mas_vendido', 'v-orl'],
    ['a que hora arranca orlando', 'primero', 'v-orl'],
    ['a que hora arranco agustin ayer', 'primero', 'v-agu'],
    ['Cuántos clientes tocaba hoy Juan Paz sin visitar hoy', 'sin_visitar', 'v-paz'],
    ['juan perez sin visitar todavía hoy', 'sin_visitar', 'v-per'],
    ['a quién no visitó Marta', 'sin_visitar', 'v-mar'],
  ])('«%s» → %s de una persona', (frase, tipo, id) => {
    expect(de(frase)).toMatchObject({ tipo, buscado: '', persona: { id }, personas: null })
  })

  it.each([
    ['pedido 677', '000677'],
    ['el 677', '000677'],
    ['en qué anda el pedido 000845', '000845'],
    ['ya se entregó el 845', '000845'],
    ['estado del pedido 1520', '001520'],
    ['el pedido 77 salio del deposito?', '000077'],
    ['el pedido 77 salio?', '000077'],
    ['cuánto sale el pedido 677', '000677'],
    ['buscar pedido seis siete siete', '000677'],
    ['677', '000677'],
    ['10615', '010615'],
    ['10.615', '010615'],
    ['dónde está el pedido 10615', '010615'],
    ['donde esta el 10615', '010615'],
  ])('«%s» → el pedido %s', (frase, numero) => {
    expect(de(frase)).toMatchObject({ tipo: 'pedido', numero, buscado: '' })
  })

  it.each([
    ['que le vendimos a supermercado olmo', 'supermercado olmo'],
    ['ultimos pedidos de almacen don pepe', 'almacen don pepe'],
    ['cuando compro por ultima vez el cliente 1234', '1234'],
    ['que pidio kiosco el sol', 'kiosco sol'],
    ['pedidos de almacén don pepe', 'almacén don pepe'],
    ['comercio La Vendimia', 'Vendimia'],
    ['cuánto le vendimos a don pepe', 'don pepe'],
    ['pedidos del cliente 1234', '1234'],
    ['hace cuánto que no compra don pepe', 'don pepe'],
    ['pedidos de kiosco domingo', 'kiosco domingo'],
    ['el último pedido de kiosco sol', 'kiosco sol'],
    ['pedidos de ayer de don pepe', 'don pepe'],
    ['ventas de almacén la loma', 'almacén loma'],
  ])('«%s» → el comercio «%s»', (frase, buscado) => {
    expect(de(frase)).toMatchObject({ tipo: 'cliente', buscado })
  })

  it.each([
    ['a cuanto esta el aceite girasol', 'aceite girasol', false],
    ['precio de la coca de 2 litros', 'coca 2 litros', false],
    ['hay oferta en yerba', 'yerba', true],
    ['cuanto sale el azucar del norte', 'azucar norte', false],
    ['cuanto vale la harina', 'harina', false],
    ['precio del te', 'te', false],
    ['presio de la yerba', 'yerba', false],
    ['precio del vino vendimia', 'vino vendimia', false],
    ['precio de', '', false],
  ])('«%s» → el precio de «%s»', (frase, buscado, oferta) => {
    expect(de(frase)).toMatchObject({ tipo: 'precio', buscado, oferta, periodo: null })
  })

  it.each([
    ['que clientes hace un mes que no compran', 30],
    ['clientes que dejaron de comprar hace dos meses', 60],
    ['quienes no compran hace 15 dias', 15],
    ['sin comprar hace 30 días', 30],
    ['sin comprar', 30],
    ['clientes perdidos', 30],
    ['quienes no compraron este mes', 30],
    ['sin comprar hace 2 semanas', 14],
  ])('«%s» → sin comprar hace %i días', (frase, dias) => {
    expect(de(frase)).toMatchObject({ tipo: 'sin_comprar', dias, buscado: '' })
  })

  it.each([
    ['sin visitar', 'semana'],
    ['sin visitar hoy', 'hoy'],
    ['quien dejo clientes sin visitar ayer', 'ayer'],
    ['sin visitar esta semana', 'semana'],
    ['cuántos clientes quedan sin visitar', 'semana'],
  ])('«%s» → sin visitar, %s', (frase, clave) => {
    expect(de(frase)).toMatchObject({ tipo: 'sin_visitar', buscado: '' })
    expect(periodo(frase).clave).toBe(clave)
  })

  it.each([
    'Hola horario y ubicación de primer pedido tomado de cada uno de los vendedores',
    'Horario de primer pedido tomado por cada uno de los vendedores',
    'Horario de inicio jornada hoy',
    'el primer pedido de hoy',
    'el primero de hoy',
    'quién arrancó primero',
  ])('«%s» → el primer pedido', (frase) => {
    expect(de(frase)).toMatchObject({ tipo: 'primero', buscado: '', periodo: { desde: HOY, hasta: HOY } })
  })

  it('cuántos y en qué orden', () => {
    expect(de('los 20 menos vendidos')).toMatchObject({ tipo: 'mas_vendido', limite: 20, orden: 'menos', buscado: '' })
    expect(de('top 10 de productos')).toMatchObject({ tipo: 'mas_vendido', limite: 10, orden: 'mas' })
    expect(de('quien vendio menos ayer')).toMatchObject({ orden: 'menos' })
    expect(de('ventas por marca')).toMatchObject({ por: 'marca' })
  })
})

describe('las fechas', () => {
  it.each([
    ['ventas de anteayer', 'anteayer', '2027-03-15', '2027-03-15'],
    ['ventas de antes de ayer', 'anteayer', '2027-03-15', '2027-03-15'],
    ['ventas de esta semana', 'semana', '2027-03-15', '2027-03-17'],
    ['ventas de la semana pasada', 'semana_pasada', '2027-03-08', '2027-03-14'],
    ['ventas de este mes', 'mes', '2027-03-01', '2027-03-17'],
    ['ventas del mes pasado', 'mes_pasado', '2027-02-01', '2027-02-28'],
    ['ventas de los últimos 7 días', 'ultimos_7', '2027-03-11', '2027-03-17'],
    ['ventas de los ultimos 900 dias', 'ultimos_400', '2026-02-11', '2027-03-17'],
    ['ventas de la ultima semana', 'ultimos_7', '2027-03-11', '2027-03-17'],
    ['ventas del viernes', 'dia', '2027-03-12', '2027-03-12'],
    ['ventas del miércoles', 'dia', '2027-03-17', '2027-03-17'],
    ['ventas del miércoles pasado', 'dia', '2027-03-10', '2027-03-10'],
    ['ventas del 15/3', 'dia', '2027-03-15', '2027-03-15'],
    ['ventas del 15/12', 'dia', '2026-12-15', '2026-12-15'],
    ['ventas del 1/3 al 15/3', 'rango', '2027-03-01', '2027-03-15'],
    ['ventas entre el 1/3 y el 10/3', 'rango', '2027-03-01', '2027-03-10'],
    ['ventas del 20/12 al 5/1', 'rango', '2026-12-20', '2027-01-05'],
  ])('«%s» → %s', (frase, clave, desde, hasta) => {
    expect(periodo(frase)).toEqual({ clave, desde, hasta })
  })

  it('un lunes la semana es sólo ese día y la pasada va de lunes a domingo', () => {
    expect(periodo('ventas de esta semana', '2027-03-15')).toMatchObject({ desde: '2027-03-15', hasta: '2027-03-15' })
    expect(periodo('ventas de la semana pasada', '2027-03-15')).toMatchObject({ desde: '2027-03-08', hasta: '2027-03-14' })
  })

  it('un domingo la semana va desde el lunes anterior', () => {
    expect(periodo('ventas de la semana', '2027-03-21')).toMatchObject({ desde: '2027-03-15', hasta: '2027-03-21' })
  })

  it('el 1 de enero', () => {
    const anio = '2027-01-01' // viernes
    expect(periodo('ventas de ayer', anio)).toMatchObject({ desde: '2026-12-31' })
    expect(periodo('ventas del mes pasado', anio)).toMatchObject({ desde: '2026-12-01', hasta: '2026-12-31' })
    expect(periodo('ventas de este mes', anio)).toMatchObject({ desde: '2027-01-01', hasta: '2027-01-01' })
    expect(periodo('ventas de la semana', anio)).toMatchObject({ desde: '2026-12-28', hasta: '2027-01-01' })
    expect(periodo('ventas del viernes', anio)).toMatchObject({ desde: '2027-01-01' })
  })

  it('una fecha que no existe no se cambia por otra', () => {
    expect(de('ventas del 31/4')).toMatchObject({ fechaMala: '31/4' })
  })

  it('lo que pide separar por día o por hora se marca, no se suma', () => {
    for (const frase of ['ventas por día', 'ventas por semana', 'cuanto vendimos por hora']) expect(de(frase)).toMatchObject({ desglose: true })
  })

  it('dos períodos o una comparación no se contestan con uno', () => {
    expect(de('ventas de hoy y ayer')).toMatchObject({ varios: true })
    expect(de('vendimos más que ayer')).toMatchObject({ compara: true })
  })
})

describe('las personas', () => {
  it('con dos que se llaman igual, quedan las dos para preguntar', () => {
    const c = de('cuanto vendio juan hoy')
    expect(c).toMatchObject({ tipo: 'ventas', persona: null, buscado: '', palabrasPersona: ['juan'] })
    expect(c.personas.map((p) => p.id)).toEqual(['v-paz', 'v-per'])
  })

  it('el nombre completo gana', () => {
    expect(de('cuanto vendio juan paz hoy')).toMatchObject({ persona: { id: 'v-paz' }, personas: null })
  })

  it('dos personas distintas no se contestan juntas', () => {
    expect(de('ventas de orlando y agustin')).toMatchObject({ varias: true })
  })

  it('alguien que no está en el equipo queda como no encontrado', () => {
    expect(de('ventas de Ramiro')).toMatchObject({ tipo: 'rubros', buscado: 'Ramiro', persona: null })
  })
})

describe('lo que sobra no se ignora', () => {
  it.each([
    ['cuanto vendimos de bebidas esta semana', 'rubros', 'bebidas'],
    ['ventas sin bebidas', 'rubros', 'sin bebidas'],
    ['cuántos pedidos a más de 150 mt tomó Orlando', 'ventas', 'más 150 mt'],
    ['quien bajo las ventas este mes', 'vendedores', 'bajo'],
    ['sin comprar en Las Lajitas', 'sin_comprar', 'Lajitas'],
    ['lo más vendido de bebidas', 'mas_vendido', 'bebidas'],
    ['ventas menos las de orlando', 'ventas', 'menos'],
    ['pedido 677 de Ramiro', 'pedido', 'Ramiro'],
    ['ventas de hace 3 dias', 'rubros', 'hace 3 dias'],
  ])('«%s» → %s con «%s»', (frase, tipo, buscado) => {
    expect(de(frase)).toMatchObject({ tipo, buscado })
  })
})

describe('los meses por su nombre', () => {
  it.each([
    ['ventas de noviembre', 'ventas', '2026-11-01', '2026-11-30'],
    ['lo más vendido de diciembre', 'mas_vendido', '2026-12-01', '2026-12-31'],
    ['noviembre 2025', 'ventas', '2025-11-01', '2025-11-30'],
    ['ventas de noviembre del 2025', 'ventas', '2025-11-01', '2025-11-30'],
    ['ventas de marzo', 'ventas', '2027-03-01', HOY],
    ['ventas en mayo', 'ventas', '2026-05-01', '2026-05-31'],
    ['cuanto vendimos el mes de setiembre', 'ventas', '2026-09-01', '2026-09-30'],
    ['ventas por vendedor de febrero', 'vendedores', '2027-02-01', '2027-02-28'],
    ['pedidos de enero', 'ventas', '2027-01-01', '2027-01-31'],
  ])('«%s» → %s', (frase, tipo, desde, hasta) => {
    expect(de(frase)).toMatchObject({ tipo, buscado: '', periodo: { clave: 'mes_dicho', desde, hasta } })
  })

  it('una fecha con el mes dicho es un día, y dos, un rango', () => {
    expect(periodo('ventas del 25 de mayo')).toEqual({ clave: 'dia', desde: '2026-05-25', hasta: '2026-05-25' })
    expect(periodo('ventas del 1 al 15 de diciembre')).toEqual({ clave: 'rango', desde: '2026-12-01', hasta: '2026-12-15' })
    expect(periodo('ventas entre el 1 y el 10 de marzo')).toEqual({ clave: 'rango', desde: '2027-03-01', hasta: '2027-03-10' })
    expect(periodo('ventas del 28 al 5')).toEqual({ clave: 'rango', desde: '2027-02-28', hasta: '2027-03-05' })
    expect(de('ventas del 31 de abril')).toMatchObject({ fechaMala: '31/4' })
  })

  it.each([
    ['comercio 9 de julio', 'cliente', '9 julio'],
    ['pedidos de kiosco 25 de mayo', 'cliente', 'kiosco 25 mayo'],
    ['ventas del kiosco 25 de mayo', 'cliente', 'kiosco 25 mayo'],
    ['precio del pan dulce de diciembre', 'precio', 'pan dulce diciembre'],
    ['precio del vino 25 de mayo', 'precio', 'vino 25 mayo'],
    ['comercio Abril', 'cliente', 'Abril'],
  ])('«%s» → %s: el mes es parte del nombre', (frase, tipo, buscado) => {
    expect(de(frase)).toMatchObject({ tipo, buscado, conFecha: false })
  })

  it('en un precio, «en noviembre» sí es una fecha', () => {
    expect(de('precio de la yerba en noviembre')).toMatchObject({ tipo: 'precio', buscado: 'yerba', conFecha: true })
  })

  it('alguien que se llama Julio gana, salvo que la frase diga que es el mes', () => {
    const conJulio = { personas: [{ id: 'v-jul', nombre: 'Julio Ríos' }] }
    expect(de('cuanto vendio julio', conJulio)).toMatchObject({ tipo: 'ventas', persona: { id: 'v-jul' }, periodo: { clave: 'hoy' } })
    expect(de('ventas en julio', conJulio)).toMatchObject({ persona: null, periodo: { clave: 'mes_dicho', desde: '2026-07-01' } })
  })
})

describe('el día del mes', () => {
  it.each([
    ['ventas del 17', '2027-03-17'],
    ['ventas del 5', '2027-03-05'],
    ['ventas del 24', '2027-02-24'],
    ['ventas del 29', '2027-01-29'],
    ['ventas del 31', '2027-01-31'],
    ['cuántos pedidos entraron el 5', '2027-03-05'],
    ['pedidos del 5', '2027-03-05'],
    ['como vamos el 5', '2027-03-05'],
  ])('«%s» → %s', (frase, dia) => {
    expect(de(frase)).toMatchObject({ tipo: 'ventas', buscado: '', periodo: { clave: 'dia', desde: dia, hasta: dia } })
  })

  it('con una persona, y para el primer pedido', () => {
    expect(de('que vendió Orlando el 5')).toMatchObject({ tipo: 'ventas', persona: { id: 'v-orl' }, periodo: { desde: '2027-03-05' } })
    expect(de('el primer pedido del 5')).toMatchObject({ tipo: 'primero', periodo: { desde: '2027-03-05' } })
  })

  it('nunca en un pedido, un comercio ni un precio', () => {
    expect(de('pedido 677 del 5')).toMatchObject({ tipo: 'pedido', numero: '000677', buscado: '5' })
    expect(de('el pedido 12')).toMatchObject({ tipo: 'pedido', numero: '000012' })
    expect(de('comercio el 5')).toMatchObject({ tipo: 'cliente', buscado: '5' })
    expect(de('precio de la leche del 5')).toMatchObject({ tipo: 'precio', buscado: 'leche 5', conFecha: false })
  })

  it('«los 5» o un 32 no son un día', () => {
    expect(de('los 5 mas vendidos')).toMatchObject({ limite: 5, periodo: { clave: 'ultimos_30' } })
    expect(de('el 10 mas vendido')).toMatchObject({ tipo: 'mas_vendido', limite: 10 })
    expect(de('ventas del 32')).toMatchObject({ tipo: 'rubros', buscado: '32' })
  })
})

describe('cómo vamos', () => {
  it.each([
    ['cómo vamos hoy', 'hoy'],
    ['cómo venimos este mes', 'mes'],
    ['cómo andamos esta semana', 'semana'],
    ['cuánto hicimos ayer', 'ayer'],
    ['cuánto vendimos hasta ahora', 'hoy'],
  ])('«%s» → ventas de %s', (frase, clave) => {
    expect(de(frase)).toMatchObject({ tipo: 'ventas', buscado: '', periodo: { clave } })
  })

  it('de una persona, o por vendedor', () => {
    expect(de('cuánto hizo Orlando hoy')).toMatchObject({ tipo: 'ventas', persona: { id: 'v-orl' }, buscado: '' })
    expect(de('cuánto hizo cada uno hoy')).toMatchObject({ tipo: 'vendedores' })
    expect(de('como venimos por vendedor este mes')).toMatchObject({ tipo: 'vendedores' })
  })
})

describe('un comercio sin decir «comercio»', () => {
  it.each([
    ['buscar almacén central', 'almacén central'],
    ['buscame el kiosco sol', 'kiosco sol'],
    ['almacén central', 'almacén central'],
    ['doña rosa', 'doña rosa'],
  ])('«%s» → %s, pero no en Reparto del día', (frase, buscado) => {
    expect(de(frase)).toMatchObject({ tipo: 'cliente', buscado })
    expect(de(frase, { enReparto: true })).toBeNull()
  })
})

describe('lo que la app no tiene', () => {
  it.each([
    ['stock de coca', 'stock'],
    ['hay stock', 'stock'],
    ['cuánta coca queda', 'stock'],
    ['cuanto stock queda de aceite', 'stock'],
    ['cuanto queda de aceite', 'stock'],
    ['hay mercaderia en el deposito', 'stock'],
    ['cuánto nos deben', 'cobranzas'],
    ['cuanto nos debe almacen don pepe', 'cobranzas'],
    ['deuda de don pepe', 'cobranzas'],
    ['cuenta corriente', 'cobranzas'],
    ['cuentas corrientes atrasadas', 'cobranzas'],
    ['cuanto cobramos hoy', 'cobranzas'],
    ['cuanto cobra de sueldo agustin', 'sueldos'],
    ['cuanto le toca de comision a agustin', 'sueldos'],
    ['sueldos', 'sueldos'],
  ])('«%s» → %s', (frase, dato) => {
    expect(de(frase)).toMatchObject({ tipo: 'sin_dato', dato })
    expect(de(frase, { enReparto: true })).toBeNull()
  })

  it('con un verbo de Reparto es un pedido para Reparto', () => {
    expect(de('sacá los de Gaona, no hay stock')).toBeNull()
  })
})

describe('lo que no es una consulta', () => {
  it.each([
    'quien esta en la calle',
    'como viene agustin este mes',
    'hubo avisos hoy',
    'quien apago el celular esta semana',
    'cuanto ganamos este mes',
    'que margen deja la coca',
    'hay coca',
    'cuántos pedidos quedan',
    'cuánto queda para la meta',
    'como viene Juan',
    'por que no compran los clientes',
    'cuantas entregas hizo orlando ayer',
    'cuantos pedidos entrego el repartidor hoy',
    'como viene el reparto hoy',
    'que zona conviene pasar a whatsapp',
    'analisis de la zona 26',
    'que productos estan cayendo',
    'Yo no te pregunté por la venta por qué me mandaste mensaje',
    'no es lo que te pedi',
    'contame un chiste',
    'quien gano el partido',
    'escribime un poema',
    'que podes hacer',
    'hola',
    'gracias',
    '677 mañana',
    '12',
    '1234567',
    'kiosco',
    'ayer',
    'el pedido del 24',
    '',
  ])('«%s»', (frase) => {
    expect(de(frase)).toBeNull()
  })

  it.each([
    ['anula el pedido 687', 'pedidos'],
    ['anulá el 677', 'pedidos'],
    ['borrame el cliente don pepe', 'clientes'],
    ['cambia el precio del aceite', 'catalogo'],
    ['cambiá el precio de la coca a 500', 'catalogo'],
    ['bajá el precio de la yerba', 'catalogo'],
    ['sacá la oferta de la harina', 'catalogo'],
    ['quiero dar de alta un cliente', 'clientes'],
    ['editar productos', 'catalogo'],
  ])('«%s» pide un cambio (se hace en %s)', (frase, pantalla) => {
    expect(pideCambio(frase)).toEqual({ pantalla })
    expect(de(frase)).toBeNull()
  })

  it.each(['sacá el 677', 'cambiale el repartidor al 677', 'precio de la yerba', 'ventas de hoy', 'cancelar'])(
    '«%s» no es un cambio de otra pantalla',
    (frase) => { expect(pideCambio(frase)).toBeNull() },
  )
})

describe('en Reparto del día, sólo lo que no puede ser para Reparto', () => {
  const enReparto = (frase) => de(frase, { enReparto: true })

  it.each([
    'cuanto vendimos hoy',
    'quién vendió más esta semana',
    'ventas por rubro',
    'lo más vendido',
    'precio de la yerba',
    'a cuanto esta la harina',
    'cuanto cuesta el aceite',
    'sin comprar hace 30 días',
    'sin visitar hoy',
  ])('«%s» se contesta acá', (frase) => {
    expect(enReparto(frase)).not.toBeNull()
  })

  it.each([
    'pedido 677',
    'el 677',
    'comercio don pepe',
    'pedidos de almacen don pepe',
    '10615',
    'no hay stock',
    'sin stock',
    'que ofertas hay',
    'como vamos hoy',
    'cuantos pedidos entraron hoy',
    'pedidos de hoy',
    'el primer pedido de hoy',
    'cuanto sale el camion',
    'hay oferta en yerba',
    'mostrame los de Gaona',
    'asigná los de Quebrachal a Gabriel',
    'sacá el 677, no entró',
    'sin repartidor',
    'los de prioridad',
    'descargar para preparar',
    'terminé',
    'deshacer',
    'sí',
    'Gaona',
    'Juan Paz',
  ])('«%s» va al motor', (frase) => {
    expect(enReparto(frase)).toBeNull()
  })
})
