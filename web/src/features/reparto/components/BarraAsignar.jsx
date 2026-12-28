import { sx } from '../../../lib/sx'
import { apagado, btnPrimario } from '../../../lib/botones'
import { useBarraAbajo } from '../../asistente/barras'

/**
 * La barra pegada abajo mientras hay pedidos elegidos.
 * props: n, repartidores, valor ('' | id | 'sin'), onValor(v), onAsignar(), asignando,
 * cambian (cuántos ya tienen otro repartidor)
 */
export default function BarraAsignar({ n, repartidores, valor, onValor, onAsignar, asignando, cambian }) {
  const trabado = !valor || asignando
  const anotarAlto = useBarraAbajo()
  return (
    <div
      ref={anotarAlto}
      role="group"
      aria-label="Asignar repartidor"
      style={{
        ...sx('position:sticky;bottom:0;z-index:var(--z-chrome);display:flex;flex-wrap:wrap;gap:var(--sp-2);align-items:center;padding:var(--sp-3);background:var(--surface);border:1px solid var(--primary);border-radius:var(--r-lg);box-shadow:var(--shadow-lg)'),
        paddingBottom: 'calc(var(--sp-3) + env(safe-area-inset-bottom, 0px))',
      }}
    >
      <b aria-live="polite" style={sx('font-family:var(--font-mono);font-size:var(--fs-md)')}>{n} {n === 1 ? 'elegido' : 'elegidos'}</b>
      <label style={sx('flex:1 1 16rem;min-width:0;display:flex;flex-wrap:wrap;gap:var(--sp-2);align-items:center;font-size:var(--fs-sm);color:var(--muted)')}>
        Repartidor
        <select
          value={valor}
          onChange={(e) => onValor(e.target.value)}
          className="lu-input"
          style={sx('flex:1 1 10rem;min-width:0;min-height:2.75rem;padding:0 var(--sp-2);border:1px solid var(--line2);border-radius:var(--r-md);background:var(--surface);color:var(--text);font-size:max(var(--fs-md), var(--piso-entrada))')}
        >
          <option value="" disabled>Elegí repartidor</option>
          {repartidores.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
          <option value="sin">Sin repartidor</option>
        </select>
      </label>
      <button
        type="button"
        className="lu-press"
        onClick={onAsignar}
        disabled={trabado}
        style={{ ...btnPrimario, ...sx('flex:1 1 auto;padding:var(--sp-2) var(--sp-4);font-family:inherit'), ...(trabado ? apagado : null) }}
      >
        {asignando ? 'Asignando…'
          : valor === 'sin' ? `Dejar ${n} sin repartidor`
            : `Asignar ${n} ${n === 1 ? 'pedido' : 'pedidos'}`}
      </button>
      {cambian > 0 && (
        <span style={sx('flex-basis:100%;font-size:var(--fs-sm);color:var(--warning);font-weight:600')}>
          {cambian === 1 ? '1 ya tiene repartidor y va a cambiar' : `${cambian} ya tienen repartidor y van a cambiar`}
        </span>
      )}
    </div>
  )
}
