import { useCallback, useEffect, useState } from 'react'
import { sx } from '../../lib/sx'
import { fmtPesos } from '../../lib/format'
import { useAuth } from '../../context/AuthContext'
import { ETIQUETA_COMPROBANTE, ETIQUETA_NOVEDAD, ajustarGrave, novedadesDePedido } from '../repartidor/novedades'

/**
 * Lo que dejó el repartidor en este pedido: novedades (plan 53: pago mixto, devolución, rotura,
 * cambio, motivo de no entrega, con fotos) y, desde el plan 55, la foto del comprobante de pago o del
 * ticket y la marca de grave. En Gestión → detalle del pedido; no se dibuja nada si no hay.
 *
 * `RegistroEntrega` es sólo la presentación: la usa también Reportes → Reparto (regla 31).
 */
const PUEDEN_AJUSTAR = new Set(['encargado', 'admin', 'superadmin'])
export const puedeAjustarGrave = (rol) => PUEDEN_AJUSTAR.has(rol)

const fecha = (ts) => new Date(ts).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })
const mini = sx('width:72px;height:72px;object-fit:cover;border-radius:8px;border:1px solid var(--line2);display:block')

export function Miniatura({ url, alt }) {
  if (!url) return <span style={sx('display:inline-grid;place-items:center;width:72px;height:72px;font-size:10.5px;text-align:center;color:var(--faint);border:1px dashed var(--line2);border-radius:8px')}>Foto pendiente de subir</span>
  return <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={alt} loading="lazy" style={mini} /></a>
}

export function RegistroEntrega({ novedades = [], comprobantes = [], puedeAjustar = false, onAjustar }) {
  const [ocupado, setOcupado] = useState(null)
  if (!novedades.length && !comprobantes.length) return null
  const ajustar = async (n) => {
    setOcupado(n.id)
    try { await onAjustar?.(n, !n.grave) } finally { setOcupado(null) }
  }
  return (
    <div>
      {comprobantes.length > 0 && (
        <div style={sx('display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px')}>
          {comprobantes.map((c) => (c.foto
            ? (
              <div key={c.id} style={sx('font-size:11px;color:var(--muted);text-align:center')}>
                <Miniatura url={c.url} alt={ETIQUETA_COMPROBANTE[c.tipo] || 'Comprobante'} />
                <div style={sx('margin-top:2px')}>{ETIQUETA_COMPROBANTE[c.tipo] || c.tipo}</div>
              </div>
            )
            : (
              <div key={c.id} style={sx('font-size:12px;color:var(--danger);padding:6px 8px;border:1px solid var(--danger);border-radius:8px')}>
                Sin foto del comprobante: {c.sin_foto_motivo}
              </div>
            )))}
        </div>
      )}
      {novedades.map((n) => (
        <div key={n.id} style={{ ...sx('font-size:12.5px;line-height:1.5;margin-bottom:8px;padding:8px 10px;border-radius:10px'), border: `1px solid ${n.grave ? 'var(--danger)' : 'var(--warning)'}`, background: n.grave ? 'var(--danger-tint)' : 'var(--warning-tint)' }}>
          <div style={sx('display:flex;gap:6px;flex-wrap:wrap;align-items:center')}>
            {n.grave && <span style={sx('font-size:10.5px;font-weight:800;letter-spacing:.06em;color:var(--on-danger);background:var(--danger);border-radius:99px;padding:1px 8px')}>GRAVE</span>}
            {(n.tipos || []).map((t) => <b key={t}>{ETIQUETA_NOVEDAD[t] || t}</b>)}
            {!n.tipos?.length && <b>Observación</b>}
          </div>
          {(n.monto_efectivo != null || n.monto_transferencia != null) && (
            <div style={sx('color:var(--muted)')}>Efectivo {fmtPesos(n.monto_efectivo || 0)} · Transferencia {fmtPesos(n.monto_transferencia || 0)}</div>
          )}
          {n.detalle && <div style={sx('white-space:pre-wrap')}>{n.detalle}</div>}
          <div style={sx('font-size:11px;color:var(--faint)')}>
            {fecha(n.created_at)}{n.repartidor?.nombre ? ` · ${n.repartidor.nombre}` : ''}
            {n.grave_ajuste != null ? ` · gravedad corregida por la oficina${n.grave_ajuste_ts ? ` (${fecha(n.grave_ajuste_ts)})` : ''}` : ''}
          </div>
          {n.urls?.length > 0 && (
            <div style={sx('display:flex;gap:6px;margin-top:6px')}>
              {n.urls.map((u, i) => <Miniatura key={i} url={u} alt={`Foto ${i + 1}`} />)}
            </div>
          )}
          {puedeAjustar && (
            <button type="button" disabled={ocupado === n.id} onClick={() => ajustar(n)}
              style={sx('margin-top:6px;min-height:36px;padding:0 12px;border:1px solid var(--line2);border-radius:8px;background:var(--surface);color:var(--text);font-size:12px;font-weight:600;cursor:pointer')}>
              {ocupado === n.id ? 'Guardando…' : n.grave ? 'Quitar "grave"' : 'Marcar como grave'}
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

export default function NovedadesPedido({ idPedido }) {
  const { perfil } = useAuth()
  const [datos, setDatos] = useState(null)
  const cargar = useCallback(() => novedadesDePedido(idPedido).then(setDatos).catch(() => setDatos({ novedades: [], comprobantes: [] })), [idPedido])
  useEffect(() => {
    let vivo = true
    setDatos(null)
    novedadesDePedido(idPedido).then((d) => { if (vivo) setDatos(d) }).catch(() => { if (vivo) setDatos({ novedades: [], comprobantes: [] }) })
    return () => { vivo = false }
  }, [idPedido])
  if (!datos || (!datos.novedades.length && !datos.comprobantes.length)) return null
  const graves = datos.novedades.filter((n) => n.grave).length
  return (
    <div style={sx('margin-bottom:12px;padding:10px 12px;border:1px solid var(--line2);border-radius:11px;background:var(--surface2)')}>
      <div style={{ ...sx('font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;margin-bottom:6px'), color: graves ? 'var(--danger)' : 'var(--muted)' }}>
        Registro de la entrega{graves ? ` · ${graves} grave${graves === 1 ? '' : 's'}` : ''}
      </div>
      <RegistroEntrega novedades={datos.novedades} comprobantes={datos.comprobantes}
        puedeAjustar={puedeAjustarGrave(perfil?.rol)}
        onAjustar={async (n, g) => { await ajustarGrave(n.id, g); await cargar() }} />
    </div>
  )
}
