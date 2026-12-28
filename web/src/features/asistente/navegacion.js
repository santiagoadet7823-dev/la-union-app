/**
 * A DÓNDE LLEVA EL ASISTENTE (plan 59 §14), sin React: qué pantallas tiene cada persona, cómo se
 * piden con palabras, qué ofrece en cada una y qué frases son de Reparto del día.
 */
import { itemsDeGestion } from '../../lib/gestion'
import {
  ATRASADOS, CAMBIAR_REPARTIDOR, CANCELA, CONFIRMA, DE_LA_LISTA, NO_VA, palabrasDe, parecido, SACAR_REPARTIDOR,
  SIN_REPARTIDOR, tokenizar, VERBOS,
} from '../reparto/asistente/vocabulario'

// Además de las pantallas de Gestión, todas las supervisiones tienen mapa y números.
const FIJAS = [{ clave: 'mapa', nombre: 'Mapa' }, { clave: 'dash', nombre: 'Dashboard' }]

const DICHOS = {
  mapa: ['mapa', 'mapas', 'mapa en vivo', 'monitoreo'],
  dash: ['dashboard', 'tablero', 'resumen', 'numeros', 'inicio'],
  reportes: ['reportes', 'reporte'],
  informes: ['informes', 'informe'],
  pedidos: ['pedidos', 'pedido'],
  reparto: ['reparto del dia', 'reparto'],
  clientes: ['clientes', 'cliente', 'cartera', 'comercios'],
  zonas: ['zonas'],
  catalogo: ['catalogo', 'productos', 'articulos'],
  faltante: ['faltante', 'faltantes'],
  usuarios: ['equipo', 'usuarios'],
  invitar: ['invitar', 'invitar por qr'],
  duplicados: ['revisar repetidos', 'repetidos', 'duplicados'],
  respaldo: ['respaldo'],
  empresas: ['empresas'],
  salud: ['salud del parque', 'salud'],
}

const IR = new Set('llevame llevar lleva abri abrime abrir anda andate ir vamos pasame pasa entra entrar volve volver'.split(' '))
const VER = new Set('mostrame mostra mostrar muestrame ver veamos'.split(' '))
const DE_MAS = new Set(
  'a al la el los las de del en hasta pantalla seccion menu pagina por favor porfa che me quiero quisiera necesito podes podrias puedes ahora gestion'.split(' '),
)

const sinDeMas = (frase) => palabrasDe(frase).filter((w) => !DE_MAS.has(w)).join(' ')

// Vendedor y repartidor no van por Gestión: sus destinos son sus pantallas, con las palabras de cada uno.
const PROPIOS = {
  vendedor: [
    { clave: 'inicio', nombre: 'Inicio', dichos: ['inicio', 'clientes', 'mis clientes', 'comercios', 'la lista'] },
    { clave: 'ruta', nombre: 'Ruta', dichos: ['ruta', 'mi ruta', 'mapa', 'mi mapa', 'recorrido'] },
    { clave: 'catalogo', nombre: 'Catálogo', dichos: ['catalogo'] },
  ],
  repartidor: [
    { clave: 'entregas', nombre: 'Mis entregas', dichos: ['mis entregas', 'entregas', 'la hoja', 'mi hoja', 'hoja de entregas', 'inicio'] },
    { clave: 'mapa', nombre: 'Mapa', dichos: ['mapa', 'mi mapa', 'mapa de entregas', 'recorrido'] },
  ],
}

/** Las pantallas de esta persona. `nombres`: cómo las llama la supervisión en la que está. */
export function destinosDe(rol, permisos, nombres = {}) {
  const todas = PROPIOS[rol] || [...itemsDeGestion(rol, permisos).map((i) => ({ clave: i.key, nombre: i.label })), ...FIJAS]
  return todas.map((d) => ({ ...d, nombre: nombres[d.clave] || d.nombre }))
}

const ORDEN = ['reparto', 'pedidos', 'clientes', 'inicio', 'entregas', 'ruta', 'mapa', 'reportes', 'usuarios', 'catalogo', 'dash']

/** Las que se ofrecen como botón: las de todos los días, menos la que ya está a la vista. */
export function sugeridos(destinos, actual, cuantos = 4) {
  return ORDEN.map((clave) => destinos.find((d) => d.clave === clave))
    .filter((d) => d && d.clave !== actual)
    .slice(0, cuantos)
}

// `manda` corre la consulta; `escribe` deja el comienzo en el campo para completarlo.
const DE_VENTAS = [
  { rotulo: 'Ventas de hoy', manda: 'ventas de hoy' },
  { rotulo: 'Ventas de la semana', manda: 'ventas de la semana' },
  { rotulo: 'Por vendedor', manda: 'ventas por vendedor' },
  { rotulo: 'Por rubro', manda: 'ventas por rubro' },
  { rotulo: 'Lo más vendido', manda: 'lo más vendido' },
]

const EL_DIA_DE = { rotulo: 'El día de…', escribe: 'el día de ' }
const DEL_EQUIPO = [
  { rotulo: 'Cómo viene el equipo', manda: 'cómo viene el equipo' },
  { rotulo: 'Pedidos lejos del comercio', manda: 'quién toma pedidos lejos del comercio' },
  { rotulo: 'Avisos de la semana', manda: 'avisos de la semana' },
  EL_DIA_DE,
]

/** Los botones del pie en las pantallas que contestan consultas. En las demás va "Llevame a". */
export const CONSULTAS_DE = {
  pedidos: [
    { rotulo: 'Buscar un pedido', escribe: 'pedido ' },
    { rotulo: 'Pedidos de un comercio', escribe: 'pedidos de ' },
    { rotulo: 'El primero de hoy', manda: 'el primer pedido de hoy' },
  ],
  clientes: [
    { rotulo: 'Sin comprar hace 30 días', manda: 'sin comprar hace 30 días' },
    { rotulo: 'Sin visitar esta semana', manda: 'sin visitar esta semana' },
    { rotulo: 'Buscar un comercio', escribe: 'comercio ' },
  ],
  dash: DE_VENTAS,
  reportes: DE_VENTAS,
  catalogo: [{ rotulo: 'Precio de un artículo', escribe: 'precio de ' }],
  mapa: [
    { rotulo: 'En la calle ahora', manda: 'quién está en la calle' },
    { rotulo: 'Avisos abiertos', manda: 'avisos' },
    { rotulo: 'Visitas de hoy', manda: 'visitas de hoy' },
    EL_DIA_DE,
  ],
  usuarios: DEL_EQUIPO,
  // En el panel del teléfono, "Equipo" es una pestaña propia.
  equipo: DEL_EQUIPO,
  zonas: [
    { rotulo: 'Análisis de zonas', manda: 'análisis de zonas' },
    { rotulo: 'Una zona…', escribe: 'zona ' },
  ],
  // "Mi jornada" del encargado.
  jornada: [
    { rotulo: 'Mi día', manda: 'mi día' },
    { rotulo: 'Sin visitar hoy', manda: 'sin visitar hoy' },
  ],
}

/** Un ejemplo para el "No entendí" de esas mismas pantallas. */
export const EJEMPLO_DE = {
  pedidos: 'pedido 677',
  clientes: 'sin comprar hace 30 días',
  dash: 'ventas de hoy',
  reportes: 'ventas de hoy',
  catalogo: 'precio de la yerba',
  mapa: 'quién está en la calle',
  usuarios: 'cómo viene el equipo',
  equipo: 'cómo viene el equipo',
  zonas: 'análisis de zonas',
  jornada: 'mi día',
}

function claveDicha(resto) {
  const claves = Object.keys(DICHOS)
  const igual = claves.find((c) => DICHOS[c].some((d) => sinDeMas(d) === resto))
  if (igual || resto.includes(' ') || resto.length < 5) return igual || null
  // Un error de tipeo en una palabra larga: "clintes", "catalgo".
  return claves.find((c) => DICHOS[c].some((d) => !d.includes(' ') && parecido(resto, d) != null)) || null
}

/**
 * ¿La frase pide ir a una pantalla? Sólo si no dice nada más que eso. Devuelve
 * `{ clave, nombre }`, `{ sinAcceso: true }` o null.
 */
export function entenderPantalla(texto, destinos, actual) {
  const palabras = palabrasDe(texto)
  const pideIr = palabras.some((w) => IR.has(w))
  const pideVer = palabras.some((w) => VER.has(w))
  const resto = palabras.filter((w) => !IR.has(w) && !VER.has(w) && !DE_MAS.has(w)).join(' ')
  const propia = resto && destinos.find((d) => d.dichos?.some((x) => sinDeMas(x) === resto))
  if (propia) return { clave: propia.clave, nombre: propia.nombre }
  const clave = resto && claveDicha(resto)
  if (!clave) return null
  // En Reparto del día, "mostrame los pedidos" habla de la lista que está a la vista.
  if (actual === 'reparto' && pideVer && !pideIr && (clave === 'pedidos' || clave === 'reparto')) return null
  const destino = destinos.find((d) => d.clave === clave)
  return destino ? { clave, nombre: destino.nombre } : { sinAcceso: true }
}

// Palabras de Reparto que también se dicen en cualquier otro lado no alcanzan para ofrecer ir.
const GENERICAS = new Set('dar pone poner manda mandar anota anotar deja dejar'.split(' '))
const VERBOS_DE_REPARTO = new Set(
  [...VERBOS.asignar, ...VERBOS.sacar, ...VERBOS.bajar, ...VERBOS.deshacer, 'tilda', 'tildar', 'tildalos'].filter((w) => !GENERICAS.has(w)),
)
const FRASES_DE_REPARTO = [...SIN_REPARTIDOR, ...ATRASADOS, ...DE_LA_LISTA, ...CAMBIAR_REPARTIDOR, ...SACAR_REPARTIDOR]

/** Un número de tres cifras o más: fuera de una consulta, es un pedido del que se quiere hacer algo. */
export const hayNumero = (texto) => tokenizar(texto).tokens.some((t) => /^\d{3,}$/.test(t.t))

export const hayVerboDeReparto = (texto) => palabrasDe(texto).some((w) => VERBOS_DE_REPARTO.has(w))

/** Lo que se hace en Reparto del día: asignar, sacar, lo que no tiene repartidor o un pedido que no va. */
export function esDeReparto(texto) {
  const palabras = palabrasDe(texto)
  const seguidas = ` ${palabras.join(' ')} `
  const dice = (frases) => frases.some((f) => seguidas.includes(` ${f} `))
  return hayVerboDeReparto(texto) || dice(FRASES_DE_REPARTO) || (dice(NO_VA) && hayNumero(texto))
}

/** ¿Pide asignar, sacar o mover un pedido? Para quien no tiene Reparto del día: a él no se le ofrece ir. */
export function pideMoverPedidos(texto) {
  const seguidas = ` ${palabrasDe(texto).join(' ')} `
  const dice = (frases) => frases.some((f) => seguidas.includes(` ${f} `))
  return hayVerboDeReparto(texto) || dice(CAMBIAR_REPARTIDOR) || dice(SACAR_REPARTIDOR) || (dice(NO_VA) && hayNumero(texto))
}

const SI = new Set([...CONFIRMA, 'vamos', 'si vamos', 'dale vamos', 'llevame'])
const NO = new Set([...CANCELA, 'ahora no', 'no ahora', 'no vamos'])

/** La respuesta escrita a "¿Vamos?": 'si', 'no' o null. */
export function siONo(texto) {
  const dicho = palabrasDe(texto).join(' ')
  return SI.has(dicho) ? 'si' : NO.has(dicho) ? 'no' : null
}
