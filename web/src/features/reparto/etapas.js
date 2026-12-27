/**
 * REGLAS DEL REPARTO (plan 58, §4 y §6). Funciones puras, sin red ni pantalla.
 *
 * El día de reparto está escrito dos veces: acá y en `dia_de_reparto` (db/130). Los casos de
 * `scripts/fixtures/dia-de-reparto.json` los prueban las dos.
 */

// El orden es el del recorrido. "En preparación" y "Preparado" van entre `en_erp` y `en_camino`
// cuando se conecte el WMS. `tono` es el color del punto y de la píldora; null = sin estado.
export const ETAPAS = [
  { k: 'cargado', rotulo: 'Cargado', tono: null },
  { k: 'en_erp', rotulo: 'En el ERP', tono: null },
  { k: 'en_camino', rotulo: 'En camino', tono: 'info' },
  { k: 'entregado', rotulo: 'Entregado', tono: 'ok' },
  { k: 'no_entregado', rotulo: 'No entregado', tono: 'aviso', soloSiHay: true },
]

const DE_ESTADO = { 'En camino': 'en_camino', Entregado: 'entregado', 'No entregado': 'no_entregado' }

/** La clave de `ETAPAS` del pedido, o null si no entra al reparto (anulado, sin pedido). */
export function etapaDe(p) {
  if (p.estado === 'Pendiente') return p.exportado_ts ? 'en_erp' : 'cargado'
  return DE_ESTADO[p.estado] || null
}

/* 🩸 ASIGNAR EN MASA (28/10/2026, plan 31). El repartidor se asignaba abriendo pedido por pedido;
 * con decenas por día nadie lo hacía (0 pedidos con repartidor en 30 días). Se elige sólo lo que
 * todavía no salió: un `En camino` cambiado de mano a mitad de recorrido desaparece de la hoja de
 * quien lo lleva encima, y un `Entregado` ya no se reparte. */
export const ELEGIBLES_REPARTO = ['Pendiente', 'No entregado']
export const elegibleReparto = (p) => ELEGIBLES_REPARTO.includes(p.estado) && !p.sinSubir

export const faltanAsignar = (filas) => filas.filter((p) => elegibleReparto(p) && !p.id_repartidor)

/* ── Días ─────────────────────────────────────────────────────────────────────────────────────── */

const SALTA_MS = 3 * 3600 * 1000 // UTC−3 fijo: Salta no tiene horario de verano
const DIA_MS = 86400000

/** Cuenta de calendario sobre 'YYYY-MM-DD', en UTC para que no la corra la zona del aparato. */
export function sumarDias(dia, n) {
  const [a, m, d] = dia.split('-').map(Number)
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10)
}

/** 'YYYY-MM-DD' → 'dd/mm'. */
export const diaCorto = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`

/** El instante en que empieza ese día en Salta. */
export const inicioEnSalta = (dia) => `${dia}T03:00:00.000Z`

/** La fecha de entrega pedida; sin ella, el día SIGUIENTE al de toma en hora de Salta. */
export function diaDeReparto(p) {
  if (p.fecha_entrega) return String(p.fecha_entrega).slice(0, 10)
  const toma = Date.parse(p.created_at)
  if (Number.isNaN(toma)) return ''
  // El instante ya va corrido a Salta, así que su fecha en UTC es la de allá.
  return new Date(toma - SALTA_MS + DIA_MS).toISOString().slice(0, 10)
}

export const sinFecha = (p) => !p.fecha_entrega

/* Los dos filtros van dentro de un `or` de PostgREST: los instantes entre comillas porque `.` y `:`
 * son reservados ahí. */
export const filtroDelDia = (dia) =>
  `fecha_entrega.eq.${dia},and(fecha_entrega.is.null,created_at.gte."${inicioEnSalta(sumarDias(dia, -1))}",created_at.lt."${inicioEnSalta(dia)}")`

export const filtroEntreDias = (desde, hasta) =>
  `and(fecha_entrega.gte.${desde},fecha_entrega.lte.${hasta}),and(fecha_entrega.is.null,created_at.gte."${inicioEnSalta(sumarDias(desde, -1))}",created_at.lt."${inicioEnSalta(hasta)}")`

export const DIAS_ATRASADOS = 7 // el mismo tope que arrastra la hoja del repartidor

/** Los días que mira "De días anteriores", o null mientras no haya día de arranque ya pasado. */
export function rangoAtrasados(repartoDesde, hoy) {
  if (!repartoDesde || repartoDesde >= hoy) return null
  const tope = sumarDias(hoy, -DIAS_ATRASADOS)
  return { desde: repartoDesde > tope ? repartoDesde : tope, hasta: sumarDias(hoy, -1) }
}

/* ── Resúmenes ────────────────────────────────────────────────────────────────────────────────── */

export function contarEtapas(filas) {
  const cuentas = Object.fromEntries(ETAPAS.map((e) => [e.k, 0]))
  let total = 0
  for (const p of filas) {
    const k = etapaDe(p)
    if (!k) continue
    cuentas[k]++
    total++
  }
  return { ...cuentas, total }
}

/** `#3 · LJ · Las Lajitas`, como en la pantalla de Zonas. */
export const nombreZona = (z) =>
  (z ? [z.numero != null ? `#${z.numero}` : null, z.abrev || null, z.nombre].filter(Boolean).join(' · ') : 'Sin zona')

// El mismo orden que `ordenZonas` de ZonasView.
const ordenZonas = (a, b) => (a.numero ?? 9999) - (b.numero ?? 9999) || a.nombre.localeCompare(b.nombre)
// Dentro de la zona, por localidad: es lo que sirve para partirla entre dos personas.
const porLugar = (a, b) =>
  (a.comercio?.loc || '').localeCompare(b.comercio?.loc || '') || (a.comercio?.name || '').localeCompare(b.comercio?.name || '')

export function agruparPorZona(filas) {
  const grupos = new Map()
  for (const p of filas) {
    const id = p.zona?.id || 'sin'
    if (!grupos.has(id)) grupos.set(id, { id, zona: p.zona?.id ? p.zona : null, pedidos: [] })
    grupos.get(id).pedidos.push(p)
  }
  for (const g of grupos.values()) g.pedidos.sort(porLugar)
  return [...grupos.values()].sort((a, b) => !a.zona - !b.zona || (a.zona ? ordenZonas(a.zona, b.zona) : 0))
}

/** Quién lleva un grupo: `[{ id, nombre, n }]`, el que más lleva primero y "nadie" (id null) al final. */
export function resumenRepartidores(grupo, nombres) {
  const cuentas = new Map()
  for (const p of grupo.pedidos) {
    const id = p.id_repartidor || null
    cuentas.set(id, (cuentas.get(id) || 0) + 1)
  }
  return [...cuentas]
    .map(([id, n]) => ({ id, n, nombre: id ? nombres.get(id) || 'Sin nombre' : null }))
    .sort((a, b) => !a.id - !b.id || b.n - a.n)
}

/** Pedidos por repartidor: los activos aunque tengan 0, más quien figure en un pedido sin estar activo. */
export function cargaPorRepartidor(filas, activos) {
  const carga = new Map(activos.map((r) => [r.id, { id: r.id, nombre: r.nombre, n: 0, activo: true }]))
  for (const p of filas) {
    if (!p.id_repartidor) continue
    if (!carga.has(p.id_repartidor)) {
      carga.set(p.id_repartidor, { id: p.id_repartidor, nombre: p.repartidor?.nombre || 'Sin nombre', n: 0, activo: false })
    }
    carga.get(p.id_repartidor).n++
  }
  return [...carga.values()].sort((a, b) => a.nombre.localeCompare(b.nombre))
}

/* ── Asignaciones que la base todavía no tiene ────────────────────────────────────────────────── */

/** `[{ ids, payload }]` en orden → id de pedido a repartidor (o null). La última gana. */
export function mapaDeAsignaciones(asignaciones) {
  const mapa = new Map()
  for (const a of asignaciones) {
    if (!a.payload || !('id_repartidor' in a.payload)) continue
    for (const id of a.ids) mapa.set(id, a.payload.id_repartidor || null)
  }
  return mapa
}

/** Las filas con esas asignaciones puestas encima. Si nada cambia, devuelve el mismo array. */
export function superponerAsignaciones(filas, asignaciones) {
  const mapa = mapaDeAsignaciones(asignaciones)
  let cambio = false
  const salida = filas.map((p) => {
    if (!mapa.has(p.id)) return p
    const idRepartidor = mapa.get(p.id)
    if ((p.id_repartidor || null) === idRepartidor) return p
    cambio = true
    // El nombre embebido era del repartidor anterior: se busca de nuevo por id.
    const viejo = p.repartidor && p.repartidor.id !== idRepartidor
    return { ...p, id_repartidor: idRepartidor, ...(viejo ? { repartidor: null } : null) }
  })
  return cambio ? salida : filas
}
