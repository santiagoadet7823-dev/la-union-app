/**
 * EL GUION DE LA DEMOSTRACIÓN: datos puros e inventados (comercios, repartidores y números). Lo que
 * pasa en cada escena lo calcula `demo.js` con las mismas funciones que el asistente de verdad.
 */
const zona = (id, nombre) => ({ id, numero: null, abrev: null, nombre })
const QUEBRACHAL_1 = zona('d-z1', 'El Quebrachal 1')
const QUEBRACHAL_2 = zona('d-z2', 'El Quebrachal 2')
const LAJITAS = zona('d-z3', 'Las Lajitas')

export const PUEBLOS_DEMO = [
  { nombre: 'El Quebrachal', zonas: ['d-z1', 'd-z2'], lat: null, lng: null },
  { nombre: 'Las Lajitas', zonas: ['d-z3'], lat: null, lng: null },
]

export const REPARTIDORES_DEMO = [
  { id: 'd-tomas', nombre: 'Tomás', activo: true },
  { id: 'd-marcos', nombre: 'Marcos', activo: true },
]

const pedido = (id, numero, comercio, z, idRepartidor = null) => ({
  id, numero, estado: 'Pendiente', id_repartidor: idRepartidor, exportado_ts: null, zona: z, comercio: { name: comercio },
})

export const PEDIDOS_DEMO = [
  pedido('d1', 11677, 'Almacén La Esquina', QUEBRACHAL_1, 'd-marcos'),
  pedido('d2', 11680, 'Kiosco El Sol', QUEBRACHAL_2),
  pedido('d3', 11684, 'Despensa Don Pepe', QUEBRACHAL_1),
  pedido('d4', 11702, 'Minimercado Norte', LAJITAS),
  pedido('d5', 11710, 'Autoservicio El Cruce', LAJITAS, 'd-marcos'),
]

export const PEDIDOS_DIA_SIGUIENTE = [
  pedido('d6', 11731, 'Kiosco La Plaza', QUEBRACHAL_2),
  pedido('d7', 11736, 'Almacén San Martín', LAJITAS),
]

export const DURACION_ESCENA_MS = 13000

/** `relato` es lo que escucha quien usa lector de pantalla: lo que se ve pasar. */
export const ESCENAS = [
  {
    titulo: 'Pedile lo que buscás',
    relato: 'Se escribe «Mostrame los de Quebrachal» y la lista muestra solo los pedidos de ese pueblo.',
    frase: 'Mostrame los de Quebrachal',
    accion: 'mostrar',
  },
  {
    titulo: 'Sacá lo que no entró',
    relato: 'Se pide sacar el 677 porque no entró en el camión. Aparece una tarjeta con el comercio, se toca Sacar y el pedido queda marcado.',
    frase: 'Sacá el 677, no entró en el camión',
    accion: 'sacar',
  },
  {
    titulo: 'Asigná todo junto',
    relato: 'Se asignan los de Quebrachal a Tomás. La tarjeta avisa que el pedido sacado queda afuera, y se confirma.',
    frase: 'Asigná los de Quebrachal a Tomás',
    accion: 'asignar',
  },
  {
    titulo: 'Al otro día te lo recuerda',
    relato: 'Al día siguiente el asistente avisa que quedó un pedido sin entrar al camión y pregunta a quién dárselo.',
    frase: null,
    accion: 'recordar',
  },
]
