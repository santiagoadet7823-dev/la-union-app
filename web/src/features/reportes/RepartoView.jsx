import { useMemo, useState } from 'react'
import { sx } from '../../lib/sx'
import { fmtPesos, hoyStr } from '../../lib/format'
import { useAuth } from '../../context/AuthContext'
import { ETIQUETA_NOVEDAD, TIPOS_GRAVES, ajustarGrave, firmarRutas } from '../repartidor/novedades'
import { RegistroEntrega, puedeAjustarGrave } from '../pedidos/NovedadesPedido'
import { resumirPorRepartidor, useReparto } from './useReparto'

/**
 * REPORTES → REPARTO (plan 55, 06/12/2026). Pedido del usuario: "las actividades de los repartidores
 * no aparecen en el menú reportes", y que la foto del comprobante y las novedades sirvan de respaldo
 * y se vean desde acá.
 *
 * Rango de días (no un solo día como la jornada GPS: acá no hay puntos densos que bajar, y la
 * pregunta típica es "¿cómo anduvo el reparto esta quincena?"). Arriba, un renglón por repartidor;
 * abajo, las entregas, con el filtro "solo graves". Las fotos se firman recién al abrir una entrega:
 * firmar las de 200 pedidos de entrada serían 200 URLs que nadie mira.
 */
const sumarDias = (s, n) => { const [a, m, d] = s.split('-').map(Number); return hoyStr(new Date(a, m - 1, d + n)) }
function rangoDe(preset, hoy) {
  const [a, m, d] = hoy.split('-').map(Number)
  if (preset === 'hoy') return [hoy, hoy]
  if (preset === 'ayer') { const y = sumarDias(hoy, -1); return [y, y] }
  if (preset === '7d') return [sumarDias(hoy, -6), hoy]
  if (preset === 'quincena') return d <= 15 ? [hoyStr(new Date(a, m - 1, 1)), hoy] : [hoyStr(new Date(a, m - 1, 16)), hoy]
  return null
}
const PRESETS = [['hoy', 'Hoy'], ['ayer', 'Ayer'], ['7d', '7 días'], ['quincena', 'Quincena'], ['otro', 'Elegir']]
const ESTADO_COLOR = { Entregado: 'var(--success)', 'No entregado': 'var(--danger)', 'En camino': 'var(--info, var(--deep))', Pendiente: 'var(--muted)' }
const hora = (ts) => (ts ? new Date(ts).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : '')
const fechaCorta = (s) => (s ? s.slice(8, 10) + '/' + s.slice(5, 7) : '')

const chip = (on) => ({
  ...sx('min-height:36px;padding:0 12px;border-radius:99px;font-size:12.5px;font-weight:600;cursor:pointer'),
  border: `1px solid ${on ? 'var(--primary)' : 'var(--line2)'}`,
  background: on ? 'var(--primary-tint)' : 'transparent',
  color: on ? 'var(--deep)' : 'var(--muted)',
})
const inputFecha = sx('background:var(--surface);color:var(--text);border:1px solid var(--line);border-radius:var(--r-md);padding:6px 8px;font-family:var(--font-mono);font-size:max(var(--fs-sm), var(--piso-entrada))')

export default function RepartoView() {
  const { perfil } = useAuth()
  const hoy = hoyStr()
  const [preset, setPreset] = useState('hoy')
  const [manual, setManual] = useState([sumarDias(hoy, -6), hoy])
  const [desde, hasta] = rangoDe(preset, hoy) || manual
  const { pedidos, cargando, error, sinTablas, recargar } = useReparto(desde, hasta)
  const [repSel, setRepSel] = useState(null)
  const [soloGraves, setSoloGraves] = useState(false)
  const [abierto, setAbierto] = useState(null)
  const [urls, setUrls] = useState({})

  const resumen = useMemo(() => resumirPorRepartidor(pedidos), [pedidos])
  const totalGraves = resumen.reduce((a, r) => a + r.graves, 0)
  const lista = useMemo(() => pedidos
    .filter((p) => !repSel || p.id_repartidor === repSel)
    .filter((p) => !soloGraves || p.novedades.some((n) => n.grave))
    .sort((a, b) => (b.ts_entregado || b.dia || '').localeCompare(a.ts_entregado || a.dia || '')), [pedidos, repSel, soloGraves])

  const abrir = async (p) => {
    if (abierto === p.id) { setAbierto(null); return }
    setAbierto(p.id)
    const rutas = [...p.comprobantes.map((c) => c.foto), ...p.novedades.flatMap((n) => n.fotos || [])].filter((r) => r && !(r in urls))
    if (rutas.length) {
      try { const u = await firmarRutas(rutas); setUrls((prev) => ({ ...prev, ...u })) } catch (_) { /* se ven como pendientes */ }
    }
  }

  return (
    <div style={sx('display:grid;gap:12px')}>
      <div className="lu-no-print" style={sx('display:flex;flex-wrap:wrap;gap:6px;align-items:center')}>
        {PRESETS.map(([k, l]) => <button key={k} type="button" aria-pressed={preset === k} onClick={() => setPreset(k)} style={chip(preset === k)}>{l}</button>)}
        {preset === 'otro' && (
          <span style={sx('display:flex;gap:6px;align-items:center;flex-wrap:wrap')}>
            <input type="date" aria-label="Desde" value={manual[0]} max={manual[1]} onChange={(e) => e.target.value && setManual([e.target.value, manual[1]])} style={inputFecha} />
            <span style={sx('color:var(--muted)')}>a</span>
            <input type="date" aria-label="Hasta" value={manual[1]} min={manual[0]} onChange={(e) => e.target.value && setManual([manual[0], e.target.value])} style={inputFecha} />
          </span>
        )}
      </div>

      <div style={sx('font-size:var(--fs-xs);color:var(--muted)')}>
        {desde === hasta ? `Día ${fechaCorta(desde)}` : `Del ${fechaCorta(desde)} al ${fechaCorta(hasta)}`} · el día de cada pedido es el de la entrega (o la fecha de entrega pedida, si todavía no se entregó).
      </div>

      {error && (
        <div style={sx('background:var(--danger-tint);border:1px solid var(--danger);color:var(--danger);border-radius:var(--r-md);padding:10px 13px;font-size:var(--fs-xs)')}>
          No se pudo cargar el reparto: {error} <button type="button" onClick={recargar} style={sx('margin-left:8px;border:none;background:transparent;color:inherit;text-decoration:underline;cursor:pointer')}>Reintentar</button>
        </div>
      )}
      {sinTablas && (
        <div style={sx('background:var(--warning-tint);border:1px solid var(--warning);border-radius:var(--r-md);padding:10px 13px;font-size:var(--fs-xs)')}>
          Los comprobantes y novedades todavía no están disponibles en el servidor.
        </div>
      )}

      {cargando
        ? <div style={sx('padding:20px;text-align:center;color:var(--muted);font-size:var(--fs-sm)')}>Cargando el reparto…</div>
        : !resumen.length
          ? <div style={sx('padding:20px;text-align:center;color:var(--muted);font-size:var(--fs-sm);border:1px dashed var(--line2);border-radius:var(--r-md)')}>No hay pedidos asignados a repartidores en este período.</div>
          : (
            <>
              <div style={sx('border:1px solid var(--line);border-radius:var(--r-lg);background:var(--surface);overflow:hidden')}>
                <div style={sx('overflow-x:auto')}>
                  <table style={sx('width:100%;border-collapse:collapse;font-size:12.5px;font-variant-numeric:tabular-nums')}>
                    <thead>
                      <tr style={sx('text-align:right;color:var(--muted);font-size:11px')}>
                        {['Repartidor', 'Asignados', 'Entregados', 'No entreg.', 'Pendientes', 'Faltante', 'Con comprob.', 'Novedades', 'Graves'].map((h, i) => (
                          <th key={h} style={{ ...sx('padding:8px 10px;font-weight:600;border-bottom:1px solid var(--line);white-space:nowrap'), textAlign: i === 0 ? 'left' : 'right' }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {resumen.map((r) => {
                        const on = repSel === r.id
                        return (
                          <tr key={r.id} onClick={() => setRepSel(on ? null : r.id)} style={{ ...sx('cursor:pointer;text-align:right'), background: on ? 'var(--primary-tint)' : 'transparent' }}>
                            <td style={sx('text-align:left;padding:8px 10px;font-weight:600;white-space:nowrap')}>{r.nombre}</td>
                            <td style={sx('padding:8px 10px')}>{r.asignados}</td>
                            <td style={sx('padding:8px 10px;font-weight:700')}>{r.entregados}</td>
                            <td style={sx('padding:8px 10px')}>{r.noEntregados}</td>
                            <td style={sx('padding:8px 10px')}>{r.pendientes}</td>
                            <td style={sx('padding:8px 10px')}>{r.conFaltante}</td>
                            <td style={sx('padding:8px 10px')}>{r.conComprobante}{r.entregados ? <span style={sx('color:var(--faint)')}> / {r.entregados}</span> : null}</td>
                            <td style={sx('padding:8px 10px')}>{r.novedades}</td>
                            <td style={{ ...sx('padding:8px 10px;font-weight:700'), color: r.graves ? 'var(--danger)' : 'var(--faint)' }}>{r.graves}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="lu-no-print" style={sx('display:flex;gap:6px;flex-wrap:wrap;align-items:center')}>
                <button type="button" aria-pressed={soloGraves} onClick={() => setSoloGraves((v) => !v)}
                  style={{ ...chip(soloGraves), ...(soloGraves ? { borderColor: 'var(--danger)', background: 'var(--danger-tint)', color: 'var(--danger)' } : {}) }}>
                  Solo graves · {totalGraves}
                </button>
                {repSel && <button type="button" onClick={() => setRepSel(null)} style={chip(true)}>{resumen.find((r) => r.id === repSel)?.nombre} ×</button>}
                <span style={sx('font-size:11.5px;color:var(--faint)')}>{lista.length} pedido{lista.length === 1 ? '' : 's'}</span>
              </div>

              <div style={sx('display:grid;gap:6px')}>
                {lista.map((p) => {
                  const graves = p.novedades.filter((n) => n.grave).length
                  const conFoto = p.comprobantes.some((c) => c.foto)
                  const abiertoEste = abierto === p.id
                  return (
                    <div key={p.id} style={{ ...sx('border-radius:12px;background:var(--surface)'), border: `1px solid ${graves ? 'var(--danger)' : 'var(--line)'}` }}>
                      <button type="button" onClick={() => abrir(p)} aria-expanded={abiertoEste}
                        style={sx('width:100%;display:flex;align-items:center;gap:10px;min-height:52px;padding:8px 12px;border:none;background:transparent;color:var(--text);text-align:left;cursor:pointer')}>
                        <span style={sx('flex:1;min-width:0')}>
                          <span style={sx('display:block;font-size:13.5px;font-weight:600;word-break:break-word')}>{p.cliente?.nombre_comercio || 'Cliente'}</span>
                          <span style={sx('display:flex;flex-wrap:wrap;gap:4px 10px;font-size:11.5px;color:var(--muted);margin-top:2px')}>
                            <span>#{p.numero}</span>
                            <span>{p.repartidor?.nombre}</span>
                            <span style={{ color: ESTADO_COLOR[p.estado] || 'var(--muted)', fontWeight: 600 }}>{p.estado}{p.ts_entregado ? ` ${fechaCorta(p.dia)} ${hora(p.ts_entregado)}` : ` · ${fechaCorta(p.dia)}`}</span>
                            <span>{fmtPesos(p.erp_total ?? p.monto_total ?? 0)}</span>
                          </span>
                        </span>
                        <span style={sx('flex:none;display:flex;gap:4px;align-items:center;font-size:11px;font-weight:700')}>
                          {graves > 0 && <span style={sx('color:var(--on-danger);background:var(--danger);border-radius:99px;padding:2px 8px')}>GRAVE</span>}
                          {p.novedades.length > graves && <span style={sx('color:var(--warning)')}>● {p.novedades.length - graves}</span>}
                          {p.faltantes.length > 0 && <span style={sx('color:var(--warning)')}>Faltante</span>}
                          {p.estado === 'Entregado' && <span style={{ color: conFoto ? 'var(--success)' : 'var(--faint)' }}>{conFoto ? '📷' : 'sin foto'}</span>}
                        </span>
                      </button>
                      {abiertoEste && (
                        <div style={sx('padding:0 12px 12px')}>
                          {p.faltantes.length > 0 && (
                            <div style={sx('font-size:12px;margin-bottom:8px;padding:8px 10px;border-radius:10px;background:var(--warning-tint)')}>
                              {p.faltantes.map((f, i) => (
                                <div key={i}>{f.descripcion}: entregó {Number(f.cantidad_entregada)} de {Number(f.cantidad)}{f.motivo_faltante ? ` (${f.motivo_faltante})` : ''}</div>
                              ))}
                            </div>
                          )}
                          {!p.comprobantes.length && !p.novedades.length && !p.faltantes.length && (
                            <div style={sx('font-size:12px;color:var(--faint)')}>Sin comprobante ni novedades cargadas.</div>
                          )}
                          <RegistroEntrega
                            comprobantes={p.comprobantes.map((c) => ({ ...c, url: c.foto ? urls[c.foto] || null : null }))}
                            novedades={p.novedades.map((n) => ({ ...n, urls: (n.fotos || []).map((r) => urls[r] || null) }))}
                            puedeAjustar={puedeAjustarGrave(perfil?.rol)}
                            onAjustar={async (n, g) => { await ajustarGrave(n.id, g); recargar() }}
                          />
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </>
          )}
      <div style={sx('font-size:10.5px;color:var(--faint)')}>
        Graves automáticas: {[...TIPOS_GRAVES].map((t) => ETIQUETA_NOVEDAD[t]).join(' · ')}. El repartidor puede marcar otras; la oficina puede corregirlas.
      </div>
    </div>
  )
}
