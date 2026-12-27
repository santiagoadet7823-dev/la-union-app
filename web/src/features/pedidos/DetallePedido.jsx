import { useEffect, useState } from 'react'
import { sx } from '../../lib/sx'
import { fmtCant, fmtPesos } from '../../lib/format'
import Overlay from '../../components/Overlay'
import { Whatsapp } from '../../components/icons'
import usePerfilesEquipo from '../../hooks/usePerfilesEquipo'
import { asignarRepartidor } from '../repartidor/useEntregas'
import { anularPedido, borrarPedido } from './anularPedido'
import { yaExportado, MSG_EXPORTADO } from './exportado'
import { textoPapelera, porVencer } from './papelera'
import { anulaSoloGestion, esGestion } from './estadoPedido'
import { edicionesDePedido } from './editarPedido'
import { supabase } from '../../services/supabase'
import NovedadesPedido from './NovedadesPedido'

/**
 * UN PEDIDO ABIERTO, con sus líneas y sus acciones.
 *
 * 🩸 VIVE EN SU PROPIO ARCHIVO porque lo abren varias pantallas: las de gestión (`PedidosView` y
 * `RepartoDelDia`) y la del vendedor (`MisPedidosSheet`). Es exactamente el caso de la regla
 * 31 — dos copias del mismo detalle divergen a la primera corrección, y la que se olvide de
 * arreglarse es la que va a mostrar mal un pedido anulado.
 *
 * Lo que cambia entre las dos NO es el detalle, es quién puede qué, y eso entra por props (`rol`)
 * y lo decide la base. Acá no hay una sola condición de permiso que no sea para **no ofrecer** un
 * botón que RLS va a rechazar.
 *
 * props: { detalle: {pedido, lineas} | null, rol, userId, revision, onCerrar, onToast, onAplicado({ accion, pedido }), onTicket, onEditar }
 *   revision: motivos de `pedidos_a_revisar` (db/126) de este pedido; lo pasa solo la pantalla de gestión.
 *   onAplicado: la fila como queda tras 'anular' / 'asignar', o el pedido que se acaba de 'borrar'.
 *   La pantalla de arriba la aplica a sus listas; nada relee (ver usePedidos.aplicar).
 */

/** 'YYYY-MM-DD' → 'DD/MM/YYYY' sin pasar por `Date` (es una fecha sin hora; en UTC−3 correría un día). */
function fmtDia(d) {
  const [a, m, dd] = String(d).split('-')
  return `${dd}/${m}/${a}`
}

/** Fecha + hora corta, en hora local. Compartida por las dos pantallas de pedidos. */
export function fmtFecha(ts) {
  const d = new Date(ts)
  return `${d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })} ${d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}`
}

const ETIQUETA_DIFERENCIA = {
  quitado: 'Sin stock',
  reducido: 'Reducido',
  aumentado: 'Aumentado',
  agregado: 'Agregado',
  precio: 'Precio',
}

export default function DetallePedido({ detalle, rol, userId, revision, onCerrar, onToast, onAplicado, onTicket, onEditar }) {
  const [motivo, setMotivo] = useState('')
  const [confirmandoBorrado, setConfirmandoBorrado] = useState(false)
  const [trabajando, setTrabajando] = useState(false)
  // Sólo los repartidores del equipo. El hook ya trae vendedor/repartidor/encargado activos y con
  // el scope de empresa puesto, así que acá alcanza con quedarse con el rol que corresponde.
  // Devuelve el array directo, no un objeto: ojo al destructurar.
  const equipo = usePerfilesEquipo()
  const repartidores = (equipo || []).filter((u) => u.rol === 'repartidor')
  const [asignando, setAsignando] = useState(false)
  // Historial de correcciones (`pedido_ediciones`, db/55). Se pide al abrir: `edicionesDePedido`
  // existía desde db/55 y nadie la llamaba, así que la auditoría se escribía y no se veía nunca.
  const [ediciones, setEdiciones] = useState(null) // null = cargando · [] = sin correcciones

  const pedido = detalle?.pedido || null
  const lineas = detalle?.lineas || []
  const anulado = pedido?.estado === 'Anulado'
  // Un pedido que todavía no subió no se puede anular contra la base: la fila no existe allá. Se
  // dice, en vez de ofrecer un botón que no haría nada.
  const sinSubir = !!pedido?.sinSubir
  // Los cerrojos del borrado son de `pedidos_del` (db/63); acá se repiten SOLO para no ofrecer un
  // botón que la base va a rechazar en silencio — un DELETE que RLS bloquea afecta cero filas y
  // vuelve con éxito, así que sin esto la pantalla diría "borrado" sobre algo que sigue ahí.
  //
  // 🩸 EL ENCARGADO Y EL ADMIN TAMBIÉN BORRAN, DESDE EL 11/09/2026. Antes era sólo `superadmin`, y
  // el resultado práctico fue que la papelera no se vaciaba nunca: el único que podía hacerlo no
  // está mirando esta pantalla todos los días. Un anulado que no se puede sacar de la vista se
  // termina resolviendo mal — borrando lo que no hay que borrar, o dejando de anular.
  //
  // Acá no se distingue admin de encargado aunque la policy sí lo hace (el encargado sólo alcanza a
  // su gente): esa parte la resuelve `ids_a_mi_cargo()` en el servidor, y repetir la jerarquía en el
  // cliente sería tener dos verdades sobre lo mismo. Lo único que se repite es lo que se puede
  // afirmar sin consultar la base: el rol y el estado del pedido.
  const puedeBorrar = esGestion(rol) && anulado && !sinSubir
  // 🔑 LA VENTANA DE EDICIÓN (03/09/2026): sólo mientras el pedido sigue Pendiente. Cuando el
  // repartidor lo pasa a "En camino" se cierra — nadie corrige lo que ya salió a la calle. Acá se
  // repite la condición de `items_upd`/`items_del` (db/55) SOLO para no ofrecer un botón que la base
  // va a rechazar en silencio; el cerrojo de verdad está allá.
  // Un pedido sin subir tampoco: sus líneas todavía no existen en la base para editarlas.
  // 🔑 Y TAMPOCO SE EDITA LO QUE YA SE FACTURÓ (10/09/2026, db/62). Mismo criterio que la línea
  // de abajo: la base lo impide igual, esto es para no OFRECER un botón que va a fallar. La
  // diferencia con el resto es que acá el motivo se le DICE al usuario, porque no es obvio —
  // el pedido sigue Pendiente y sin embargo no se puede tocar.
  const exportado = yaExportado(pedido)
  const puedeEditar = !!onEditar && !anulado && !sinSubir && pedido?.estado === 'Pendiente' && !exportado
  const enManosDelReparto = anulaSoloGestion(pedido, rol)
  // La suma se hace con las líneas abiertas: si ya se corrigió, el aviso de total desaparece solo.
  const sumaRenglones = lineas.reduce((a, l) => a + Number(l.cantidad || 0) * Number(l.precio_unitario || 0), 0)
  const totalDistinto = !!revision?.includes('total-distinto') && Math.abs(Number(pedido?.monto_total || 0) - sumaRenglones) > 1
  const sinProducto = !!revision?.includes('renglon-sin-producto')

  // Al cambiar de pedido se limpia el formulario. Sin esto, el motivo tipeado para uno quedaría
  // cargado al abrir el siguiente y se anularía el equivocado con el texto del anterior.
  useEffect(() => { setMotivo(''); setConfirmandoBorrado(false) }, [pedido?.id])

  async function alAnular() {
    setTrabajando(true)
    try {
      const anuladoYa = await anularPedido(pedido, motivo, userId)
      onToast?.(`Pedido ${pedido.numero ? '#' + pedido.numero : ''} anulado`)
      onCerrar()
      onAplicado?.({ accion: 'anular', pedido: anuladoYa })
    } catch (e) {
      onToast?.('No se pudo anular: ' + (e?.message || 'sin conexión'))
    } finally { setTrabajando(false) }
  }

  /**
   * Le pone (o le saca) el repartidor al pedido. **Es el eslabón que faltaba en toda la app**: la
   * columna `id_repartidor` existe desde el día uno y no había una sola línea que la escribiera, así
   * que `RepartidorView` no podía tener nunca nada que mostrar.
   *
   * No hace falta migración: verificado contra la base viva, para un `admin` `ids_a_mi_cargo()` es
   * su empresa entera, así que el `USING` y el `WITH CHECK` de `pedidos_upd` se cumplen por
   * `id_vendedor` antes y después del cambio. Un `encargado` sólo puede asignar los pedidos de su
   * propia gente, que es exactamente lo que corresponde.
   */
  async function alAsignar(idRepartidor) {
    setAsignando(true)
    try {
      const asignadoYa = await asignarRepartidor(pedido, idRepartidor)
      const quien = repartidores.find((r) => r.id === idRepartidor)?.nombre
      onToast?.(idRepartidor ? `Asignado a ${quien || 'el repartidor'}` : 'Sin repartidor asignado')
      onAplicado?.({ accion: 'asignar', pedido: asignadoYa })
    } catch (e) {
      onToast?.('No se pudo asignar: ' + (e?.message || 'sin conexión'))
    } finally { setAsignando(false) }
  }

  async function alBorrar() {
    setTrabajando(true)
    try {
      await borrarPedido(pedido)
      onToast?.('Pedido borrado definitivamente')
      onCerrar()
      onAplicado?.({ accion: 'borrar', pedido })
    } catch (e) {
      onToast?.('No se pudo borrar: ' + (e?.message || 'sin conexión'))
    } finally { setTrabajando(false) }
  }

  useEffect(() => {
    if (!pedido?.id) { setEdiciones(null); return }
    let vivo = true
    setEdiciones(null)
    edicionesDePedido(supabase, pedido.id)
      .then((e) => { if (vivo) setEdiciones(e) })
      .catch(() => { if (vivo) setEdiciones([]) }) // sin historial no es un error para quien mira
    return () => { vivo = false }
  }, [pedido?.id])

  const [comparacionErp, setComparacionErp] = useState(null)
  useEffect(() => {
    if (!pedido?.id || !pedido?.erp_estado) { setComparacionErp(null); return }
    let vivo = true
    supabase.rpc('pedido_comparacion_erp', { p_pedido: pedido.id })
      .then(({ data, error }) => { if (vivo) setComparacionErp(error ? [] : (data || [])) })
    return () => { vivo = false }
  }, [pedido?.id, pedido?.erp_estado, pedido?.erp_confirmado_ts])

  return (
    <Overlay
      open={!!detalle}
      onClose={onCerrar}
      variant="sheet"
      alto="medio"
      title={`Pedido ${pedido?.numero ? '#' + pedido.numero : ''}`}
      subtitle={pedido ? `${pedido.comercio?.name || 'Comercio'} · ${fmtPesos(pedido.monto_total)}` : ''}
      footer={
        pedido && (
          <div style={sx('display:flex;flex-direction:column;gap:9px;width:100%')}>
            {puedeEditar && (
              <button
                onClick={() => onEditar(detalle)}
                className="lu-press"
                style={sx('width:100%;min-height:46px;display:grid;place-items:center;border:1px solid var(--primary);border-radius:12px;background:transparent;color:var(--primary);font-size:13.5px;font-weight:600;cursor:pointer')}
              >Corregir el pedido</button>
            )}

            {onTicket && (
              <button
                onClick={() => onTicket(detalle)}
                className="lu-press"
                style={sx('width:100%;min-height:46px;display:grid;place-items:center;border:1px solid var(--line2);border-radius:12px;background:transparent;color:var(--text);font-size:13.5px;font-weight:600;cursor:pointer')}
              >Ver e imprimir el ticket</button>
            )}

            {exportado && (
              <div style={sx('padding:11px 12px;border:1px solid var(--line2);border-radius:12px;background:var(--surface2);color:var(--muted);font-size:12.5px;line-height:1.45')}>
                {MSG_EXPORTADO}
              </div>
            )}

            {!anulado && !sinSubir && !exportado && enManosDelReparto && (
              <div style={sx('padding:11px 12px;border:1px solid var(--line2);border-radius:12px;background:var(--surface2);color:var(--muted);font-size:12.5px;line-height:1.45')}>
                Este pedido ya está en reparto. Para anularlo, pedíselo a un admin o a un encargado.
              </div>
            )}

            {!anulado && !sinSubir && !exportado && !enManosDelReparto && (
              <>
                <input
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  placeholder="Por qué se anula (obligatorio)"
                  style={sx('width:100%;padding:11px 12px;border:1px solid var(--line2);border-radius:12px;background:var(--surface2);color:var(--text);font-size:max(13px, var(--piso-entrada))')}
                />
                <button
                  onClick={alAnular}
                  disabled={!motivo.trim() || trabajando}
                  className="lu-press"
                  style={{
                    ...sx('width:100%;min-height:46px;display:grid;place-items:center;border:none;border-radius:12px;font-size:13.5px;font-weight:600'),
                    background: motivo.trim() && !trabajando ? 'var(--danger)' : 'var(--surface2)',
                    color: motivo.trim() && !trabajando ? 'var(--on-danger)' : 'var(--faint)',
                    cursor: motivo.trim() && !trabajando ? 'pointer' : 'default',
                  }}
                >Anular el pedido</button>
              </>
            )}

            {/* Borrar de verdad. Dos toques, y el segundo nombra el pedido: es la única acción de
                toda la app que destruye datos sin vuelta atrás. */}
            {puedeBorrar && (
              confirmandoBorrado ? (
                <div style={sx('display:flex;gap:8px')}>
                  <button
                    onClick={() => setConfirmandoBorrado(false)}
                    style={sx('flex:1;min-height:42px;border:1px solid var(--line2);border-radius:12px;background:transparent;color:var(--muted);font-size:13px;cursor:pointer')}
                  >Mejor no</button>
                  <button
                    onClick={alBorrar}
                    disabled={trabajando}
                    style={sx('flex:1;min-height:42px;border:none;border-radius:12px;background:var(--danger);color:var(--on-danger);font-size:13px;font-weight:600;cursor:pointer')}
                  >Borrar #{pedido.numero}</button>
                </div>
              ) : (
                <button
                  onClick={() => setConfirmandoBorrado(true)}
                  style={sx('width:100%;min-height:38px;display:grid;place-items:center;background:transparent;border:none;color:var(--muted);font-size:12px;cursor:pointer')}
                >Borrar definitivamente (no se puede deshacer)</button>
              )
            )}
          </div>
        )
      }
    >
      {pedido && (
        <div>
          {sinSubir && (
            <div style={sx('margin-bottom:12px;padding:10px 12px;border:1px solid var(--warning);border-radius:11px;font-size:12px;line-height:1.55;color:var(--text)')}>
              <b>Todavía no subió.</b> Está guardado en el teléfono y se manda solo cuando vuelva la
              señal. Hasta entonces no se puede anular ni imprimir con número.
            </div>
          )}

          {anulado && (
            <div style={sx('margin-bottom:12px;padding:10px 12px;border:1px solid var(--danger);border-radius:11px;font-size:12px;line-height:1.55;color:var(--text)')}>
              <b style={sx('color:var(--danger)')}>PEDIDO ANULADO.</b>{' '}
              {pedido.motivo_anulacion || 'Sin motivo registrado.'}
              {pedido.anulado_ts && (
                <div style={sx('font-family:var(--font-mono);font-size:11px;color:var(--faint);margin-top:4px')}>
                  {fmtFecha(pedido.anulado_ts)}
                </div>
              )}
              {/* Los pedidos anulados antes del 20/08/2026 no tienen firma, y la pantalla lo dice
                  en vez de dejar un renglón vacío que se lea como "no lo anuló nadie". */}
              {!pedido.anulado_por && (
                <div style={sx('font-size:11px;color:var(--faint);margin-top:3px')}>
                  Sin registro de quién lo anuló (anterior al 20/08/2026).
                </div>
              )}
              {/* Cuándo se lo lleva la purga (`db/63`). Va en el mismo cartel que el motivo porque
                  es parte de la misma noticia: esto está anulado Y tiene fecha de vencimiento. */}
              <div style={{
                ...sx('font-size:11px;margin-top:5px;font-weight:600'),
                color: porVencer(pedido) ? 'var(--danger)' : 'var(--muted)',
              }}>
                {textoPapelera(pedido)}
              </div>
            </div>
          )}

          {(totalDistinto || sinProducto) && !anulado && (
            <div style={sx('margin-bottom:12px;padding:10px 12px;border:1px solid var(--warning);border-radius:11px;background:var(--warning-tint);font-size:12px;line-height:1.55;color:var(--text)')}>
              <b>Para revisar.</b>
              {totalDistinto && <div>El total del pedido es {fmtPesos(pedido.monto_total)} y los renglones suman {fmtPesos(sumaRenglones)}.</div>}
              {sinProducto && <div>Tiene al menos un renglón sin producto del catálogo (marcado abajo).</div>}
            </div>
          )}

          <div style={sx('font-size:11.5px;color:var(--muted);line-height:1.7;margin-bottom:10px')}>
            <div><b style={sx('color:var(--text)')}>{pedido.nombreVendedor || '—'}</b> · {fmtFecha(pedido.created_at)}</div>
            <div>{[pedido.comercio?.codigo, pedido.comercio?.loc].filter(Boolean).join(' · ') || 'Sin datos del comercio'}</div>
            {pedido.comercio?.direccion && <div>{pedido.comercio.direccion}</div>}
            {/* El teléfono se muestra solo si está cargado, y como enlace: quien mira este detalle
                suele ser el que tiene que llamar al comercio (faltante, dirección, horario). Mismo
                patrón que el soporte en `PendienteView`. */}
            {pedido.comercio?.telefono && (
              <div>
                <a href={`tel:${pedido.comercio.telefono.replace(/\s/g, '')}`} style={sx('color:var(--primary);text-decoration:none;font-weight:600')}>
                  {pedido.comercio.telefono}
                </a>
                {pedido.comercio.contacto && <span> · {pedido.comercio.contacto}</span>}
              </div>
            )}
            <div>
              {/* El bot de WhatsApp es el tercer origen (db/71): con logo, para que se reconozca de
                  un vistazo — es la marca la que le dice al dueño que el bot está vendiendo. */}
              {pedido.origen === 'whatsapp'
                ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: '#25D366', fontWeight: 600 }}><Whatsapp size={13} />Tomado por el bot de WhatsApp</span>
                : pedido.origen === 'vidriera' ? 'Tomado con la tablet' : 'Tomado en el celular'}
              {/* La distancia informa; no acusa. El GPS de estos equipos miente hasta 30 m, y el
                  comercio puede no tener ubicación registrada — ahí no hay nada que medir. */}
              {pedido.distancia_m != null
                ? ` · a ${Math.round(pedido.distancia_m)} m del comercio`
                : ' · sin distancia de referencia'}
            </div>
          </div>

          {/* ── Condiciones (16/09/2026): forma de pago, fecha de entrega y observaciones se
              capturaban al confirmar (db/62) y sólo se veían en el ticket impreso. */}
          {(pedido.forma_pago || pedido.fecha_entrega || pedido.observaciones || pedido.exportado_ts) && (
            <div style={sx('margin-bottom:12px;padding:10px 12px;border:1px solid var(--line);border-radius:11px;background:var(--surface2);font-size:12px;line-height:1.6;color:var(--muted)')}>
              {pedido.forma_pago && <div>Forma de pago: <b style={sx('color:var(--text)')}>{pedido.forma_pago}</b></div>}
              {pedido.fecha_entrega && <div>Entrega pedida para: <b style={sx('color:var(--text)')}>{fmtDia(pedido.fecha_entrega)}</b></div>}
              {pedido.observaciones && <div>Observaciones: <span style={sx('color:var(--text)')}>{pedido.observaciones}</span></div>}
              {pedido.exportado_ts && (
                <div style={sx('font-family:var(--font-mono);font-size:11px;color:var(--faint);margin-top:2px')}>
                  Exportado al ERP el {fmtFecha(pedido.exportado_ts)}{pedido.export_lote ? ` · lote ${pedido.export_lote}` : ''}
                </div>
              )}
            </div>
          )}

          <NovedadesPedido idPedido={pedido.id} />

          {pedido.erp_estado && (
            <div style={sx('margin-bottom:12px;padding:10px 12px;border:1px solid var(--line);border-radius:11px;background:var(--surface2)')}>
              <div style={sx('display:flex;justify-content:space-between;gap:8px;align-items:baseline;margin-bottom:7px')}>
                <div style={{ ...sx('font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase'), color: pedido.erp_estado === 'igual' ? 'var(--success)' : 'var(--warning)' }}>
                  {pedido.erp_estado === 'igual' ? '✓ Llegó igual desde el ERP' : '✎ Modificado en el ERP'}
                </div>
                <div style={sx('font-family:var(--font-mono);font-size:11px;color:var(--faint)')}>{fmtFecha(pedido.erp_confirmado_ts)}</div>
              </div>
              <div style={sx('display:flex;justify-content:space-between;font-size:12px;color:var(--muted);margin-bottom:4px')}>
                <span>Tomado {fmtPesos(pedido.monto_total)}</span>
                <b style={sx('color:var(--text)')}>ERP {fmtPesos(pedido.erp_total)}</b>
              </div>
              {(pedido.erp_comprobantes || []).length > 0 && (
                <div style={sx('font-family:var(--font-mono);font-size:11px;color:var(--faint);margin-bottom:4px')}>{pedido.erp_comprobantes.join(' · ')}</div>
              )}
              {comparacionErp === null && <div style={sx('font-size:11.5px;color:var(--faint)')}>Cargando comparación…</div>}
              {(comparacionErp || []).filter((c) => c.diferencia !== 'igual').map((c) => (
                <div key={c.codigo} style={sx('display:flex;align-items:center;gap:8px;padding:6px 0;border-top:1px solid var(--line);font-size:12px')}>
                  <div style={{ ...sx('flex:1;min-width:0;line-height:1.35'), textDecoration: c.diferencia === 'quitado' ? 'line-through' : 'none' }}>{c.descripcion || c.codigo}</div>
                  <div style={sx('flex:none;font-family:var(--font-mono);font-variant-numeric:tabular-nums;font-size:11.5px')}>
                    {fmtCant(c.cantidad_tomada)} → <b>{fmtCant(c.cantidad_erp)}</b>
                  </div>
                  <div style={{ ...sx('flex:none;font-size:10.5px;font-weight:700;min-width:64px;text-align:right'), color: c.diferencia === 'agregado' ? 'var(--info)' : 'var(--warning)' }}>
                    {ETIQUETA_DIFERENCIA[c.diferencia] || c.diferencia}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* ── Reparto ───────────────────────────────────────────────────────────────────────
              No aparece en un pedido anulado: no se reparte lo que no se factura. */}
          {!anulado && (
            <div style={sx('margin-bottom:12px;padding:10px 12px;border:1px solid var(--line);border-radius:11px;background:var(--surface2)')}>
              <div style={sx('font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--faint);margin-bottom:7px')}>Reparto</div>
              {repartidores.length === 0 ? (
                // Un selector vacío es peor que ningún selector: promete algo y no se puede usar.
                <div style={sx('font-size:11.5px;color:var(--muted);line-height:1.5')}>
                  No hay ningún repartidor activo en el equipo. Se dan de alta desde <b>Usuarios</b>.
                </div>
              ) : (
                <>
                  <select
                    value={pedido.id_repartidor || ''}
                    disabled={asignando}
                    onChange={(e) => alAsignar(e.target.value || null)}
                    style={sx('width:100%;padding:10px 11px;border:1px solid var(--line2);border-radius:10px;background:var(--surface);color:var(--text);font-size:max(13px, var(--piso-entrada))')}
                  >
                    <option value="">Sin asignar</option>
                    {repartidores.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
                  </select>
                  <div style={sx('margin-top:6px;font-size:11px;color:var(--faint);line-height:1.45')}>
                    Le aparece en su hoja de entregas del día y entra en su recorrido óptimo.
                  </div>
                </>
              )}
            </div>
          )}

          {lineas.map((l) => (
            <div key={l.id} style={sx('display:flex;align-items:center;gap:10px;padding:9px 0;border-top:1px solid var(--line)')}>
              <div style={sx('flex:1;min-width:0;font-size:12.5px;line-height:1.35')}>
                {l.descripcion}
                {sinProducto && !l.id_producto && <div style={sx('font-size:11px;font-weight:600;color:var(--warning)')}>Sin producto del catálogo</div>}
              </div>
              <div style={sx('flex:none;font-family:var(--font-mono);font-variant-numeric:tabular-nums;font-size:11.5px;color:var(--muted)')}>
                {fmtCant(l.cantidad)} × {fmtPesos(l.precio_unitario)}
              </div>
              <div style={sx('flex:none;font-family:var(--font-mono);font-variant-numeric:tabular-nums;font-size:13px;font-weight:600;min-width:74px;text-align:right')}>
                {fmtPesos(l.cantidad * l.precio_unitario)}
              </div>
            </div>
          ))}

          {!lineas.length && (
            <div style={sx('padding:16px 0;color:var(--faint);font-size:12px')}>
              Este pedido no tiene líneas guardadas.
            </div>
          )}

          {/* ── Correcciones ──────────────────────────────────────────────────────────────────
              Quién tocó qué y cuándo. Sólo se dibuja si hubo alguna: un pedido sin correcciones
              no necesita un cartel que diga que no las tuvo. */}
          {ediciones && ediciones.length > 0 && (
            <div style={sx('margin-top:14px;padding:10px 12px;border:1px solid var(--line);border-radius:11px;background:var(--surface2)')}>
              <div style={sx('font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--faint);margin-bottom:7px')}>
                Correcciones · {ediciones.length}
              </div>
              {ediciones.map((e) => (
                <div key={e.id} style={sx('padding:7px 0;border-top:1px solid var(--line);font-size:11.5px;line-height:1.5')}>
                  <div style={sx('display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap')}>
                    <b style={sx('color:var(--text)')}>{e.nombre || 'Sin nombre'}</b>
                    <span style={sx('font-family:var(--font-mono);font-size:11px;color:var(--faint)')}>{fmtFecha(e.ts)}</span>
                  </div>
                  {(e.cambios || []).map((c, i) => (
                    <div key={i} style={sx('color:var(--muted)')}>
                      {c.descripcion || 'Producto'}: <span style={sx('font-family:var(--font-mono)')}>{fmtCant(c.de)} → {fmtCant(c.a)}</span>
                      {c.a === 0 ? ' (sacado)' : c.de === 0 ? ' (agregado)' : ''}
                    </div>
                  ))}
                  {e.monto_antes != null && e.monto_despues != null && Number(e.monto_antes) !== Number(e.monto_despues) && (
                    <div style={sx('font-family:var(--font-mono);font-size:11px;color:var(--faint);margin-top:2px')}>
                      {fmtPesos(e.monto_antes)} → {fmtPesos(e.monto_despues)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Overlay>
  )
}
