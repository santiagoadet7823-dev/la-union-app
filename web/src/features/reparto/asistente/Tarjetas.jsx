import { useId } from 'react'
import { sx } from '../../../lib/sx'
import { apagado, btnPrimario, btnSecundario } from '../../../lib/botones'
import { MOTIVOS_QUITAR } from './cambios'

const TOPE_PEDIDOS = 8

/**
 * LA TARJETA DE CONFIRMACIÓN. Sólo dibuja: los datos llegan armados en `vista` (`tarjetaVista` del
 * motor, o la demostración).
 *
 * props: vista, trabajando, buscando (está consultando: trabada, pero no guardando), onConfirmar,
 * onCancelar, onMotivo(k), onSumar,
 * inerte (demostración: nada se enfoca ni se toca), pulsado (dibuja Confirmar apretado), compacta (la
 * demostración: menos aire y el motivo elegido en un renglón)
 */
export default function Tarjeta({ vista, trabajando = false, buscando = false, onConfirmar, onCancelar, onMotivo, onSumar, inerte = false, pulsado = false, compacta = false }) {
  const idTitulo = useId()
  const grupo = useId()
  const sacar = vista.tipo === 'sacar'
  const trabado = trabajando || (sacar && !vista.motivo)
  const foco = inerte ? -1 : undefined
  return (
    <section
      aria-labelledby={idTitulo}
      style={{ ...sx('display:flex;flex-direction:column;background:var(--surface);border:1px solid var(--primary);border-radius:var(--r-lg);box-shadow:var(--shadow)'), gap: compacta ? 'var(--sp-1)' : 'var(--sp-2)', padding: compacta ? 'var(--sp-2)' : 'var(--sp-3)' }}
    >
      <h3 id={idTitulo} style={sx('margin:0;font-size:var(--fs-md)')}>{vista.titulo}</h3>

      {vista.lineas?.map((l) => <p key={l} style={linea}>{l}</p>)}

      {sacar && (
        <ul style={sx('margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:var(--sp-2)')}>
          {vista.pedidos.slice(0, TOPE_PEDIDOS).map((p) => (
            <li key={p.id} style={linea}>
              <b>{p.numero} · {p.comercio}</b>
              <span style={sx('display:block;color:var(--muted)')}>{p.pueblo} · {p.lleva ? `lo lleva ${p.lleva}` : 'sin repartidor'}</span>
            </li>
          ))}
          {vista.pedidos.length > TOPE_PEDIDOS && <li style={linea}>Y {vista.pedidos.length - TOPE_PEDIDOS} más.</li>}
        </ul>
      )}

      {sacar && compacta && vista.motivo && (
        <p style={linea}>
          <span style={sx('color:var(--muted)')}>Motivo: </span>{MOTIVOS_QUITAR.find((m) => m.k === vista.motivo)?.rotulo}
        </p>
      )}
      {sacar && !(compacta && vista.motivo) && (
        <fieldset style={sx('margin:0;padding:0;border:0;display:flex;flex-direction:column')}>
          <legend style={sx('padding:0;font-size:var(--fs-sm);color:var(--muted)')}>Motivo</legend>
          {MOTIVOS_QUITAR.map((m) => (
            <label key={m.k} style={sx('display:flex;align-items:center;gap:var(--sp-2);min-height:2.75rem;font-size:var(--fs-sm);cursor:pointer')}>
              <input
                type="radio"
                name={grupo}
                value={m.k}
                checked={vista.motivo === m.k}
                onChange={() => onMotivo?.(m.k)}
                tabIndex={foco}
                style={sx('width:20px;height:20px;margin:0;flex:none;accent-color:var(--primary)')}
              />
              {m.rotulo}
            </label>
          ))}
        </fieldset>
      )}

      {vista.avisos?.map((a) => <p key={a} style={aviso}>{a}</p>)}
      {vista.dudosos && (
        <div style={sx('display:flex;flex-wrap:wrap;gap:var(--sp-2);align-items:center')}>
          <p style={{ ...aviso, ...sx('flex:1 1 12rem') }}>{vista.dudosos}</p>
          <button type="button" className="lu-press" onClick={onSumar} tabIndex={foco} style={boton(btnSecundario)}>Sumarlos</button>
        </div>
      )}
      {vista.noEntendido?.length > 0 && <p style={aviso}>No entendí «{vista.noEntendido.join(' ')}».</p>}

      <div style={sx('display:flex;flex-wrap:wrap;gap:var(--sp-2)')}>
        <button
          type="button"
          className="lu-press"
          onClick={onConfirmar}
          disabled={trabado}
          tabIndex={foco}
          style={{ ...boton(btnPrimario), ...sx('flex:1 1 8rem'), ...(trabado ? apagado : null), ...(pulsado ? apretado : null) }}
        >
          {trabajando && !buscando ? 'Guardando…' : vista.confirmar}
        </button>
        <button type="button" className="lu-press" onClick={onCancelar} disabled={trabajando} tabIndex={foco} style={{ ...boton(btnSecundario), ...sx('flex:1 1 6rem') }}>
          Cancelar
        </button>
      </div>
      {sacar && !vista.motivo && <p style={aviso}>Elegí el motivo.</p>}
    </section>
  )
}

const boton = (base) => ({ ...base, ...sx('min-height:2.75rem;padding:var(--sp-1) var(--sp-3);font-family:inherit') })
const linea = sx('margin:0;font-size:var(--fs-sm);line-height:1.45;overflow-wrap:anywhere')
const aviso = sx('margin:0;font-size:var(--fs-sm);line-height:1.45;color:var(--warning);font-weight:600;overflow-wrap:anywhere')
const apretado = { transform: 'scale(0.96)', outline: '2px solid var(--primary)', outlineOffset: 2 }
