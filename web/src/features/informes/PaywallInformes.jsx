import { sx } from '../../lib/sx'
import { useTenant } from '../../context/TenantContext'
import { GestIcon, Check } from '../../components/icons'
import BotonVentas from './BotonVentas'

/**
 * CARTEL DE "NO HABILITADO" DEL MÓDULO INFORMES (plan 56).
 *
 * Lo ven admin y encargado de una empresa sin la suscripción vigente. No es un error: es una
 * oferta, así que no lleva rojo ni signo de alerta (criterio de `EstadoVacio`: el rojo es para lo
 * que falló). Dice qué incluye y deja UN botón: escribirle a ventas de DisT-At por WhatsApp
 * (`BotonVentas`, que comparte con el del reparto organizado).
 */
const INCLUYE = [
  'Informe de cada quincena, listo el día 16 y el día 1',
  'Cierre del mes con las dos quincenas comparadas',
  'Rangos a medida de hasta 92 días',
  'Descarga en PDF desde la app, en el teléfono o la PC',
]

export default function PaywallInformes({ style }) {
  const { nombreActiva } = useTenant()
  const empresa = nombreActiva || 'mi empresa'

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
      <BotonVentas pedido="el servicio de Informes" />
    </div>
  )
}
