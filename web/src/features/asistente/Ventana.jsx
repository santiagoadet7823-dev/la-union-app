/**
 * EL MARCO DE LA VENTANA (plan 59 §14). En la computadora flota y la pantalla de atrás se sigue
 * usando; en el teléfono sube desde abajo. Sólo dibuja.
 *
 * La raya baja la ventana y guarda la charla; la cruz la cierra y la borra.
 */
import { useId } from 'react'
import { sx } from '../../lib/sx'
import Overlay from '../../components/Overlay'
import { X } from '../../components/icons'
import { AIRE, costado, DESDE_ABAJO, LADO_BOTON } from './boton'

/**
 * props: abierta, movil, tapada (hay otra ventana encima: se va atrás), capa (cambia cuando la hoja
 * tiene que volver a ponerse arriba), lado, margenIzq, columnaDerecha, estasEn, onMinimizar(),
 * onCerrar(), onCambiarLado() (null si no hay botón flotante que cambiar de lado), cuerpoRef, pie, children
 */
export default function Ventana({
  abierta, movil, tapada = false, capa = 0, lado = 'der', margenIzq = 0, columnaDerecha = 0, estasEn,
  onMinimizar, onCerrar, onCambiarLado, cuerpoRef, pie, children,
}) {
  const idTitulo = useId()
  const idEstas = useId()
  const z = tapada ? 'var(--z-chrome)' : 'var(--z-asistente)'
  const aOtroLado = lado === 'izq' ? 'Pasar el botón a la derecha' : 'Pasar el botón a la izquierda'

  const controles = (
    <div style={sx('flex:none;display:flex')}>
      {onCambiarLado && (
        <button type="button" className="lu-press" onClick={onCambiarLado} aria-label={aOtroLado} title={aOtroLado} style={control}>
          <svg {...trazo} aria-hidden="true"><path d="M7 8 3 12l4 4M17 8l4 4-4 4M3 12h18" /></svg>
        </button>
      )}
      <button type="button" className="lu-press" onClick={onMinimizar} aria-label="Bajar la ventana y guardar la charla" title="Bajar y guardar la charla" style={control}>
        <svg {...trazo} aria-hidden="true"><path d="M5 18h14" /></svg>
      </button>
      <button type="button" className="lu-press" onClick={onCerrar} aria-label="Cerrar y borrar la charla" title="Cerrar y borrar la charla" style={control}>
        <X />
      </button>
    </div>
  )

  if (movil) {
    return (
      <Overlay
        key={capa}
        open={abierta}
        onClose={onMinimizar}
        variant="sheet"
        alto="medio"
        title="Asistente"
        subtitle={estasEn ? <span aria-live="polite">Estás en: {estasEn}</span> : null}
        aside={controles}
        botonCerrar={false}
        footer={pie}
        zIndex={z}
        tapaAsistente={false}
      >
        {children}
      </Overlay>
    )
  }

  if (!abierta) return null
  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-labelledby={idTitulo}
      aria-describedby={idEstas}
      className="lu-rise"
      onKeyDown={(ev) => {
        if (ev.key !== 'Escape') return
        ev.stopPropagation()
        onMinimizar()
      }}
      style={{
        ...sx('position:fixed;display:flex;flex-direction:column;box-sizing:border-box;min-height:min(16rem, calc(100vh - 10rem));background:var(--surface);color:var(--text);border:1px solid var(--line2);border-radius:var(--r-lg);box-shadow:var(--shadow-lg);font-family:var(--font-body)'),
        ...costado({ lado, margenIzq, columnaDerecha }),
        bottom: `calc(${DESDE_ABAJO} + ${LADO_BOTON + 8}px)`,
        width: `min(23rem, calc(100vw - ${margenIzq + 2 * AIRE}px))`,
        height: `min(34rem, calc(100vh - var(--asistente-abajo, 0px) - ${LADO_BOTON + 100}px))`,
        zIndex: z,
      }}
    >
      <header style={sx('flex:none;display:flex;align-items:flex-start;padding:var(--sp-2) var(--sp-1) var(--sp-2) var(--sp-3);border-bottom:1px solid var(--line)')}>
        <div style={sx('flex:1;min-width:0')}>
          <h2 id={idTitulo} style={sx('margin:0;font-family:var(--font-display);font-size:var(--fs-lg);line-height:1.3')}>Asistente</h2>
          <div id={idEstas} aria-live="polite" style={sx('font-size:var(--fs-sm);color:var(--muted);line-height:1.4;overflow-wrap:anywhere')}>
            {estasEn ? `Estás en: ${estasEn}` : ''}
          </div>
        </div>
        {controles}
      </header>
      <div ref={cuerpoRef} style={sx('flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:var(--sp-2) var(--sp-3)')}>{children}</div>
      <div style={sx('flex:none;padding:var(--sp-3);border-top:1px solid var(--line)')}>{pie}</div>
    </section>
  )
}

const trazo = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }
const control = sx('flex:none;display:grid;place-items:center;width:2.75rem;height:2.75rem;padding:0;border:0;border-radius:var(--r-sm);background:transparent;color:var(--muted);cursor:pointer')
