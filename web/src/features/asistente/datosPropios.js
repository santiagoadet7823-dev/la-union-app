/**
 * LO QUE LEEN VENDEDOR Y REPARTIDOR (plan 59 §14, parte 4). Sólo lectura. Las `asistente_mis_*` (db/136) no
 * reciben persona ni empresa: las pone la base. Las lecturas de `pedidos` filtran además por la persona,
 * aunque la RLS ya lo corta: a un vendedor también le deja ver lo que tenga asignado para repartir.
 */
import { sumarDias } from '../../lib/comparar'
import { supabase } from '../../services/supabase'
import { inicioEnSalta } from '../reparto/etapas'
import { DEL_PEDIDO, leer, SU_COMERCIO, SU_VENDEDOR, todas } from './datosConsultas'

const rango = (desde, hasta) => ({ p_desde: desde, p_hasta: hasta })
const COLUMNA = { vendedor: 'id_vendedor', repartidor: 'id_repartidor' }

export const misVentas = (desde, hasta) => todas(() => supabase.rpc('asistente_mis_ventas', rango(desde, hasta)))

export const misProductos = ({ desde, hasta, orden, limite }) => leer(
  supabase.rpc('asistente_mis_productos', { ...rango(desde, hasta), p_orden: orden, p_limite: limite }),
)

export const miSinVisitar = (desde, hasta) => leer(supabase.rpc('asistente_mis_sin_visitar', rango(desde, hasta)))

export const misDormidos = (dias) => leer(supabase.rpc('asistente_mis_dormidos', { p_dias: dias }))

export const misEntregas = (desde, hasta) => leer(supabase.rpc('asistente_mis_entregas', rango(desde, hasta)))

export const miPedido = (idEmpresa, numero, rol, idUsuario) => leer(
  supabase.from('pedidos')
    .select(`id, ${DEL_PEDIDO}, fecha_entrega, ${SU_COMERCIO} ( id, codigo, nombre_comercio, localidad ), ${SU_VENDEDOR}`)
    .eq('id_empresa', idEmpresa).eq(COLUMNA[rol], idUsuario).eq('numero', numero).limit(1).maybeSingle(),
)

/** Los últimos cinco propios de ese comercio, con los anulados. */
export const misPedidosDeComercio = (idEmpresa, idCliente, rol, idUsuario) => leer(
  supabase.from('pedidos').select(DEL_PEDIDO)
    .eq('id_empresa', idEmpresa).eq(COLUMNA[rol], idUsuario).eq('id_cliente', idCliente)
    .order('created_at', { ascending: false }).limit(5),
)

/** Los pedidos vivos que tomó ese día, del más temprano al más tarde. */
export const misPedidosDelDia = (idEmpresa, idUsuario, dia) => todas(
  () => supabase.from('pedidos')
    .select(`numero, created_at, ${SU_COMERCIO} ( nombre_comercio )`)
    .eq('id_empresa', idEmpresa).eq('id_vendedor', idUsuario).neq('estado', 'Anulado')
    .gte('created_at', inicioEnSalta(dia)).lt('created_at', inicioEnSalta(sumarDias(dia, 1)))
    .order('created_at').order('id'),
)
