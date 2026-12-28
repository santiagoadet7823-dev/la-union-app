import { useState } from 'react'
import { sx } from '../../../lib/sx'
import { Route, Mapa } from '../../../components/icons'
import { useGps } from '../../../context/GpsContext'
import MapaCartera from '../MapaCartera'
import CubrirZonaSheet from '../CubrirZonaSheet'

/**
 * Pestaña "Ruta": mapa GRANDE (ocupa casi toda la pantalla) con el botón de ruta óptima y las
 * paradas DEBAJO, en un contenedor scrolleable. Se hizo scrolleable a propósito: la vista del
 * vendedor vive dentro del AppShell + PhoneFrame, así que un mapa "pantalla completa" flotante
 * dejaba el botón de ruta fuera de cuadro; con scroll + reserva para la bottom-nav, todo queda
 * siempre alcanzable y el mapa igual es grande (70vh).
 *
 * Desde el 16/09/2026 el mapa es `MapaCartera`: los comercios ubicados se tocan, se hace check-in
 * desde el pin y hay botón de pantalla completa. `onCheckIn` es la misma función que usa la
 * tarjeta de la lista de "Inicio" (`alTocarCliente` en `VendedorView`).
 */
export default function RutaTab({ j, onCheckIn }) {
  const { pos: livePos, error: gpsError } = useGps()
  const { nextId, pend, pendingCoords, routeCalc, setRouteCalc, rutaInfo, misCoberturas, zonaPorId } = j
  const [cubriendo, setCubriendo] = useState(false)
  // Las zonas que hoy cubro, por abreviatura, para que el botón lo diga sin abrir nada.
  const abrevs = misCoberturas.map((k) => zonaPorId.get(k.id_zona)?.abrev).filter(Boolean)

  return (
    <div className="lu-despeje" style={sx('flex:1;overflow-y:auto;padding:10px 10px calc(96px + env(safe-area-inset-bottom))')}>
      <MapaCartera j={j} onCheckIn={onCheckIn} />

      {/* El mapa y la lista traen SÓLO lo del vendedor (`lib/carteraDe.js`). Para hacer la zona de
          otro por una jornada se elige de una lista, no tocando pines ajenos: ver `CubrirZonaSheet`. */}
      <button onClick={() => setCubriendo(true)} className="lu-press"
        style={sx('width:100%;margin-top:10px;min-height:44px;display:flex;align-items:center;justify-content:center;gap:8px;border:1px solid var(--line2);border-radius:12px;font-weight:600;font-size:13px;cursor:pointer;background:var(--surface);color:var(--deep)')}>
        <Mapa size={16} />{abrevs.length ? `Hoy cubrís: ${abrevs.join(', ')} · cambiar` : 'Cubrir otra zona'}
      </button>
      {cubriendo && <CubrirZonaSheet j={j} onClose={() => setCubriendo(false)} />}

      {/* Estado real del GPS del dispositivo */}
      <div style={sx('display:flex;align-items:center;gap:8px;margin-top:8px;font-size:11px;color:var(--faint);font-family:var(--font-mono)')}>
        <span style={{ width: 7, height: 7, borderRadius: 99, display: 'inline-block', background: livePos ? 'var(--success)' : gpsError ? 'var(--danger)' : 'var(--faint)', animation: livePos ? 'lu-blink 1.6s infinite' : 'none' }} />
        {livePos
          ? `GPS en vivo · ${livePos.lat.toFixed(5)}, ${livePos.lng.toFixed(5)}`
          : gpsError
            ? 'GPS sin permiso — activá la ubicación del navegador'
            : 'Buscando señal GPS…'}
      </div>

      {pendingCoords.length >= 1 && (
        <button onClick={() => setRouteCalc((v) => !v)} style={{ ...sx('width:100%;margin-top:12px;min-height:48px;display:flex;align-items:center;justify-content:center;gap:8px;border:1px solid var(--line2);border-radius:12px;font-weight:600;font-size:14px;cursor:pointer'), background: routeCalc ? 'var(--surface)' : 'var(--primary)', color: routeCalc ? 'var(--deep)' : 'var(--on-primary)' }}>
          <Route />{routeCalc ? 'Ruta calculada — recalcular' : 'Calcular ruta óptima'}
        </button>
      )}
      {routeCalc && !rutaInfo?.error && (
        <div style={sx('display:flex;gap:6px;margin-top:8px;flex-wrap:wrap')}>
          {[rutaInfo && rutaInfo.distancia != null ? `${(rutaInfo.distancia / 1000).toFixed(1).replace('.', ',')} km` : 'calculando…', rutaInfo && rutaInfo.duracion != null ? `~${Math.round(rutaInfo.duracion / 60)} min` : '—', `${pend.length} paradas · orden óptimo`].map((t) => (
            <div key={t} style={sx('background:var(--surface);border:1px solid var(--line2);border-radius:10px;padding:6px 10px;font-family:var(--font-mono);font-variant-numeric:tabular-nums;font-size:11px;color:var(--text)')}>{t}</div>
          ))}
        </div>
      )}
      {routeCalc && rutaInfo?.error && (
        <div style={sx('margin-top:8px;font-size:11.5px;color:var(--warning);background:var(--warning-tint);border:1px solid var(--warning);border-radius:10px;padding:8px 10px;line-height:1.4')}>
          Sin conexión para calcular la ruta por calles ahora. Se muestra la línea directa entre paradas. Reintentá cuando tengas señal.
        </div>
      )}
      {pendingCoords.length >= 1 && (
        <div style={sx('margin-top:6px;font-size:11px;color:var(--faint);line-height:1.5')}>
          Ordena tus <b>paradas pendientes</b> por el camino más corto siguiendo las calles (desde tu ubicación actual). No incluye las visitas ya hechas.
        </div>
      )}

      <div style={sx('margin-top:14px')}>
        <div style={sx('font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--faint);margin:0 2px 8px')}>Paradas pendientes · {pend.length}</div>
        {pend.length === 0 && <div style={sx('font-size:12px;color:var(--faint);padding:8px 2px')}>No hay paradas pendientes.</div>}
        {pend.map((x) => (
          <div key={x.c.id} style={sx('display:flex;align-items:center;gap:10px;padding:10px 12px;background:var(--surface);border:1px solid var(--line);border-radius:12px;margin-bottom:6px')}>
            <span style={{ ...sx('width:22px;height:22px;flex:none;border-radius:8px;display:grid;place-items:center;font-family:var(--font-mono);font-size:11px;font-weight:600'), background: x.c.id === nextId ? 'var(--primary)' : 'var(--surface2)', color: x.c.id === nextId ? 'var(--on-primary)' : 'var(--muted)' }}>{String(x.i + 1).padStart(2, '0')}</span>
            <span style={sx('flex:1;font-size:12.5px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis')}>{x.c.name}</span>
            <span style={sx('font-family:var(--font-mono);font-size:11px;color:var(--faint);flex:none')}>{x.c.loc || ''}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
