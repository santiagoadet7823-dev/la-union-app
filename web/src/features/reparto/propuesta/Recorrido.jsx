import { useId, useState } from 'react'
import { sx } from '../../../lib/sx'
import { botonBorde, tenue } from './estilos'
import { colorRecorrido, cuantos, datosDeRecorrido, lugaresDe, pedidosDeParadas, sinCorte, textoTiempos } from './propuesta'

/**
 * UN RECORRIDO: por dónde pasa, sus números, quién lo lleva y sus paradas en orden.
 *
 * props: recorrido (del detalle), estado (de `estadoDeRecorridos`), porId (filas de hoy), conSalida,
 * repartidores, nombreDe(id), elegido, onElegir(id), trabado
 */
export default function Recorrido({ recorrido: r, estado, porId, conSalida, repartidores, nombreDe, elegido, onElegir, trabado }) {
  const [abierto, setAbierto] = useState(false)
  const idParadas = useId()
  const libres = estado.libres.length

  return (
    <li style={sx('min-width:0;display:flex;flex-direction:column;gap:var(--sp-2);padding:var(--sp-3);border:1px solid var(--line);border-radius:var(--r-md)')}>
      {/* Las paradas se abren desde el renglón del título; si con letra grande no entra, el botón baja. */}
      <div style={sx('display:flex;flex-wrap:wrap;gap:var(--sp-2);align-items:center')}>
        <span aria-hidden="true" style={{ ...sx('flex:none;display:grid;place-items:center;min-width:2rem;min-height:2rem;border-width:3px;border-style:solid;border-radius:var(--r-pill);font-family:var(--font-mono);font-size:var(--fs-md);font-weight:700'), borderColor: colorRecorrido(r.numero) }}>
          {r.numero}
        </span>
        <h4 style={sx('margin:0;flex:1 1 auto;min-width:0;font-size:var(--fs-md);font-weight:600')}>Recorrido {r.numero}</h4>
        <button
          type="button"
          className="lu-press"
          aria-expanded={abierto}
          aria-controls={abierto ? idParadas : undefined}
          onClick={() => setAbierto((v) => !v)}
          style={{ ...botonBorde, padding: 'var(--sp-1) var(--sp-2)' }}
        >
          {abierto ? 'Ocultar paradas' : `Ver ${r.cantidadParadas === 1 ? 'la parada' : `las ${sinCorte(`${r.cantidadParadas} paradas`)}`}`}
          <span className="lu-sr"> del recorrido {r.numero}</span>
        </button>
      </div>
      {abierto && <Paradas id={idParadas} paradas={r.paradas} porId={porId} nombreDe={nombreDe} />}
      <div style={sx('font-size:var(--fs-md);line-height:1.4;overflow-wrap:anywhere')}>{lugaresDe(r)}</div>
      <div style={tenue}>{datosDeRecorrido(r)}</div>
      <div style={tenue}>{textoTiempos(r, conSalida)}</div>

      {estado.conRepartidor > 0 && (
        <div style={tenue}>
          {cuantos(estado.conRepartidor, 'ya tiene repartidor', 'ya tienen repartidor')}: {estado.lleva.map(nombreDe).join(', ')}.
        </div>
      )}
      {estado.noEstan > 0 && <div style={tenue}>{cuantos(estado.noEstan, 'pedido ya no está', 'pedidos ya no están')} para asignar.</div>}

      {libres > 0 && (
        <label style={sx('display:flex;flex-direction:column;gap:var(--sp-1);font-size:var(--fs-sm);color:var(--muted)')}>
          <span>Repartidor del recorrido {r.numero}{libres < r.cantidadPedidos ? ` (${cuantos(libres, 'pedido libre', 'pedidos libres')})` : ''}</span>
          <select
            value={elegido}
            onChange={(e) => onElegir(e.target.value)}
            disabled={trabado}
            className="lu-input"
            style={sx('width:100%;min-width:0;min-height:2.75rem;padding:0 var(--sp-2);border:1px solid var(--line2);border-radius:var(--r-md);background:var(--surface);color:var(--text);font-size:max(var(--fs-md), var(--piso-entrada))')}
          >
            <option value="">Sin asignar</option>
            {repartidores.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
          </select>
        </label>
      )}
    </li>
  )
}

export function Paradas({ id, paradas, porId, nombreDe }) {
  return (
    <ol id={id} style={sx('margin:0;padding-left:2.25rem;list-style:decimal outside;display:flex;flex-direction:column;gap:var(--sp-2)')}>
      {paradas.map((p) => (
        <li key={p.clave} style={sx('font-size:var(--fs-sm);line-height:1.45;overflow-wrap:anywhere')}>
          <span style={sx('font-weight:600')}>{p.comercio}</span>
          <span style={{ ...tenue, display: 'block' }}>
            {[
              p.localidad,
              pedidosDeParadas([p]).map((x) => `#${x.numero}`).join(', '),
              situacion(p, porId, nombreDe),
            ].filter(Boolean).join(' · ')}
          </span>
        </li>
      ))}
    </ol>
  )
}

/** Qué pasó con los pedidos de la parada desde que se armó; vacío si siguen todos libres. */
function situacion(parada, porId, nombreDe) {
  const filas = parada.pedidos.map((x) => porId.get(x.id)).filter(Boolean)
  const faltan = parada.pedidos.length - filas.length
  const quienes = [...new Set(filas.filter((f) => f.id_repartidor).map((f) => nombreDe(f.id_repartidor)))]
  return [
    quienes.length ? `lo lleva ${quienes.join(', ')}` : '',
    faltan ? cuantos(faltan, 'pedido ya no está', 'pedidos ya no están') : '',
  ].filter(Boolean).join(' · ')
}
