import { useEffect, useState } from 'react'
import { sx } from '../../lib/sx'
import { supabase } from '../../services/supabase'
import { useAuth, identidadVisible } from '../../context/AuthContext'
import Isotipo from '../../components/Isotipo'

/**
 * La empresa está desactivada (db/125, G-11): las cuentas dejan de ver todo y, sin esta pantalla, la
 * app quedaba vacía sin decir por qué. Cuándo aparece: `lib/empresaApagada.js`.
 *
 * No toca las colas: lo que no se subió queda en el equipo. El teléfono de ayuda es el global de
 * `app_config`; el de la empresa no se puede leer con la empresa apagada.
 */
export default function EmpresaApagadaView() {
  const { user, revisarEmpresa, signOut } = useAuth()
  const [telefono, setTelefono] = useState(null)
  const [consultando, setConsultando] = useState(false)
  const [nota, setNota] = useState('')

  useEffect(() => {
    let vivo = true
    supabase.from('app_config').select('telefono_soporte').maybeSingle()
      .then(({ data }) => { if (vivo && data?.telefono_soporte) setTelefono(data.telefono_soporte) })
    return () => { vivo = false }
  }, [])

  async function reintentar() {
    if (consultando) return
    setConsultando(true); setNota('')
    const apagada = await revisarEmpresa()
    setConsultando(false)
    // Si volvió a estar activa, el Gate ya cambió de pantalla.
    if (apagada === true) setNota('Sigue desactivada.')
    else if (apagada === null) setNota('No se pudo comprobar. Revisá la conexión y probá de nuevo.')
  }

  return (
    <div style={sx('min-height:100vh;display:flex;flex-direction:column;background:var(--bg-app);color:var(--text);padding:24px 20px;box-sizing:border-box')}>
      <div style={sx('width:100%;max-width:400px;margin:0 auto;display:flex;flex-direction:column;flex:1')}>
        <div style={{ ...sx('display:flex;flex-direction:column;align-items:center;margin-top:24px'), '--gy': '12px' }}>
          <div style={sx('width:64px;height:64px;border-radius:18px;background:#0C0C0C;display:grid;place-items:center;border:1px solid var(--line)')}>
            <Isotipo size={44} />
          </div>
          <div style={sx('font-family:var(--font-display);font-weight:600;font-size:var(--fs-xl);text-align:center;line-height:1.3')}>
            Tu empresa está desactivada
          </div>
          <div style={sx('font-size:var(--fs-md);color:var(--muted);text-align:center;line-height:1.55')}>
            Por ahora no se puede ver ni cargar datos. Hablá con el responsable de tu empresa o con el
            administrador de DisT-At.
          </div>
          <div style={sx('font-size:var(--fs-sm);color:var(--muted);text-align:center;line-height:1.5')}>
            Lo que haya quedado sin subir no se borra de este equipo.
          </div>
          <div title={identidadVisible(user?.email)} style={sx('padding:9px 14px;border:1px solid var(--line);border-radius:var(--r-md);background:var(--surface2);font-family:var(--font-mono);font-size:var(--fs-sm);color:var(--muted);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;box-sizing:border-box')}>
            {identidadVisible(user?.email)}
          </div>
          {telefono && (
            <a href={`tel:${telefono.replace(/[^+\d]/g, '')}`}
              style={sx('display:flex;align-items:center;min-height:44px;font-size:var(--fs-md);font-weight:600;color:var(--deep);text-decoration:none')}>
              Llamar al {telefono}
            </a>
          )}
        </div>

        <div style={sx('flex:1;min-height:20px')} />

        <div style={{ ...sx('display:flex;flex-direction:column'), '--gy': '10px' }}>
          {nota && <div role="status" style={sx('font-size:var(--fs-sm);color:var(--text);text-align:center')}>{nota}</div>}
          <button type="button" onClick={reintentar} className="lu-press"
            style={{ ...sx('display:flex;align-items:center;justify-content:center;width:100%;min-height:56px;border-radius:var(--r-md);background:var(--primary);color:var(--on-primary);border:none;font-size:var(--fs-lg);font-weight:700;cursor:pointer;font-family:inherit'), '--gx': '10px' }}>
            {consultando && <span className="lu-spin" style={{ width: 20, height: 20, borderRadius: 999, border: '2.5px solid rgba(0,0,0,.18)', borderTopColor: 'var(--on-primary)' }} />}
            <span>{consultando ? 'Comprobando…' : 'Reintentar'}</span>
          </button>
          <button type="button" onClick={() => signOut({ motivo: 'empresa-apagada' })} className="lu-press"
            style={sx('width:100%;min-height:48px;border-radius:var(--r-md);border:1px solid var(--line);background:transparent;font-size:var(--fs-md);font-weight:600;color:var(--muted);cursor:pointer;font-family:inherit')}>
            Cerrar sesión
          </button>
        </div>
      </div>
    </div>
  )
}
