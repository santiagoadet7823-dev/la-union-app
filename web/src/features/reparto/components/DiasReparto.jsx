import { sx } from '../../../lib/sx'
import { Chip } from '../../../components/ui'
import { diaCorto, sumarDias } from '../etapas'

/**
 * Qué día se mira. props: vista ('hoy'|'manana'|'fecha'|'atrasados'), fecha, hoy, faltanManana,
 * atrasados, hayAtrasados (hay día de arranque ya pasado), onVista(v), onFecha(f)
 */
export default function DiasReparto({ vista, fecha, hoy, faltanManana, atrasados, hayAtrasados, onVista, onFecha }) {
  return (
    <div role="group" aria-label="Qué día mirar" style={sx('display:flex;flex-wrap:wrap;column-gap:var(--sp-2);align-items:center')}>
      <Chip seleccionado={vista === 'hoy'} onClick={() => onVista('hoy')}>Hoy {diaCorto(hoy)}</Chip>
      {/* El rótulo más largo puede partir en dos renglones: con letra grande no entra en el teléfono. */}
      <Chip seleccionado={vista === 'manana'} onClick={() => onVista('manana')} style={{ flex: '0 1 auto', minWidth: 0, maxWidth: '100%' }}>
        <span style={sx('white-space:normal')}>
          Mañana {diaCorto(sumarDias(hoy, 1))}{faltanManana > 0 ? `: ${faltanManana} sin repartidor` : ''}
        </span>
      </Chip>
      <Chip seleccionado={vista === 'fecha'} onClick={() => onVista('fecha')}>Elegir día</Chip>
      {hayAtrasados && (atrasados > 0 || vista === 'atrasados') && (
        <Chip seleccionado={vista === 'atrasados'} onClick={() => onVista('atrasados')} contador={atrasados}>De días anteriores</Chip>
      )}
      {vista === 'fecha' && (
        <label style={sx('display:flex;align-items:center;gap:var(--sp-2);font-size:var(--fs-sm);color:var(--muted)')}>
          Día
          <input
            type="date"
            value={fecha}
            onChange={(e) => onFecha(e.target.value)}
            className="lu-input"
            style={sx('min-height:2.75rem;padding:0 var(--sp-2);border:1px solid var(--line2);border-radius:var(--r-md);background:var(--surface);color:var(--text);font-size:max(var(--fs-sm), var(--piso-entrada))')}
          />
        </label>
      )}
    </div>
  )
}
