/** Sólo para las pruebas: un día inventado, armado con el mismo código que usa el servidor. */
import { armarPropuesta } from '../../../../../supabase/functions/reparto-organizar/propuesta.mjs'

export const HOY = '2027-03-15'

// En medio del océano: ningún lugar de verdad.
const LAT = -10
const LNG = -20
// Las tres zonas quedan a la misma distancia de la salida y hacia lados distintos: así salen tres recorridos.
const SALIDA = { nombre: 'Depósito', lat: LAT, lng: LNG }
const HACIA = [[0, -0.6], [0.6, 0], [0, 0.6]]

const zonas = ['Villa Norte', 'Villa Centro', 'Villa Sur'].map((nombre, i) => ({ id: `z${i + 1}`, numero: i + 1, abrev: `V${i + 1}`, nombre }))
const clientes = []
const pedidos = []
function agregar(id, comercio, datos) {
  const n = clientes.length + 1
  clientes.push({ id, codigo: `C${100 + n}`, nombre_comercio: comercio, localidad: 'Localidad de prueba', ...datos })
  pedidos.push({ id: `p-${id}`, numero: String(5000 + n), estado: 'Pendiente', monto_total: 10000 + n, id_cliente: id, id_repartidor: null, exportado_ts: null })
}
zonas.forEach((z, i) => {
  for (let k = 0; k < 3; k++) agregar(`${z.id}c${k}`, `Almacén ${z.nombre} ${k + 1}`, { id_zona: z.id, lat: LAT + HACIA[i][0] + k * 0.004, lng: LNG + HACIA[i][1] })
})
agregar('suelto', 'Kiosco Sin Mapa', { id_zona: null, lat: null, lng: null })
for (const z of zonas) z.puntos = clientes.filter((c) => c.id_zona === z.id).map((c) => ({ id: c.id, lat: c.lat, lng: c.lng }))

const armada = armarPropuesta({ pedidos, clientes, zonas }, { recorridos: 3, salida: SALIDA })

/** Lo que devuelve `propuesta_de_reparto` con el módulo. */
export const PROPUESTA = { dia: HOY, armado_ts: `${HOY}T09:50:00.000Z`, modulo: true, silueta: armada.silueta, detalle: armada.detalle }
export const DETALLE = armada.detalle
export const SILUETA = armada.silueta

/** Las filas de Reparto del día para esos pedidos. */
export const filasDePrueba = () => pedidos.map((p) => ({ id: p.id, numero: p.numero, estado: p.estado, id_repartidor: null, exportado_ts: null }))

export const REPARTIDORES = [{ id: 'r1', nombre: 'Chofer Uno' }, { id: 'r2', nombre: 'Chofer Dos' }]
export const NOMBRES = new Map(REPARTIDORES.map((r) => [r.id, r.nombre]))
