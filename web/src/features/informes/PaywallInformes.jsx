import { useEffect, useState } from 'react'
import { sx } from '../../lib/sx'
import { supabase } from '../../services/supabase'
import { isNative } from '../../services/platform'
import { useAuth } from '../../context/AuthContext'
import { useTenant } from '../../context/TenantContext'
import { etiquetaRol } from '../../lib/roles'
import { btnPrimario } from '../../lib/botones'
import { GestIcon, Whatsapp, Check } from '../../components/icons'

/**
 * CARTEL DE "NO HABILITADO" DEL MÓDULO INFORMES (plan 56).
 *
 * Lo ven admin y encargado de una empresa sin la suscripción vigente. No es un error: es una
 * oferta, así que no lleva rojo ni signo de alerta (criterio de `EstadoVacio`: el rojo es para lo
 * que falló). Dice qué incluye y deja UN botón: escribirle a ventas de DisT-At por WhatsApp con el
 * mensaje ya armado (quién es, qué rol, qué empresa) para que nadie tenga que explicar nada.
 *
 * El número es el de VENTAS de DisT-At (`app_config.whatsapp_ventas`), no el de la empresa cliente:
 * el servicio lo vende DisT-At. Si está vacío, el de soporte global; si tampoco hay, no se dibuja el
 * botón (nunca un número de relleno — misma regla que `PendienteView`).
 *
 * En la APK el link va por `@capacitor/browser`: un `window.open` dentro del WebView no sale de la
 * app de forma confiable, y la pestaña del sistema sí le pasa `wa.me` a WhatsApp.
 */
const INCLUYE = [
  'Informe de cada quincena, listo el día 16 y el día 1',
  'Cierre del mes con las dos quincenas comparadas',
  'Rangos a medida de hasta 92 días',
  'Descarga en PDF desde la app, en el teléfono o la PC',
]

const soloDigitos = (t) => String(t || '').replace(/\D/g, '')

export async function abrirExterno(url) {
  if (isNative()) {
    const { Browser } = await import('@capacitor/browser')
    await Browser.open({ url })
    return
  }
  window.open(url, '_blank', 'noopener')
}

export default function PaywallInformes({ style }) {
  const { perfil, rol } = useAuth()
  const { nombreActiva } = useTenant()
  const [numero, setNumero] = useState(null)

  useEffect(() => {
    let vivo = true
    ;(async () => {
      // `whatsapp_ventas` es de db/118; antes de aplicarla la columna no existe y el select falla:
      // por eso el segundo intento pide solo el de soporte.
      let { data, error } = await supabase.from('app_config').select('whatsapp_ventas, telefono_soporte').maybeSingle()
      if (error) ({ data } = await supabase.from('app_config').select('telefono_soporte').maybeSingle())
      const n = soloDigitos(data?.whatsapp_ventas) || soloDigitos(data?.telefono_soporte)
      if (vivo) setNumero(n.length >= 8 ? n : '')
    })()
    return () => { vivo = false }
  }, [])

  const empresa = nombreActiva || 'mi empresa'
  const texto = `Hola, soy ${perfil?.nombre || 'un usuario'} (${etiquetaRol(rol).toLowerCase()}) de ${empresa}. Quiero activar el servicio de Informes en DisT-At.`
  const url = numero ? `https://wa.me/${numero}?text=${encodeURIComponent(texto)}` : null

  return (
    <div style={{ ...sx('flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:var(--sp-3);padding:var(--sp-6) var(--sp-4);text-align:center'), ...style }}>
      <span aria-hidden="true" style={sx('width:3.5rem;height:3.5rem;border-radius:var(--r-pill);background:var(--surface2);color:var(--deep);display:grid;place-items:center')}>
        <GestIcon k="informes" size={28} />
      </span>
      <div style={sx('font-size:var(--fs-lg);font-weight:600;line-height:1.25;color:var(--text);max-width:320px')}>
        El servicio de informes no está habilitado para {empresa}
      </div>
      <div style={sx('font-size:var(--fs-md);line-height:1.45;color:var(--muted);max-width:340px')}>
        Con el servicio, el informe de ventas, visitas y reparto se arma solo y lo bajás desde acá.
      </div>
      <ul style={sx('list-style:none;margin:var(--sp-1) 0 0;padding:var(--sp-3) var(--sp-4);display:flex;flex-direction:column;gap:var(--sp-2);text-align:left;background:var(--surface);border:1px solid var(--line);border-radius:var(--r-lg);max-width:360px;width:100%;box-sizing:border-box')}>
        {INCLUYE.map((t) => (
          <li key={t} style={sx('display:flex;gap:var(--sp-2);align-items:flex-start;font-size:var(--fs-sm);line-height:1.4;color:var(--text)')}>
            <span aria-hidden="true" style={sx('flex:none;margin-top:2px;color:var(--success)')}><Check size={15} /></span>
            {t}
          </li>
        ))}
      </ul>
      {url && (
        <button type="button" className="lu-press" onClick={() => abrirExterno(url)}
          style={{ ...btnPrimario, ...sx('display:inline-flex;align-items:center;justify-content:center;gap:var(--sp-2);padding:0 var(--sp-5);margin-top:var(--sp-2);width:100%;max-width:360px') }}>
          <Whatsapp size={18} />
          Pedir el servicio por WhatsApp
        </button>
      )}
      {numero === '' && (
        <div style={sx('font-size:var(--fs-sm);color:var(--muted);max-width:320px')}>
          Para activarlo, pedíselo a quien te dio de alta en DisT-At.
        </div>
      )}
    </div>
  )
}
