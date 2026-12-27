import { useId } from 'react'
import { sx } from '../../../lib/sx'
import { PildoraEstado } from '../../../components/ui'
import { ChevronDown, ChevronRight } from '../../../components/icons'
import {
  diaCorto, diaDeReparto, elegibleReparto, etapaDe, ETAPAS, nombreZona, resumenRepartidores, sinFecha,
} from '../etapas'

/**
 * UNA ZONA: su renglón y, abierta, sus pedidos. La casilla y el botón son hermanos.
 *
 * props: grupo, abierta, onAlternar(), seleccion (Set), onMarcar(ids, si), onPedido(p),
 * nombres (Map id → nombre), puedeAsignar, conDia (muestra para qué día era), margen (lugar que
 * ocupa abajo la barra de asignar, para que no tape lo enfocado), sacados (Map id → motivo de los
 * sacados del reparto de ese día)
 */
export default function ZonaReparto({ grupo, abierta, onAlternar, seleccion, onMarcar, onPedido, nombres, puedeAsignar, conDia, margen, sacados }) {
  const idLista = useId()
  const nombre = nombreZona(grupo.zona)
  const elegibles = grupo.pedidos.filter(elegibleReparto).map((p) => p.id)
  const marcados = elegibles.filter((id) => seleccion.has(id)).length
  const resumen = resumenRepartidores(grupo, nombres)
  const quien = resumen.length === 1
    ? resumen[0].nombre || 'sin repartidor'
    : resumen.map((r) => `${r.nombre || 'sin repartidor'} ${r.n}`).join(' · ')
  const n = grupo.pedidos.length

  return (
    <li style={sx('margin-bottom:var(--sp-2);background:var(--surface);border:1px solid var(--line);border-radius:var(--r-lg)')}>
      <div style={sx('display:flex;align-items:stretch')}>
        {puedeAsignar && (elegibles.length ? (
          <Casilla
            marcada={marcados === elegibles.length}
            parcial={marcados > 0 && marcados < elegibles.length}
            onCambio={() => onMarcar(elegibles, marcados !== elegibles.length)}
            etiqueta={`Elegir los pedidos de ${nombre} que se pueden asignar`}
            margen={margen}
          />
        ) : <span aria-hidden="true" style={hueco} />)}
        <h3 style={sx('margin:0;flex:1;min-width:0;display:flex')}>
          <button
            type="button"
            className="lu-press"
            aria-expanded={abierta}
            aria-controls={abierta ? idLista : undefined}
            onClick={onAlternar}
            style={{ ...boton, ...sx('align-items:center;gap:var(--sp-2);padding:var(--sp-2) var(--sp-3) var(--sp-2) var(--sp-1)'), paddingLeft: puedeAsignar ? 'var(--sp-1)' : 'var(--sp-3)', scrollMarginBottom: margen }}
          >
            <span style={sx('flex:1;min-width:0;display:flex;flex-direction:column;gap:2px')}>
              <span style={sx('display:flex;flex-wrap:wrap;column-gap:var(--sp-3);align-items:baseline')}>
                <span style={sx('font-size:var(--fs-md);font-weight:600;overflow-wrap:anywhere')}>{nombre}</span>
                <span style={sx('font-family:var(--font-mono);font-size:var(--fs-sm);color:var(--muted)')}>{n} {n === 1 ? 'pedido' : 'pedidos'}</span>
              </span>
              <span style={sx('font-size:var(--fs-sm);font-weight:400;color:var(--muted);overflow-wrap:anywhere')}>{quien}</span>
            </span>
            <span aria-hidden="true" style={sx('flex:none;display:grid')}>
              {abierta ? <ChevronDown size={16} color="var(--muted)" /> : <ChevronRight size={16} color="var(--muted)" />}
            </span>
          </button>
        </h3>
      </div>
      {abierta && (
        <ul id={idLista} style={sx('margin:0;padding:0;list-style:none')}>
          {grupo.pedidos.map((p) => (
            <FilaPedido
              key={p.id}
              p={p}
              marcado={seleccion.has(p.id)}
              onMarcar={onMarcar}
              onPedido={onPedido}
              repartidor={p.id_repartidor ? nombres.get(p.id_repartidor) || 'Sin nombre' : null}
              puedeAsignar={puedeAsignar}
              conDia={conDia}
              margen={margen}
              sacado={sacados?.get(p.id)}
            />
          ))}
        </ul>
      )}
    </li>
  )
}

function FilaPedido({ p, marcado, onMarcar, onPedido, repartidor, puedeAsignar, conDia, margen, sacado }) {
  const elegible = elegibleReparto(p)
  const etapa = ETAPAS.find((e) => e.k === etapaDe(p))
  const numero = p.numero ? `#${p.numero}` : 'sin número'
  const comercio = p.comercio?.name || 'Comercio dado de baja'
  return (
    <li style={sx('display:flex;align-items:stretch;border-top:1px solid var(--line)')}>
      {puedeAsignar && (elegible ? (
        <Casilla marcada={marcado} onCambio={() => onMarcar([p.id], !marcado)} etiqueta={`Elegir el pedido ${numero} de ${comercio}`} margen={margen} />
      ) : <span aria-hidden="true" style={hueco} />)}
      <button
        type="button"
        className="lu-press"
        onClick={() => onPedido(p)}
        style={{ ...boton, ...sx('flex-direction:column;gap:3px;padding:var(--sp-2) var(--sp-3) var(--sp-2) var(--sp-1)'), paddingLeft: puedeAsignar ? 'var(--sp-1)' : 'var(--sp-3)', scrollMarginBottom: margen }}
      >
        <span style={sx('display:flex;flex-wrap:wrap;column-gap:var(--sp-2);align-items:baseline;overflow-wrap:anywhere')}>
          <span style={sx('font-family:var(--font-mono);font-size:var(--fs-xs);color:var(--faint)')}>{numero}</span>
          <span style={sx('font-size:var(--fs-md);font-weight:600')}>{comercio}</span>
        </span>
        <span style={sx('font-size:var(--fs-sm);color:var(--muted);overflow-wrap:anywhere')}>
          {p.comercio?.loc || 'sin localidad'} · {p.nombreVendedor ? `vende ${p.nombreVendedor}` : 'sin vendedor'}
        </span>
        <span style={sx('display:flex;flex-wrap:wrap;gap:var(--sp-1) var(--sp-2);align-items:center;font-size:var(--fs-sm);color:var(--muted)')}>
          {etapa && <PildoraEstado tipo={etapa.tono || 'neutro'}>{etapa.rotulo}</PildoraEstado>}
          <span style={sx('overflow-wrap:anywhere')}>{repartidor ? `reparte ${repartidor}` : 'sin repartidor'}</span>
          {sacado && <span style={sx('color:var(--warning);font-weight:600')}>Sacado: {sacado}</span>}
          {sinFecha(p) && <span style={sx('padding:0 var(--sp-1);border:1px dashed var(--line2);border-radius:var(--r-sm);font-size:var(--fs-xs)')}>sin fecha</span>}
          {conDia && <span>para el {diaCorto(diaDeReparto(p))}</span>}
          {puedeAsignar && !elegible && <span>no se reasigna</span>}
        </span>
      </button>
    </li>
  )
}

function Casilla({ marcada, parcial = false, onCambio, etiqueta, margen }) {
  return (
    <label style={{ ...hueco, ...sx('display:grid;place-items:center;cursor:pointer') }}>
      <input
        type="checkbox"
        // `indeterminate` no es un atributo: se pone a mano en cada dibujo.
        ref={(el) => { if (el) el.indeterminate = parcial }}
        checked={marcada}
        onChange={onCambio}
        aria-label={etiqueta}
        style={{ ...sx('width:20px;height:20px;margin:0;accent-color:var(--primary);cursor:pointer'), scrollMarginBottom: margen }}
      />
    </label>
  )
}

const hueco = sx('flex:none;width:44px;min-height:44px')
const boton = sx('display:flex;flex:1;min-width:0;min-height:44px;border:0;background:transparent;color:var(--text);font-family:inherit;text-align:left;cursor:pointer')
