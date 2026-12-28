import { useEffect, useState } from 'react'
import { sx } from '../../lib/sx'
import { supabase } from '../../services/supabase'
import { abrirExterno } from '../../services/abrirExterno'
import { useAuth } from '../../context/AuthContext'
import { useTenant } from '../../context/TenantContext'
import { etiquetaRol } from '../../lib/roles'
import { btnPrimario } from '../../lib/botones'
import { Whatsapp } from '../../components/icons'

/**
 * EL BOTÓN DE PEDIR UN MÓDULO POR WHATSAPP, común a los carteles de Informes y de reparto organizado.
 *
 * Deja escrito el mensaje (quién es, qué rol, qué empresa) para que nadie tenga que explicar nada.
 *
 * El número es el de VENTAS de DisT-At (`app_config.whatsapp_ventas`), no el de la empresa cliente:
 * el servicio lo vende DisT-At. Si está vacío, el de soporte global; si tampoco hay, no se dibuja el
 * botón (nunca un número de relleno — misma regla que `PendienteView`).
 *
 * props: pedido (lo que sigue a "Quiero activar")
 */
const soloDigitos = (t) => String(t || '').replace(/\D/g, '')

export default function BotonVentas({ pedido }) {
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
  const texto = `Hola, soy ${perfil?.nombre || 'un usuario'} (${etiquetaRol(rol).toLowerCase()}) de ${empresa}. Quiero activar ${pedido} en DisT-At.`
  const url = numero ? `https://wa.me/${numero}?text=${encodeURIComponent(texto)}` : null

  return (
    <>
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
    </>
  )
}
