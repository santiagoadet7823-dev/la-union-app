/**
 * PUEBLOS Y FILTRO DEL ASISTENTE (plan 59 §2). Funciones puras.
 *
 * Un pueblo es el nombre de sus zonas sin el número ("El Quebrachal 1" y "El Quebrachal 2"). La base
 * lo manda con un centro; a un comercio sin zona se lo ubica por ese centro. Un comercio ubicado en
 * un pueblo pero con zona de otro es "dudoso": se muestra aparte y lo suma la persona.
 */
import { elegibleReparto, etapaDe, ETAPAS } from '../etapas'
import { sinAcentos } from './vocabulario'

export const RADIO_PUEBLO_M = 5000

const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'en'])

/** Las zonas se cargan en mayúsculas; en los textos del asistente van "Rio del Valle". Sólo para mostrar. */
export function nombreParaMostrar(nombre) {
  const s = String(nombre || '')
  if (/[a-záéíóúüñ]/.test(s)) return s // ya viene escrito
  return s.toLowerCase().split(' ').map((w, i) => {
    if (i && PARTICULAS.has(w)) return w
    if (/^[ivx]{2,}$/.test(w)) return w.toUpperCase()
    return w.replace(/(^|[^a-záéíóúüñ0-9])([a-záéíóúüñ])/g, (_, antes, letra) => antes + letra.toUpperCase())
  }).join(' ')
}

const clave = (s) => sinAcentos(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
export const sinNumero = (nombre) => String(nombre || '').replace(/\s*\d+\s*$/, '').trim()

/** Junta los pueblos que llegan de `asistente_pueblos` (y le quita el número a quien lo traiga). */
export function normalizarPueblos(filas) {
  const porClave = new Map()
  for (const f of filas || []) {
    const nombre = sinNumero(f?.nombre)
    if (!nombre) continue
    const k = clave(nombre)
    if (!porClave.has(k)) porClave.set(k, { nombre, zonas: [], lat: null, lng: null })
    const p = porClave.get(k)
    p.zonas.push(...(f.zonas || []))
    if (p.lat == null && Number.isFinite(f.lat) && Number.isFinite(f.lng)) { p.lat = f.lat; p.lng = f.lng }
  }
  return [...porClave.values()]
}

/** Sin la función de la base: los pueblos de las zonas que traen los pedidos, sin centro. */
export const pueblosDeZonas = (filas) =>
  normalizarPueblos((filas || []).filter((p) => p.zona?.nombre).map((p) => ({ nombre: p.zona.nombre, zonas: [p.zona.id] })))

function metros(a, b) {
  const R = 6371000
  const rad = Math.PI / 180
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** El pueblo de la zona del pedido, o null. */
export function puebloDeZona(p, pueblos) {
  const z = p.zona
  if (!z) return null
  return pueblos.find((x) => x.zonas.includes(z.id))
    || (z.nombre ? pueblos.find((x) => clave(x.nombre) === clave(sinNumero(z.nombre))) : null) || null
}

/** El pueblo de centro más cercano al comercio, a 5 km o menos. */
export function puebloCercano(p, pueblos) {
  const { lat, lng } = p.comercio || {}
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  let mejor = null
  let menor = RADIO_PUEBLO_M
  for (const x of pueblos) {
    if (!Number.isFinite(x.lat) || !Number.isFinite(x.lng)) continue
    const d = metros({ lat, lng }, x)
    if (d <= menor) { menor = d; mejor = x }
  }
  return mejor
}

/** 'si' · 'dudoso' (ubicado ahí, con zona de otro pueblo) · 'no'. */
export function pertenece(p, nombre, pueblos) {
  const propio = puebloDeZona(p, pueblos)
  if (propio && clave(propio.nombre) === clave(nombre)) return 'si'
  const cerca = puebloCercano(p, pueblos)
  if (!cerca || clave(cerca.nombre) !== clave(nombre)) return 'no'
  return p.zona?.id ? 'dudoso' : 'si'
}

export const nombrePueblo = (p, pueblos) => {
  const x = puebloDeZona(p, pueblos) || puebloCercano(p, pueblos)
  return x ? nombreParaMostrar(x.nombre) : 'sin pueblo'
}

/** Un filtro nuevo, con sus propias listas. */
export const filtroVacio = () => ({
  pueblos: [], zonas: [], zonasNum: [], zonasAbrev: [], repartidores: [], sinRepartidor: false, etapa: null, sumados: [],
})

// Sólo para leer o copiar: las listas van congeladas, un `push` sobre ellas falla en vez de acumularse.
export const FILTRO_VACIO = Object.freeze(Object.fromEntries(
  Object.entries(filtroVacio()).map(([k, v]) => [k, Array.isArray(v) ? Object.freeze(v) : v]),
))

export const hayLugar = (f) => !!f && (f.pueblos.length + f.zonas.length + f.zonasNum.length + f.zonasAbrev.length) > 0
export const hayCriterios = (f) => !!f && (hayLugar(f) || f.repartidores.length > 0 || f.sinRepartidor || !!f.etapa)

function enLugar(p, f, pueblos) {
  if (!hayLugar(f)) return true
  if (f.pueblos.some((n) => pertenece(p, n, pueblos) === 'si')) return true
  if (f.zonas.some((z) => clave(p.zona?.nombre) === clave(`${z.pueblo} ${z.n}`))) return true
  if (f.zonasNum.includes(p.zona?.numero)) return true
  return f.zonasAbrev.includes(clave(p.zona?.abrev))
}

const cumpleResto = (p, f) =>
  (!f.repartidores.length || f.repartidores.includes(p.id_repartidor))
  && (!f.sinRepartidor || (elegibleReparto(p) && !p.id_repartidor))
  && (!f.etapa || etapaDe(p) === f.etapa)

/** ¿El pedido entra en el filtro? Lugares entre sí suman; el resto recorta. */
export function pasaFiltro(p, filtro, pueblos) {
  if (!filtro) return true
  const f = { ...FILTRO_VACIO, ...filtro }
  return cumpleResto(p, f) && (f.sumados.includes(p.id) || enLugar(p, f, pueblos))
}

/** Los que quedan afuera sólo por tener zona de otro pueblo. */
export function dudososDe(filas, filtro, pueblos) {
  if (!filtro?.pueblos?.length) return []
  const f = { ...FILTRO_VACIO, ...filtro }
  return filas.filter((p) => cumpleResto(p, f) && !pasaFiltro(p, f, pueblos)
    && f.pueblos.some((n) => pertenece(p, n, pueblos) === 'dudoso'))
}

/** Lo que dice la píldora. `nombres`: Map id → nombre del repartidor. */
export function textoFiltro(filtro, nombres = new Map()) {
  const f = { ...FILTRO_VACIO, ...filtro }
  const partes = [
    ...f.pueblos.map(nombreParaMostrar),
    ...f.zonas.map((z) => `${nombreParaMostrar(z.pueblo)} ${z.n}`),
    ...f.zonasNum.map((n) => `zona ${n}`),
    ...f.zonasAbrev.map((a) => `zona ${a.toUpperCase()}`),
    ...f.repartidores.map((id) => `reparte ${nombres.get(id) || 'sin nombre'}`),
  ]
  if (f.sinRepartidor) partes.push('sin repartidor')
  if (f.etapa) partes.push((ETAPAS.find((e) => e.k === f.etapa)?.rotulo || f.etapa).toLowerCase())
  return partes.join(' · ')
}

/** Los pueblos que tienen pedidos en estas filas, con cuántos: `[{ nombre, n }]`, el que más tiene primero. */
export function pueblosConPedidos(filas, pueblos) {
  return pueblos
    .map((x) => ({ nombre: x.nombre, n: filas.filter((p) => pertenece(p, x.nombre, pueblos) === 'si').length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || a.nombre.localeCompare(b.nombre))
}
