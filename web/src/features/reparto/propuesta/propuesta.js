/**
 * REGLAS DE LA PROPUESTA DE REPARTO (plan 63). Sin React ni red: quién la ve, qué se puede asignar de cada
 * recorrido, cómo se deshace y lo que queda guardado en el equipo.
 *
 * La propuesta la arma el servidor a las 6:50 (`supabase/functions/reparto-organizar`) y no cambia en el día;
 * los pedidos sí. Por eso todo lo que se asigna sale de cruzar la propuesta con las filas de la pantalla.
 */
import { PALETA } from '../../../lib/colors'
import { fmtPesos } from '../../../lib/format'
import { elegibleReparto, faltanAsignar } from '../etapas'

export const PERMISO = 'reparto_organizado'

/** La misma regla que `propuesta_de_reparto` (db/132). La que manda es la de la base. */
export const puedeVerPropuesta = ({ rol, permisos }) =>
  rol === 'superadmin' || ((rol === 'admin' || rol === 'encargado') && (permisos || []).includes(PERMISO))

/** `usuario|empresa|día`, o null cuando no hay que pedirla ni mostrarla. */
export function claveDePropuesta({ rol, permisos, vista, idUsuario, idEmpresa, dia }) {
  if (vista !== 'hoy' || !idEmpresa || !dia || !puedeVerPropuesta({ rol, permisos })) return null
  return `${idUsuario || ''}|${idEmpresa}|${dia}`
}

/* ── La propuesta contra los pedidos de la pantalla ───────────────────────────────────────────── */

export const pedidosDeParadas = (paradas) => (paradas || []).flatMap((p) => p.pedidos)

/**
 * Por recorrido: `libres` (filas que se pueden asignar), `conRepartidor` (cuántos ya tienen), `lleva` (ids de
 * quienes los tienen) y `noEstan` (anulados, pasados de día o que ya no se asignan).
 */
export function estadoDeRecorridos(recorridos, filas) {
  const porId = new Map(filas.map((p) => [p.id, p]))
  return recorridos.map((r) => {
    const libres = []
    const lleva = new Set()
    let conRepartidor = 0
    let noEstan = 0
    for (const { id } of pedidosDeParadas(r.paradas)) {
      const fila = porId.get(id)
      if (fila?.id_repartidor) {
        conRepartidor++
        lleva.add(fila.id_repartidor)
      } else if (fila && elegibleReparto(fila)) libres.push(fila)
      else noEstan++
    }
    return { numero: r.numero, libres, conRepartidor, lleva: [...lleva], noEstan }
  })
}

/**
 * Los sin repartidor que no están en ningún recorrido: `paraUbicar` (la propuesta los dejó afuera porque no pudo
 * ubicar el comercio) y `despues` (entraron o cambiaron después de armarla).
 */
export function fueraDeLaPropuesta(detalle, filas) {
  const enRecorridos = new Set(detalle.recorridos.flatMap((r) => pedidosDeParadas(r.paradas)).map((p) => p.id))
  const sinUbicar = new Set(pedidosDeParadas(detalle.paraUbicar).map((p) => p.id))
  let despues = 0
  let paraUbicar = 0
  for (const p of faltanAsignar(filas)) {
    if (enRecorridos.has(p.id)) continue
    if (sinUbicar.has(p.id)) paraUbicar++
    else despues++
  }
  return { despues, paraUbicar }
}

/* ── Usar y deshacer ──────────────────────────────────────────────────────────────────────────── */

/** `elegidos`: número de recorrido → id de repartidor. Un repartidor con dos recorridos va en una sola tanda. */
export function planDeUso(estado, elegidos) {
  const tandas = new Map()
  for (const r of estado) {
    const idRepartidor = elegidos[r.numero]
    if (!idRepartidor || !r.libres.length) continue
    if (!tandas.has(idRepartidor)) tandas.set(idRepartidor, { idRepartidor, pedidos: [], recorridos: [] })
    const t = tandas.get(idRepartidor)
    t.pedidos.push(...r.libres)
    t.recorridos.push(r.numero)
  }
  return [...tandas.values()]
}

/**
 * El plan con los pedidos recién leídos: entran solo los que siguen para asignar. De los que quedan afuera,
 * `conRepartidor` ya tienen uno y `noEstan` se anularon, se entregaron o ya no existen.
 */
export function rehacerPlan(plan, frescos) {
  const porId = new Map(frescos.map((p) => [p.id, p]))
  let conRepartidor = 0
  let noEstan = 0
  const vigente = plan.map((t) => {
    const pedidos = []
    for (const { id } of t.pedidos) {
      const fresco = porId.get(id)
      if (!fresco || fresco.estado === 'Anulado') noEstan++
      else if (fresco.id_repartidor) conRepartidor++
      else if (elegibleReparto(fresco)) pedidos.push(fresco)
      else noEstan++
    }
    return { ...t, pedidos }
  }).filter((t) => t.pedidos.length)
  return { plan: vigente, conRepartidor, noEstan }
}

/**
 * Lo que se puede deshacer de `hechos` (`[{ idRepartidor, ids }]`): solo los pedidos que todavía tienen el
 * repartidor que se les puso. `yaSalieron` lo conservan, pero ya no se reasignan (están en camino o entregados).
 */
export function planDeDeshacer(hechos, filas) {
  const porId = new Map(filas.map((p) => [p.id, p]))
  const pedidos = []
  let yaSalieron = 0
  for (const { idRepartidor, ids } of hechos) {
    for (const id of ids) {
      const fila = porId.get(id)
      if (fila?.id_repartidor !== idRepartidor) continue
      if (elegibleReparto(fila)) pedidos.push(fila)
      else yaSalieron++
    }
  }
  return { pedidos, yaSalieron }
}

/**
 * Lo mismo para deshacer: de `pedidos` (los que la pantalla cree con el repartidor puesto) quedan los que, recién
 * leídos, lo siguen teniendo y no salieron.
 */
export function rehacerDeshacer(pedidos, frescos) {
  const porId = new Map(frescos.map((p) => [p.id, p]))
  const vigentes = []
  let cambiaron = 0
  let yaSalieron = 0
  let noEstan = 0
  for (const { id, id_repartidor: puesto } of pedidos) {
    const fresco = porId.get(id)
    if (!fresco || fresco.estado === 'Anulado') noEstan++
    else if (fresco.id_repartidor !== puesto) cambiaron++
    else if (elegibleReparto(fresco)) vigentes.push(fresco)
    else yaSalieron++
  }
  return { pedidos: vigentes, cambiaron, yaSalieron, noEstan }
}

/** Suma una tanda nueva a lo ya hecho en el día. Un pedido queda anotado una sola vez, con el último repartidor. */
export function sumarHechos(previos, nuevos) {
  const movidos = new Set(nuevos.flatMap((h) => h.ids))
  const juntos = new Map()
  for (const { idRepartidor, ids } of [...previos.map((h) => ({ ...h, ids: h.ids.filter((id) => !movidos.has(id)) })), ...nuevos]) {
    if (ids.length) juntos.set(idRepartidor, [...(juntos.get(idRepartidor) || []), ...ids])
  }
  return [...juntos].map(([idRepartidor, ids]) => ({ idRepartidor, ids }))
}

/**
 * Asigna el plan, una vez por repartidor. `asignar` y `aplicar` son los de Reparto del día. Si una falla, se corta
 * ahí y se devuelve qué quedó hecho y qué no.
 */
export async function aplicarPlan(plan, { asignar, aplicar }) {
  const hechos = []
  for (let i = 0; i < plan.length; i++) {
    const { idRepartidor, pedidos } = plan[i]
    try {
      const filas = await asignar(pedidos, idRepartidor)
      aplicar(filas)
      hechos.push({ idRepartidor, ids: filas.map((p) => p.id) })
    } catch (error) {
      return { hechos, pendientes: plan.slice(i), error }
    }
  }
  return { hechos, pendientes: [], error: null }
}

/* ── Lo que queda en el equipo ────────────────────────────────────────────────────────────────── */

const USADO = 'lu-reparto-usado:'
const PLEGADA = 'lu-reparto-plegada:'
const almacen = () => (typeof localStorage === 'undefined' ? null : localStorage)

/** Lo asignado con la propuesta, para poder deshacerlo. La clave lleva persona, empresa y día. */
export function leerUsado(clave, storage = almacen()) {
  try {
    const hechos = JSON.parse(storage.getItem(USADO + clave) || '[]')
    return Array.isArray(hechos) ? hechos : []
  } catch (_) {
    return []
  }
}

export function guardarUsado(clave, hechos, storage = almacen()) {
  try {
    // Lo de otros días ya no se puede deshacer desde acá: se borra para que no se junte.
    const dia = clave.split('|').pop()
    const viejas = []
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i)
      if (k?.startsWith(USADO) && !k.endsWith(`|${dia}`)) viejas.push(k)
    }
    viejas.forEach((k) => storage.removeItem(k))
    if (hechos.length) storage.setItem(USADO + clave, JSON.stringify(hechos))
    else storage.removeItem(USADO + clave)
  } catch (_) { /* sin lugar o modo privado: se asigna igual, sin poder deshacer al volver */ }
}

export function leerPlegada(idUsuario, storage = almacen()) {
  try { return storage.getItem(PLEGADA + idUsuario) === '1' } catch (_) { return false }
}

export function guardarPlegada(idUsuario, plegada, storage = almacen()) {
  try { storage.setItem(PLEGADA + idUsuario, plegada ? '1' : '0') } catch (_) { /* modo privado */ }
}

/* ── Textos y mapa ────────────────────────────────────────────────────────────────────────────── */

export const cuantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`

// Con espacios que no cortan: un número nunca queda en un renglón y su unidad en el otro.
export const sinCorte = (texto) => texto.replace(/ /g, '\u00a0')

/** 784 → '13 h 04 min', sin cortes. */
export function fmtMinutos(minutos) {
  const total = Math.round(minutos)
  const h = Math.floor(total / 60)
  return sinCorte(h ? `${h} h ${String(total % 60).padStart(2, '0')} min` : `${total} min`)
}

/** Paradas, pedidos, importe (sin centavos) y km de un recorrido. Se corta solo entre un dato y el otro. */
export const datosDeRecorrido = (r) => [
  cuantos(r.cantidadParadas, 'parada', 'paradas'),
  cuantos(r.cantidadPedidos, 'pedido', 'pedidos'),
  fmtPesos(Math.round(r.importe)),
  `${Math.round(r.km)} km`,
].map(sinCorte).join('\u00a0· ')

/** Sin punto de salida no hay ida ni vuelta que contar, y queda un solo tiempo. */
export function textoTiempos(r, conSalida) {
  return conSalida
    ? `${fmtMinutos(r.minutos)} si vuelve en el día, ${fmtMinutos(r.minutosSinRegreso)} hasta la última entrega`
    : `${fmtMinutos(r.minutosSinRegreso)} entre la primera y la última entrega`
}

/** Por dónde pasa, en orden. */
export const lugaresDe = (r) =>
  r.zonas.map((z) => z.nombre || z.etiqueta).filter((nombre, i, todos) => nombre !== todos[i - 1]).join(', ')

// Los colores de la paleta de personas, salteados para que dos recorridos seguidos no se parezcan.
const ORDEN_COLOR = [9, 1, 5, 12, 14, 7, 11, 4, 15, 2, 13, 0] // el rojo al final: esto no es una alarma
export const colorRecorrido = (numero) => PALETA[ORDEN_COLOR[(numero - 1) % ORDEN_COLOR.length]]

/** Lo que pide `LeafletMap`. El número va en la primera parada y en los pines: el color no es la única señal. */
export function capasDelMapa(recorridos) {
  const trails = []
  const markers = []
  const clients = []
  for (const r of recorridos) {
    const color = colorRecorrido(r.numero)
    const points = r.paradas.map(({ lat, lng }) => ({ lat, lng }))
    trails.push({ id: `recorrido-${r.numero}`, color, points })
    markers.push({ ...points[0], label: String(r.numero), color, title: `Recorrido ${r.numero}: primera parada` })
    for (const p of r.paradas) {
      clients.push({ lat: p.lat, lng: p.lng, color, abrev: String(r.numero), nombre: `parada ${p.orden}: ${p.comercio}` })
    }
  }
  return { trails, markers, clients }
}
