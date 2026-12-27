import { useRef, useState } from 'react'
import { sx } from '../../lib/sx'
import { btnPrimario } from '../../lib/botones'
import { useAuth, identidadVisible } from '../../context/AuthContext'
import { useDevice } from '../../context/DeviceContext'
import { abrirExterno } from '../../services/abrirExterno'
import MenuCuenta from '../perfil/MenuCuenta'

const URL_WMS = 'https://wms.dist-at.com'

/**
 * Pantalla del rol `deposito` (db/128), la misma en la APK, en el celular y en la PC. Su trabajo está en el WMS: acá
 * solo tiene la cuenta. Sin catálogo, mapa, jornada ni GPS. El marco es el de `MarketingView`: sin el botón de cuenta
 * no habría dónde cambiar la contraseña ni salir.
 */
export default function DepositoView() {
  const { perfil, user } = useAuth()
  const { isMobile } = useDevice()
  const [cuentaOpen, setCuentaOpen] = useState(false)
  const [toast, setToast] = useState('')
  const toastRef = useRef(null)

  function showToast(msg) {
    setToast(msg)
    clearTimeout(toastRef.current)
    toastRef.current = setTimeout(() => setToast(''), 3200)
  }

  const nombre = perfil?.nombre || identidadVisible(user?.email) || 'Usuario'

  return (
    <div style={sx('position:fixed;top:0;right:0;bottom:0;left:0;display:flex;flex-direction:column;background:var(--bg-app);color:var(--text);font-family:var(--font-body)')}>
      <header style={{ flex: 'none', background: 'var(--surface)', borderBottom: '1px solid var(--line)', paddingTop: 'env(safe-area-inset-top)' }}>
        <div style={sx('display:flex;align-items:center;gap:10px;padding:11px 14px')}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={sx('font-family:var(--font-display);font-weight:600;font-size:var(--fs-lg);line-height:1.2')}>Depósito</div>
            <div style={sx('font-size:var(--fs-sm);color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis')}>{nombre}</div>
          </div>
          <button
            type="button"
            onClick={() => setCuentaOpen((v) => !v)}
            aria-label="Mi cuenta"
            aria-haspopup="dialog"
            className="lu-press"
            style={sx('width:44px;height:44px;flex:none;border-radius:99px;display:grid;place-items:center;cursor:pointer;border:1px solid var(--line2);background:var(--surface);color:var(--text);font-family:var(--font-display);font-weight:700;font-size:var(--fs-sm)')}
          >{nombre.slice(0, 2).toUpperCase()}</button>
        </div>
      </header>

      {/* `margin:auto` centra sin cortar el título cuando la letra del sistema es grande y hay que desplazarse. */}
      <main style={sx('flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;padding:var(--sp-6) var(--sp-4) calc(var(--sp-6) + env(safe-area-inset-bottom))')}>
        <div style={sx('width:100%;max-width:360px;margin:auto;display:flex;flex-direction:column;gap:var(--sp-3);text-align:center')}>
          <h1 style={sx('margin:0;font-family:var(--font-display);font-weight:600;font-size:var(--fs-xl);line-height:1.3')}>Tu trabajo está en el WMS</h1>
          <p style={sx('margin:0;font-size:var(--fs-md);line-height:1.55;color:var(--muted)')}>Es el sistema del depósito. Entrás con el mismo usuario y la misma contraseña.</p>
          <button
            type="button"
            className="lu-press"
            onClick={() => abrirExterno(URL_WMS).catch(() => showToast('No se pudo abrir. Entrá a wms.dist-at.com desde el navegador.'))}
            style={{ ...btnPrimario, marginTop: 'var(--sp-2)' }}
          >Abrir el WMS</button>
          <p style={sx('margin:var(--sp-3) 0 0;font-size:var(--fs-sm);line-height:1.55;color:var(--muted)')}>Si el WMS te dice que no tenés acceso, pedile a tu jefe de depósito que te asigne un puesto.</p>
        </div>
      </main>

      <MenuCuenta open={cuentaOpen} onClose={() => setCuentaOpen(false)} onToast={showToast} presentacion={isMobile ? 'hoja' : 'popover'} />

      {toast && (
        <div role="status" style={sx('position:fixed;left:50%;bottom:calc(20px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:var(--z-toast);background:var(--deep);color:var(--on-primary);padding:10px 16px;border-radius:99px;font-size:var(--fs-sm);font-weight:600;box-shadow:var(--shadow);width:max-content;max-width:90vw;box-sizing:border-box;text-align:center')}>
          {toast}
        </div>
      )}
    </div>
  )
}
