import { useRef, useState } from 'react'
import { sx } from '../../lib/sx'
import { supabase } from '../../services/supabase'
import { textoErrorContrasena } from '../../lib/erroresAuth'
import Isotipo from '../../components/Isotipo'

/**
 * Pantalla completa para poner una contraseña nueva. La usan el cambio obligatorio después de un
 * reseteo (`CambioContrasenaObligatorio`) y la recuperación por correo (`ContrasenaNueva`).
 *
 * `onGuardada` corre después del cambio y devuelve un texto si algo quedó sin terminar: la contraseña
 * ya está cambiada, y volver a tocar el botón reintenta solo ese paso.
 */
export default function PantallaContrasenaNueva({ titulo, detalle, textoBoton, onGuardada, pie = null }) {
  const [nueva, setNueva] = useState('')
  const [repetir, setRepetir] = useState('')
  const [verPass, setVerPass] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  // La que ya quedó puesta en el servidor: pedirla de nuevo daría "tiene que ser distinta".
  const aplicada = useRef(null)

  const listo = nueva.length >= 8 && nueva === repetir && !saving

  async function guardar(e) {
    e.preventDefault()
    if (!listo) return
    setSaving(true)
    setError(null)
    if (aplicada.current !== nueva) {
      const { error: errAuth } = await supabase.auth.updateUser({ password: nueva })
      if (errAuth) {
        setSaving(false)
        setError(textoErrorContrasena(errAuth))
        return
      }
      aplicada.current = nueva
    }
    const pendiente = await onGuardada()
    setSaving(false)
    if (pendiente) setError(pendiente)
  }

  return (
    <div style={sx('min-height:100vh;display:flex;flex-direction:column;background:var(--bg-app);color:var(--text);padding:24px 20px;box-sizing:border-box')}>
      <div style={sx('width:100%;max-width:400px;margin:0 auto;display:flex;flex-direction:column;flex:1')}>
        <div style={{ ...sx('display:flex;flex-direction:column;align-items:center;margin-top:24px'), '--gy': '10px' }}>
          <div style={sx('width:64px;height:64px;border-radius:18px;background:#0C0C0C;display:grid;place-items:center;border:1px solid var(--line)')}>
            <Isotipo size={44} />
          </div>
          <div style={sx('font-family:var(--font-display);font-weight:600;font-size:var(--fs-xl);letter-spacing:.03em;text-align:center')}>
            {titulo}
          </div>
          <div style={sx('font-size:var(--fs-md);color:var(--muted);text-align:center;line-height:1.5;overflow-wrap:anywhere')}>
            {detalle}
          </div>
        </div>

        <form onSubmit={guardar} className="lu-rise" style={{ ...sx('display:flex;flex-direction:column;margin-top:28px'), '--gy': '10px' }}>
          <input
            type={verPass ? 'text' : 'password'} autoComplete="new-password" placeholder="Contraseña nueva" aria-label="Contraseña nueva"
            value={nueva} onChange={(e) => setNueva(e.target.value)} disabled={saving}
            className="lu-input" style={campo}
          />
          <input
            type={verPass ? 'text' : 'password'} autoComplete="new-password" placeholder="Repetir contraseña nueva" aria-label="Repetir contraseña nueva"
            value={repetir} onChange={(e) => setRepetir(e.target.value)} disabled={saving}
            className="lu-input" style={campo}
          />
          <div style={sx('font-size:var(--fs-sm);color:var(--muted)')}>Mínimo 8 caracteres.</div>
          {repetir && nueva !== repetir && <div style={sx('font-size:var(--fs-sm);color:var(--danger)')}>No coinciden.</div>}

          <label style={{ ...sx('display:flex;align-items:center;cursor:pointer;min-height:44px'), '--gx': '10px' }}>
            <input type="checkbox" checked={verPass} onChange={(e) => setVerPass(e.target.checked)}
              style={{ width: 22, height: 22, accentColor: 'var(--primary)', cursor: 'pointer' }} />
            <span style={sx('font-size:var(--fs-sm);color:var(--muted)')}>Mostrar contraseñas</span>
          </label>

          {error && <div role="alert" style={sx('font-size:var(--fs-sm);color:var(--danger);line-height:1.5')}>{error}</div>}

          <button type="submit" disabled={!listo} className="lu-press"
            style={{ ...sx('display:flex;align-items:center;justify-content:center;width:100%;min-height:56px;border-radius:var(--r-md);background:var(--primary);color:var(--on-primary);border:none;font-size:var(--fs-lg);font-weight:700'), '--gx': '10px', cursor: listo ? 'pointer' : 'not-allowed', opacity: listo ? 1 : 0.6 }}>
            {saving && <span className="lu-spin" style={{ width: 20, height: 20, borderRadius: 999, border: '2.5px solid rgba(0,0,0,.18)', borderTopColor: 'var(--on-primary)' }} />}
            <span>{saving ? 'Guardando…' : textoBoton}</span>
          </button>
          {pie}
        </form>

        <div style={sx('flex:1;min-height:20px')} />
      </div>
    </div>
  )
}

const campo = {
  width: '100%', minHeight: 52, padding: '0 14px', boxSizing: 'border-box',
  background: 'var(--surface2)', color: 'var(--text)',
  border: '1px solid var(--line2)', borderRadius: 'var(--r-md)',
  fontFamily: 'var(--font-body)', fontSize: 'var(--fs-lg)', outline: 'none',
}
