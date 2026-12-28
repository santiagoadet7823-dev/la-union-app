/**
 * LO QUE LEEN LAS CONSULTAS DE LA VENTANA (plan 59 §14). Sólo lectura. Toda lectura de tabla filtra
 * por empresa (la RLS no filtra al superadmin) y a las RPC se les pasa siempre `p_empresa`.
 */
import { sumarDias } from '../../lib/comparar'
import { normalizarEscalas } from '../../lib/precios'
import { supabase } from '../../services/supabase'
import { inicioEnSalta } from '../reparto/etapas'

const PAGINA = 1000 // PostgREST corta ahí, también en las funciones que devuelven tabla

export async function leer(consulta) {
  const { data, error } = await consulta
  if (error) throw error
  return data
}

/** Todas las páginas. `armar` devuelve la consulta de cero cada vez y con un orden estable. */
export async function todas(armar) {
  const filas = []
  for (let desde = 0; ; desde += PAGINA) {
    const data = (await leer(armar().range(desde, desde + PAGINA - 1))) || []
    filas.push(...data)
    if (data.length < PAGINA) return filas
  }
}

export const rango = (idEmpresa, desde, hasta) => ({ p_desde: desde, p_hasta: hasta, p_empresa: idEmpresa })

export const metricas = (idEmpresa, desde, hasta) => todas(() => supabase.rpc('metricas_venta_equipo', rango(idEmpresa, desde, hasta)))

export const porCategoria = (idEmpresa, desde, hasta) => todas(() => supabase.rpc('ventas_por_categoria', rango(idEmpresa, desde, hasta)))

export const masVendido = (idEmpresa, { desde, hasta, persona, orden, limite }) => leer(
  supabase.rpc('asistente_mas_vendido', { ...rango(idEmpresa, desde, hasta), p_persona: persona, p_orden: orden, p_limite: limite }),
)

export const sinVisitar = (idEmpresa, { desde, hasta, persona }) => leer(
  supabase.rpc('asistente_sin_visitar', { ...rango(idEmpresa, desde, hasta), p_persona: persona }),
)

export const dormidos = (idEmpresa, dias, limite) => leer(
  supabase.rpc('clientes_dormidos_empresa', { p_dias: dias, p_limite: limite, p_empresa: idEmpresa }),
)

export const DEL_PEDIDO = 'numero, estado, monto_total, created_at, exportado_ts, export_lote, erp_estado'
export const SU_COMERCIO = 'cliente:clientes!pedidos_id_cliente_fkey'
export const SU_VENDEDOR = 'vendedor:perfiles!pedidos_id_vendedor_fkey ( nombre )'

export const pedido = (idEmpresa, numero) => leer(
  supabase.from('pedidos')
    .select(`id, ${DEL_PEDIDO}, fecha_entrega, ${SU_COMERCIO} ( id, codigo, nombre_comercio, localidad ), ${SU_VENDEDOR}`)
    .eq('id_empresa', idEmpresa).eq('numero', numero).limit(1).maybeSingle(),
)

/** Los últimos cinco, con los anulados. */
export const pedidosDeComercio = (idEmpresa, idCliente) => leer(
  supabase.from('pedidos').select(DEL_PEDIDO)
    .eq('id_empresa', idEmpresa).eq('id_cliente', idCliente).order('created_at', { ascending: false }).limit(5),
)

/** Los pedidos vivos de un día, del más temprano al más tarde. */
export const pedidosDelDia = (idEmpresa, dia) => todas(
  () => supabase.from('pedidos')
    .select(`numero, id_vendedor, created_at, ${SU_COMERCIO} ( nombre_comercio ), ${SU_VENDEDOR}`)
    .eq('id_empresa', idEmpresa).neq('estado', 'Anulado')
    .gte('created_at', inicioEnSalta(dia)).lt('created_at', inicioEnSalta(sumarDias(dia, 1)))
    .order('created_at').order('id'),
)

/* Los dos de abajo sólo se usan mirando otra empresa: el catálogo en memoria es el de la propia. */

export async function comercios(idEmpresa) {
  const filas = await todas(() => supabase.from('clientes')
    .select('id, codigo, nombre_comercio, localidad, archivado_ts').eq('id_empresa', idEmpresa).order('id'))
  return filas.filter((c) => !c.archivado_ts).map((c) => ({ id: c.id, codigo: c.codigo, name: c.nombre_comercio || '', loc: c.localidad || '' }))
}

export async function productos(idEmpresa) {
  const filas = await todas(() => supabase.from('productos')
    .select('id, codigo, descripcion, marca, precio_unitario, oferta, precio_oferta, escalas, descontinuado_ts').eq('id_empresa', idEmpresa).order('id'))
  // Con los mismos campos que `mapProducto` (CatalogContext), para que `precioPara` decida igual.
  return filas.map((p) => ({
    id: p.id,
    codigo: p.codigo,
    name: p.descripcion || '',
    marca: p.marca || null,
    price: Number(p.precio_unitario) || 0,
    oferta: !!p.oferta,
    precioOferta: p.precio_oferta != null ? Number(p.precio_oferta) : null,
    escalas: normalizarEscalas(p.escalas),
    descontinuado: !!p.descontinuado_ts,
  }))
}
