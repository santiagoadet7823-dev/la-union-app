/**
 * A DÓNDE LLEVA EL ASISTENTE (plan 59 §14), sin React: qué pantallas tiene cada persona, cómo se
 * piden con palabras y qué frases son de Reparto del día.
 */
import { itemsDeGestion } from '../../lib/gestion'
import {
  ATRASADOS, CANCELA, CONFIRMA, DE_LA_LISTA, palabrasDe, parecido, SIN_REPARTIDOR, tokenizar, VERBOS,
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

/** Las pantallas de esta persona. `nombres`: cómo las llama la supervisión en la que está. */
export function destinosDe(rol, permisos, nombres = {}) {
  return [...itemsDeGestion(rol, permisos).map((i) => ({ clave: i.key, nombre: i.label })), ...FIJAS]
    .map((d) => ({ ...d, nombre: nombres[d.clave] || d.nombre }))
}

const ORDEN = ['reparto', 'pedidos', 'clientes', 'mapa', 'reportes', 'usuarios', 'catalogo', 'dash']

/** Las que se ofrecen como botón: las de todos los días, menos la que ya está a la vista. */
export function sugeridos(destinos, actual, cuantos = 4) {
  return ORDEN.map((clave) => destinos.find((d) => d.clave === clave))
    .filter((d) => d && d.clave !== actual)
    .slice(0, cuantos)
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
const FRASES_DE_REPARTO = [...SIN_REPARTIDOR, ...ATRASADOS, ...DE_LA_LISTA]

/** Lo que se hace en Reparto del día: asignar, sacar, lo que no tiene repartidor o un número de pedido. */
export function esDeReparto(texto) {
  const palabras = palabrasDe(texto)
  const seguidas = ` ${palabras.join(' ')} `
  return palabras.some((w) => VERBOS_DE_REPARTO.has(w))
    || FRASES_DE_REPARTO.some((f) => seguidas.includes(` ${f} `))
    || tokenizar(texto).tokens.some((t) => /^\d{3,}$/.test(t.t))
}

const SI = new Set([...CONFIRMA, 'vamos', 'si vamos', 'dale vamos', 'llevame'])
const NO = new Set([...CANCELA, 'ahora no', 'no ahora', 'no vamos'])

/** La respuesta escrita a "¿Vamos?": 'si', 'no' o null. */
export function siONo(texto) {
  const dicho = palabrasDe(texto).join(' ')
  return SI.has(dicho) ? 'si' : NO.has(dicho) ? 'no' : null
}
