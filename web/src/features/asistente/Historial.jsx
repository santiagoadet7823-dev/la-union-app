/** "LO QUE PREGUNTÉ", adentro de la ventana del asistente. Tocar una la deja escrita, sin mandarla. */
import { useEffect, useRef, useState } from 'react'
import { sx } from '../../lib/sx'
import { cargarHistorial } from './historialDatos'

/** props: idEmpresa, idUsuario, onElegir(frase), onVolver() */
export default function Historial({ idEmpresa, idUsuario, onElegir, onVolver }) {
  const [leido, setLeido] = useState({ estado: 'cargando' })
  const volver = useRef(null)
  // El enlace que se tocó ya no está: el foco pasa a "Volver", que además no abre el teclado.
  useEffect(() => { volver.current?.focus() }, [])
  useEffect(() => {
    let vivo = true
    setLeido({ estado: 'cargando' })
    cargarHistorial({ idEmpresa, idUsuario }).then((r) => { if (vivo) setLeido(r) })
    return () => { vivo = false }
  }, [idEmpresa, idUsuario])
  return <VistaHistorial {...leido} refVolver={volver} onElegir={onElegir} onVolver={onVolver} />
}

const AVISO = {
  cargando: 'Cargando…',
  sin_senal: 'Sin señal: no pude leer lo que preguntaste.',
  error: 'No pude leer lo que preguntaste. Probá de nuevo.',
}

/** Sólo dibuja. props: estado, dias, refVolver, onElegir(frase), onVolver() */
export function VistaHistorial({ estado, dias = [], refVolver, onElegir, onVolver }) {
  const vacio = estado === 'ok' && !dias.length
  return (
    <div style={sx('display:flex;flex-direction:column;gap:var(--sp-2);min-width:0')}>
      <div style={sx('display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:var(--sp-2)')}>
        <h3 style={sx('margin:0;font-size:var(--fs-md);font-weight:600;line-height:1.3')}>Lo que pregunté</h3>
        <button ref={refVolver} type="button" className="lu-press" onClick={onVolver} style={boton}>Volver</button>
      </div>
      <p style={nota}>Se guarda 30 días, sin nombres de personas ni de comercios.</p>
      <p role="status" style={nota}>{AVISO[estado] || (vacio ? 'Todavía no escribiste nada en los últimos 30 días.' : '')}</p>
      {estado === 'ok' && dias.map((d) => (
        <section key={d.dia} aria-label={d.titulo} style={sx('display:flex;flex-direction:column;gap:var(--sp-1)')}>
          <h4 style={sx('margin:0;font-size:var(--fs-sm);font-weight:600;color:var(--muted)')}>{d.titulo}</h4>
          {d.frases.map((f) => (
            <button key={f.texto} type="button" className="lu-press" onClick={() => onElegir(f.escribir)} style={renglon}>{f.texto}</button>
          ))}
        </section>
      ))}
    </div>
  )
}

const nota = sx('margin:0;font-size:var(--fs-sm);line-height:1.45;color:var(--muted)')
const boton = sx('flex:none;min-height:2.75rem;min-width:2.75rem;padding:var(--sp-1) var(--sp-3);border:1px solid var(--line2);border-radius:var(--r-md);background:var(--surface);color:var(--text);font-family:inherit;font-size:var(--fs-sm);font-weight:600;cursor:pointer')
const renglon = sx('display:block;width:100%;min-height:2.75rem;padding:var(--sp-2) var(--sp-3);border:1px solid var(--line);border-radius:var(--r-md);background:var(--surface2);color:var(--text);font-family:inherit;font-size:var(--fs-sm);line-height:1.45;text-align:left;cursor:pointer;overflow-wrap:anywhere')
