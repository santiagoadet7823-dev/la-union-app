/**
 * PERÍODOS DE LOS INFORMES (plan 56, db/118).
 *
 * El identificador del período es el MISMO en tres lados y tiene que seguir siéndolo:
 *   - `informe_periodo()` en la base (db/118 §4), que valida y arma el texto;
 *   - `sacar_datos.sh` del generador (informe-mensual\), que lo usa de nombre de carpeta;
 *   - esta pantalla, que lo muestra con palabras.
 *     `2026-12-q1` = 1.ª quincena · `2026-12` = mes · `r-2026-12-01_2026-12-20` = rango libre.
 *
 * Las fechas son de calendario (sin hora): se arman y comparan como texto `AAAA-MM-DD`, igual que
 * `hoyStr()`. Un `Date` con hora corre un día en Salta después de las 21 (UTC−3) — ya pasó en
 * Supervisión (ver el comentario de `hoyStr` en lib/format.js).
 */
import { hoyStr } from '../../lib/format'

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

const dos = (n) => String(n).padStart(2, '0')
const ultimoDia = (a, m) => new Date(a, m, 0).getDate() // m en 1..12
export const fechaCorta = (s) => { const [a, m, d] = s.split('-'); return `${d}/${m}/${a}` }

/** Rango de la quincena `q` (1 | 2) del mes `m` (1..12) del año `a`. */
export function rangoQuincena(a, m, q) {
  return q === 1
    ? { desde: `${a}-${dos(m)}-01`, hasta: `${a}-${dos(m)}-15` }
    : { desde: `${a}-${dos(m)}-16`, hasta: `${a}-${dos(m)}-${dos(ultimoDia(a, m))}` }
}

export function rangoMes(a, m) {
  return { desde: `${a}-${dos(m)}-01`, hasta: `${a}-${dos(m)}-${dos(ultimoDia(a, m))}` }
}

/**
 * Opciones para el selector "Pedir informe": las últimas `n` quincenas y meses YA TERMINADOS
 * (el servidor rechaza con `periodo-no-terminado` lo que termina hoy o después; acá ni se ofrece).
 */
export function opcionesRecientes(tipo, n = 6, hoy = hoyStr()) {
  const [ha, hm] = hoy.split('-').map(Number)
  const out = []
  let a = ha
  let m = hm
  for (let vuelta = 0; vuelta < 14 && out.length < n; vuelta++) {
    if (tipo === 'quincena') {
      for (const q of [2, 1]) {
        const r = rangoQuincena(a, m, q)
        if (r.hasta < hoy && out.length < n) out.push({ ...r, etiqueta: `${q === 1 ? '1.ª' : '2.ª'} quincena de ${MESES[m - 1]} ${a}` })
      }
    } else {
      const r = rangoMes(a, m)
      if (r.hasta < hoy) out.push({ ...r, etiqueta: `${MESES[m - 1][0].toUpperCase()}${MESES[m - 1].slice(1)} ${a}` })
    }
    m -= 1
    if (m === 0) { m = 12; a -= 1 }
  }
  return out
}

/** El período con palabras: "1.ª quincena de diciembre 2026", "Noviembre 2026 · cierre", "01/12 al 20/12/2026". */
export function nombrePeriodo(inf) {
  const p = inf?.periodo || ''
  let r = p.match(/^(\d{4})-(\d{2})-q([12])$/)
  if (r) return `${r[3] === '1' ? '1.ª' : '2.ª'} quincena de ${MESES[Number(r[2]) - 1]} ${r[1]}`
  r = p.match(/^(\d{4})-(\d{2})$/)
  if (r) {
    const mes = MESES[Number(r[2]) - 1]
    return `${mes[0].toUpperCase()}${mes.slice(1)} ${r[1]}${inf.tipo === 'cierre' ? ' · cierre' : ''}`
  }
  if (inf?.desde && inf?.hasta) return `${fechaCorta(inf.desde).slice(0, 5)} al ${fechaCorta(inf.hasta)}`
  return p
}

export const TIPO_LABEL = { quincena: 'Quincena', mes: 'Mes', cierre: 'Cierre del mes', rango: 'Rango', vendedor: 'Vendedor' }

/** Máximo del rango libre: 92 días contando los dos extremos (`hasta - desde <= 91`, db/118). */
export const RANGO_MAX_DIAS = 92

export function diasEntre(desde, hasta) {
  const [a1, m1, d1] = desde.split('-').map(Number)
  const [a2, m2, d2] = hasta.split('-').map(Number)
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86400000) + 1
}

/**
 * Los `raise exception` de db/118 (`solicitar_informe` e `informe_periodo`) en palabras. Si llega
 * uno que no está acá, se muestra un genérico: nunca el código crudo.
 */
const ERRORES = {
  'sin-sesion': 'Tu sesión se cerró. Volvé a entrar y probá de nuevo.',
  'sin-permiso': 'Tu usuario no puede pedir informes. Lo pide un admin o un encargado.',
  'sin-empresa': 'Elegí una empresa para pedir el informe.',
  'sin-modulo': 'El servicio de informes no está habilitado para esta empresa.',
  'periodo-no-terminado': 'Ese período todavía no terminó. Se puede pedir desde el día siguiente al último.',
  'quincena-invalida': 'Las fechas no forman una quincena (del 1 al 15, o del 16 a fin de mes).',
  'mes-invalido': 'Las fechas no forman un mes completo.',
  'rango-largo': `El rango puede tener hasta ${RANGO_MAX_DIAS} días.`,
  'rango-invalido': 'La fecha "hasta" tiene que ser igual o posterior a "desde".',
  'tipo-invalido': 'Ese tipo de informe no se puede pedir desde acá.',
  'demasiados-pedidos': 'Ya se pidieron muchos informes hoy. Probá de nuevo mañana.',
}

export function mensajeError(error) {
  const txt = String(error?.message || error || '')
  const clave = Object.keys(ERRORES).find((k) => txt.includes(k))
  if (clave) return ERRORES[clave]
  if (/failed to fetch|network|timeout/i.test(txt)) return 'No hay conexión. Probá de nuevo cuando vuelva la señal.'
  return 'No se pudo pedir el informe. Probá de nuevo en un momento.'
}

/**
 * Motivo corto de un informe con `estado = 'error'`. El worker guarda el detalle técnico en
 * `informes.error` (para el log); a quien lo pidió le alcanza saber qué pasó en una línea.
 */
export function motivoCorto(err) {
  const t = String(err || '')
  // Texto de `validar_informe.py`: "el período no tiene pedidos cargados: no hay nada para informar".
  if (/no tiene pedidos|sin pedidos/i.test(t)) return 'No hubo pedidos en ese período.'
  if (!t) return 'No se pudo generar.'
  return 'No se pudo generar. Ya quedó registrado; podés pedirlo de nuevo.'
}
