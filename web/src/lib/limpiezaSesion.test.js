import { beforeEach, describe, expect, it, vi } from 'vitest'

// Un localStorage de verdad para probar con el `persistence` real (el de la web).
const datos = new Map()
const almacen = {
  getItem: (k) => (datos.has(k) ? datos.get(k) : null),
  setItem: (k, v) => datos.set(k, String(v)),
  removeItem: (k) => datos.delete(k),
  key: (i) => [...datos.keys()][i] ?? null,
  get length() { return datos.size },
}
vi.stubGlobal('localStorage', almacen)

const { persistence } = await import('../services/persistence')
const { anotarEmpresa, borrarCachesDeSesion, clavesABorrar, empresasDelEquipo, esCacheDeSesion } = await import('./limpiezaSesion')

/** Trabajo sin subir. Ninguna de estas claves se puede borrar al salir (reglas 19 a 21). */
const INTOCABLES = [
  'lu-write-queue', 'lu-write-cuarentena', 'lu-pos-queue', 'lu-pos-cuarentena', 'lu-cierres-pendientes',
  'lu-monitoreo-pend', 'lu-monitoreo-abiertas', 'lu-novedad-fotos-pend', 'lu-jornada-abierta',
  'lu-pedidos-numero', 'lu-rescate-subido', 'lu-usuarios-borrador-u1',
]
const CACHES = ['lu-recorridos-cache', 'lu-metricas-cache', 'lu-ventas-cache', 'lu-catalogo-cache-e1', 'lu-catalogo-cache-e2-solo-catalogo']
const OTRAS = ['lu-device', 'launion-theme', 'lu-ultimo-ingreso', 'lu-cuenta-activa', 'lu-codigo-cliente-min-e1', 'lu-fcm-token']

beforeEach(() => datos.clear())

describe('qué se borra al cerrar sesión', () => {
  it('ninguna clave de cola es caché, tampoco con la marca de fallback', () => {
    for (const k of INTOCABLES) expect(esCacheDeSesion(k)).toBe(false)
    const claves = clavesABorrar([...INTOCABLES, ...INTOCABLES.map((k) => `__lu_fb:${k}`)], ['e1'])
    for (const k of INTOCABLES) expect(claves).not.toContain(k)
    expect(claves.every(esCacheDeSesion)).toBe(true)
  })

  it('borra las cachés y deja las colas y las preferencias', async () => {
    for (const k of [...INTOCABLES, ...CACHES, ...OTRAS]) almacen.setItem(k, JSON.stringify([k]))
    await borrarCachesDeSesion({ persistence, idEmpresa: 'e1' })
    for (const k of CACHES) expect(almacen.getItem(k), k).toBeNull()
    for (const k of [...INTOCABLES, ...OTRAS]) expect(almacen.getItem(k), k).toBe(JSON.stringify([k]))
  })

  it('con las colas llenas no se pierde ni una mutación ni un punto', async () => {
    const cola = Array.from({ length: 50 }, (_, i) => ({ op_uid: `op-${i}` }))
    const puntos = Array.from({ length: 200 }, (_, i) => ({ client_uid: `p-${i}` }))
    await persistence.set('lu-write-queue', cola)
    await persistence.set('lu-pos-queue', puntos)
    await persistence.set('lu-catalogo-cache-e1', { clientes: [{}] })
    await borrarCachesDeSesion({ persistence, idEmpresa: 'e1' })
    await borrarCachesDeSesion({ persistence, idEmpresa: 'e1' }) // la segunda pasada
    expect(await persistence.get('lu-write-queue')).toEqual(cola)
    expect(await persistence.get('lu-pos-queue')).toEqual(puntos)
  })

  // En el APK las cachés viven en SQLite, que no se puede listar: se borran por nombre.
  it('en el APK borra por nombre el catálogo de cada empresa que pasó por el equipo', async () => {
    anotarEmpresa('e1'); anotarEmpresa('e2'); anotarEmpresa('e1'); anotarEmpresa(null)
    expect(empresasDelEquipo()).toEqual(['e1', 'e2'])
    const borradas = []
    await borrarCachesDeSesion({ persistence: { remove: async (k) => { borradas.push(k) } }, idEmpresa: 'e3' })
    for (const e of ['e1', 'e2', 'e3', 'sin-empresa']) {
      expect(borradas).toContain(`lu-catalogo-cache-${e}`)
      expect(borradas).toContain(`lu-catalogo-cache-${e}-solo-catalogo`)
    }
  })

  it('un borrado que falla no traba la salida ni los demás', async () => {
    const borradas = []
    await expect(borrarCachesDeSesion({
      persistence: { remove: async (k) => { if (k === 'lu-ventas-cache') throw new Error('sqlite'); borradas.push(k) } },
    })).resolves.toBeUndefined()
    expect(borradas).toContain('lu-recorridos-cache')
  })
})
