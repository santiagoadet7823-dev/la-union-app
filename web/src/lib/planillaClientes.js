/**
 * Cómo se lee la planilla de clientes. `raw`: en un CSV, las celdas llegan como texto. Sin eso la librería
 * toma la coma decimal por separador de miles (`-24,7821123` entraba como -247821123) y le saca el `+` a los
 * teléfonos. En un .xlsx no cambia nada.
 */
export const LECTURA_CSV = { codepage: 1252, raw: true }

/** Una coordenada escrita con punto o con coma. Fuera de rango (`max`: 90 latitud, 180 longitud) → null. */
export function coord(v, max) {
  const s = String(v ?? '').trim().replace(',', '.')
  if (!s) return null
  const n = Number(s)
  return Number.isFinite(n) && Math.abs(n) <= max ? n : null
}
