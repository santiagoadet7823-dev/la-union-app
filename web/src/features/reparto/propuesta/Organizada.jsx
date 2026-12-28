import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react'
import { sx } from '../../../lib/sx'
import { apagado, btnPrimario } from '../../../lib/botones'
import { asignarRepartidorMasivo } from '../../repartidor/useEntregas'
import { leerPedidosPorId } from '../asistente/datos'
import { botonBorde, tenue } from './estilos'
import { cuantos } from './propuesta'
import Recorrido from './Recorrido'
import useUso from './useUso'

const MapaPropuesta = lazy(() => import('./MapaPropuesta')
  // Sin esto, un archivo que no baja se lleva la pantalla entera.
  .catch(() => ({ default: () => <p role="alert" style={tenue}>No se pudo cargar el mapa.</p> })))

/**
 * LA PROPUESTA CON EL MÓDULO.
 *
 * props: clave, detalle, filas, repartidores, nombres, aplicar, leerAlDia, onToast
 */
export default function Organizada({ clave, detalle, filas, repartidores, nombres, aplicar, leerAlDia, onToast }) {
  const uso = useUso({
    clave, detalle, filas, nombres, asignar: asignarRepartidorMasivo, aplicar, leerAlDia, leerPedidos: leerPedidosPorId, onToast,
  })
  const [mapa, setMapa] = useState(false)
  const idMapa = useId()
  const idMotivo = useId()
  const porId = new Map(filas.map((p) => [p.id, p]))

  // El botón que se toca desaparece: el foco se lleva a lo que lo reemplaza.
  const destino = useRef(null) // 'resumen' | 'usar' | 'resultado'
  const refResumen = useRef(null)
  const refUsar = useRef(null)
  const refResultado = useRef(null)
  useEffect(() => {
    const ref = { resumen: refResumen, usar: refUsar, resultado: refResultado }[destino.current]
    // El resultado se enfoca cuando ya está, no mientras se asigna.
    if (!ref?.current || (destino.current === 'resultado' && uso.trabajando)) return
    ref.current.focus()
    destino.current = null
  })

  const { deshacible, fuera, hayLibres } = uso
  const n = deshacible.pedidos.length
  const sinElegir = !uso.plan.length

  return (
    <div style={sx('display:flex;flex-direction:column;gap:var(--sp-3);padding:0 var(--sp-3) var(--sp-3)')}>
      <div ref={refResultado} tabIndex={-1} style={sx('display:flex;flex-wrap:wrap;gap:var(--sp-2);align-items:center')}>
        <span role="status" style={sx('flex-basis:100%;font-size:var(--fs-md);font-weight:600;line-height:1.4')}>
          {n > 0 ? `Asignaste ${cuantos(n, 'pedido', 'pedidos')} con esta organización.` : ''}
          {uso.aviso && <span style={sx('display:block;font-weight:400')}>{uso.aviso}</span>}
        </span>
        {n > 0 && (
          <button type="button" className="lu-press" disabled={uso.trabajando} onClick={() => { destino.current = 'resultado'; uso.deshacer() }} style={{ ...botonBorde, ...(uso.trabajando ? apagado : null) }}>
            Deshacer {cuantos(n, 'asignación', 'asignaciones')}
          </button>
        )}
        {deshacible.yaSalieron > 0 && (
          <span style={tenue}>{cuantos(deshacible.yaSalieron, 'pedido ya salió y no se toca', 'pedidos ya salieron y no se tocan')}.</span>
        )}
      </div>

      {uso.problema && (
        <div role="alert" style={sx('padding:var(--sp-2) var(--sp-3);border:1px solid var(--danger);border-radius:var(--r-md);background:var(--danger-tint);font-size:var(--fs-sm);line-height:1.45')}>
          {uso.problema}
        </div>
      )}

      {!hayLibres && <div style={sx('font-size:var(--fs-md);font-weight:600')}>Ya no queda ningún pedido de esta organización para asignar.</div>}
      {fuera.despues > 0 && (
        <div style={tenue}>
          {cuantos(fuera.despues, 'pedido sin repartidor no está', 'pedidos sin repartidor no están')} en esta organización porque {fuera.despues === 1 ? 'entró o cambió' : 'entraron o cambiaron'} después de armarla. {fuera.despues === 1 ? 'Queda' : 'Quedan'} en la lista para asignar a mano.
        </div>
      )}
      {fuera.paraUbicar > 0 && (
        <div style={tenue}>
          {cuantos(fuera.paraUbicar, 'pedido quedó', 'pedidos quedaron')} afuera porque al comercio le falta la ubicación o la zona. {fuera.paraUbicar === 1 ? 'Queda' : 'Quedan'} en la lista para asignar a mano.
        </div>
      )}
      <div style={tenue}>Los km y los tiempos son estimados.</div>

      <ul aria-label="Recorridos" style={sx('margin:0;padding:0;list-style:none;display:grid;grid-template-columns:repeat(auto-fit, minmax(min(19rem, 100%), 1fr));gap:var(--sp-2);align-items:start')}>
        {detalle.recorridos.map((r, i) => (
          <Recorrido
            key={r.numero}
            recorrido={r}
            estado={uso.estado[i]}
            porId={porId}
            conSalida={!!detalle.salida}
            repartidores={repartidores}
            nombreDe={uso.nombreDe}
            elegido={uso.elegidos[r.numero] || ''}
            onElegir={(id) => uso.elegir(r.numero, id)}
            trabado={uso.confirmando || uso.trabajando}
          />
        ))}
      </ul>

      <button type="button" className="lu-press" aria-expanded={mapa} aria-controls={mapa ? idMapa : undefined} onClick={() => setMapa((v) => !v)} style={{ ...botonBorde, alignSelf: 'flex-start' }}>
        {mapa ? 'Ocultar mapa' : 'Ver mapa'}
      </button>
      {mapa && (
        <div id={idMapa}>
          <Suspense fallback={<div role="status" style={tenue}>Cargando el mapa…</div>}>
            <MapaPropuesta recorridos={detalle.recorridos} salida={detalle.salida} />
          </Suspense>
        </div>
      )}

      {hayLibres && (uso.confirmando ? (
        <Resumen
          refTitulo={refResumen}
          plan={uso.plan}
          total={uso.enElPlan}
          quedan={uso.quedan}
          nombreDe={uso.nombreDe}
          trabajando={uso.trabajando}
          onConfirmar={() => { destino.current = 'resultado'; uso.confirmar() }}
          onVolver={() => { destino.current = 'usar'; uso.volver() }}
        />
      ) : (
        <div style={sx('display:flex;flex-wrap:wrap;gap:var(--sp-2);align-items:center')}>
          <button
            ref={refUsar}
            type="button"
            className="lu-press"
            disabled={sinElegir}
            aria-describedby={sinElegir ? idMotivo : undefined}
            onClick={() => { destino.current = 'resumen'; uso.pedirConfirmacion() }}
            style={{ ...btnPrimario, ...sx('padding:var(--sp-2) var(--sp-4);font-family:inherit'), ...(sinElegir ? apagado : null) }}
          >
            Usar esta organización
          </button>
          {sinElegir && (
            <span id={idMotivo} style={{ ...tenue, flex: '1 1 14rem' }}>
              {repartidores.length ? 'Para usarla, elegí el repartidor de al menos un recorrido.' : 'No hay repartidores activos para elegir.'}
            </span>
          )}
        </div>
      ))}
    </div>
  )
}

/** Lo que va a pasar, antes de tocar nada. */
export function Resumen({ refTitulo, plan, total, quedan, nombreDe, trabajando, onConfirmar, onVolver }) {
  const idTitulo = useId()
  return (
    <div role="group" aria-labelledby={idTitulo} style={sx('display:flex;flex-direction:column;gap:var(--sp-2);padding:var(--sp-3);border:1px solid var(--primary);border-radius:var(--r-md)')}>
      <b id={idTitulo} ref={refTitulo} tabIndex={-1} style={sx('font-size:var(--fs-md)')}>
        {total === 0 ? 'La lista cambió: ya no queda ninguno de los elegidos.'
          : total === 1 ? 'Se va a asignar 1 pedido' : `Se van a asignar ${total} pedidos`}
      </b>
      <ul style={sx('margin:0;padding-left:1.25rem;list-style:disc outside;font-size:var(--fs-sm);line-height:1.6;overflow-wrap:anywhere')}>
        {plan.map((t) => (
          <li key={t.idRepartidor}>
            {nombreDe(t.idRepartidor)}: {cuantos(t.pedidos.length, 'pedido', 'pedidos')} ({t.recorridos.length === 1 ? 'recorrido' : 'recorridos'} {t.recorridos.join(' y ')})
          </li>
        ))}
      </ul>
      <div style={tenue}>
        {quedan === 0 ? 'No queda ningún pedido sin repartidor.' : `${quedan === 1 ? 'Queda 1 pedido' : `Quedan ${quedan} pedidos`} sin repartidor.`}
      </div>
      <div style={sx('display:flex;flex-wrap:wrap;gap:var(--sp-2)')}>
        {total > 0 && (
          <button type="button" className="lu-press" disabled={trabajando} onClick={onConfirmar} style={{ ...btnPrimario, ...sx('padding:var(--sp-2) var(--sp-5);font-family:inherit'), ...(trabajando ? apagado : null) }}>
            {trabajando ? 'Asignando…' : 'Confirmar'}
          </button>
        )}
        <button type="button" className="lu-press" disabled={trabajando} onClick={onVolver} style={botonBorde}>Volver</button>
      </div>
    </div>
  )
}
