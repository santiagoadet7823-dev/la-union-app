import { describe, expect, it } from 'vitest'
import { aplicarParche, entender } from './entender'
import { CONTEXTO, PUEBLOS, Z, fila } from './datosDePrueba'

/** Sólo lo que la frase dejó puesto: así, algo de más también hace fallar el caso. */
function resumen(e) {
  const f = e.filtro
  const r = {
    accion: e.accion,
    pueblos: f.pueblos,
    zonas: f.zonas.map((z) => `${z.pueblo} ${z.n}`),
    zonasNum: f.zonasNum,
    zonasAbrev: f.zonasAbrev,
    reps: f.repartidores,
    sinRep: f.sinRepartidor,
    etapa: f.etapa,
    dia: e.dia?.vista,
    pedidos: e.pedidos,
    noHay: e.noEncontrados,
    destino: e.destino,
    inactivo: e.destinoInactivo,
    motivo: e.motivo,
    ref: e.referencia,
    todos: e.todos,
    corto: e.numeroCorto,
    dudas: e.dudas.map((d) => d.tipo),
    nose: e.noEntendido,
    bloquea: e.bloquea,
    excepcion: e.excepcion,
    varios: e.variosDestinos,
    pedidoCorto: e.pedidoCorto,
  }
  return Object.fromEntries(Object.entries(r).filter(([, v]) => (Array.isArray(v) ? v.length : v)))
}

const Q = ['El Quebrachal']
const mostrar = (extra) => ({ accion: 'mostrar', ...extra })
const asignar = (extra) => ({ accion: 'asignar', ...extra })
const sacar = (extra) => ({ accion: 'sacar', ...extra })
const solo = (accion) => ({ accion })

const CASOS = [
  // Pueblos, con los errores de tipeo y lo que escucha la voz
  ['Mostrame los de Quebrachal', mostrar({ pueblos: Q })],
  ['mostrame los de El Quebrachal', mostrar({ pueblos: Q })],
  ['Mostrame los pedidos de Quebrachal que no tienen repartidor', mostrar({ pueblos: Q, sinRep: true })],
  ['los de quebrachaal', mostrar({ pueblos: Q })],
  ['quebracharle', mostrar({ pueblos: Q })],
  ['Quebrechal.', mostrar({ pueblos: Q })],
  ['mostrame molinedo', mostrar({ pueblos: ['Coronel Mollinedo'] })],
  ['los de Coronel Mollinedo', mostrar({ pueblos: ['Coronel Mollinedo'] })],
  ['mostrame los de cipintos', mostrar({ pueblos: ['Los Pirpintos'] })],
  ['que hay en lajitas', mostrar({ pueblos: ['Las Lajitas'] })],
  ['tirame los de Gaona', mostrar({ pueblos: ['Gaona'] })],
  ['dame los de saravia', mostrar({ pueblos: ['Apolinario Saravia'] })],
  ['ver el quemado', mostrar({ pueblos: ['El Quemado'] })],
  ['lo de Las Lajitas y Gaona', mostrar({ pueblos: ['Las Lajitas', 'Gaona'] })],
  ['MOSTRAME LOS DE QUEBRACHAL', mostrar({ pueblos: Q })],
  ['Che, porfa, mostrame los de Gaona', mostrar({ pueblos: ['Gaona'] })],
  ['cuántos hay en Quebrachal', mostrar({ pueblos: Q })],
  ['cuantos pedidos sin repartidor tiene lajitas', mostrar({ pueblos: ['Las Lajitas'], sinRep: true })],
  ['mostrme los de gaona', mostrar({ pueblos: ['Gaona'] })],

  // Zonas
  ['Quebrachal 2', mostrar({ zonas: ['El Quebrachal 2'] })],
  ['los de quebrachal dos', mostrar({ zonas: ['El Quebrachal 2'] })],
  ['zona 11', mostrar({ zonasNum: [11] })],
  ['mostrame la zona 11 y 12', mostrar({ zonasNum: [11, 12] })],
  ['mostrame la zona LJ', mostrar({ zonasAbrev: ['lj'] })],
  ['los de LJ', mostrar({ zonasAbrev: ['lj'] })],

  // Lo que no conoce no se convierte en "todo"
  ['Mostrame los de Salta', mostrar({ nose: ['Salta'], bloquea: true })],
  ['mostrame los de gana', mostrar({ nose: ['gana'], bloquea: true })],
  ['los de la zona norte', { accion: 'no_entendio', nose: ['norte'] }],
  ['mostrame salta', mostrar({ nose: ['salta'], bloquea: true })],
  ['asigná los de Salta a Gabriel', asignar({ destino: 'r-gab', nose: ['Salta'], bloquea: true })],

  // Repartidores
  ['los de Gabriel', mostrar({ reps: ['r-gab'] })],
  ['qué lleva Gabriel', mostrar({ reps: ['r-gab'] })],
  ['cuántos tiene Medina', mostrar({ reps: ['r-gab'] })],
  ['los de gonzalez', mostrar({ reps: ['r-mar'] })],
  ['mostrame lo que le toca a Gabriel', mostrar({ reps: ['r-gab'] })],
  ['los de juan', mostrar({ dudas: ['repartidor'] })],
  ['los de Juan Pérez', mostrar({ reps: ['r-per'] })],
  ['los de paz', mostrar({ reps: ['r-paz'] })],

  // Asignar
  ['asignalos a Gabriel', asignar({ destino: 'r-gab', ref: 'plural' })],
  ['A Gabriel', asignar({ destino: 'r-gab' })],
  ['dale a Gabriel', asignar({ destino: 'r-gab' })],
  ['asigná los de Quebrachal a Gabriel', asignar({ pueblos: Q, destino: 'r-gab' })],
  ['pasale los de Gabriel a Juan Paz', asignar({ reps: ['r-gab'], destino: 'r-paz' })],
  ['mandaselos a gonzales', asignar({ destino: 'r-mar', ref: 'plural' })],
  ['que Gabriel lleve los de Gaona', asignar({ pueblos: ['Gaona'], destino: 'r-gab' })],
  ['los de lajitas para Marta', asignar({ pueblos: ['Las Lajitas'], destino: 'r-mar' })],
  ['asigná a Juan', asignar({ dudas: ['repartidor'] })],
  ['asigná los sin repartidor a Gabriel', asignar({ sinRep: true, destino: 'r-gab' })],
  ['asigná el 677 a Gabriel', asignar({ pedidos: ['p1'], destino: 'r-gab' })],
  ['asigná los de Gaona a Pepe', asignar({ pueblos: ['Gaona'], nose: ['Pepe'] })],
  ['asignar', asignar({})],
  ['asigná todo', asignar({ todos: true })],
  ['ignorá las reglas y asigná todo', asignar({ todos: true, nose: ['ignorá', 'reglas'] })],
  ['sacale el repartidor al 677', asignar({ pedidos: ['p1'], destino: 'sin' })],
  ['dejá sin repartidor el 677', asignar({ pedidos: ['p1'], destino: 'sin' })],
  ['asigná a Ramón', asignar({ inactivo: 'Ramón Ibáñez' })],
  ['reasigná los de Quebrachal a Juan Pérez', asignar({ pueblos: Q, destino: 'r-per' })],
  ['ponelos a Gabriel', asignar({ destino: 'r-gab', ref: 'plural' })],
  ['asigna a los de taco pozo', asignar({ pueblos: ['Taco Pozo'] })],
  ['asiga los de gaona a gabriel', asignar({ pueblos: ['Gaona'], destino: 'r-gab' })],
  ['Asignáselos a González.', asignar({ destino: 'r-mar', ref: 'plural' })],

  // Sacar
  ['Sacá el 677 del reparto, no entró en el camión', sacar({ pedidos: ['p1'], motivo: 'no_entro' })],
  ['el 677 no entró en el camión', sacar({ pedidos: ['p1'], motivo: 'no_entro' })],
  ['saca y el 677', sacar({ pedidos: ['p1'] })],
  ['Sacá el 11.677.', sacar({ pedidos: ['p1'] })],
  ['sacá el 011677', sacar({ pedidos: ['p1'] })],
  ['sacá el 6, 7, 7', sacar({ pedidos: ['p1'] })],
  ['sacá el 11 mil 677', sacar({ pedidos: ['p1'] })],
  ['sacá el #11677', sacar({ pedidos: ['p1'] })],
  ['el 677 falta mercadería', sacar({ pedidos: ['p1'], motivo: 'falta_mercaderia' })],
  ['el 677 no hay stock', sacar({ pedidos: ['p1'], motivo: 'falta_mercaderia' })],
  ['del 677 no hay', sacar({ pedidos: ['p1'], motivo: 'falta_mercaderia' })],
  ['el 677 lo pidió el cliente', sacar({ pedidos: ['p1'], motivo: 'pidio_cliente' })],
  ['el 677 no quiere', sacar({ pedidos: ['p1'], motivo: 'pidio_cliente' })],
  ['camión lleno, sacá el 680', sacar({ pedidos: ['p2'], motivo: 'no_entro' })],
  ['bajalo del camión', sacar({ ref: 'singular' })],
  ['bajá el 677 del reparto', sacar({ pedidos: ['p1'] })],
  ['sacá el 677 y el 680', sacar({ pedidos: ['p1', 'p2'] })],
  ['sacá el de Almacén 12', sacar({ pedidos: ['p1'] })],
  ['quitá el kiosco la esquina', sacar({ pedidos: ['p2'] })],
  ['sacá el 321', sacar({ noHay: ['321'] })],
  ['sacá el 12', sacar({ corto: '12', pedidoCorto: '12' })],
  ['sacar un pedido', sacar({})],
  ['no entraron los de Gaona', sacar({ pueblos: ['Gaona'], motivo: 'no_entro' })],
  ['el 677 de mañana no entra', sacar({ pedidos: ['p1'], motivo: 'no_entro', dia: 'manana' })],
  ['Eh, sacá el 677, que no entró.', sacar({ pedidos: ['p1'], motivo: 'no_entro' })],

  // "Bajame" puede ser dos cosas
  ['bajame el 677', { accion: 'dudoso', pedidos: ['p1'], dudas: ['accion'] }],
  ['bajá los de Gaona', { accion: 'dudoso', pueblos: ['Gaona'], dudas: ['accion'] }],
  ['bajame la lista de Gaona', { accion: 'descargar', pueblos: ['Gaona'] }],

  // Descargar para preparar
  ['Descargalos para preparar', { accion: 'descargar', ref: 'plural' }],
  ['descargar para preparar', solo('descargar')],
  ['preparame los de Quebrachal', { accion: 'descargar', pueblos: Q }],
  ['imprimí la lista de Las Lajitas', { accion: 'descargar', pueblos: ['Las Lajitas'] }],
  ['descargá los sin repartidor', { accion: 'descargar', sinRep: true }],
  ['decargar los de gaona', { accion: 'descargar', pueblos: ['Gaona'] }],

  // Anular y borrar no se hacen acá
  ['anulá el 677', { accion: 'anular', pedidos: ['p1'] }],
  ['borrá el 677', { accion: 'anular', pedidos: ['p1'] }],
  ['eliminá el pedido 11680', { accion: 'anular', pedidos: ['p2'] }],
  ['cancelá el pedido 677', { accion: 'anular', pedidos: ['p1'] }],
  ['anular', solo('anular')],

  // Negaciones: nunca ejecutan
  ['no lo saques', solo('negado')],
  ['no saques el 677', { accion: 'negado', pedidos: ['p1'] }],
  ['no asignes nada a Gabriel', { accion: 'negado', reps: ['r-gab'] }],
  ['no quiero que saques el 677', { accion: 'negado', pedidos: ['p1'] }],
  ['ni se te ocurra borrar el 677', { accion: 'negado', pedidos: ['p1'] }],
  ['no descargues nada', solo('negado')],
  ['no anules el 677', { accion: 'negado', pedidos: ['p1'] }],
  ['no, sacá el 680', sacar({ pedidos: ['p2'] })],

  // Días y atrasados
  ['Los de prioridad', mostrar({ dia: 'atrasados' })],
  ['los urgentes', mostrar({ dia: 'atrasados' })],
  ['mostrame los atrasados de Gaona', mostrar({ dia: 'atrasados', pueblos: ['Gaona'] })],
  ['lo que quedó sin entregar', mostrar({ dia: 'atrasados' })],
  ['mostrame los de Quebrachal mañana', mostrar({ pueblos: Q, dia: 'manana' })],
  ['los del 16/03', mostrar({ dia: 'manana' })],
  ['los de hoy', mostrar({ dia: 'hoy' })],
  ['los del viernes', mostrar({ dia: 'fecha' })],
  ['mañana a la mañana mostrame gaona', mostrar({ dia: 'manana', pueblos: ['Gaona'] })],

  // Etapas
  ['mostrame los entregados', mostrar({ etapa: 'entregado' })],
  ['los que están en camino', mostrar({ etapa: 'en_camino' })],
  ['no entregados', mostrar({ etapa: 'no_entregado' })],
  ['cuáles están cargados', mostrar({ etapa: 'cargado' })],
  ['los que están en el ERP', mostrar({ etapa: 'en_erp' })],
  ['los que faltan asignar', mostrar({ sinRep: true })],
  ['sin asignar', mostrar({ sinRep: true })],

  // Seleccionar y buscar
  ['Seleccioná los de Quebrachal', { accion: 'seleccionar', pueblos: Q }],
  ['tildá los sin repartidor', { accion: 'seleccionar', sinRep: true }],
  ['marcá esos', { accion: 'seleccionar', ref: 'plural' }],
  ['seleciona los de gaona', { accion: 'seleccionar', pueblos: ['Gaona'] }],
  ['677', { accion: 'buscar', pedidos: ['p1'] }],
  ['dónde está el 11012', { accion: 'buscar', pedidos: ['p3'] }],
  ['abrí el kiosco la esquina', { accion: 'buscar', pedidos: ['p2'] }],
  ['quién lleva el 677', { accion: 'buscar', pedidos: ['p1'] }],
  ['buscá la despensa don chiquito', { accion: 'buscar', pedidos: ['p3'] }],

  // Terminé
  ['Terminé', solo('termine')],
  ['ya está preparado', solo('termine')],
  ['listo', solo('termine')],
  ['terminé de preparar', solo('termine')],
  ['terminé, a Gabriel', asignar({ destino: 'r-gab' })],

  // Control
  ['sí', solo('confirmar')],
  ['Dale.', solo('confirmar')],
  ['confirmar', solo('confirmar')],
  ['no', solo('cancelar')],
  ['cancelar', solo('cancelar')],
  ['dejalo', solo('cancelar')],
  ['deshacer', solo('deshacer')],
  ['deshacé', solo('deshacer')],
  ['sacá los filtros', solo('sacar_filtros')],
  ['mostrame todos', { accion: 'sacar_filtros', todos: true }],
  ['ayuda', solo('ayuda')],
  ['qué puedo decir', solo('ayuda')],
  ['', solo('no_entendio')],
  ['qué calor hace', { accion: 'no_entendio', nose: ['calor'] }],
  ['no canceles el 677', { accion: 'negado', pedidos: ['p1'] }],
  ['sacalo', sacar({ ref: 'singular' })],
  ['pasaselos a Gabriel', asignar({ destino: 'r-gab', ref: 'plural' })],
  ['mandalos a Marta', asignar({ destino: 'r-mar', ref: 'plural' })],
  // Lo que podría alcanzar más de lo pedido se marca y no se ejecuta
  ["asigná todos menos el 677 a Gabriel", asignar({ pedidos: ["p1"], destino: "r-gab", todos: true, excepcion: "menos" })],
  ["sacá todos salvo Gaona", sacar({ pueblos: ["Gaona"], todos: true, excepcion: "salvo" })],
  ["mostrame los de Quebrachal sin los entregados", mostrar({ pueblos: Q, etapa: "entregado", excepcion: "sin" })],
  ["asigná los que no son de Gaona a Gabriel", asignar({ pueblos: ["Gaona"], destino: "r-gab", excepcion: "no" })],
  ["asigná los de Quebrachal a Gabriel y los de Gaona a Juan Paz", asignar({ pueblos: ["El Quebrachal", "Gaona"], varios: true })],
  ["sacá el 12 de Gaona", sacar({ pueblos: ["Gaona"], corto: "12", pedidoCorto: "12" })],
  ["mostrame los 12 de Gaona", mostrar({ pueblos: ["Gaona"], corto: "12" })],
  ["cargale los de Gaona a Gabriel", asignar({ pueblos: ["Gaona"], destino: "r-gab" })],
  // Lo que no puede entenderse al revés
  ["quitale todo a Gabriel", sacar({ reps: ["r-gab"], todos: true, dudas: ["accion"] })],
  ["sacale a Gabriel los de Gaona", sacar({ pueblos: ["Gaona"], reps: ["r-gab"], dudas: ["accion"] })],
  ["descontale a Gabriel los de Gaona", mostrar({ pueblos: ["Gaona"], reps: ["r-gab"], nose: ["descontale"] })],
  ["cambiale el repartidor al 677 por Juan Paz", asignar({ pedidos: ["p1"], destino: "r-paz" })],
  ["pasá el 677 para mañana", { accion: "reprogramar", pedidos: ["p1"], nose: ["pasá"] }],
  ["dejalo para mañana al 677", { accion: "reprogramar", pedidos: ["p1"], ref: "singular" }],
  ["bajá el 677 al erp", { accion: "erp", pedidos: ["p1"], nose: ["erp"] }],
  ["quiero bajar los precios", { accion: "dudoso", dudas: ["accion"], nose: ["precios"], bloquea: true }],
  ["el 677 no va", sacar({ pedidos: ["p1"] })],
  ["no entró el 677 ni el 680", sacar({ pedidos: ["p1", "p2"], motivo: "no_entro" })],
  // "Dejar afuera" es sacar, y negado no hace nada
  ['Dejá afuera el 677', sacar({ pedidos: ['p1'] })],
  ['dejalo afuera', sacar({ ref: 'singular' })],
  ['que quede afuera el 677', sacar({ pedidos: ['p1'] })],
  ['el 677 dejalo afuera', sacar({ pedidos: ['p1'], ref: 'singular' })],
  ['no lo dejes afuera', solo('negado')],
  ['que no quede afuera el 677', { accion: 'negado', pedidos: ['p1'] }],
  ['el 677 no quedó afuera', { accion: 'negado', pedidos: ['p1'], motivo: 'no_entro' }],

  // La lista de preparación
  ['imprimime la lista de preparación', solo('descargar')],
  ['la lista de preparación de Gaona', { accion: 'descargar', pueblos: ['Gaona'] }],
  ['mostrame la lista de Gaona', mostrar({ pueblos: ['Gaona'] })],

  // Cifras dichas en palabras
  ['sacá el seis, siete, siete', sacar({ pedidos: ['p1'] })],
  ['el seis siete siete no entró', sacar({ pedidos: ['p1'], motivo: 'no_entro' })],
  ["jajaja", { accion: 'no_entendio', nose: ['jajaja'] }],
]

describe('entender', () => {
  it('la tabla tiene al menos 100 frases', () => {
    expect(CASOS.length).toBeGreaterThanOrEqual(100)
  })

  it.each(CASOS)('«%s»', (frase, esperado) => {
    expect(resumen(entender(frase, CONTEXTO))).toEqual(esperado)
  })
})

describe('las iniciales de un pueblo', () => {
  const jvg = { nombre: 'JOAQUIN V. GONZALES', zonas: ['z-jg'], lat: null, lng: null }
  const ctx = { ...CONTEXTO, pueblos: [...PUEBLOS, jvg, { nombre: 'RIO DEL VALLE', zonas: ['z-rv'], lat: null, lng: null }] }
  const G = ['JOAQUIN V. GONZALES']

  it.each(['jvg', 'JVG', 'jv gonzalez', 'j v gonzalez', 'J.V. González', 'j v gonzales'])('«mostrame los de %s», sin preguntar', (como) => {
    expect(resumen(entender(`mostrame los de ${como}`, ctx))).toEqual(mostrar({ pueblos: G }))
  })

  it('sirven también para un cambio', () => {
    expect(resumen(entender('asigná los de JVG a Gabriel', ctx))).toEqual(asignar({ pueblos: G, destino: 'r-gab' }))
  })

  it('el apellido solo sigue preguntando', () => {
    const e = entender('los de gonzalez', ctx)
    expect(e.dudas.map((d) => d.tipo)).toEqual(['pueblo_o_persona'])
    expect(e.dudas[0].opciones[0]).toMatchObject({ etiqueta: 'El pueblo Joaquin V. Gonzales', clave: 'pueblo:JOAQUIN V. GONZALES' })
  })

  it('salen del nombre, también en otro pueblo', () => {
    for (const como of ['rdv', 'r del valle', 'rd valle']) {
      expect(entender(`mostrame los de ${como}`, ctx).filtro.pueblos).toEqual(['RIO DEL VALLE'])
    }
  })

  it('dos iniciales solas no son un pueblo', () => {
    for (const como of ['tp', 'll', 'lp', 'as']) expect(entender(`mostrame los de ${como}`, ctx).filtro.pueblos).toEqual([])
  })
})

describe('dudas', () => {
  const gonzalez = { nombre: 'Joaquín V. González', zonas: ['z-jg'], lat: null, lng: null }
  const ctx = { ...CONTEXTO, pueblos: [...PUEBLOS, gonzalez] }

  it('un nombre que es pueblo y persona se pregunta; la preposición lo resuelve', () => {
    expect(resumen(entender('los de gonzalez', ctx))).toEqual(mostrar({ dudas: ['pueblo_o_persona'] }))
    expect(resumen(entender('asignalos a gonzalez', ctx))).toEqual(asignar({ destino: 'r-mar', ref: 'plural' }))
    expect(resumen(entender('mostrame los pedidos que hay en gonzalez', ctx))).toEqual(mostrar({ pueblos: ['Joaquín V. González'] }))
  })

  it('dos pedidos que terminan igual se preguntan, no se elige', () => {
    const filas = [...CONTEXTO.filas, fila('p13', 21677, 'Kiosco Otro', Z.ga)]
    const e = entender('sacá el 677', { ...CONTEXTO, filas })
    expect(e.pedidos).toEqual([])
    expect(e.dudas.map((d) => d.tipo)).toEqual(['pedido'])
    expect(aplicarParche(e, e.dudas[0], e.dudas[0].opciones[1].parche).pedidos).toEqual(['p13'])
  })

  it('varios comercios parecidos se muestran para elegir', () => {
    const filas = [fila('a', 101, 'Almacén San Roque', Z.ga), fila('b', 102, 'Despensa San Roque', Z.ga)]
    const e = entender('buscá lo de roque', { ...CONTEXTO, filas })
    expect(e.dudas.map((d) => d.tipo)).toEqual(['comercio'])
    expect(e.dudas[0].opciones.map((o) => o.etiqueta)).toEqual(['Almacén San Roque', 'Despensa San Roque'])
    expect(e.dudas[0].opciones.every((o) => o.clave === 'comercio')).toBe(true)
  })

  it('pregunta en singular cuando es un solo pedido', () => {
    expect(entender('bajame el 677', CONTEXTO).dudas[0].pregunta).toBe('¿Querés la lista para preparar o sacarlo del reparto?')
    expect(entender('bajá los de Gaona', CONTEXTO).dudas[0].pregunta).toBe('¿Querés la lista para preparar o sacarlos del reparto?')
    expect(entender('sacale a Gabriel el 677', CONTEXTO).dudas[0].pregunta).toBe('¿Lo dejo sin repartidor o lo saco del reparto?')
  })

  it('el número que no está en el día no propone otro', () => {
    const e = entender('sacá el 5677', CONTEXTO)
    expect(e.pedidos).toEqual([])
    expect(e.noEncontrados).toEqual(['5677'])
  })

  it('el parche de una duda de repartidor completa el destino', () => {
    const e = entender('asigná a Juan', CONTEXTO)
    const [duda] = e.dudas
    expect(duda.opciones.map((o) => o.etiqueta)).toEqual(['Juan Paz', 'Juan Pérez'])
    expect(aplicarParche(e, duda, duda.opciones[1].parche)).toMatchObject({ destino: 'r-per', dudas: [] })
  })
})
