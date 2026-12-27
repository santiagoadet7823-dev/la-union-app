/**
 * LA DEMOSTRACIÓN DEL ASISTENTE: una animación hecha con las piezas del panel, sobre una lista
 * inventada. No lee ni escribe nada (no importa la base ni la cola), así que anda sin señal.
 *
 * Todo lo de una escena tiene que entrar de una: los controles van en el pie fijo y la tarjeta sin
 * los motivos que no se eligieron; en el celular, además, la lista va a un renglón por pedido y el
 * campo de texto sólo mientras se escribe.
 */
import { useEffect, useRef, useState } from 'react'
import { sx } from '../../../lib/sx'
import { hoyStr } from '../../../lib/format'
import { useDevice } from '../../../context/DeviceContext'
import Overlay from '../../../components/Overlay'
import { diaLargo, numeroDe, textoMotivo } from './cambios'
import { cuadroDemo, finalDe } from './demo'
import { DURACION_ESCENA_MS, ESCENAS } from './guionDemo'
import { Conversacion, Entrada, PildoraFiltro } from './PanelAsistente'
import Tarjeta from './Tarjetas'

const PASO_MS = 80
const ULTIMA = ESCENAS.length - 1
const ANGOSTA = '(max-width: 599px)'
const consulta = (mq) => (typeof matchMedia === 'function' ? matchMedia(mq) : null)

function useAngosta() {
  const [angosta, setAngosta] = useState(() => !!consulta(ANGOSTA)?.matches)
  useEffect(() => {
    const mq = consulta(ANGOSTA)
    const ver = () => setAngosta(mq.matches)
    mq?.addEventListener?.('change', ver)
    return () => mq?.removeEventListener?.('change', ver)
  }, [])
  return angosta
}

/** props: open, onClose(), disponible (false = esta cuenta no tiene el asistente; null = no se sabe) */
export default function DemoAsistente({ open, onClose, disponible = null }) {
  // Al cerrarse se arma de nuevo: la próxima vez empieza en la primera escena.
  const [vez, setVez] = useState(0)
  return <Demo key={vez} open={open} disponible={disponible} onClose={() => { setVez((v) => v + 1); onClose() }} />
}

function Demo({ open, onClose, disponible }) {
  const { isMobile } = useDevice()
  const angosta = useAngosta()
  const recorrido = useRecorrido(open)
  return (
    <Overlay
      open={open}
      onClose={onClose}
      variant={isMobile ? 'sheet' : 'modal'}
      maxWidth={860}
      title="Asistente en Reparto del día"
      footer={<Controles {...recorrido} />}
    >
      <Cuerpo {...recorrido} disponible={disponible} angosta={angosta} />
    </Overlay>
  )
}

/** En qué escena va, si está corriendo y cómo moverse. Cerrada no corre. */
export function useRecorrido(abierta = true) {
  const [quieto] = useState(() => !!consulta('(prefers-reduced-motion: reduce)')?.matches)
  const [hoy] = useState(() => hoyStr())
  const [{ escena, ms }, setPunto] = useState(() => ({ escena: 0, ms: quieto ? DURACION_ESCENA_MS : 0 }))
  const [andando, setAndando] = useState(() => !quieto)
  const terminado = escena === ULTIMA && ms >= DURACION_ESCENA_MS
  const corriendo = andando && abierta

  useEffect(() => {
    if (!corriendo) return undefined
    let antes = Date.now()
    const reloj = setInterval(() => {
      const ahora = Date.now()
      const paso = Math.min(ahora - antes, 4 * PASO_MS)
      antes = ahora
      setPunto((p) => {
        if (p.ms + paso < DURACION_ESCENA_MS) return { escena: p.escena, ms: p.ms + paso }
        return p.escena < ULTIMA ? { escena: p.escena + 1, ms: 0 } : { escena: p.escena, ms: DURACION_ESCENA_MS }
      })
    }, PASO_MS)
    return () => clearInterval(reloj)
  }, [corriendo])

  useEffect(() => { if (terminado) setAndando(false) }, [terminado])

  // Regla 35: con la pestaña oculta se pausa.
  useEffect(() => {
    const alOcultarse = () => { if (document.visibilityState === 'hidden') setAndando(false) }
    alOcultarse()
    document.addEventListener('visibilitychange', alOcultarse)
    return () => document.removeEventListener('visibilitychange', alOcultarse)
  }, [])

  const ir = (cual) => setPunto({ escena: Math.max(0, Math.min(ULTIMA, cual)), ms: quieto ? DURACION_ESCENA_MS : 0 })
  const deNuevo = () => { ir(0); setAndando(!quieto) }
  const alternar = () => { if (terminado) deNuevo(); else setAndando((v) => !v) }
  const cuadro = quieto ? finalDe(escena, hoy) : cuadroDemo(escena, ms, hoy)
  return { escena, ms, quieto, andando, cuadro, ir, alternar, deNuevo }
}

export function Cuerpo({ escena, cuadro, disponible = null, angosta = false }) {
  return (
    <div style={{ ...sx('display:flex;flex-direction:column;gap:var(--sp-2);min-width:0'), ...(angosta ? altoEnAngosta : null) }}>
      <p style={sx('margin:0;font-size:var(--fs-sm);line-height:1.3;color:var(--muted)')}>
        Demostración con datos inventados.{disponible === false ? ' Todavía no está disponible para tu cuenta.' : ''}
      </p>

      <div aria-live="polite" aria-atomic="true">
        <p style={sx('margin:0;font-size:var(--fs-md);font-weight:600;line-height:1.3')}>
          <span style={sx('font-family:var(--font-mono);color:var(--muted);font-weight:500')}>{escena + 1} de {ESCENAS.length} · </span>
          {ESCENAS[escena].titulo}
        </p>
        <span className="lu-ui-oculto">{ESCENAS[escena].relato}</span>
      </div>

      <Escena cuadro={cuadro} angosta={angosta} />
    </div>
  )
}

export function Controles({ escena, ms, quieto, andando, ir, alternar, deNuevo }) {
  const avance = (i) => (i < escena ? 100 : i > escena ? 0 : Math.round((ms / DURACION_ESCENA_MS) * 100))
  const tope = (si) => (si ? { ...control, opacity: 0.55 } : control)
  return (
    <div style={sx('display:flex;flex-direction:column;gap:var(--sp-2);width:100%;min-width:0')}>
      <div aria-hidden="true" style={sx('display:flex;gap:var(--sp-1)')}>
        {ESCENAS.map((x, i) => (
          <span key={x.titulo} style={sx('flex:1;height:6px;border-radius:var(--r-pill);background:var(--line);overflow:hidden')}>
            <span style={{ ...sx('display:block;height:100%;background:var(--primary)'), width: `${avance(i)}%` }} />
          </span>
        ))}
      </div>
      <div role="group" aria-label="Controles de la demostración" style={sx('display:flex;gap:var(--sp-1)')}>
        <button type="button" className="lu-press" onClick={() => ir(escena - 1)} disabled={escena === 0} style={tope(escena === 0)}>Anterior</button>
        {!quieto && (
          <button type="button" className="lu-press" onClick={alternar} style={{ ...control, background: 'var(--primary)', borderColor: 'var(--primary)', color: 'var(--on-primary)' }}>
            {andando ? 'Pausar' : 'Seguir'}
          </button>
        )}
        <button type="button" className="lu-press" onClick={() => ir(escena + 1)} disabled={escena === ULTIMA} style={tope(escena === ULTIMA)}>Siguiente</button>
        <button type="button" className="lu-press" onClick={deNuevo} style={control}>Ver de nuevo</button>
      </div>
    </div>
  )
}

/** La pantalla de mentira: la lista y el panel. No se toca ni se enfoca; lo que pasa va en el texto. */
export function Escena({ cuadro, angosta = false }) {
  const panel = useRef(null)
  const lista = useRef(null)
  // En cada cuadro: el alto del panel cambia con la lista y con el campo, y lo último tiene que verse entero.
  // Nadie lo desplaza a mano (no recibe toques), así que no le pisa nada a nadie.
  useEffect(() => {
    if (panel.current) panel.current.scrollTop = panel.current.scrollHeight
    const cambiado = lista.current?.querySelector('[data-cambiado]')
    if (cambiado) lista.current.scrollTop = cambiado.offsetTop - lista.current.offsetTop
  })

  const filas = (
    <div style={angosta ? sx('flex:none;min-width:0') : columna}>
      <div style={sx('display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:var(--sp-1) var(--sp-2)')}>
        {/* En el celular el título de la hoja ya dice dónde estamos: así el filtro entra en el mismo renglón. */}
        <p style={sx('margin:0;font-size:var(--fs-sm);font-weight:600')}>{angosta ? diaLargo(cuadro.dia).replace(/^./, (c) => c.toUpperCase()) : `Reparto del día · ${diaLargo(cuadro.dia)}`}</p>
        {cuadro.filtro && <PildoraFiltro texto={cuadro.filtro} chica={angosta} inerte />}
      </div>
      <ul ref={lista} style={{ ...sx('margin:0;padding:0;list-style:none;overflow:hidden'), ...(angosta ? null : { maxHeight: 'min(11rem, 21vh)' }) }}>
        {cuadro.filas.map((p) => {
          const sacado = cuadro.sacados.get(p.id)
          const cambiado = cuadro.cambiados.has(p.id)
          return (
            <li key={p.id} data-cambiado={cambiado || undefined} style={{ ...(angosta ? renglonAngosto : renglon), background: cambiado ? 'var(--primary-tint)' : 'transparent' }}>
              <span style={angosta ? unaLinea : undefined}>
                <span style={sx('font-family:var(--font-mono);font-size:var(--fs-xs);color:var(--muted)')}>{numeroDe(p)}</span>{' '}
                <b>{p.comercio.name}</b>{' '}
                <span style={sx('color:var(--muted)')}>{p.id_repartidor ? `reparte ${cuadro.nombres.get(p.id_repartidor)}` : 'sin repartidor'}</span>
              </span>
              {sacado && <span style={sx('display:block;color:var(--warning);font-weight:600')}>Sacado: {textoMotivo(sacado.motivo)}</span>}
            </li>
          )
        })}
      </ul>
    </div>
  )

  const conversacion = (
    <Conversacion mensajes={cuadro.mensajes} conTarjeta={!!cuadro.tarjeta} inerte destacada={cuadro.destacada}>
      {/* Compacta a cualquier ancho: con los cuatro motivos la tarjeta no entra entera en el panel. */}
      {cuadro.tarjeta && <Tarjeta vista={cuadro.tarjeta} compacta inerte pulsado={cuadro.pulsado} />}
    </Conversacion>
  )
  // Sin los botones de pedidos frecuentes: comerían el alto del celular.
  const campo = <Entrada texto={cuadro.escrito} botones={[]} inerte />

  return (
    <div
      aria-hidden="true"
      style={{ ...sx('display:flex;gap:var(--sp-2);min-width:0'), ...(angosta ? sx('flex-direction:column;flex:1;min-height:0') : sx('flex-wrap:wrap')), pointerEvents: 'none' }}
    >
      {filas}
      {angosta ? (
        <>
          <div ref={panel} style={sx('flex:1 1 0;min-height:0;overflow:hidden;border-top:1px solid var(--line);padding-top:var(--sp-1)')}>{conversacion}</div>
          {cuadro.escrito && <div style={sx('flex:none')}>{campo}</div>}
        </>
      ) : (
        <div style={columna}>
          <div ref={panel} style={sx('height:min(15rem, 27vh);overflow:hidden')}>{conversacion}</div>
          {campo}
        </div>
      )}
    </div>
  )
}

// El alto que deja la hoja (85vh) sacando el encabezado, el pie con los controles y los márgenes.
const altoEnAngosta = { height: 'calc(85vh - 12rem)', minHeight: '19rem' }
const columna = sx('flex:1 1 17rem;min-width:0;display:flex;flex-direction:column;gap:var(--sp-2);padding:var(--sp-2);border:1px solid var(--line);border-radius:var(--r-lg);background:var(--surface)')
const renglon = sx('padding:var(--sp-1);border-top:1px solid var(--line);font-size:var(--fs-sm);line-height:1.35;overflow-wrap:anywhere')
const renglonAngosto = sx('padding:2px var(--sp-1);border-top:1px solid var(--line);font-size:var(--fs-sm);line-height:1.35')
const unaLinea = sx('display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis')
const control = sx('flex:1 1 auto;min-width:0;min-height:2.75rem;padding:0 var(--sp-1);border:1px solid var(--line2);border-radius:var(--r-md);background:var(--surface);color:var(--text);font-family:inherit;font-size:var(--fs-sm);font-weight:600;line-height:1.2;cursor:pointer')
