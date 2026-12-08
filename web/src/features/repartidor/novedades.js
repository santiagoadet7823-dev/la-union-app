import { supabase } from '../../services/supabase'
import { enqueueMutacion, flushMutaciones } from '../../services/sync/writeQueue'
import { comprimirImagen } from '../../services/data/productoImagen'
import { persistence } from '../../services/persistence'
import { uid } from '../../lib/uid'

/**
 * NOVEDADES DE LA ENTREGA (plan 53, 26/11/2026). Pedido del usuario: "una opción para dejar un mensaje
 * de observación o novedades para detallar cualquier cambio que quiera hacer el cliente en ese momento:
 * a veces pagan una parte en efectivo y otra transfieren, a veces devuelven mercadería o llega algo
 * roto". Sirve para el registro de incidentes del informe.
 *
 * Tabla `entrega_novedades` (db/114), por la cola offline como todo lo del repartidor. Las fotos
 * (hasta 3, comprimidas) van al bucket privado `novedades-entrega` en `<empresa>/<pedido>/<id>.jpg`:
 * la ruta se decide ANTES de subir y viaja en la fila, así la novedad se guarda aunque no haya señal y
 * la foto sube cuando vuelve (`reintentarFotos`).
 *
 * COMPROBANTE DE CADA ENTREGA (plan 55, 06/12/2026). Pedido del usuario: foto del comprobante de pago o
 * del ticket de entrega, OBLIGATORIA en cada entrega (`app_config.comprobante_obligatorio`, db/117, la
 * apaga sin OTA). Va en `entrega_comprobantes`, aparte de las novedades: si fuera una novedad, cada
 * entrega contaría como incidente. "No puedo sacar la foto" guarda el motivo y además una novedad
 * `sin_comprobante`, que es grave: la entrega no se traba y queda señalada.
 *
 * 🩸 Las fotos pendientes sin señal vivían en `localStorage` (≈ 5 MB por origen). Con una foto por
 * entrega, ~15 entregas sin señal lo llenaban y la foto se perdía en silencio. Ahora van por
 * `services/persistence` (SQLite en el APK); en la PWA sigue siendo localStorage, pero con el desalojo
 * de cachés que la escritura pendiente tiene por delante.
 */
export const TIPOS_NOVEDAD = [
  ['pago_mixto', 'Pagó parte en efectivo y parte por transferencia'],
  ['diferencia_cobro', 'Pagó menos o no pagó'],
  ['producto_distinto', 'El producto no coincide con el pedido'],
  ['devolucion', 'Devolvió mercadería'],
  ['rotura', 'Llegó algo roto o en mal estado'],
  ['cambio_cliente', 'Cambio que pidió el cliente'],
  ['otro', 'Otro'],
]
export const MOTIVOS_NO_ENTREGA = [
  ['no_entregado_cerrado', 'Comercio cerrado'],
  ['no_entregado_ausente', 'No estaba el responsable'],
  ['no_entregado_rechazo', 'Rechazó el pedido'],
  ['no_entregado_otro', 'Otro motivo'],
]
export const ETIQUETA_NOVEDAD = Object.fromEntries([
  ...TIPOS_NOVEDAD, ...MOTIVOS_NO_ENTREGA, ['sin_comprobante', 'Sin foto del comprobante'],
])

/**
 * Tipos que son graves por sí solos (decisión del usuario 06/12/2026). La MISMA lista está en la
 * columna generada `entrega_novedades.grave` (db/117): si cambia una, cambia la otra (regla 36).
 */
export const TIPOS_GRAVES = new Set(['rotura', 'devolucion', 'diferencia_cobro', 'producto_distinto', 'no_entregado_rechazo', 'sin_comprobante'])
export const tipoGrave = (tipos) => (tipos || []).some((t) => TIPOS_GRAVES.has(t))

export const BUCKET_NOVEDADES = 'novedades-entrega'
export const MAX_FOTOS = 3
export const TIPOS_COMPROBANTE = [['pago', 'Comprobante de pago'], ['ticket', 'Ticket de entrega']]
export const ETIQUETA_COMPROBANTE = Object.fromEntries(TIPOS_COMPROBANTE)

const K_PEND = 'lu-novedad-fotos-pend'

// Leer-modificar-escribir de la lista de pendientes en fila: guardar una foto mientras corre el
// reintento no puede pisar la lista del otro.
let cadena = Promise.resolve()
const enFila = (fn) => { const p = cadena.then(fn, fn); cadena = p.catch(() => {}); return p }

async function leerPend() {
  // La versión de la 1.46.5/1.46.6 guardaba en localStorage directo: se suma una vez y se borra.
  let viejas = []
  try { viejas = JSON.parse(localStorage.getItem(K_PEND) || '[]') } catch (_) { viejas = [] }
  const actuales = await persistence.getEstricto(K_PEND, [])
  if (viejas.length) {
    const todas = [...actuales, ...viejas.filter((v) => !actuales.some((a) => a.path === v.path))]
    if (await persistence.set(K_PEND, todas)) { try { localStorage.removeItem(K_PEND) } catch (_) { /* nada */ } }
    return todas
  }
  return actuales
}

const aDataUrl = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob) })
const deDataUrl = async (d) => (await fetch(d)).blob()

async function subir(path, blob) {
  const { error } = await supabase.storage.from(BUCKET_NOVEDADES).upload(path, blob, { upsert: true, contentType: blob.type || 'image/jpeg' })
  if (error) throw error
}

async function subirODejarPendiente(path, blob) {
  try { await subir(path, blob); return } catch (_) { /* sin señal: queda pendiente */ }
  const data = await aDataUrl(blob)
  await enFila(async () => {
    const l = await leerPend()
    if (!(await persistence.set(K_PEND, [...l, { path, data }]))) console.warn('[novedades] sin lugar para la foto pendiente', path)
  })
}

const extension = (blob) => (blob.type === 'image/webp' ? 'webp' : 'jpg')

/** ¿La novedad tiene algo para guardar? */
export function novedadVacia(n) {
  return !n || (!(n.tipos?.length) && !String(n.detalle || '').trim() && !(n.fotos?.length))
}

/**
 * @param {{ id }} pedido
 * @param {{ tipos: string[], efectivo?, transferencia?, detalle?, fotos?: File[], grave?: boolean }} n
 * @param {{ idEmpresa, idRepartidor }} quien
 */
export async function guardarNovedad(pedido, n, { idEmpresa, idRepartidor }) {
  if (novedadVacia(n)) return null
  const id = uid()
  const num = (v) => { const x = Number(String(v ?? '').replace(/\./g, '').replace(',', '.')); return Number.isFinite(x) && x > 0 ? x : null }
  const fotos = []
  const porSubir = []
  for (const [i, f] of (n.fotos || []).slice(0, MAX_FOTOS).entries()) {
    const { blob } = await comprimirImagen(f, 1280, 0.7)
    const path = `${idEmpresa}/${pedido.id}/${id}-${i + 1}.${extension(blob)}`
    fotos.push(path)
    porSubir.push([path, blob])
  }
  const pagoMixto = n.tipos?.includes('pago_mixto')
  await enqueueMutacion({
    op_uid: `${id}:novedad`,
    table: 'entrega_novedades', op: 'insert', id,
    payload: {
      id, id_empresa: idEmpresa, id_pedido: pedido.id, id_repartidor: idRepartidor,
      tipos: n.tipos || [],
      monto_efectivo: pagoMixto ? num(n.efectivo) : null,
      monto_transferencia: pagoMixto ? num(n.transferencia) : null,
      detalle: String(n.detalle || '').trim().slice(0, 1000) || null,
      fotos,
      grave_marcado: !!n.grave && !tipoGrave(n.tipos),
    },
  })
  flushMutaciones()
  // La foto necesita que la fila del pedido sea visible (la policy del bucket mira el pedido), no la
  // novedad: se puede subir ya. Si falla, queda pendiente.
  for (const [path, blob] of porSubir) await subirODejarPendiente(path, blob)
  return id
}

/**
 * El comprobante de la entrega: una fila por foto, o una sola con `sinFotoMotivo`.
 * @param {{ id }} pedido
 * @param {{ fotos?: { tipo: 'pago'|'ticket', file: File }[], sinFotoMotivo?: string }} c
 * @param {{ idEmpresa, idRepartidor }} quien
 */
export async function guardarComprobante(pedido, c, quien) {
  const { idEmpresa, idRepartidor } = quien
  const motivo = String(c?.sinFotoMotivo || '').trim().slice(0, 500)
  const fotos = c?.fotos || []
  if (!fotos.length && !motivo) return 0
  const filas = []
  const porSubir = []
  for (const { tipo, file } of fotos) {
    const id = uid()
    // 1024 px / 0,6: un ticket se sigue leyendo y pesa la mitad que una foto de novedad.
    const { blob } = await comprimirImagen(file, 1024, 0.6)
    const path = `${idEmpresa}/${pedido.id}/comp-${id}.${extension(blob)}`
    filas.push({ id, id_empresa: idEmpresa, id_pedido: pedido.id, id_repartidor: idRepartidor, tipo, foto: path, sin_foto_motivo: null })
    porSubir.push([path, blob])
  }
  if (!fotos.length) {
    filas.push({ id: uid(), id_empresa: idEmpresa, id_pedido: pedido.id, id_repartidor: idRepartidor, tipo: 'pago', foto: null, sin_foto_motivo: motivo })
  }
  for (const f of filas) {
    await enqueueMutacion({ op_uid: `${f.id}:comprobante`, table: 'entrega_comprobantes', op: 'insert', id: f.id, payload: f })
  }
  flushMutaciones()
  if (!fotos.length) {
    await guardarNovedad(pedido, { tipos: ['sin_comprobante'], detalle: motivo }, quien)
  }
  for (const [path, blob] of porSubir) await subirODejarPendiente(path, blob)
  return filas.length
}

/** Sube las fotos que quedaron sin señal. Se llama al abrir la hoja de entregas y cada tanto. */
export function reintentarFotos() {
  return enFila(async () => {
    let pend
    try { pend = await leerPend() } catch (_) { return 0 }
    if (!pend.length) return 0
    const quedan = []
    for (const p of pend) {
      try { await subir(p.path, await deDataUrl(p.data)) } catch (_) { quedan.push(p) }
    }
    await persistence.set(K_PEND, quedan)
    return pend.length - quedan.length
  })
}

/** Cuántas fotos esperan señal (para avisarle al repartidor). */
export async function fotosPendientes() {
  try { return (await leerPend()).length } catch (_) { return 0 }
}

/** URL firmada de cada ruta, en una sola llamada. Devuelve { ruta: url | null }. */
export async function firmarRutas(rutas, segundos = 3600) {
  const unicas = [...new Set((rutas || []).filter(Boolean))]
  const out = {}
  for (let i = 0; i < unicas.length; i += 100) {
    const lote = unicas.slice(i, i + 100)
    const { data } = await supabase.storage.from(BUCKET_NOVEDADES).createSignedUrls(lote, segundos)
    for (const d of data || []) if (d.path) out[d.path] = d.signedUrl || null
  }
  return out
}

export const SELECT_NOVEDAD = 'id, id_pedido, tipos, monto_efectivo, monto_transferencia, detalle, fotos, created_at, grave, grave_marcado, grave_ajuste, grave_ajuste_ts, id_repartidor, repartidor:perfiles!entrega_novedades_id_repartidor_fkey ( nombre )'
export const SELECT_COMPROBANTE = 'id, id_pedido, tipo, foto, sin_foto_motivo, created_at, id_repartidor'

/** Las novedades y comprobantes de un pedido, con URL firmada de cada foto (Gestión → detalle del pedido). */
export async function novedadesDePedido(idPedido) {
  const [nov, comp] = await Promise.all([
    supabase.from('entrega_novedades').select(SELECT_NOVEDAD).eq('id_pedido', idPedido).order('created_at'),
    supabase.from('entrega_comprobantes').select(SELECT_COMPROBANTE).eq('id_pedido', idPedido).order('created_at'),
  ])
  if (nov.error) throw nov.error
  // Contra una base sin db/117 la tabla de comprobantes no existe: se muestran las novedades igual.
  const comprobantes = comp.error ? [] : (comp.data || [])
  const urls = await firmarRutas([...(nov.data || []).flatMap((n) => n.fotos || []), ...comprobantes.map((c) => c.foto)])
  return {
    novedades: (nov.data || []).map((n) => ({ ...n, urls: (n.fotos || []).map((p) => urls[p] || null) })),
    comprobantes: comprobantes.map((c) => ({ ...c, url: c.foto ? urls[c.foto] || null : null })),
  }
}

/** El encargado/admin corrige la gravedad (db/117). Devuelve la gravedad final. */
export async function ajustarGrave(idNovedad, grave) {
  const { data, error } = await supabase.rpc('novedad_ajustar_grave', { p_id: idNovedad, p_grave: grave })
  if (error) throw error
  return data
}

/** ¿Es obligatoria la foto del comprobante? Por defecto sí; la copia local sirve sin señal. */
const K_OBLIG = 'lu-comprobante-obligatorio'
export async function comprobanteObligatorio() {
  try {
    const { data, error } = await supabase.from('app_config').select('comprobante_obligatorio').maybeSingle()
    if (!error && data && typeof data.comprobante_obligatorio === 'boolean') {
      persistence.set(K_OBLIG, data.comprobante_obligatorio)
      return data.comprobante_obligatorio
    }
  } catch (_) { /* sin señal */ }
  const local = await persistence.get(K_OBLIG, true)
  return local !== false
}
