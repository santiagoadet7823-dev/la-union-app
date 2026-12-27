/**
 * Datos INVENTADOS para las pruebas del asistente (el repo es público): ni comercios, ni personas, ni
 * coordenadas reales. Los nombres de pueblo son los del mapa.
 */

export const HOY = '2027-03-15' // lunes

const zona = (id, numero, abrev, nombre) => ({ id, numero, abrev, nombre })
export const Z = {
  q1: zona('z-q1', 11, 'QB', 'El Quebrachal 1'),
  q2: zona('z-q2', 12, 'QC', 'El Quebrachal 2'),
  lj: zona('z-lj', 3, 'LJ', 'Las Lajitas'),
  mo: zona('z-mo', 5, 'CM', 'Coronel Mollinedo'),
  sa: zona('z-sa', 7, 'AS', 'Apolinario Saravia'),
  qu: zona('z-qu', 8, 'EQ', 'El Quemado'),
  tp: zona('z-tp', 20, 'TP', 'Taco Pozo 1'),
  pp: zona('z-pp', 21, 'LP', 'Los Pirpintos'),
  ga: zona('z-ga', 22, 'GN', 'Gaona'),
}

export const PUEBLOS = [
  { nombre: 'El Quebrachal', zonas: ['z-q1', 'z-q2'], lat: -10.0, lng: -50.0 },
  { nombre: 'Las Lajitas', zonas: ['z-lj'], lat: -10.5, lng: -50.0 },
  { nombre: 'Coronel Mollinedo', zonas: ['z-mo'], lat: -11.0, lng: -50.0 },
  { nombre: 'Apolinario Saravia', zonas: ['z-sa'], lat: -11.5, lng: -50.0 },
  { nombre: 'El Quemado', zonas: ['z-qu'], lat: null, lng: null },
  { nombre: 'Taco Pozo', zonas: ['z-tp'], lat: -12.0, lng: -50.0 },
  { nombre: 'Los Pirpintos', zonas: ['z-pp'], lat: -12.5, lng: -50.0 },
  { nombre: 'Gaona', zonas: ['z-ga'], lat: -13.0, lng: -50.0 },
]

export const REPARTIDORES = [
  { id: 'r-gab', nombre: 'Gabriel Medina', activo: true },
  { id: 'r-paz', nombre: 'Juan Paz', activo: true },
  { id: 'r-per', nombre: 'Juan Pérez', activo: true },
  { id: 'r-mar', nombre: 'Marta Gonzales', activo: true },
  { id: 'r-ram', nombre: 'Ramón Ibáñez', activo: false },
]

export function fila(id, numero, comercio, z, extra = {}) {
  return {
    id,
    numero,
    estado: 'Pendiente',
    id_repartidor: null,
    exportado_ts: null,
    created_at: `${HOY}T12:00:00.000Z`,
    fecha_entrega: HOY,
    comercio: { name: comercio, loc: '', lat: null, lng: null },
    zona: z,
    nombreVendedor: 'Lucía Ferreyra',
    ...extra,
  }
}

const enQuebrachal = { loc: '', lat: -10.001, lng: -50.001 }

export const FILAS = [
  fila('p1', 11677, 'Almacén 12', Z.q1, { id_repartidor: 'r-gab' }),
  fila('p2', 11680, 'Kiosco La Esquina', Z.q2),
  fila('p3', 11012, 'Despensa Don Chiquito', Z.lj),
  fila('p4', 11684, 'Minimercado El Sol', Z.q1, { estado: 'En camino', id_repartidor: 'r-paz' }),
  fila('p5', 11702, 'Autoservicio Los Álamos', Z.mo, { estado: 'Entregado', id_repartidor: 'r-mar' }),
  fila('p6', 11710, 'Almacén San Roque', Z.ga),
  fila('p7', 12500, 'Proveeduría El Cruce', Z.tp),
  fila('p8', 11999, 'Kiosco Nuevo Día', null, { comercio: { name: 'Kiosco Nuevo Día', ...enQuebrachal } }),
  fila('p9', 11555, 'Almacén La Rotonda', Z.lj, { comercio: { name: 'Almacén La Rotonda', ...enQuebrachal } }),
  fila('p10', 11050, 'Despensa Las Tres', Z.sa, { estado: 'No entregado' }),
  fila('p11', 13077, 'Almacén El Progreso', Z.pp),
  fila('p12', 11801, 'Kiosco Central', Z.qu),
]

export const CONTEXTO = { filas: FILAS, pueblos: PUEBLOS, repartidores: REPARTIDORES, hoy: HOY }
