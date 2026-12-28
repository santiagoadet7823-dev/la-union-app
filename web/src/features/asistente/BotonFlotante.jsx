/**
 * EL BOTÓN REDONDO DEL ASISTENTE (plan 59 §14). Abre y baja la ventana, se arrastra al otro lado y se
 * esconde cuando hay algo encima o el teclado del teléfono está abierto. No lee nada de la base.
 */
import { useRef, useState } from 'react'
import { sx } from '../../lib/sx'
import { useDevice } from '../../context/DeviceContext'
import { useTecladoAbierto } from '../../hooks/useTecladoAbierto'
import { costado, DESDE_ABAJO, esArrastre, LADO_BOTON, ladoSegun } from './boton'
import { useDeTienda, useTienda } from './contexto'
import { ladoActual } from './tienda'

/** props: refBoton (para devolverle el foco al bajar la ventana) */
export default function BotonFlotante({ refBoton }) {
  const tienda = useTienda()
  const abierta = useDeTienda(tienda, (e) => e.ventana === 'abierta')
  const tapado = useDeTienda(tienda, (e) => e.tapado > 0 || !!e.lugar?.sinBoton)
  const lado = useDeTienda(tienda, ladoActual)
  const margenIzq = useDeTienda(tienda, (e) => e.lugar?.margenIzq || 0)
  const columnaDerecha = useDeTienda(tienda, (e) => e.lugar?.columnaDerecha || 0)
  const { isMobile } = useDevice()
  const teclado = useTecladoAbierto()
  const gesto = useRef(null) // { x, y, arrastre }
  const arrastrado = useRef(false) // el `click` que llega después de arrastrar no abre
  const [corrido, setCorrido] = useState(null)

  const soltar = () => { gesto.current = null; setCorrido(null) }
  const etiqueta = abierta ? 'Bajar el asistente' : 'Abrir el asistente'

  return (
    <button
      ref={refBoton}
      type="button"
      className="lu-press"
      aria-label={etiqueta}
      title={etiqueta}
      aria-haspopup="dialog"
      aria-expanded={abierta}
      onClick={() => {
        if (arrastrado.current) { arrastrado.current = false; return }
        if (abierta) tienda.minimizar()
        else tienda.abrir()
      }}
      onKeyDown={(ev) => {
        arrastrado.current = false
        if (ev.key === 'Escape' && abierta) tienda.minimizar()
      }}
      onPointerDown={(ev) => {
        if (ev.button) return // sólo el botón principal: con el derecho no se arrastra
        arrastrado.current = false
        gesto.current = { x: ev.clientX, y: ev.clientY, arrastre: false }
        ev.currentTarget.setPointerCapture?.(ev.pointerId)
      }}
      onPointerMove={(ev) => {
        const g = gesto.current
        if (!g) return
        const dx = ev.clientX - g.x
        const dy = ev.clientY - g.y
        if (!g.arrastre && !esArrastre(dx, dy)) return
        g.arrastre = true
        setCorrido({ dx, dy })
      }}
      onPointerUp={(ev) => {
        if (gesto.current?.arrastre) {
          arrastrado.current = true
          tienda.ponerLado(ladoSegun(ev.clientX, window.innerWidth))
        }
        soltar()
      }}
      onPointerCancel={soltar}
      style={{
        ...sx('position:fixed;display:grid;place-items:center;padding:0;border-radius:50%;border:1px solid var(--primary);background:var(--primary);color:var(--on-primary);box-shadow:var(--shadow-lg);cursor:pointer;touch-action:none;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent'),
        ...costado({ lado, margenIzq, columnaDerecha }),
        bottom: DESDE_ABAJO,
        width: LADO_BOTON,
        height: LADO_BOTON,
        zIndex: 'var(--z-asistente)',
        // Se esconde sin desmontarse: la hoja del teléfono le devuelve el foco al cerrarse.
        visibility: tapado || (isMobile && teclado) ? 'hidden' : 'visible',
        transform: corrido ? `translate(${corrido.dx}px, ${corrido.dy}px)` : undefined,
        // Nunca con transición: al soltar cambia de borde en el acto, y el corrimiento del arrastre
        // volviendo despacio lo sacaba de la pantalla antes de entrar.
        transition: 'none',
      }}
    >
      <IconoAsistente />
    </button>
  )
}

export function IconoAsistente({ lado = 26 }) {
  return (
    <svg width={lado} height={lado} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.3 9 9 0 0 1-3.9-.9L3 20.5l1.6-5A8 8 0 0 1 4 11.5a8.4 8.4 0 0 1 8.5-8.3 8.4 8.4 0 0 1 8.5 8.3Z" />
    </svg>
  )
}
