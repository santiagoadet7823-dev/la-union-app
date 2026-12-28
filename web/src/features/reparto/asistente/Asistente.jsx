import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { sx } from '../../../lib/sx'
import { uid } from '../../../lib/uid'
import { useAuth } from '../../../context/AuthContext'
import { useCatalog } from '../../../context/CatalogContext'
import { useTenant } from '../../../context/TenantContext'
import usePerfilesEquipo from '../../../hooks/usePerfilesEquipo'
import { pedidoCompleto } from '../../pedidos/usePedidos'
import { asignarRepartidorMasivo } from '../../repartidor/useEntregas'
import { crearCharla } from '../../asistente/charla'
import { useDeTienda, useTienda } from '../../asistente/contexto'
import Historial from '../../asistente/Historial'
import { CONSULTAS_DE, destinosDe, sugeridos } from '../../asistente/navegacion'
import { BIENVENIDA_DE_ROL, esPropio, PIE_DE_ROL } from '../../asistente/roles'
import { ladoActual } from '../../asistente/tienda'
import Ventana from '../../asistente/Ventana'
import BotonMicrofono from '../../asistente/voz/BotonMicrofono'
import { cargarPueblos, leerPedidosPorId, registrar } from './datos'
import { crearMotor } from './motor'
import { BOTONES, Conversacion, Entrada } from './PanelAsistente'
import Tarjeta from './Tarjetas'
import useAsistente from './useAsistente'

const ConsolidadoSheet = lazy(() => import('../../pedidos/ConsolidadoSheet'))
const DemoAsistente = lazy(() => import('./DemoAsistente'))

/** La charla y su motor. Viven en la tienda: bajar la ventana no los borra. */
function crearSesion(tienda) {
  const sesion = { pantalla: null, datos: null }
  sesion.motor = crearMotor({
    pantalla: () => sesion.pantalla,
    pueblos: () => cargarPueblos(sesion.pantalla.idEmpresa),
    asignar: asignarRepartidorMasivo,
    leerPedido: pedidoCompleto,
    leerPedidos: leerPedidosPorId,
    registrar,
    uid,
    ahora: () => new Date().toISOString(),
  })
  sesion.charla = crearCharla({ motor: sesion.motor, tienda, datos: () => sesion.datos, registrar, uid })
  return sesion
}

/**
 * EL ASISTENTE DE VERDAD (plan 59): lo que va adentro de la ventana flotante. En Reparto del día
 * contesta y cambia cosas; en las demás pantallas contesta consultas y lleva a donde se le pide (§14).
 * Vendedor y repartidor no tienen Reparto del día: sólo consultan lo suyo (roles.js).
 *
 * props: movil, refBoton (para devolverle el foco al bajar o cerrar)
 */
export default function Asistente({ movil, refBoton }) {
  const tienda = useTienda()
  const abierta = useDeTienda(tienda, (e) => e.ventana === 'abierta')
  const tapada = useDeTienda(tienda, (e) => e.tapado > 0)
  const capa = useDeTienda(tienda, (e) => e.capa)
  const borrador = useDeTienda(tienda, (e) => e.borrador)
  const lado = useDeTienda(tienda, ladoActual)
  const clave = useDeTienda(tienda, (e) => e.lugar?.clave || null)
  const estasEn = useDeTienda(tienda, (e) => e.lugar?.nombre || null)
  const margenIzq = useDeTienda(tienda, (e) => e.lugar?.margenIzq || 0)
  const columnaDerecha = useDeTienda(tienda, (e) => e.lugar?.columnaDerecha || 0)
  const nombres = useDeTienda(tienda, (e) => e.lugar?.nombres)
  const sinBoton = useDeTienda(tienda, (e) => !!e.lugar?.sinBoton)
  const reparto = useDeTienda(tienda, (e) => e.reparto)
  const { perfil, user, rol, permisos } = useAuth()
  const { idEmpresaActiva, esTodas, esOverride } = useTenant()
  const { clientes, productosTodos, loading: cargandoCatalogo } = useCatalog()
  const equipo = usePerfilesEquipo()
  const [consolidado, setConsolidado] = useState(null)
  const [demo, setDemo] = useState(null) // null = nunca abierta
  const [historial, setHistorial] = useState(false) // "Lo que pregunté" en lugar de la charla
  const entrada = useRef(null)
  const fin = useRef(null)
  const caja = useRef(null)
  const [sesion] = useState(() => tienda.sesion(idEmpresaActiva, () => crearSesion(tienda)))

  const quien = perfil?.nombre || ''
  const nombresEquipo = equipo.map((u) => u.nombre)
  // En la hoja del teléfono, lo que abre algo encima la baja primero.
  const despejar = () => { if (movil) tienda.minimizar() }

  // Sin la pantalla a la vista queda la última, sólo para terminar de guardar lo ya confirmado.
  const ultima = tienda.ultimoReparto()
  const vista = reparto || (ultima?.idEmpresa === idEmpresaActiva ? ultima : null)
  sesion.datos = {
    rol, permisos, idEmpresa: esTodas ? null : idEmpresaActiva, idUsuario: user?.id || null,
    esTodas, equipo: nombresEquipo, quien, comercios: clientes, movil,
    esOverride, personas: equipo, productos: productosTodos, cargandoCatalogo,
  }
  sesion.pantalla = {
    idEmpresa: idEmpresaActiva,
    quitados: { filas: [], cargado: false },
    ...vista,
    presente: !!reparto,
    abierto: abierta,
    equipo: nombresEquipo,
    quien,
    abrirPedido: (p) => { despejar(); vista.abrirPedido(p) },
    descargar: (pedidos, meta) => { despejar(); setConsolidado({ pedidos, meta }) },
    enfocarEntrada: () => entrada.current?.focus(),
  }
  const { motor, mensajes, tarjeta, trabajando, buscando } = useAsistente(sesion.motor, sesion.pantalla)
  const enReparto = !!reparto

  // El foco va al campo. Con demora: la hoja se enfoca a sí misma al montar.
  useEffect(() => {
    if (!abierta) return undefined
    const t = setTimeout(() => entrada.current?.focus(), 80)
    return () => clearTimeout(t)
  }, [abierta, movil, capa])

  useEffect(() => {
    if (!abierta) return
    if (historial) {
      if (caja.current) caja.current.scrollTop = 0
      return
    }
    if (movil) fin.current?.scrollIntoView({ block: 'nearest' })
    else if (caja.current) caja.current.scrollTop = caja.current.scrollHeight
    // La respuesta a una consulta queda arriba de la tarjeta: que no quede fuera de la vista.
    if (tarjeta && mensajes[mensajes.length - 1]?.consulta) {
      const respuestas = fin.current?.parentNode.querySelectorAll('[data-consulta]')
      respuestas?.[respuestas.length - 1]?.scrollIntoView({ block: 'nearest' })
    }
  }, [abierta, movil, mensajes.length, !!tarjeta, buscando, historial])

  // Al cerrarse la tarjeta o las opciones se va el botón tocado, y con él el foco: vuelve al campo.
  // En la hoja no, porque abriría el teclado del celular.
  useEffect(() => {
    if (abierta && !movil && !tapada && document.activeElement === document.body) entrada.current?.focus()
  }, [abierta, mensajes, tarjeta, clave, historial])

  const enviar = () => {
    if (!borrador.trim() || trabajando) return
    setHistorial(false)
    if (sesion.charla.enviar(borrador)) tienda.ponerBorrador('')
  }

  // Lo dicho se manda solo. Si justo no se puede, queda escrito, salvo que el campo ya tenga la frase que
  // se llevó a Reparto con un «sí».
  const oir = (texto) => {
    setHistorial(false)
    if (!sesion.charla.enviar(texto, 'voz') && !tienda.leer().borrador) tienda.ponerBorrador(texto)
  }

  // Al bajar o cerrar, el foco vuelve al botón (en el teléfono lo devuelve la hoja).
  const devolverFoco = () => { if (!movil) refBoton?.current?.focus() }

  // En las pantallas con consultas sus botones van en lugar de "Llevame a". Vendedor y repartidor llevan
  // los suyos en todas, y detrás sus otras pantallas.
  const propio = esPropio(rol)
  const consultas = enReparto || propio ? null : CONSULTAS_DE[clave]
  const respuesta = [...mensajes].reverse().find((m) => m.de === 'asistente')
  const aDondeIr = () => sugeridos(destinosDe(rol, permisos, nombres), clave)
  const delPie = respuesta?.opciones?.length ? []
    : propio ? [...PIE_DE_ROL[rol], ...aDondeIr().map((d) => ({ rotulo: `Ir a ${d.nombre}`, clave: d.clave }))]
      : consultas || aDondeIr().map((d) => ({ rotulo: d.nombre, clave: d.clave }))

  const tocar = (b) => {
    setHistorial(false)
    if (enReparto) motor.enviar(b.frase, 'boton', b.rotulo)
    else if (b.escribe) {
      tienda.ponerBorrador(b.escribe)
      entrada.current?.focus()
    } else if (b.manda) sesion.charla.enviar(b.manda, 'boton', b.rotulo)
    else sesion.charla.irA(b.clave)
  }

  // Lo elegido queda escrito para completarlo: no se manda.
  const elegir = (frase) => {
    setHistorial(false)
    tienda.ponerBorrador(frase)
    entrada.current?.focus()
  }

  const conversacion = historial && !esTodas ? (
    <Historial idEmpresa={idEmpresaActiva} idUsuario={user?.id} onElegir={elegir} onVolver={() => setHistorial(false)} />
  ) : (
    <>
      <div style={sx('display:flex;flex-wrap:wrap;justify-content:flex-end;gap:var(--sp-2)')}>
        {!esTodas && <button type="button" className="lu-press" onClick={() => setHistorial(true)} style={enlace}>Lo que pregunté</button>}
        {enReparto && <button type="button" className="lu-press" onClick={() => { despejar(); setDemo(true) }} style={enlace}>Ver la demostración</button>}
      </div>
      {!mensajes.length && !tarjeta && (
        <p style={sx('margin:0 0 var(--sp-2);font-size:var(--fs-sm);line-height:1.45;color:var(--muted)')}>
          {enReparto ? 'Escribí un pueblo, un repartidor o un número de pedido. Antes de cambiar algo te pido confirmar.'
            : propio ? BIENVENIDA_DE_ROL[rol] : clave === 'reparto' && esTodas ? 'Elegí una empresa para ver su reparto.'
              : 'Contesto ventas, pedidos, clientes, precios, el equipo y las zonas, y te llevo a las pantallas de tu menú. Asignar y sacar pedidos se hace en Reparto del día.'}
        </p>
      )}
      <Conversacion mensajes={mensajes} conTarjeta={!!tarjeta} idDeshacer={enReparto ? motor.idDeshacer() : null} onDeshacer={motor.deshacer}>
        {tarjeta && (
          <Tarjeta
            vista={tarjeta}
            trabajando={trabajando}
            buscando={buscando}
            onConfirmar={motor.confirmar}
            onCancelar={motor.cancelar}
            onMotivo={motor.ponerMotivo}
            onSumar={motor.sumarDudosos}
          />
        )}
      </Conversacion>
      <p role="status" style={sx('margin:0;font-size:var(--fs-sm);line-height:1.45;color:var(--muted)')}>{buscando ? 'Buscando…' : ''}</p>
      <div ref={fin} />
    </>
  )
  const pie = (
    <Entrada
      texto={borrador}
      onTexto={tienda.ponerBorrador}
      onEnviar={enviar}
      onBoton={tocar}
      inputRef={entrada}
      trabajando={trabajando}
      botones={enReparto ? (tarjeta ? [] : BOTONES) : delPie}
      titulo={enReparto || consultas || propio ? null : 'Llevame a'}
      ejemplo={enReparto ? undefined : 'Escribí tu consulta'}
      microfono={(
        <BotonMicrofono
          idEmpresa={esTodas ? null : idEmpresaActiva}
          activo={abierta && !tapada}
          deshabilitado={trabajando}
          onTexto={oir}
          onSinMicrofono={() => entrada.current?.focus()}
        />
      )}
    />
  )

  return (
    <>
      <Ventana
        abierta={abierta}
        movil={movil}
        tapada={tapada}
        capa={capa}
        lado={lado}
        margenIzq={margenIzq}
        columnaDerecha={columnaDerecha}
        estasEn={estasEn}
        onMinimizar={() => { tienda.minimizar(); devolverFoco() }}
        onCerrar={() => { tienda.cerrar(); devolverFoco() }}
        onCambiarLado={sinBoton ? null : () => tienda.ponerLado(lado === 'izq' ? 'der' : 'izq')}
        cuerpoRef={caja}
        pie={pie}
      >
        {conversacion}
      </Ventana>
      {consolidado && (
        <Suspense fallback={null}>
          <ConsolidadoSheet
            pedidos={consolidado.pedidos}
            meta={consolidado.meta}
            onCerrar={() => setConsolidado(null)}
            onToast={vista?.onToast}
            nombreRepartidor={vista?.nombres}
            onAbrirPedido={vista?.abrirPedido}
          />
        </Suspense>
      )}
      {demo !== null && (
        <Suspense fallback={null}>
          <DemoAsistente open={demo} onClose={() => setDemo(false)} disponible />
        </Suspense>
      )}
    </>
  )
}

const enlace = sx('min-height:2.75rem;padding:0 var(--sp-1);border:0;background:transparent;color:var(--primary);font-family:inherit;font-size:var(--fs-sm);text-decoration:underline;cursor:pointer')
