/**
 * LO QUE EL ASISTENTE LEE Y ESCRIBE (db/131). Las escrituras van todas por la cola, como el resto de
 * la app: sin señal suben al volver.
 */
import { supabase } from '../../../services/supabase'
import { cambiosPendientesDe, enqueueMutacion, flushMutaciones, pendientesDe } from '../../../services/sync/writeQueue'
import { mapComercio } from '../../pedidos/usePedidos'
import { normalizarPueblos } from './lugares'

const pueblosDe = new Map() // empresa → promesa

/** Los pueblos de la empresa, o null si no se pudieron leer (se vuelve a probar la próxima). */
export function cargarPueblos(idEmpresa) {
  if (!pueblosDe.has(idEmpresa)) {
    pueblosDe.set(idEmpresa, Promise.resolve(supabase.rpc('asistente_pueblos', { p_empresa: idEmpresa }))
      .then(({ data, error }) => {
        if (error) throw error
        return normalizarPueblos(data)
      })
      .catch(() => { pueblosDe.delete(idEmpresa); return null }))
  }
  return pueblosDe.get(idEmpresa)
}

export async function leerQuitados(idEmpresa, desde) {
  const { data, error } = await supabase
    .from('reparto_quitados')
    .select('id, id_empresa, id_pedido, dia, motivo, detalle, id_repartidor, quitado_por, quitado_ts, deshecho_ts')
    .eq('id_empresa', idEmpresa)
    .is('deshecho_ts', null)
    .gte('dia', desde)
    .order('quitado_ts', { ascending: false })
    .limit(1000)
  if (error) throw error
  return data || []
}

/** Altas y cambios de `reparto_quitados` que todavía no subieron. Un alta lleva varias filas juntas. */
export async function quitadosEnCola(idEmpresa) {
  const altas = (await pendientesDe('reparto_quitados')).flat().filter((q) => q.id_empresa === idEmpresa)
  return { altas, cambios: await cambiosPendientesDe('reparto_quitados') }
}

/** UNA entrada en la cola para todos (regla de `writeQueue`: un lote no puede empujar a las demás). */
export async function anotarQuitados(filas) {
  await enqueueMutacion({ op_uid: filas[0].id, table: 'reparto_quitados', op: 'insert', payload: filas })
  flushMutaciones()
}

export async function marcarDeshechos(ids, ts) {
  await enqueueMutacion({
    op_uid: `${ids[0]}:deshecho:${ts}`,
    table: 'reparto_quitados', op: 'updateMany', ids, payload: { deshecho_ts: ts }, verificar: true,
  })
  flushMutaciones()
}

/** El registro nunca molesta: si no se pudo anotar, se pierde ese renglón y nada más. */
export async function registrar(fila) {
  try {
    await enqueueMutacion({ op_uid: fila.id, table: 'asistente_registro', op: 'insert', payload: fila })
    flushMutaciones()
  } catch (_) { /* sin lugar en el navegador: el cambio real ya avisa por su lado */ }
}

/** Pedidos sueltos, de cualquier día, con la forma de la lista. */
export async function leerPedidosPorId(ids) {
  const filas = []
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase
      .from('pedidos')
      .select('id, numero, estado, id_repartidor, fecha_entrega, created_at, cliente:clientes!pedidos_id_cliente_fkey ( nombre_comercio, localidad, lat, lng, zona:zonas ( id, numero, abrev, nombre ) )')
      .in('id', ids.slice(i, i + 100))
    if (error) throw error
    filas.push(...(data || []).map(({ cliente, ...p }) => ({ ...p, comercio: mapComercio(cliente), zona: cliente?.zona || null })))
  }
  return filas
}
