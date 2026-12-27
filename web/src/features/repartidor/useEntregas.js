import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../../services/supabase'
import { enqueueMutacion, flushMutaciones } from '../../services/sync/writeQueue'
import { itemsDePedidos } from '../pedidos/usePedidos'
import { diaDeReparto } from '../reparto/etapas'
import { hoyStr } from '../../lib/format'

/**
 * LA HOJA DE ENTREGAS DEL REPARTIDOR.
 *
 * 🩸 POR QUÉ EXISTE (22/08/2026). `RepartidorView` arrancaba con `useState([])` y **nadie lo
 * llenaba nunca**: el comentario decía "las entregas reales llegarán de los pedidos asignados
 * (próxima etapa)" y esa etapa nunca llegó. La pantalla existía, el asistente de entrega andaba, el
 * pad de firma andaba — y todo se guardaba en estado local, así que al recargar no quedaba nada.
 *
 * 🔑 NO HIZO FALTA NINGUNA MIGRACIÓN, y vale la pena que quede escrito. Verificado contra la base
 * viva: `pedidos_sel`, `pedidos_upd`, `items_sel` e `items_upd` **ya** incluyen
 * `id_repartidor in (select ids_a_mi_cargo())`. La RLS se escribió pensando en este módulo. Para un
 * repartidor `ids_a_mi_cargo()` es él mismo, así que ve exactamente lo suyo **sin un solo filtro de
 * rol en el cliente** — misma disciplina que `usePedidos`: quién ve qué lo decide el servidor.
 *
 * ⚠️ LO QUE FALTABA ERA UN SOLO ESLABÓN: que algo ESCRIBA `id_repartidor`. Eso lo hace la pantalla
 * de gestión (`asignarRepartidor`), no ésta.
 */

/** Cuántos días para atrás se arrastra lo que quedó sin terminar. Más viejo que esto se da por
 *  olvidado: sin piso, un pedido que nadie cerró aparecería en la hoja para siempre. */
const DIAS_ARRASTRE = 7

/**
 * Las fechas de la hoja en hora LOCAL (Salta es UTC−3, regla 23): `hoy` y `piso` como
 * `YYYY-MM-DD` para `fecha_entrega` (un `date`), y los mismos días como instantes para `created_at`.
 */
function fechasDeHoja() {
  const h = new Date()
  const dia = (n) => new Date(h.getFullYear(), h.getMonth(), h.getDate() + n)
  return {
    hoy: hoyStr(dia(0)),
    piso: hoyStr(dia(-DIAS_ARRASTRE)),
    desdeAyer: dia(-1).toISOString(),
    desdeHoy: dia(0).toISOString(),
    hastaHoy: dia(1).toISOString(),
    desdePiso: dia(-DIAS_ARRASTRE).toISOString(),
  }
}

// Lo que sigue abierto y se arrastra de días anteriores. Entre comillas por el espacio de "En camino".
const SIN_TERMINAR = '(Pendiente,"En camino","No entregado")'

/**
 * 🔴 LOS ESTADOS SON LOS DE LA BASE, CON MAYÚSCULA Y ESPACIO.
 *
 * `RepartidorView` usaba `'en_camino'` y `'entregado'` en minúscula con guión bajo, que **no existen
 * en el CHECK de `pedidos.estado`** — un UPDATE con esos valores falla con 23514. Se traducen acá, en
 * un solo lugar, en vez de cambiar los nombres internos de la pantalla: son los que ordenan la lista
 * y los que eligen el color de la píldora, y estaban en una docena de lugares.
 */
const A_BASE = { pendiente: 'Pendiente', en_camino: 'En camino', entregado: 'Entregado', no_entregado: 'No entregado' }
const DE_BASE = { Pendiente: 'pendiente', 'En camino': 'en_camino', Entregado: 'entregado', 'No entregado': 'no_entregado' }

const SELECT = `
  id, numero, estado, monto_total, peso_total, created_at, fecha_entrega, ts_en_camino, ts_entregado, erp_estado, erp_total,
  cliente:clientes!pedidos_id_cliente_fkey ( id, codigo, nombre_comercio, localidad, direccion, lat, lng )
`

const hhmm = (ts) => (ts ? new Date(ts).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : null)
const fmtDiaHora = (ts) => (ts ? `${new Date(ts).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })} ${hhmm(ts)}` : null)

/**
 * Los pedidos que este repartidor lleva hoy.
 *
 * 🩸 POR FECHA DE ENTREGA, NO DE TOMA (28/10/2026, plan 31). Hasta hoy se filtraba por `created_at`
 * del día, y en La Unión 469 de 470 pedidos con fecha de entrega se entregan al día SIGUIENTE o
 * después: asignar a la mañana lo tomado ayer dejaba la hoja vacía. Ahora entra:
 *   · lo que tiene `fecha_entrega` hoy;
 *   · lo que no tiene fecha y se tomó hoy (el criterio de siempre);
 *   · lo que quedó sin terminar (Pendiente / En camino / No entregado) de los últimos
 *     `DIAS_ARRASTRE` días, por fecha de entrega o, sin ella, por fecha de toma;
 *   · lo que no tiene fecha, se tomó ayer y se entregó hoy (plan 58: es de hoy y no se puede ir de la
 *     hoja al recargar).
 * Lo que se entrega mañana o después no aparece.
 */
export function useEntregas(idRepartidor) {
  const [estado, setEstado] = useState({ entregas: [], cargando: true, error: null })
  const [ciclo, setCiclo] = useState(0)
  const recargar = useCallback(() => setCiclo((n) => n + 1), [])
  const fechas = useMemo(() => fechasDeHoja(), [ciclo])

  useEffect(() => {
    if (!idRepartidor) { setEstado({ entregas: [], cargando: false, error: null }); return }
    let vivo = true
    ;(async () => {
      setEstado((e) => ({ ...e, cargando: true }))
      try {
        const { hoy, piso, desdeAyer, desdeHoy, hastaHoy, desdePiso } = fechas
        // Los instantes van entre comillas: `.` y `:` son caracteres reservados dentro de `or`.
        const { data, error } = await supabase
          .from('pedidos')
          .select(SELECT)
          .eq('id_repartidor', idRepartidor)
          .neq('estado', 'Anulado')
          .or([
            `fecha_entrega.eq.${hoy}`,
            `and(fecha_entrega.is.null,created_at.gte."${desdeHoy}",created_at.lt."${hastaHoy}")`,
            `and(estado.in.${SIN_TERMINAR},fecha_entrega.gte.${piso},fecha_entrega.lt.${hoy})`,
            `and(estado.in.${SIN_TERMINAR},fecha_entrega.is.null,created_at.gte."${desdePiso}",created_at.lt."${desdeHoy}")`,
            `and(estado.eq.Entregado,fecha_entrega.is.null,created_at.gte."${desdeAyer}",created_at.lt."${desdeHoy}",ts_entregado.gte."${desdeHoy}",ts_entregado.lt."${hastaHoy}")`,
          ].join(','))
          .order('created_at', { ascending: true })
        if (error) throw error
        const pedidos = data || []
        // Las líneas en lote: son las cantidades que el repartidor confirma una por una, así que acá
        // sí se piden con la lista (a diferencia de gestión, que las trae recién al abrir un pedido).
        const lineas = await itemsDePedidos(pedidos.map((p) => p.id))
        const erp = await cantidadesErp(pedidos.filter((p) => p.erp_estado).map((p) => p.id))
        if (!vivo) return
        setEstado({ cargando: false, error: null, entregas: pedidos.map((p) => mapEntrega(p, lineas.get(p.id) || [], erp.get(p.id))) })
      } catch (e) {
        if (vivo) setEstado({ entregas: [], cargando: false, error: e?.message || 'sin conexión' })
      }
    })()
    return () => { vivo = false }
  }, [idRepartidor, fechas, ciclo])

  return { ...estado, recargar }
}

/** Un pedido de la base → la forma que ya dibuja `RepartidorView`. */
const codigoNorm = (c) => String(c ?? '').replace(/\s/g, '').toLowerCase().replace(/^0+/, '')

async function cantidadesErp(ids) {
  const porPedido = new Map()
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase
      .from('pedido_lineas_erp')
      .select('id_pedido, codigo_producto, cantidad')
      .in('id_pedido', ids.slice(i, i + 100))
    if (error) throw error
    for (const l of data || []) {
      const m = porPedido.get(l.id_pedido) || new Map()
      const k = codigoNorm(l.codigo_producto)
      m.set(k, (m.get(k) || 0) + (Number(l.cantidad) || 0))
      porPedido.set(l.id_pedido, m)
    }
  }
  return porPedido
}

function mapEntrega(p, lineas, erp) {
  return {
    id: p.id,
    // Lo que se MUESTRA es el número legible (`000001`), el mismo del ticket impreso y del export
    // para facturar. El uuid queda para las mutaciones y no se le enseña a nadie.
    numero: p.numero || '—',
    client: p.cliente?.nombre_comercio || 'Comercio sin nombre',
    loc: p.cliente?.localidad || '',
    direccion: p.cliente?.direccion || '',
    lat: p.cliente?.lat ?? null,
    lng: p.cliente?.lng ?? null,
    kg: Number(p.peso_total) || 0,
    monto: Number(erp ? p.erp_total : p.monto_total) || 0,
    confirmadoErp: p.erp_estado || null,
    status: DE_BASE[p.estado] || 'pendiente',
    // Lo de otro día dice el día: "Tomado 14:05" de un pedido de anteayer confunde.
    tomado: (hoyStr(new Date(p.created_at)) === hoyStr() ? hhmm(p.created_at) : fmtDiaHora(p.created_at)) || '—',
    tomadoTs: p.created_at || '',
    // Arrastrado de un día anterior (plan 31): la hoja lo marca "De otro día".
    atrasado: diaDeReparto(p) < hoyStr(),
    entregado: hhmm(p.ts_entregado),
    items: lineas.map((l) => ({
      idLinea: l.id,
      name: l.descripcion || '—',
      gen: erp ? (erp.get(codigoNorm(l.codigoProducto)) || 0) : (Number(l.cantidad) || 0),
      tomada: Number(l.cantidad) || 0,
      entregada: l.cantidad_entregada,
    })),
  }
}

/**
 * Cambia el estado del pedido. Por la cola: el repartidor está en la calle, y la calle no tiene
 * señal garantizada.
 *
 * La hora la pone el CLIENTE y no `now()` de la base, por el mismo motivo que en la anulación: si
 * sube dos horas después, lo que interesa es cuándo se entregó, no cuándo llegó el dato.
 */
export async function marcarEstado(pedido, status) {
  const estado = A_BASE[status]
  if (!estado) throw new Error('Estado desconocido: ' + status)
  const ts = new Date().toISOString()
  const payload = { estado }
  if (status === 'en_camino') payload.ts_en_camino = ts
  if (status === 'entregado') payload.ts_entregado = ts
  await enqueueMutacion({
    // El uid lleva el verbo y la hora: tocar dos veces deja dos entradas idénticas y la segunda es
    // un no-op, pero dos cambios distintos no se pisan.
    op_uid: `${pedido.id}:estado:${estado}:${ts}`,
    table: 'pedidos', op: 'update', id: pedido.id, payload,
  })
  flushMutaciones()
  return { ...pedido, status, entregado: status === 'entregado' ? hhmm(ts) : pedido.entregado }
}

/**
 * Los motivos de faltante, y el que viene elegido de entrada.
 *
 * 🩸 VIVEN ACÁ, AL LADO DEL GUARDADO (22/08/2026). Estaban en `RepartidorView`, y el default
 * —"Sin stock"— existía **sólo en el render**: `motivos[k] || 'Sin stock'`. Así que el chip se
 * dibujaba elegido y, si el repartidor no lo tocaba, `motivos` seguía vacío y se guardaba **null**.
 * Medido en la verificación del 22/08: una línea con `cantidad_entregada = 0` quedó con
 * `motivo_faltante = NULL` mientras la pantalla mostraba "Sin stock" seleccionado.
 *
 * Es el modo de falla típico de tener la misma decisión en dos lugares: la pantalla decía una cosa y
 * el dato guardaba otra, sin error y sin nada que se viera raro. Ahora el default es UNO y lo usan
 * los dos.
 */
export const MOTIVO_CHIPS = ['Sin stock', 'Rechazado', 'Otro']
export const MOTIVO_POR_DEFECTO = MOTIVO_CHIPS[0]

/**
 * Lo que realmente se entregó de cada renglón.
 *
 * ⚠️ Va DESPUÉS del cambio de estado y en mutaciones separadas: la cola es FIFO y corta al primer
 * fallo, así que si una línea rebota, el pedido igual quedó marcado como entregado y el faltante se
 * reintenta solo. Al revés —líneas primero— un rechazo dejaría al repartidor sin poder cerrar la
 * entrega delante del cliente.
 */
export async function guardarEntregado(pedido, cantidades, motivos) {
  const ts = new Date().toISOString()
  for (const it of pedido.items) {
    if (!it.idLinea) continue
    const entregada = Number(cantidades[it.idLinea] ?? it.gen) || 0
    const payload = { cantidad_entregada: entregada }
    // El motivo sólo se guarda si de verdad faltó algo: un "Otro" pegado a una entrega completa es
    // ruido que después nadie sabe interpretar.
    // El mismo default que dibuja la pantalla: si no tocaron ningún chip, vale el primero — que es
    // lo que el repartidor VIO elegido. Guardar null acá era mentirle al reporte de faltante.
    if (entregada < it.gen) payload.motivo_faltante = String(motivos[it.idLinea] || MOTIVO_POR_DEFECTO).slice(0, 120)
    await enqueueMutacion({
      op_uid: `${it.idLinea}:entregado:${ts}`,
      table: 'pedido_items', op: 'update', id: it.idLinea, payload,
    })
  }
  flushMutaciones()
}

/**
 * Asigna (o desasigna, con `null`) un repartidor. La usa la pantalla de GESTIÓN, no la del
 * repartidor — es el eslabón que faltaba en toda la app.
 *
 * La policy ya lo permite y no hace falta migración: para un `admin`, `ids_a_mi_cargo()` es su
 * empresa entera, así que tanto el `USING` como el `WITH CHECK` de `pedidos_upd` se satisfacen por
 * `id_vendedor`, **antes y después** del cambio. Para un `encargado` funciona sólo con los pedidos
 * de su propia gente, que es exactamente lo que corresponde.
 */
export async function asignarRepartidor(pedido, idRepartidor) {
  const ts = new Date().toISOString()
  await enqueueMutacion({
    op_uid: `${pedido.id}:repartidor:${idRepartidor || 'ninguno'}:${ts}`,
    table: 'pedidos', op: 'update', id: pedido.id,
    payload: { id_repartidor: idRepartidor || null },
    verificar: true, // cero filas = cuarentena (ver anularPedido.js); la pantalla no relee
  })
  flushMutaciones()
  return { ...pedido, id_repartidor: idRepartidor || null }
}

/**
 * La misma asignación para muchos pedidos de una vez (28/10/2026, plan 31: "seleccionar en masa").
 *
 * 🔑 UNA sola entrada `updateMany` en la cola, nunca N `update` (regla de `writeQueue.js`: una
 * acción de lote no puede empujar fuera de la ventana mutaciones viejas sin subir).
 *
 * ⚠️ `verificar` sólo detecta CERO filas. Si RLS frenara algunas y otras no (un encargado con pedidos
 * ajenos), las frenadas se verían asignadas hasta recargar. No debería pasar: la lista de gestión ya
 * viene filtrada por `pedidos_sel` con la misma jerarquía (`ids_a_mi_cargo()`) que `pedidos_upd`.
 */
export async function asignarRepartidorMasivo(pedidos, idRepartidor) {
  if (!pedidos.length) return []
  const ts = new Date().toISOString()
  await enqueueMutacion({
    op_uid: `masivo:repartidor:${idRepartidor || 'ninguno'}:${pedidos.length}:${ts}`,
    table: 'pedidos', op: 'updateMany', ids: pedidos.map((p) => p.id),
    payload: { id_repartidor: idRepartidor || null },
    verificar: true,
  })
  flushMutaciones()
  return pedidos.map((p) => ({ ...p, id_repartidor: idRepartidor || null }))
}
