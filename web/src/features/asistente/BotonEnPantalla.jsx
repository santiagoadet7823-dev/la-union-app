/**
 * EL BOTÓN DEL ASISTENTE ADENTRO DE UNA PANTALLA (plan 59 §14, parte 4), para la que no le puede dejar un
 * rincón libre al flotante. La pantalla lo avisa con `sinBoton`. Sin el asistente, no dibuja nada.
 */
import { sx } from '../../lib/sx'
import { IconoAsistente } from './BotonFlotante'
import { useDeTienda, useTienda } from './contexto'
import { useAccesoAsistente } from './useAccesoAsistente'

export default function BotonEnPantalla() {
  const tienda = useTienda()
  const acceso = useAccesoAsistente()
  return tienda && acceso === 'real' ? <Boton tienda={tienda} /> : null
}

function Boton({ tienda }) {
  const abierta = useDeTienda(tienda, (e) => e.ventana === 'abierta')
  const etiqueta = abierta ? 'Bajar el asistente' : 'Abrir el asistente'
  return (
    <button
      type="button"
      className="lu-press"
      aria-label={etiqueta}
      title={etiqueta}
      aria-haspopup="dialog"
      aria-expanded={abierta}
      onClick={() => (abierta ? tienda.minimizar() : tienda.abrir())}
      // Los márgenes negativos dejan el renglón del título con su alto de siempre.
      style={sx('flex:none;display:grid;place-items:center;width:2.75rem;height:2.75rem;margin:-10px -6px -8px 0;padding:0;border-radius:50%;border:1px solid var(--primary);background:var(--primary);color:var(--on-primary);cursor:pointer')}
    >
      <IconoAsistente lado={22} />
    </button>
  )
}
