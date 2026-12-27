/**
 * LOS CAMBIOS DEL ASISTENTE (plan 59 §3): a quién alcanza cada uno, qué queda afuera y qué dice.
 * Funciones puras; escribir es cosa de `motor.js`. La demostración usa estas mismas, así no puede
 * prometer algo que lo real no hace.
 */
import { diaCorto, DIAS_ATRASADOS, elegibleReparto, faltanAsignar, sumarDias } from '../etapas'
import { FILTRO_VACIO, nombreParaMostrar, nombrePueblo, textoFiltro } from './lugares'

export const MOTIVOS_QUITAR = [
  { k: 'no_entro', rotulo: 'No entró en el camión' },
  { k: 'falta_mercaderia', rotulo: 'Falta mercadería' },
  { k: 'pidio_cliente', rotulo: 'Lo pidió el cliente' },
  { k: 'otro', rotulo: 'Otro' },
]
export const textoMotivo = (k) => (MOTIVOS_QUITAR.find((m) => m.k === k)?.rotulo || 'Sin motivo').toLowerCase()

const SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
export const diaLargo = (dia) => `${SEMANA[new Date(`${dia}T00:00:00Z`).getUTCDay()]} ${diaCorto(dia)}`

/** Cómo se nombra la vista: suelta ("lunes 28/12") y dentro de una frase. `dia` null = atrasados. */
export const cuandoEs = (dia) =>
  (dia ? { corto: diaLargo(dia), enFrase: `el ${diaLargo(dia)}` } : { corto: 'atrasados', enFrase: 'en los atrasados' })

export const cuantos = (n, uno = 'pedido', varios = `${uno}s`) => `${n} ${n === 1 ? uno : varios}`
export const numeroDe = (p) => (p.numero ? `#${p.numero}` : 'sin número')
export const comercioDe = (p) => p.comercio?.name || 'Comercio dado de baja'
const mayuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1)

/** La respuesta a "mostrame…": cuántos hay y cuántos faltan asignar. */
export function textoMostrar(filas, filtro, cuando, nombres = new Map()) {
  const f = { ...FILTRO_VACIO, ...filtro }
  const sitio = textoFiltro({ pueblos: f.pueblos, zonas: f.zonas, zonasNum: f.zonasNum, zonasAbrev: f.zonasAbrev }, nombres)
  if (!filas.length) {
    const quien = f.repartidores.map((id) => nombres.get(id) || 'sin nombre').join(' o ')
    const partes = ['No hay pedidos', f.sinRepartidor && 'sin repartidor', sitio && `de ${sitio}`, quien && `que reparta ${quien}`, cuando.enFrase]
    return `${partes.filter(Boolean).join(' ')}${f.etapa ? ` en ${textoFiltro({ etapa: f.etapa })}` : ''}.`
  }
  const n = filas.length
  const sin = faltanAsignar(filas).length
  const faltan = sin < n ? `${sin} sin repartidor` : n === 1 ? 'sin repartidor' : 'todos sin repartidor'
  const cuenta = f.sinRepartidor ? `${n} sin repartidor` : sin ? `${cuantos(n)}, ${faltan}` : cuantos(n)
  const lugar = textoFiltro({ ...f, sinRepartidor: false }, nombres)
  return `${mayuscula([lugar, cuando.corto].filter(Boolean).join(', '))}: ${cuenta}.`
}

export function textoDudosos(n, pueblos) {
  const donde = pueblos.map(nombreParaMostrar).join(' y ')
  return n === 1
    ? `1 más está ubicado en ${donde} pero figura en otra zona.`
    : `${n} más están ubicados en ${donde} pero figuran en otra zona.`
}

/* ── Sacados ──────────────────────────────────────────────────────────────────────────────────── */

/** Pone encima de lo leído lo que la cola todavía no subió: las altas y después los cambios. */
export function superponerQuitados(base, altas, cambios) {
  const porId = new Map(base.map((q) => [q.id, q]))
  for (const q of altas) if (!porId.has(q.id)) porId.set(q.id, q)
  for (const c of cambios) for (const id of c.ids) if (porId.has(id)) porId.set(id, { ...porId.get(id), ...c.payload })
  return [...porId.values()]
}

/** id de pedido → el renglón: sin deshacer, de ese día, y el pedido sigue sin repartidor. */
export function sacadosDelDia(quitados, filas, dia) {
  const libres = new Set(filas.filter((p) => !p.id_repartidor).map((p) => p.id))
  const sacados = new Map()
  for (const q of quitados) {
    if (q.deshecho_ts || q.dia !== dia || !libres.has(q.id_pedido)) continue
    const previo = sacados.get(q.id_pedido)
    if (!previo || String(previo.quitado_ts) < String(q.quitado_ts)) sacados.set(q.id_pedido, q)
  }
  return sacados
}

/** Los sacados de los 7 días anteriores a hoy sin deshacer, uno por pedido (el último). */
export function quitadosParaRecordar(quitados, hoy) {
  const desde = sumarDias(hoy, -DIAS_ATRASADOS)
  const porPedido = new Map()
  for (const q of quitados) {
    if (q.deshecho_ts || q.dia >= hoy || q.dia < desde) continue
    const previo = porPedido.get(q.id_pedido)
    if (!previo || String(previo.quitado_ts) < String(q.quitado_ts)) porPedido.set(q.id_pedido, q)
  }
  return [...porPedido.values()]
}

/** De esos, los que siguen sin repartidor y se pueden asignar: `[{ pedido, quitado }]`. */
export function pendientesDeRecordar(quitados, pedidos, hoy) {
  const porId = new Map(pedidos.map((p) => [p.id, p]))
  return quitadosParaRecordar(quitados, hoy)
    .map((quitado) => ({ quitado, pedido: porId.get(quitado.id_pedido) }))
    .filter(({ pedido }) => pedido && elegibleReparto(pedido) && !pedido.id_repartidor)
}

export function textoRecordatorio(pendientes, hoy) {
  const n = pendientes.length
  const dias = new Set(pendientes.map((x) => x.quitado.dia))
  const motivos = new Set(pendientes.map((x) => x.quitado.motivo))
  const [dia] = dias
  const cuando = dias.size > 1 ? 'de días anteriores' : dia === sumarDias(hoy, -1) ? 'de ayer' : `del ${diaLargo(dia)}`
  const uno = n === 1
  const porque = {
    no_entro: uno ? 'que no entró en el camión' : 'que no entraron en el camión',
    falta_mercaderia: 'por falta de mercadería',
    pidio_cliente: uno ? 'que se sacó porque lo pidió el cliente' : 'que se sacaron porque lo pidió el cliente',
  }[motivos.size === 1 ? [...motivos][0] : ''] || (uno ? 'que se sacó del reparto' : 'que se sacaron del reparto')
  return `${uno ? 'Quedó' : 'Quedaron'} ${n} ${cuando} ${porque}.`
}

export const lineasRecordatorio = (pendientes, pueblos) => pendientes.slice(0, 8)
  .map(({ pedido, quitado }) =>
    `${numeroDe(pedido)} · ${comercioDe(pedido)} · ${nombrePueblo(pedido, pueblos)} · ${textoMotivo(quitado.motivo)}`)
  .concat(pendientes.length > 8 ? [`Y ${pendientes.length - 8} más.`] : [])

/* ── Asignar y sacar ──────────────────────────────────────────────────────────────────────────── */

/** `destino`: id de repartidor, o 'sin'. `sacados` quedan afuera sólo si se les va a poner alguien. */
export function planAsignar(filas, destino, sacados = new Map()) {
  const idRepartidor = destino === 'sin' ? null : destino
  const plan = { cambian: [], otros: 0, yaSon: 0, afuera: { salieron: 0, entregados: 0, sacados: 0, otros: 0 }, motivos: [] }
  for (const p of filas) {
    if (!elegibleReparto(p)) {
      plan.afuera[p.estado === 'En camino' ? 'salieron' : p.estado === 'Entregado' ? 'entregados' : 'otros']++
    } else if (idRepartidor && sacados.has(p.id)) {
      plan.afuera.sacados++
      plan.motivos.push(sacados.get(p.id).motivo)
    } else if ((p.id_repartidor || null) === idRepartidor) {
      plan.yaSon++
    } else {
      if (idRepartidor && p.id_repartidor) plan.otros++
      plan.cambian.push(p)
    }
  }
  return plan
}

/** Para saber si al confirmar sigue siendo lo que decía la tarjeta. */
export const firmaPlan = (plan) =>
  JSON.stringify([plan.cambian.map((p) => `${p.id}:${p.id_repartidor || ''}`).sort(), plan.otros, plan.yaSon, plan.afuera])

export function planSacar(filas, sacados = new Map()) {
  const plan = { van: [], enCamino: [], entregados: [], otros: [], yaSacados: [] }
  for (const p of filas) {
    if (p.estado === 'En camino') plan.enCamino.push(p)
    else if (p.estado === 'Entregado') plan.entregados.push(p)
    else if (!elegibleReparto(p)) plan.otros.push(p)
    else if (sacados.has(p.id)) plan.yaSacados.push(p)
    else plan.van.push(p)
  }
  return plan
}

export function textoNoSeSaca(plan) {
  return [
    ...plan.enCamino.map((p) => `El ${numeroDe(p)} ya está en camino: no se saca.`),
    ...plan.entregados.map((p) => `El ${numeroDe(p)} ya está entregado: no se saca.`),
    ...plan.otros.map((p) => `El ${numeroDe(p)} no está para repartir: no se saca.`),
    ...plan.yaSacados.map((p) => `El ${numeroDe(p)} ya estaba sacado.`),
  ]
}

export function textoAfuera({ afuera, motivos }) {
  const unicos = [...new Set(motivos)]
  return [
    afuera.salieron && `${afuera.salieron} ya ${afuera.salieron === 1 ? 'salió' : 'salieron'}`,
    afuera.entregados && `${afuera.entregados} ya ${afuera.entregados === 1 ? 'entregado' : 'entregados'}`,
    afuera.sacados && `${afuera.sacados} ${afuera.sacados === 1 ? 'sacado' : 'sacados'} de ese día${unicos.length === 1 ? ` (${textoMotivo(unicos[0])})` : ''}`,
    afuera.otros && `${afuera.otros} que no se reparten`,
  ].filter(Boolean).join(', ')
}

export const textoYaSon = (n, destino, nombre) => {
  if (destino === 'sin') return n === 1 ? '1 ya está sin repartidor.' : `${n} ya están sin repartidor.`
  return n === 1 ? `1 ya es de ${nombre}.` : `${n} ya son de ${nombre}.`
}

/** Lo que dibuja la tarjeta de asignar. */
export function vistaAsignar(plan, { destino, nombre, pueblos }) {
  const porPueblo = new Map()
  for (const p of plan.cambian) {
    const k = nombrePueblo(p, pueblos)
    porPueblo.set(k, (porPueblo.get(k) || 0) + 1)
  }
  const lugares = [...porPueblo].sort((a, b) => b[1] - a[1])
  const n = plan.cambian.length
  const lineas = [`${cuantos(n)}: ${lugares.map(([k, c]) => (lugares.length > 1 ? `${k} ${c}` : k)).join(', ')}.`]
  if (plan.otros) lineas.push(plan.otros === 1 ? '1 ya tiene otro repartidor y va a cambiar.' : `${plan.otros} ya tienen otro repartidor y van a cambiar.`)
  if (plan.yaSon) lineas.push(textoYaSon(plan.yaSon, destino, nombre))
  const afuera = textoAfuera(plan)
  if (afuera) lineas.push(`Quedan afuera: ${afuera}.`)
  return {
    titulo: destino === 'sin' ? 'Dejar sin repartidor' : `Asignar a ${nombre}`,
    lineas,
    confirmar: destino === 'sin' ? `Dejar ${n} sin repartidor` : `Asignar ${n}`,
  }
}

/** Los pedidos como los muestra la tarjeta de sacar. */
export const vistaSacar = (filas, { nombres, pueblos }) => filas.map((p) => ({
  id: p.id,
  numero: numeroDe(p),
  comercio: comercioDe(p),
  pueblo: nombrePueblo(p, pueblos),
  lleva: p.id_repartidor ? nombres.get(p.id_repartidor) || 'sin nombre' : null,
}))

export const textoSacado = (filas, cuando) => (filas.length === 1
  ? `Listo. Saqué el ${numeroDe(filas[0])} del reparto ${cuando}.`
  : `Listo. Saqué ${filas.length} pedidos del reparto ${cuando}.`)

export const textoAsignado = (n, destino, nombre) => (destino === 'sin'
  ? `Listo. ${cuantos(n)} sin repartidor.`
  : `Listo. ${cuantos(n)} ${n === 1 ? 'asignado' : 'asignados'} a ${nombre}.`)

/* ── Deshacer ─────────────────────────────────────────────────────────────────────────────────── */

/**
 * `antes`: las filas como estaban; `actuales`: como están ahora. Se devuelve cada uno a su repartidor,
 * salvo que ya haya salido o que alguien lo haya cambiado después (`puesto` es lo que se dejó).
 */
export function planDeshacer(antes, actuales, puesto) {
  const ahora = new Map(actuales.map((p) => [p.id, p]))
  const grupos = new Map() // repartidor de antes → filas de ahora
  let omitidos = 0
  for (const previo of antes) {
    const p = ahora.get(previo.id)
    const idPrevio = previo.id_repartidor || null
    if (idPrevio === puesto) continue
    if (!p || !elegibleReparto(p) || (p.id_repartidor || null) !== puesto) { omitidos++; continue }
    if (!grupos.has(idPrevio)) grupos.set(idPrevio, [])
    grupos.get(idPrevio).push(p)
  }
  return { grupos: [...grupos], omitidos }
}
