/**
 * LAS PIEZAS DEL PANEL: la conversación, la entrada de texto con sus botones y la píldora del filtro.
 * Sólo dibujan, así la demostración se ve igual que lo real. No leen ni escriben nada.
 */
import { sx } from '../../../lib/sx'
import { X } from '../../../components/icons'

export const BOTONES = [
  { rotulo: 'Sin repartidor', frase: 'sin repartidor' },
  { rotulo: 'Los de prioridad', frase: 'los de prioridad' },
  { rotulo: 'Descargar para preparar', frase: 'descargar para preparar' },
  { rotulo: 'Asignar', frase: 'asignar' },
  { rotulo: 'Sacar un pedido', frase: 'sacar un pedido' },
]

/**
 * props: mensajes, conTarjeta (con una tarjeta abierta las opciones viejas se esconden), idDeshacer,
 * onDeshacer, inerte, destacada (la demostración marca la opción que toca), children (la tarjeta, al
 * final).
 * Un mensaje: `{ id, de: 'persona'|'asistente', texto, lineas, opciones, deshacer, consulta }`. Con
 * `consulta`, sus opciones no tocan nada y se ven aunque haya una tarjeta.
 */
export function Conversacion({ mensajes, conTarjeta = false, idDeshacer = null, onDeshacer, inerte = false, destacada = null, children }) {
  const ultimo = [...mensajes].reverse().find((m) => m.de === 'asistente')?.id
  const foco = inerte ? -1 : undefined
  return (
    <div role="log" aria-label="Conversación" style={sx('display:flex;flex-direction:column;gap:var(--sp-2);min-width:0')}>
      {mensajes.map((m) => (m.de === 'persona' ? (
        <p key={m.id} style={sx('align-self:flex-end;max-width:92%;margin:0;padding:var(--sp-2) var(--sp-3);background:var(--surface2);border:1px solid var(--line);border-radius:var(--r-md);font-size:var(--fs-sm);line-height:1.45;overflow-wrap:anywhere')}>
          <span className="lu-ui-oculto">Vos: </span>{m.texto}
        </p>
      ) : (
        <div key={m.id} data-consulta={m.consulta ? '' : undefined} style={sx('display:flex;flex-direction:column;gap:var(--sp-1);min-width:0')}>
          <p style={{ ...renglon, fontWeight: 600 }}><span className="lu-ui-oculto">Asistente: </span>{conMonto(m.texto)}</p>
          {m.lineas?.map((l, i) => <p key={i} style={{ ...renglon, color: 'var(--muted)' }}>{conMonto(l)}</p>)}
          {(!conTarjeta || m.consulta) && m.id === ultimo && m.opciones?.length > 0 && (
            <div style={sx('display:flex;flex-wrap:wrap;gap:var(--sp-2);margin-top:var(--sp-1)')}>
              {m.opciones.map((o) => (
                <button key={o.etiqueta} type="button" className="lu-press" onClick={() => o.hacer()} tabIndex={foco} style={o.etiqueta === destacada ? { ...botonSuave, borderColor: 'var(--primary)', background: 'var(--primary-tint)' } : botonSuave}>{o.etiqueta}</button>
              ))}
            </div>
          )}
          {m.deshacer != null && m.deshacer === idDeshacer && (
            <button type="button" className="lu-press" onClick={onDeshacer} tabIndex={foco} style={{ ...botonSuave, alignSelf: 'flex-start' }}>Deshacer</button>
          )}
        </div>
      )))}
      {children}
    </div>
  )
}

/**
 * props: texto, onTexto(v), onEnviar(), onBoton(boton: `{ rotulo, … }`), inputRef, trabajando, inerte, botones,
 * titulo (rótulo a la vista delante de los botones), ejemplo (lo que se lee con el campo vacío), microfono (el botón
 * para hablar, `voz/BotonMicrofono`: va entre el campo y Enviar, y su aviso ocupa un renglón arriba)
 */
export function Entrada({
  texto, onTexto, onEnviar, onBoton, inputRef, trabajando = false, inerte = false, botones = BOTONES,
  titulo = null, ejemplo = 'Escribí qué querés hacer', microfono = null,
}) {
  const foco = inerte ? -1 : undefined
  return (
    <div style={sx('display:flex;flex-direction:column;gap:var(--sp-2);width:100%;min-width:0')}>
      {botones.length > 0 && (
        <div role="group" aria-label={titulo || 'Pedidos frecuentes'} style={sx('display:flex;flex-wrap:wrap;align-items:center;gap:var(--sp-1)')}>
          {titulo && <span aria-hidden="true" style={sx('flex:none;margin-right:var(--sp-1);font-size:var(--fs-sm);color:var(--muted)')}>{titulo}</span>}
          {botones.map((b) => (
            <button key={b.rotulo} type="button" className="lu-press" onClick={() => onBoton?.(b)} disabled={trabajando} tabIndex={foco} style={botonSuave}>{b.rotulo}</button>
          ))}
        </div>
      )}
      <form
        onSubmit={(ev) => { ev.preventDefault(); onEnviar?.() }}
        style={sx('display:flex;flex-wrap:wrap;gap:var(--sp-2);align-items:stretch')}
      >
        <input
          ref={inputRef}
          type="text"
          value={texto}
          onChange={(ev) => onTexto?.(ev.target.value)}
          readOnly={inerte}
          tabIndex={foco}
          aria-label="Pedile algo al asistente"
          placeholder={ejemplo}
          autoComplete="off"
          enterKeyHint="send"
          className="lu-input"
          style={sx('flex:1;min-width:0;min-height:2.75rem;padding:0 var(--sp-3);border:1px solid var(--line2);border-radius:var(--r-md);background:var(--surface);color:var(--text);font-family:inherit;font-size:max(var(--fs-md), var(--piso-entrada))')}
        />
        {microfono}
        <button type="submit" className="lu-press" disabled={trabajando} tabIndex={foco} style={{ ...botonSuave, background: 'var(--primary)', borderColor: 'var(--primary)', color: 'var(--on-primary)' }}>
          Enviar
        </button>
      </form>
    </div>
  )
}

/** `chica`: sólo en la demostración, donde la ✕ no se toca y el alto importa. */
export function PildoraFiltro({ texto, onSacar, inerte = false, chica = false }) {
  const lado = chica ? '1.5rem' : '2.75rem'
  return (
    <div style={sx('display:flex;align-items:center;gap:var(--sp-1);align-self:flex-start;max-width:100%;padding-left:var(--sp-3);background:var(--primary-tint);border:1px solid var(--primary);border-radius:var(--r-pill);color:var(--deep);font-size:var(--fs-sm);font-weight:600')}>
      <span style={sx('min-width:0;overflow-wrap:anywhere')}><span className="lu-ui-oculto">Filtro: </span>{texto}</span>
      <button
        type="button"
        className="lu-press"
        onClick={onSacar}
        tabIndex={inerte ? -1 : undefined}
        aria-label="Sacar el filtro"
        style={{ ...sx('flex:none;display:grid;place-items:center;padding:0;border:0;border-radius:var(--r-pill);background:transparent;color:inherit;cursor:pointer'), width: lado, height: lado }}
      >
        <X />
      </button>
    </div>
  )
}

/** Que el signo no quede solo al final del renglón. */
const conMonto = (t) => String(t).replace(/\$ (?=\d)/g, '$\u00a0')

const renglon = sx('margin:0;font-size:var(--fs-sm);line-height:1.45;overflow-wrap:anywhere')
const botonSuave = sx('flex:none;max-width:100%;min-height:2.75rem;min-width:2.75rem;padding:var(--sp-1) var(--sp-3);border:1px solid var(--line2);border-radius:var(--r-md);background:var(--surface);color:var(--text);font-family:inherit;font-size:var(--fs-sm);font-weight:600;text-align:left;cursor:pointer;overflow-wrap:anywhere')
