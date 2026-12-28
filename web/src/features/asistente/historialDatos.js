/**
 * "LO QUE PREGUNTÉ" (plan 59 §14, parte 3): de las filas del registro a la lista de la ventana. Sólo
 * lee lo que ya se guarda, que va sin nombres.
 */
import { nombreDiaSemana, sumarDias } from '../../lib/comparar'
import { conTimeout } from '../../lib/conTimeout'
import { hoyStr } from '../../lib/format'
import { ESPERA_CONSULTA_MS, sinSenal } from './consultor'
import * as lecturas from './datosEquipo'

export const TOPE_HISTORIAL = 30
const DIAS = 30 // lo que dura `frase` en la base (db/131)

const MARCAS = /\[(persona|comercio|numero)\]/g

/** La frase como se muestra, con "…" donde había un nombre o un número largo. */
export const conPuntos = (frase) => frase.replace(MARCAS, '…')

/** La frase para dejar en el campo: sin las marcas. Si terminaba en una, queda el lugar para escribir. */
export function paraEscribir(frase) {
  const limpia = frase.replace(MARCAS, ' ').replace(/\s+/g, ' ').trim()
  return limpia && /\[(persona|comercio|numero)\]\s*$/.test(frase) ? `${limpia} ` : limpia
}

function titulo(dia, hoy) {
  if (dia === hoy) return 'Hoy'
  if (dia === sumarDias(hoy, -1)) return 'Ayer'
  const nombre = nombreDiaSemana(dia)
  return `${nombre.charAt(0).toUpperCase()}${nombre.slice(1)} ${dia.slice(8, 10)}/${dia.slice(5, 7)}`
}

/**
 * `filas`: de la más nueva a la más vieja. Devuelve `[{ dia, titulo, frases: [{ texto, escribir }] }]`,
 * sin repetidos seguidos ni iguales dentro del mismo día, hasta TOPE_HISTORIAL renglones.
 */
export function armarHistorial(filas, hoy) {
  const dias = []
  const vistas = new Set()
  let anterior = null
  let van = 0
  for (const f of filas) {
    if (van >= TOPE_HISTORIAL) break
    const frase = String(f.frase || '').trim()
    if (!frase) continue
    const texto = conPuntos(frase)
    const clave = texto.toLowerCase()
    const dia = hoyStr(new Date(f.creado_ts))
    if (clave === anterior || vistas.has(`${dia} ${clave}`)) continue
    anterior = clave
    vistas.add(`${dia} ${clave}`)
    if (dias[dias.length - 1]?.dia !== dia) dias.push({ dia, titulo: titulo(dia, hoy), frases: [] })
    dias[dias.length - 1].frases.push({ texto, escribir: paraEscribir(frase) })
    van++
  }
  return dias
}

/** `{ estado: 'ok', dias }`, o `{ estado: 'sin_senal' | 'error' }`. */
export async function cargarHistorial({ idEmpresa, idUsuario, ahora = Date.now(), leer = lecturas.historial }) {
  try {
    const desde = new Date(ahora - DIAS * 86400000).toISOString()
    const filas = await conTimeout(Promise.resolve(leer(idEmpresa, idUsuario, desde)), ESPERA_CONSULTA_MS, 'consulta')
    return { estado: 'ok', dias: armarHistorial(filas || [], hoyStr(new Date(ahora))) }
  } catch (err) {
    if (sinSenal(err)) return { estado: 'sin_senal' }
    console.error('[asistente] no se pudo leer el historial', err)
    return { estado: 'error' }
  }
}
