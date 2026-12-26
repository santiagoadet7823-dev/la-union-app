import { useState } from 'react'
import { sx } from '../../lib/sx'

/**
 * Los 10 códigos de recuperación, que se muestran una sola vez. Los usan la activación del segundo
 * factor (`MfaActivar`) y "Generar nuevos" de Mi cuenta. No se puede seguir sin marcar que se anotaron.
 */
export default function CodigosRecuperacion({ codigos, onContinuar }) {
  const [anotado, setAnotado] = useState(false)
  return (
    <div className="lu-rise" style={sx('display:flex;flex-direction:column')}>
      <div style={sx('font-size:var(--fs-md);font-weight:600')}>Guardá tus códigos de recuperación</div>
      <div style={sx('font-size:var(--fs-sm);color:var(--muted);line-height:1.5;margin-top:4px')}>
        Sirven para entrar si perdés el teléfono con la app autenticadora. Cada uno se usa una sola vez y se
        muestran solo ahora: anotalos en un lugar seguro.
      </div>
      {/* Una columna si no entran dos: el código tiene 23 caracteres y no se parte al medio. */}
      <div style={sx('margin-top:14px;padding:14px;border-radius:var(--r-lg);background:var(--surface2);border:1px solid var(--line);display:grid;grid-template-columns:repeat(auto-fit, minmax(min(100%, 24ch), 1fr));gap:8px;font-family:var(--font-mono);font-size:var(--fs-sm)')}>
        {codigos.map((c) => <div key={c} style={sx('overflow-wrap:anywhere;user-select:all')}>{c}</div>)}
      </div>
      <label style={{ ...sx('display:flex;align-items:center;cursor:pointer;margin-top:16px;min-height:44px'), '--gx': '10px' }}>
        <input type="checkbox" checked={anotado} onChange={(e) => setAnotado(e.target.checked)}
          style={{ width: 22, height: 22, accentColor: 'var(--primary)', cursor: 'pointer' }} />
        <span style={sx('font-size:var(--fs-sm);color:var(--muted)')}>Ya los anoté o los guardé</span>
      </label>
      <button type="button" onClick={onContinuar} disabled={!anotado} className="lu-press"
        style={{ ...sx('display:flex;align-items:center;justify-content:center;width:100%;min-height:56px;margin-top:16px;border-radius:var(--r-md);background:var(--primary);color:var(--on-primary);border:none;font-size:var(--fs-lg);font-weight:700'), cursor: anotado ? 'pointer' : 'not-allowed', opacity: anotado ? 1 : 0.6 }}>
        Continuar
      </button>
    </div>
  )
}
