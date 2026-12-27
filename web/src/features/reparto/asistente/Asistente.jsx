import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { sx } from '../../../lib/sx'
import { uid } from '../../../lib/uid'
import { useAuth } from '../../../context/AuthContext'
import usePerfilesEquipo from '../../../hooks/usePerfilesEquipo'
import Overlay from '../../../components/Overlay'
import { X } from '../../../components/icons'
import { pedidoCompleto } from '../../pedidos/usePedidos'
import { asignarRepartidorMasivo } from '../../repartidor/useEntregas'
import { cargarPueblos, leerPedidosPorId, registrar } from './datos'
import { Conversacion, Entrada } from './PanelAsistente'
import Tarjeta from './Tarjetas'
import useAsistente from './useAsistente'

const ConsolidadoSheet = lazy(() => import('../../pedidos/ConsolidadoSheet'))

/**
 * EL ASISTENTE DE VERDAD (plan 59): el panel al lado de la lista, o una hoja si no entra. Queda
 * montado aunque esté cerrado, para no perder la conversación ni la tarjeta.
 *
 * props: abierto, onCerrar(), cabe (entra al lado), arriba (alto del encabezado fijo), pantalla
 * (lo que maneja de Reparto del día), onToast, onVerDemo()
 */
export default function Asistente({ abierto, onCerrar, cabe, arriba, pantalla, onToast, onVerDemo }) {
  const { perfil } = useAuth()
  const equipo = usePerfilesEquipo()
  const [texto, setTexto] = useState('')
  const [consolidado, setConsolidado] = useState(null)
  const entrada = useRef(null)
  const fin = useRef(null)
  const caja = useRef(null)

  // En la hoja, lo que abre algo encima la cierra primero.
  const despejar = () => { if (!cabe) onCerrar() }
  const [puertos] = useState(() => ({
    pueblos: () => cargarPueblos(pantalla.idEmpresa),
    asignar: asignarRepartidorMasivo,
    leerPedido: pedidoCompleto,
    leerPedidos: leerPedidosPorId,
    registrar,
    uid,
    ahora: () => new Date().toISOString(),
  }))
  const { motor, mensajes, tarjeta, trabajando } = useAsistente({
    ...pantalla,
    abierto,
    equipo: equipo.map((u) => u.nombre),
    quien: perfil?.nombre || '',
    abrirPedido: (p) => { despejar(); pantalla.abrirPedido(p) },
    descargar: (pedidos, meta) => { despejar(); setConsolidado({ pedidos, meta }) },
    enfocarEntrada: () => entrada.current?.focus(),
  }, puertos)

  // El foco va al campo. Con demora: la hoja se enfoca a sí misma al montar.
  useEffect(() => {
    if (!abierto) return undefined
    const t = setTimeout(() => entrada.current?.focus(), 80)
    return () => clearTimeout(t)
  }, [abierto, cabe])

  useEffect(() => {
    if (!abierto) return
    if (cabe) { if (caja.current) caja.current.scrollTop = caja.current.scrollHeight }
    else fin.current?.scrollIntoView({ block: 'nearest' })
  }, [abierto, cabe, mensajes.length, !!tarjeta])

  // Al cerrarse la tarjeta o las opciones se va el botón tocado, y con él el foco: vuelve al campo.
  // En la hoja no, porque abriría el teclado del celular.
  useEffect(() => {
    if (abierto && cabe && document.activeElement === document.body) entrada.current?.focus()
  }, [abierto, cabe, mensajes, tarjeta])

  const enviar = () => {
    if (!texto.trim() || trabajando) return
    motor.enviar(texto)
    setTexto('')
  }

  const conversacion = (
    <>
      <button type="button" className="lu-press" onClick={() => { despejar(); onVerDemo() }} style={enlace}>Ver la demostración</button>
      {!mensajes.length && !tarjeta && (
        <p style={sx('margin:0 0 var(--sp-2);font-size:var(--fs-sm);line-height:1.45;color:var(--muted)')}>
          Escribí un pueblo, un repartidor o un número de pedido. Antes de cambiar algo te pido confirmar.
        </p>
      )}
      <Conversacion mensajes={mensajes} conTarjeta={!!tarjeta} idDeshacer={motor.idDeshacer()} onDeshacer={motor.deshacer}>
        {tarjeta && (
          <Tarjeta
            vista={tarjeta}
            trabajando={trabajando}
            onConfirmar={motor.confirmar}
            onCancelar={motor.cancelar}
            onMotivo={motor.ponerMotivo}
            onSumar={motor.sumarDudosos}
          />
        )}
      </Conversacion>
      <div ref={fin} />
    </>
  )
  const pie = (
    <Entrada
      texto={texto}
      onTexto={setTexto}
      onEnviar={enviar}
      onBoton={(b) => motor.enviar(b.frase, 'boton', b.rotulo)}
      inputRef={entrada}
      trabajando={trabajando}
      botones={tarjeta ? [] : undefined}
    />
  )

  return (
    <>
      {cabe ? abierto && (
        <aside
          aria-label="Asistente"
          onKeyDown={(ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); onCerrar() } }}
          style={{
            ...sx('flex:0 0 min(22rem, 40%);position:sticky;align-self:flex-start;display:flex;flex-direction:column;box-sizing:border-box;margin:var(--sp-2) var(--sp-2) var(--sp-2) 0;background:var(--surface);border:1px solid var(--line);border-radius:var(--r-lg)'),
            top: `calc(${arriba}px + var(--sp-2))`,
            height: `calc(100vh - ${arriba}px - var(--sp-4))`,
          }}
        >
          <div style={sx('flex:none;display:flex;align-items:center;justify-content:space-between;gap:var(--sp-2);padding:var(--sp-1) var(--sp-1) var(--sp-1) var(--sp-3);border-bottom:1px solid var(--line)')}>
            <h2 style={sx('margin:0;font-size:var(--fs-lg)')}>Asistente</h2>
            <button type="button" className="lu-press" onClick={onCerrar} aria-label="Cerrar el asistente" style={cerrar}><X /></button>
          </div>
          <div ref={caja} style={sx('flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:var(--sp-2) var(--sp-3)')}>{conversacion}</div>
          <div style={sx('flex:none;padding:var(--sp-3);border-top:1px solid var(--line)')}>{pie}</div>
        </aside>
      ) : (
        <Overlay open={abierto} onClose={onCerrar} variant="sheet" alto="medio" title="Asistente" footer={pie}>
          {conversacion}
        </Overlay>
      )}
      {consolidado && (
        <Suspense fallback={null}>
          <ConsolidadoSheet
            pedidos={consolidado.pedidos}
            meta={consolidado.meta}
            onCerrar={() => setConsolidado(null)}
            onToast={onToast}
            nombreRepartidor={pantalla.nombres}
            onAbrirPedido={pantalla.abrirPedido}
          />
        </Suspense>
      )}
    </>
  )
}

const cerrar = sx('flex:none;display:grid;place-items:center;width:2.75rem;height:2.75rem;border:0;border-radius:var(--r-sm);background:transparent;color:var(--muted);cursor:pointer')
const enlace = sx('display:block;margin-left:auto;min-height:2.75rem;padding:0 var(--sp-1);border:0;background:transparent;color:var(--primary);font-family:inherit;font-size:var(--fs-sm);text-decoration:underline;cursor:pointer')
