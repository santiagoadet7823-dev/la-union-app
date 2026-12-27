/**
 * EL REGISTRO (plan 59 §5): qué se pidió y qué se entendió, SIN NOMBRES. El pueblo y el número de
 * pedido quedan; los comercios, las personas y los números largos se cambian por una marca antes de
 * que la frase salga del aparato.
 */
import { hayCriterios } from './lugares'
import { palabrasDe, parecido, sinAcentos, VOCABULARIO } from './vocabulario'

// Los topes son los CHECK de db/131.
const TOPE_FRASE = 300
const TOPE_ELIGIO = 80
const TOPE_PEDIDOS = 1000
const TOPE_ENTENDIDO = 3000

// Un teléfono o un documento dictado cifra por cifra ("tres, ocho, siete…").
const CIFRA = '(?:cero|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|\\d)'
const DICTADO_LARGO = new RegExp(`\\b${CIFRA}(?:[\\s,.-]+${CIFRA}){6,}\\b`, 'gi')

const palabrasUtiles = (nombres, minimo) =>
  [...new Set(nombres.flatMap(palabrasDe))].filter((w) => w.length >= minimo && !VOCABULARIO.has(w) && !/^\d+$/.test(w))

/**
 * `usados`: las palabras que el entendedor tomó como persona o comercio (ganan sobre el pueblo, por
 * si un apellido es también un lugar).
 */
export function anonimizar(frase, { comercios = [], personas = [], pueblos = [], usados = {} } = {}) {
  const dePueblo = palabrasUtiles(pueblos.map((p) => p.nombre), 4)
  const dePersona = palabrasUtiles(personas, 2)
  const deComercio = palabrasUtiles(comercios, 3)
  const esUna = (t, palabras) => palabras.some((w) => parecido(t, w) != null)
  const tomadas = { persona: new Set(usados.persona || []), comercio: new Set(usados.comercio || []) }

  return String(frase || '')
    .replace(/\+?\d(?:[\s.()-]*\d){6,}/g, '[numero]')
    .replace(DICTADO_LARGO, '[numero]')
    .replace(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+/g, (palabra, desde, entera) => {
      if (entera[desde - 1] === '[') return palabra // las marcas ya puestas
      const t = sinAcentos(palabra).toLowerCase()
      if (tomadas.persona.has(t)) return '[persona]'
      if (tomadas.comercio.has(t)) return '[comercio]'
      if (VOCABULARIO.has(t) || esUna(t, dePueblo)) return palabra
      if (esUna(t, dePersona)) return '[persona]'
      if (esUna(t, deComercio)) return '[comercio]'
      return palabra
    })
    .replace(/(\[(?:persona|comercio)\])(?:(?:\s+(?:de|del|el|la|los|las))*\s+\1)+/gi, '$1') // "Kiosco La Esquina" es uno solo
    .slice(0, TOPE_FRASE)
}

/** Lo que se entendió, en claves e ids. */
export function resumenEntendido(e, listas) {
  const r = { accion: e.accion }
  if (hayCriterios(e.filtro)) {
    const { sumados, ...filtro } = e.filtro
    r.filtro = Object.fromEntries(Object.entries(filtro).filter(([, v]) => (Array.isArray(v) ? v.length : v)))
    if (sumados.length) r.filtro.sumados = sumados.length
  }
  if (e.dia) r.dia = e.dia.fecha || e.dia.vista
  if (e.destino) r.destino = e.destino
  if (e.motivo) r.motivo = e.motivo
  if (e.numeros.length) r.numeros = e.numeros.filter((n) => n.length < 7).slice(0, 20)
  if (e.referencia) r.referencia = e.referencia
  if (e.todos) r.todos = true
  if (e.noEntendido.length) r.noEntendido = e.noEntendido.slice(0, 20).map((w) => anonimizar(w, listas))
  return JSON.stringify(r).length > TOPE_ENTENDIDO ? { accion: e.accion, recortado: true } : r
}

export function filaRegistro({ id, idEmpresa, idUsuario, origen, frase, entendido, resultado, eligio, idPedidos, listas }) {
  const conUsados = { ...listas, usados: entendido?.usados }
  return {
    id,
    id_empresa: idEmpresa,
    id_usuario: idUsuario,
    origen,
    frase: anonimizar(frase, conUsados),
    entendio: entendido ? resumenEntendido(entendido, conUsados) : {},
    resultado,
    eligio: eligio ? String(eligio).slice(0, TOPE_ELIGIO) : null,
    id_pedidos: (idPedidos || []).slice(0, TOPE_PEDIDOS),
  }
}
