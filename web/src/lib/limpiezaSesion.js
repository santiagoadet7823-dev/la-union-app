/**
 * Qué se borra del equipo al cerrar sesión A PROPÓSITO (V-07): las copias de datos de la empresa que
 * se vuelven a bajar de la red (catálogo con clientes, recorridos, métricas y ventas).
 *
 * 🔴 ES UNA LISTA BLANCA Y ASÍ SE QUEDA. Las colas y las cuarentenas de pedidos, visitas, posiciones,
 * fotos y alertas, el respaldo de pedidos y la jornada abierta son trabajo sin subir (reglas 19 a
 * 21). Una clave nueva se agrega acá solo si perderla no cuesta nada más que datos móviles.
 *
 * Solo lo llama `signOut()`. Una sesión que se cae sola no borra nada: la persona puede seguir
 * necesitando esos datos para trabajar sin señal.
 */
export const CLAVES_DE_CACHE = ['lu-recorridos-cache', 'lu-metricas-cache', 'lu-ventas-cache']
export const PREFIJO_CATALOGO = 'lu-catalogo-cache-'
const CLAVE_EMPRESAS = 'lu-empresas-del-equipo'
const MARCA = '__lu_fb:' // la de `services/persistence`: "esta clave la tiene localStorage"

export const esCacheDeSesion = (clave) => CLAVES_DE_CACHE.includes(clave) || clave.startsWith(PREFIJO_CATALOGO)

const almacen = () => (typeof localStorage === 'undefined' ? null : localStorage)

export function empresasDelEquipo(storage = almacen()) {
  try {
    const l = JSON.parse(storage.getItem(CLAVE_EMPRESAS) || '[]')
    return Array.isArray(l) ? l : []
  } catch (_) {
    return []
  }
}

/**
 * En el APK las cachés están en SQLite, que no se puede listar: hay que saber el nombre de cada clave.
 * Se anota cada empresa cuyo catálogo pudo haber quedado en este equipo.
 */
export function anotarEmpresa(idEmpresa, storage = almacen()) {
  if (!idEmpresa) return
  const l = empresasDelEquipo(storage)
  if (l.includes(idEmpresa)) return
  try { storage.setItem(CLAVE_EMPRESAS, JSON.stringify([...l, idEmpresa].slice(-10))) } catch (_) { /* nada */ }
}

export function clavesABorrar(clavesEnStorage, empresas) {
  const claves = new Set(CLAVES_DE_CACHE)
  for (const e of [...empresas, 'sin-empresa']) {
    if (!e) continue
    claves.add(PREFIJO_CATALOGO + e)
    claves.add(`${PREFIJO_CATALOGO}${e}-solo-catalogo`)
  }
  for (const k of clavesEnStorage) {
    if (!k) continue
    const real = k.startsWith(MARCA) ? k.slice(MARCA.length) : k
    if (esCacheDeSesion(real)) claves.add(real)
  }
  return [...claves]
}

/** `persistence` borra de los dos lados (SQLite y localStorage). Nunca lanza: no puede trabar la salida. */
export async function borrarCachesDeSesion({ persistence, storage = almacen(), idEmpresa = null }) {
  const presentes = []
  try { for (let i = 0; i < storage.length; i++) presentes.push(storage.key(i)) } catch (_) { /* sin storage */ }
  const claves = clavesABorrar(presentes, [...empresasDelEquipo(storage), idEmpresa])
  await Promise.all(claves.map((k) => Promise.resolve(persistence.remove(k)).catch(() => {})))
}
