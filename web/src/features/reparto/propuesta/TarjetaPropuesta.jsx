import { useId, useState } from 'react'
import { sx } from '../../../lib/sx'
import { fmtHora } from '../../../lib/format'
import { ChevronDown, ChevronRight } from '../../../components/icons'
import BotonVentas from '../../informes/BotonVentas'
import { tenue } from './estilos'
import Organizada from './Organizada'
import { cuantos, guardarPlegada, leerPlegada } from './propuesta'
import Silueta from './Silueta'

/**
 * EL REPARTO ORGANIZADO, arriba de la lista de Hoy (plan 63). Sin el módulo es una oferta junto al dibujo borroso;
 * con el módulo, los recorridos. Cuál de las dos lo decide la base: sin el módulo no manda el detalle.
 *
 * props: propuesta (`propuesta_de_reparto`), clave, idUsuario, filas, repartidores, nombres, aplicar, leerAlDia, onToast
 */
export default function TarjetaPropuesta({ propuesta, clave, idUsuario, filas, repartidores, nombres, aplicar, leerAlDia, onToast }) {
  const [plegada, setPlegada] = useState(() => leerPlegada(idUsuario))
  const idCuerpo = useId()
  const { modulo, contratado, silueta, detalle, armado_ts: armado } = propuesta
  const conModulo = modulo === true && !!detalle
  const oferta = !conModulo && !plegada
  const cantidades = `${cuantos(silueta.recorridos, 'recorrido', 'recorridos')}, ${cuantos(silueta.comercios, 'comercio', 'comercios')}.`

  function alternar() {
    setPlegada(!plegada)
    guardarPlegada(idUsuario, !plegada)
  }

  return (
    <section aria-label="Reparto organizado" style={sx('flex:none;background:var(--surface);border:1px solid var(--line);border-radius:var(--r-lg)')}>
      <div style={oferta ? conDibujo : undefined}>
        <div style={oferta ? columnaTexto : undefined}>
          <h3 style={sx('margin:0')}>
            <button
              type="button"
              className="lu-press"
              aria-expanded={!plegada}
              aria-controls={plegada ? undefined : idCuerpo}
              onClick={alternar}
              style={sx('display:flex;width:100%;min-height:2.75rem;align-items:center;gap:var(--sp-2);padding:var(--sp-3);border:0;background:transparent;color:var(--text);font-family:inherit;text-align:left;cursor:pointer')}
            >
              <span style={sx('flex:1;min-width:0;display:flex;flex-direction:column;gap:2px')}>
                <span style={sx('font-size:var(--fs-lg);font-weight:600;line-height:1.3')}>
                  {conModulo ? 'Reparto organizado' : 'Tu reparto de hoy ya está organizado'}
                </span>
                <span style={{ ...tenue, fontWeight: 400 }}>
                  {conModulo && armado ? `Armado a las ${fmtHora(armado)}. ${cantidades}` : cantidades}
                </span>
              </span>
              <span aria-hidden="true" style={sx('flex:none;display:grid')}>
                {plegada ? <ChevronRight size={16} color="var(--muted)" /> : <ChevronDown size={16} color="var(--muted)" />}
              </span>
            </button>
          </h3>
          {!plegada && (
            <div id={idCuerpo}>
              {/* Sólo le llega así al superadmin (db/135). */}
              {conModulo && contratado === false && (
                <div style={{ ...tenue, padding: '0 var(--sp-3) var(--sp-3)' }}>
                  La ves completa por ser superadmin. La empresa no tiene el módulo: su gente la ve borrosa.
                </div>
              )}
              {!conModulo && (
                <div style={sx('display:flex;flex-direction:column;align-items:flex-start;gap:var(--sp-2);padding:0 var(--sp-3) var(--sp-3)')}>
                  <div style={sx('font-size:var(--fs-md);line-height:1.45')}>
                    Con el servicio ves cada recorrido con sus paradas en orden y lo asignás a quien lo reparte.
                  </div>
                  <BotonVentas pedido="el reparto organizado" />
                </div>
              )}
              {conModulo && (filas ? (
                <Organizada
                  clave={clave}
                  detalle={detalle}
                  filas={filas}
                  repartidores={repartidores}
                  nombres={nombres}
                  aplicar={aplicar}
                  leerAlDia={leerAlDia}
                  onToast={onToast}
                />
              ) : (
                <div style={{ ...tenue, padding: '0 var(--sp-3) var(--sp-3)' }}>Para asignar hace falta la lista de pedidos del día.</div>
              ))}
            </div>
          )}
        </div>
        {oferta && <Silueta rutas={silueta.rutas} />}
      </div>
    </section>
  )
}

// Depende del ancho de la tarjeta y no de la ventana: con lugar van lado a lado; si no entran, `wrap-reverse`
// deja el dibujo arriba y el texto abajo.
const conDibujo = sx('display:flex;flex-wrap:wrap-reverse')
const columnaTexto = sx('flex:1 1 19rem;min-width:0')
