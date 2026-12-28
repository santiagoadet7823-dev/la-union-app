import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useTheme } from '../../context/ThemeContext'
import { useAuth, identidadVisible } from '../../context/AuthContext'
import { useTenant } from '../../context/TenantContext'
import { useCatalog } from '../../context/CatalogContext'
import { colorPorId, tintaTransporte } from '../../lib/colors'
import useTramosTransporte from '../../hooks/useTramosTransporte'
import { glassBlur } from '../../lib/glass'
import { hoyStr } from '../../lib/format'
import { calcularDwells } from './dwells'
import { construirFines, construirHitosTransporte, construirInicios, construirLeaflet, construirTrails, hayVelocidadesDeReparto, limpiarPorUsuario, totalDescartados } from './trazos'
import useSnapConectores from './useSnapConectores'
import MetricasEquipo, { kmDeTrazo, metricasParadas } from './MetricasEquipo'
import { apilarAtras } from '../../services/atras'
import { GESTION_TITLES } from '../../lib/gestion'
import { etiquetaRol } from '../../lib/roles'
import useEquipoEnVivo from '../../hooks/useEquipoEnVivo'
import useRecorridosDelDia, { textoDeErrorRecorridos } from '../../hooks/useRecorridosDelDia'
import useEmpresaBase from '../../hooks/useEmpresaBase'
import useAlertasEquipo from '../../hooks/useAlertasEquipo'
import AlertasEquipo from '../../components/AlertasEquipo'
import LeafletMap from '../../components/LeafletMap'
import BtnInmersivo from '../../components/BtnInmersivo'
import Logo from '../../components/Logo'
import { useAltoMedido } from '../../hooks/useAltoMedido'
import HaceSegundos from '../../components/HaceSegundos'
import EstadoEquipo from './components/EstadoEquipo'
import BurbujasEquipo from './components/BurbujasEquipo'
import BurbujasParadas from './components/BurbujasParadas'
import RailMapa, { RAIL_W } from './components/RailMapa'
import TarjetaPin from './components/TarjetaPin'
import GestionHost from '../../components/GestionHost'
import DespachoGestion from './components/DespachoGestion'
import ListaGestion from './components/ListaGestion'
import MenuCuenta from '../perfil/MenuCuenta'
import { NavInferior } from '../../components/ui'
import { Alerta, AlertaCirculo, Check, Dashboard, Equipo, Gestion, Mapa } from '../../components/icons'

// Las vistas de gestión (Clientes, Zonas, Catálogo, …) se despachan desde un módulo compartido con
// SupervisionDesktop y PanelDireccion: acá solo se dice CUÁL abrir, no cómo construirla (regla 31).
import InvitarModal from '../../components/InvitarModal'
import useCapaCartera from './useCapaCartera'
import LeyendaCartera from './components/LeyendaCartera'
import TarjetaComercio from './components/TarjetaComercio'
import { useLugarAsistente, useTapaAsistente } from '../asistente/contexto'
const NuevoCliente = lazy(() => import('../catalog/NuevoCliente'))
const NuevoProducto = lazy(() => import('../catalog/NuevoProducto'))
// Mi perfil y Cambiar contraseña los abre el menú de cuenta único (perfil/MenuCuenta, 01/10/2026).
// Pulso de ventas con gráficos (16/09/2026): el mismo módulo que PanelDireccion y la consola de
// PC, en su layout compacto. Lazy: sólo baja al abrir el sheet, y la librería de gráficos aparte.
const DashboardEquipo = lazy(() => import('../dashboard/DashboardEquipo'))

/**
 * Pantalla de SUPERVISIÓN MÓVIL (full-screen, nativa / APK). Implementa el diseño
 * del handoff (SupervisionMovil.dc.html): mapa a pantalla completa como capa base y
 * "chrome" de vidrio flotando encima (header, chips, bottom-nav, bottom-sheet).
 *
 * La ve el ENCARGADO (supervisor operativo) y los gestores (admin/superadmin) en el APK. En web un
 * gestor no llega acá: en PC va a `SupervisionDesktop` y en celular al `PanelDireccion`.
 *
 * El "mapa principal" muestra los RECORRIDOS del día (trazos por persona) + los
 * móviles en vivo como pines. Datos reales por empresa (RLS aísla el tenant).
 *
 * props:
 *   - role         'encargado' | 'admin' | 'superadmin'
 *   - onIrAJornada () => void | null   (solo encargado: volver a "Mi jornada")
 *
 * Las funciones de gestión (Clientes, Zonas, Catálogo, Faltante, Invitar, Usuarios,
 * Empresas) se abren NATIVAS desde el destino "Gestión" de la barra (antes, el botón "Menú"; GestionHost). Ya no se navega al
 * AdminView de escritorio (PWA) desde la APK.
 */
const initials = (n) => (n || '?').split(' ').map((w) => w[0]).filter(Boolean).join('').slice(0, 2).toUpperCase()

// Métricas del chrome flotante. Antes vivían como literales sueltos (56/64/70/72/84/86/142)
// repetidos en 9 calc() con env(safe-area-*). Los offsets se expresan RELATIVOS a estas
// constantes para que el layout siga siendo coherente si cambia el alto del header/nav.
const NAV_H = 56    // alto de la bottom-nav (sin safe-area)
const HEADER_H = 56 // alto del header glass (sin safe-area)
const PIN_ZOOM_KEY = 'lu-pin-zoom' // tamaño elegido para la tarjeta del pin (1 | 1.5)
const safeTop = (px) => `calc(${px}px + env(safe-area-inset-top))`
const safeBottom = (px) => `calc(${px}px + env(safe-area-inset-bottom))`

// 🩸 PRESUPUESTO DE VIDRIO (01/10/2026, brief v2 §2.5 y hoja 10a): como máximo DOS capas con
// `backdrop-filter` por pantalla, y solo sobre el mapa. Este archivo llegó a tener ~10 (`...glass`
// en el header, la barra de abajo, el panel de cuenta, el menú "+", el aviso de GPS, los tres
// estados del mapa, el popover de fecha y el toast) y además cada botón del rail traía el suyo
// (RailMapa): el efecto más caro que hay en un Samsung de gama baja, multiplicado (regla 28 y el
// bug del 20/07/2026). Ahora el vidrio queda en el HEADER y nada más; todo lo demás es superficie
// plana (--surface + borde --line; la sombra solo existe en Claro porque --shadow es `none` en
// Oscuro). Si algo nuevo necesita vidrio, se cuenta contra este presupuesto.
const glass = glassBlur
const plano = { background: 'var(--surface)', border: '1px solid var(--line)', boxShadow: 'var(--shadow)' }


// Acciones de gestión que abren en pantalla nativa (GestionHost) desde el destino "Gestión" (lista agrupada, ListaGestion).
// Reemplazan al viejo "Panel de gestión" (AdminView / PWA). Gate por rol: Usuarios solo
// admin/superadmin; Empresas solo superadmin; el resto para todo gestor (incl. encargado).

export default function SupervisionMovil({ role = 'encargado', onIrAJornada = null }) {
  const { theme, isDark } = useTheme()
  const { perfil, user, idEmpresa } = useAuth()
  const { nombres, fotos, roles, plantel, movers, gpsOff, mqttOn } = useEquipoEnVivo()
  // 🚨 SCOPE de LECTURA (regla 11): todo lo que CONSULTA usa `idEmpresaActiva`; la escritura de
  // GPS sigue clavada a `useAuth().idEmpresa` en GpsContext, que esta pantalla no toca.
  const { idEmpresaActiva, empresasDisponibles, setEmpresaActiva, esOverride, nombreActiva } = useTenant()
  const base = useEmpresaBase(idEmpresaActiva) // dónde abre el mapa (depósito de la empresa)
  // Incidentes abiertos del equipo (los abre el cron `alertas-equipo`, acá solo se leen).
  const avisos = useAlertasEquipo()
  // Destino de la barra inferior (01/10/2026): 'mapa' | 'equipo' | 'dash' | 'gestion'.
  const [section, setSection] = useState('mapa')
  const [filter, setFilter] = useState(null)     // null | 'v' | 'r'
  const [pinId, setPinId] = useState(null)
  const [foco, setFoco] = useState(null)         // { id, nonce } — usuario a enfocar en el mapa
  const [acctOpen, setAcctOpen] = useState(false)
  const [toast, setToast] = useState(null)
  const [syncing, setSyncing] = useState(false)
  // 🩸 PRENDIDO POR DEFECTO desde el 03/08/2026 (antes arrancaba en crudo). Con un motor por modo
  // (ALGO 8) el snap ya cubre el día entero y no solo las caminatas, así que el trazo que se abre
  // es el que sigue la calle. Apagarlo devuelve el rastro crudo en un toque, y sigue siendo el que
  // hay que mirar para discutir un dato: el pegado es una reconstrucción plausible, no la medición.
  /* 🩸 APAGADAS POR DEFECTO (18/08/2026): `calcularDwells` cuesta ~250 ms por persona-día y con el
     equipo entero son ~2,5 s de hilo principal mientras el mapa se pinta. Ver SupervisionDesktop. */
  const [dwellOn, setDwellOn] = useState(false)
  // Hitos de velocidad del reparto: apagados por defecto, se prenden desde el rail (01/10/2026).
  const [velocidadOn, setVelocidadOn] = useState(false)
  // Cartel de parada AMPLIADO (índice dentro de `dwells`) o null. Uno a la vez, y NO se persiste
  // —a diferencia de `pinK`—: ampliar una parada es el gesto de "mirá ésta", no una preferencia
  // que alguien quiera encontrarse mañana. Se limpia solo al cambiar de día o de filtro, porque
  // ahí el índice ya no apunta a la misma parada.
  const [dwellSel, setDwellSel] = useState(null)
  const [fitDone, setFitDone] = useState(false)  // encuadrar el mapa solo la 1ª vez
  const [fecha, setFecha] = useState(hoyStr)      // día visualizado en el mapa (default hoy)
  const [gestion, setGestion] = useState(null)   // vista de gestión abierta (Clientes, Zonas, …) o null
  const [modalCliente, setModalCliente] = useState(false)
  const [modalProducto, setModalProducto] = useState(false)
  const [datePop, setDatePop] = useState(false)  // fallback: popover con el <input date> inline
  const [inmersivo, setInmersivo] = useState(false) // mapa a pantalla completa, sin chrome
  // SEGUIMIENTO: id de la persona a la que la cámara se queda pegada, o null.
  //
  // Es el SEGUNDO zoom del mapa, distinto del que ya había: tocar una burbuja encuadra TODO el
  // recorrido del día (`foco`), esto va a donde la persona está AHORA y se mueve con ella. Se
  // suelta tocando el botón de nuevo o arrastrando el mapa (LeafletMap escucha `dragstart`).
  const [seguirId, setSeguirId] = useState(null)
  // Sello del ÚLTIMO enganche pedido a mano (ver `alternarSeguir`). Viaja en `seguir.nonce`.
  const [seguirNonce, setSeguirNonce] = useState(0)
  // Escala de la tarjeta del pin: 1 (como siempre) o 1,5. Se PERSISTE porque no es una
  // preferencia del momento: el que necesita el tamaño grande lo necesita todos los días.
  // Leer 14,5 px a un brazo de distancia, con sol de frente y el teléfono en una mano, no se
  // puede — de ahí el pedido (28/07/2026).
  const [pinK, setPinK] = useState(() => {
    try { return localStorage.getItem(PIN_ZOOM_KEY) === '1.5' ? 1.5 : 1 } catch (_) { return 1 }
  })
  const toastRef = useRef(null)
  const dateRef = useRef(null)                   // <input type="date"> oculto (picker nativo)

  const esHoy = fecha === hoyStr()

  // ---- Recorridos del día elegido (trazos por persona). Auto-refresh incremental solo si es hoy. ----
  const { byUser: byUserCrudo, reload: recargarPosiciones, error: recorridosError, updatedAt: recorridosAt } = useRecorridosDelDia(fecha, idEmpresaActiva, true) // rol SIEMPRE (01/10/2026): con `esHoy` el historial venía sin rol y ni el chip Vend./Rep. ni la velocidad del reparto funcionaban en días pasados

  // 🩸 EL RECORRIDO SE LIMPIA UNA SOLA VEZ Y DE ACÁ SALE TODO (30/07/2026): trazos, km, paradas y
  // el resumen del pin. Si alguna de esas cuatro leyera `byUserCrudo`, contaría un recorrido que
  // no existió — y es exactamente lo que pasaba: el 29/07 un vendedor figuraba con **524,8 km**
  // porque cuatro fixes falsos lo mandaban 127 km al norte y lo traían de vuelta. Su día real
  // fueron 17,9 km. Ver `limpiarTrazo` en lib/geo.js para el detalle de los dos filtros.
  //
  // `segmentos` (para dibujar) y `points` (para medir) salen de la MISMA pasada a propósito: son
  // dos vistas del mismo recorrido limpio, no dos cálculos que se puedan desincronizar.
  const byUser = useMemo(() => limpiarPorUsuario(byUserCrudo), [byUserCrudo])

  // Los descartes se REPORTAN. Un filtro silencioso que empieza a comerse puntos buenos es
  // indistinguible de uno que funciona bien; con esto queda el rastro en consola para poder
  // contrastarlo contra la base. Va en efecto y no en el memo para no loguear dos veces en StrictMode.
  const descartados = useMemo(() => totalDescartados(byUser), [byUser])
  useEffect(() => {
    if (descartados) console.info(`[recorridos] ${fecha}: ${descartados} punto(s) descartados por salto imposible`)
  }, [descartados, fecha])

  // Cartera geolocalizada → capa de contexto en el mapa (toggle). Memoizada: referencia estable
  // entre ticks para que LeafletMap no la redibuje cada segundo.
  const { clientes: cartera, zonas } = useCatalog()
  // Capa de cartera: apagada → por zona → por estado de hoy. Ver `useCapaCartera`.
  // Con una persona enfocada la capa es SU cartera (18/09/2026) — salvo un repartidor, que no tiene
  // cartera: seguirlo con la capa vacía sería un bug nuevo, así que para él se sigue dibujando todo.
  const focoCartera = foco?.id && roles[foco.id] !== 'repartidor' ? foco.id : null
  const { modoClientes, alternarClientes, clientMarkers, clientesCount, conteoEstado, zonasEnMapa, sinUbicar: sinUbicarCartera, comercioSel, elegirComercio, soltarComercio } =
    useCapaCartera({ cartera, zonas, idEmpresa: idEmpresaActiva, fecha, isDark, focoId: focoCartera })

  // Conectores de hueco largo (Edge Function `snap-recorridos`). Hasta el 13/09/2026 esto era un
  // `setInterval` de 60 s que la invocaba también mirando días pasados; ahora se pide sólo cuando
  // aparece un hueco candidato — ver useSnapConectores.js. Falla suave → recta.
  const snapped = useSnapConectores({ byUser, fecha, idEmpresa: idEmpresaActiva })
  // Encuadrar el mapa solo la primera vez que hay datos; después se preserva el zoom/pan.
  useEffect(() => {
    if (fitDone) return
    if (Object.keys(byUser).length || Object.keys(movers).length) setFitDone(true)
  }, [byUser, movers, fitDone])
  // El "hace Xs" en vivo ya NO se refresca desde acá. Antes había un setInterval de 1 s
  // que hacía tick() sobre este componente y re-renderizaba el árbol entero (header,
  // rail, bottom-nav y el sheet completo) una vez por segundo, compitiendo con las
  // animaciones. Ahora cada etiqueta se refresca sola: ver components/HaceSegundos.jsx.
  useEffect(() => () => clearTimeout(toastRef.current), [])
  // La versión nativa del APK (App.getInfo) ya no se pide acá: la muestra el menú de cuenta único,
  // junto con el estado de la OTA que este panel no mostraba (perfil/MenuCuenta).

  function showToast(m) {
    clearTimeout(toastRef.current)
    setToast(m)
    toastRef.current = setTimeout(() => setToast(null), 2600)
  }

  const esRep = (rol) => rol === 'repartidor'
  const pasaFiltro = (rol) => !filter || (filter === 'r' ? esRep(rol) : !esRep(rol))

  const moversArr = Object.values(movers)
  const moversFil = moversArr.filter((m) => pasaFiltro(m.rol))
  const vendCount = moversArr.filter((m) => !esRep(m.rol)).length
  const repCount = moversArr.filter((m) => esRep(m.rol)).length

  // Click en una persona (lista del dashboard o del informe de estado) → cerrar el sheet,
  // volver al mapa y encuadrar SU recorrido del día. Si no tiene recorrido, cae a su
  // posición en vivo; si no hay ninguna, avisa. El nonce fuerza el re-enfoque aunque sea
  // el mismo usuario.
  const enfocarUsuario = useCallback((id) => {
    setSection('mapa')
    setPinId(id)
    setFoco({ id, nonce: Date.now() })
    // 🩸 Enfocar a OTRO suelta el seguimiento (03/08/2026). El foco hace un `flyToBounds` de 0,6 s
    // sobre el recorrido de la persona nueva, pero el seguimiento mueve la cámara EN CADA FRAME
    // desde adentro de la animación del pin (`alFrame` → `panTo`): el primer frame del que se venía
    // siguiendo cancelaba el vuelo, así que tocar a alguien no llevaba el mapa a su recorrido.
    // Pedir ver el recorrido de otro ES dejar de estar pegado al anterior; mismo criterio que
    // arrastrar el mapa, que ya lo suelta (LeafletMap escucha `dragstart`).
    setSeguirId((s) => (s && id && s !== id ? null : s))
  }, [])

  /**
   * Ir a una parada (click en `BurbujasParadas`): abre su cartel en el mapa y vuela hasta ella.
   *
   * 🩸 SIEMPRE selecciona y SIEMPRE vuela — sin toggle. La alternativa (que tocar la abierta la
   * cierre) deja el gesto ambiguo: la burbuja dice "tocar para ir", y que a veces vaya y a veces
   * cierre es justo lo que hace que uno no sepa qué esperar. El cartel se cierra tocándolo en el
   * mapa, que es lo que `onDwellClick` ya hace.
   *
   * El `nonce` nuevo en cada toque es lo que permite volver a la MISMA parada dos veces (regla 41).
   *
   * Y suelta el seguimiento en vivo por el mismo motivo que `enfocarUsuario`: el seguimiento mueve
   * la cámara en cada frame desde adentro de la animación del pin, así que cancelaría el vuelo
   * antes de que llegue.
   */
  const irAParada = useCallback((i, d) => {
    setDwellSel(i)
    setSeguirId(null)
    setFoco((f) => ({ id: f?.id || d.id, nonce: Date.now(), points: [{ lat: d.lat, lng: d.lng }] }))
  }, [])

  // Puntos a encuadrar para el usuario enfocado: su recorrido (byUser) o, si no tiene, su
  // último punto en vivo (movers). El toast de "sin recorrido" se dispara en un efecto aparte
  // para no correr efectos secundarios dentro del render.
  const focusData = useMemo(() => {
    if (!foco) return null
    // 🩸 Puntos EXPLÍCITOS: es el camino de "ir a esta parada" (`BurbujasParadas`). Va primero
    // porque para una parada no hay que encuadrar el recorrido entero sino volar a un punto —
    // `LeafletMap` ya distingue el caso de un solo punto y hace `flyTo` con zoom mínimo 16.
    // Sin esto habría que duplicar el efecto de cámara acá afuera, y `focus` existe justo para
    // que la cámara la maneje un solo lugar (regla 41: el enganche es un EVENTO, no una coordenada).
    if (foco.points) return { points: foco.points, nonce: foco.nonce }
    const pts = byUser[foco.id]?.points
    if (pts && pts.length) return { points: pts, nonce: foco.nonce }
    const mv = movers[foco.id]
    if (mv) return { points: [{ lat: mv.lat, lng: mv.lng }], nonce: foco.nonce }
    return { points: [], nonce: foco.nonce }
  }, [foco, byUser, movers])

  // A quién centrar/seguir: el enfocado si hay uno, si no el móvil con la señal MÁS FRESCA.
  //
  // El fallback importa: sin nadie seleccionado el botón igual tiene que hacer algo útil, y "el que
  // acaba de reportar" es lo más cerca de "lo que está pasando ahora" que se puede elegir solo.
  const objetivoSeguir = useMemo(() => {
    const cand = foco?.id ? movers[foco.id] : null
    if (cand) return { id: foco.id, lat: cand.lat, lng: cand.lng, ts: cand.ts }
    let mejor = null
    for (const [id, m] of Object.entries(movers)) {
      if (!pasaFiltro(m.rol)) continue
      if (!mejor || (m.ts || 0) > (mejor.ts || 0)) mejor = { id, lat: m.lat, lng: m.lng, ts: m.ts }
    }
    return mejor
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foco, movers, filter])

  // Coordenada que consume LeafletMap. Sale de `movers` y no del objetivo memoizado para que cada
  // posición nueva reenganche la cámara: eso es lo que da la sensación de "en vivo".
  const seguirData = useMemo(() => {
    if (!seguirId) return null
    const m = movers[seguirId]
    return m ? { id: seguirId, lat: m.lat, lng: m.lng, ts: m.ts, nonce: seguirNonce } : null
  }, [seguirId, seguirNonce, movers])

  const alternarSeguir = useCallback(() => {
    if (seguirId) { setSeguirId(null); return }
    if (!objetivoSeguir) { showToast('Nadie está reportando ubicación ahora'); return }
    setSeguirId(objetivoSeguir.id)
    // 🩸 El sello del enganche. Sin esto, apretar el botón no cambia ninguna coordenada y el efecto
    // de cámara de LeafletMap no llega a correr: con la persona quieta, "Centrar" no hacía nada
    // (reportado el 03/08/2026 como "hago zoom, toco centrar y el seguimiento ya no funciona").
    setSeguirNonce(Date.now())
    setPinId(objetivoSeguir.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seguirId, objetivoSeguir])

  // Cambiar de día suelta el seguimiento: en un día pasado no hay nada "en vivo" a lo que pegarse.
  useEffect(() => { if (!esHoy) setSeguirId(null) }, [esHoy])

  // Aviso si la persona enfocada no tiene nada que mostrar hoy (ni recorrido ni señal viva).
  useEffect(() => {
    if (foco && focusData && focusData.points.length === 0) showToast('Sin recorrido de esa persona hoy')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foco && foco.nonce])

  // Trazos (>=2 puntos) filtrados por chip. La lógica vive en ./trazos, compartida con Desktop.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const trails = useMemo(() => construirTrails(byUser, pasaFiltro), [byUser, filter])

  // Paradas → carteles sobre el mapa. La lógica vive en ./dwells (compartida con Desktop,
  // que antes no los tenía porque estaban cableados solo acá). Mismo filtro por chip y mismo
  // color por persona que los trazos.
  //
  // `useDeferredValue`: detectar paradas sobre una jornada real (2.982 puntos) cuesta ~250 ms
  // en una PC → 1,5-2 s en un teléfono, y corría en el mismo render que el trazo: el mapa
  // entero se congelaba esperando los carteles. Diferido, React pinta el recorrido primero y
  // recalcula los carteles en un render de baja prioridad. Los carteles aparecen un instante
  // después en vez de retrasar TODO. No se puede decimar los puntos como atajo: el detector
  // necesita la densidad para medir cuánto duró cada parada.
  const byUserDiferido = useDeferredValue(byUser)
  const dwells = useMemo(
    () => (dwellOn ? calcularDwells(byUserDiferido, pasaFiltro, cartera) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [byUserDiferido, filter, dwellOn, cartera]
  )
  // `dwellSel` es un ÍNDICE dentro de `dwells`. Cambiar de día o de filtro rehace la lista entera,
  // así que ese índice pasa a señalar otra parada — la de otra persona, en otro lugar. Limpiarlo en
  // un efecto (y no en cada handler) cubre también los caminos que se agreguen después.
  useEffect(() => { setDwellSel(null) }, [fecha, filter, dwellOn])

  // Móviles en vivo → pines clickeables (marcadores del mapa). Solo tienen sentido HOY
  // (son la posición "ahora"); en un día pasado se muestran únicamente los recorridos.
  // Memoizado: sin esto el array salía nuevo en cada render del padre (cambio de filtro, de
  // sección, de modo inmersivo) y le llegaba distinto a LeafletMap aunque nada hubiera cambiado.
  const mapMarkers = useMemo(() => (esHoy ? moversFil.map((m) => ({
    id: m.id, lat: m.lat, lng: m.lng, label: initials(nombres[m.id] || m.rol),
    color: colorPorId(m.id), labelColor: '#fff', title: nombres[m.id] || m.rol,
    // Burbuja de perfil (Life360): foto del perfil o iniciales, con frescura por ts.
    bubble: true, foto: fotos[m.id], ts: m.ts,
    selected: m.id === pinId,
  })) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [esHoy, movers, filter, nombres, fotos, pinId])
  // Geometría final del mapa (simplificación, snap, foco y conectores de hueco): ./trazos.
  // Memoizado: sin esto se rehace en cada render, y el padre re-renderiza con cada posición que
  // llega por Realtime.
  // Tramos de TRANSPORTE del día (17/09/2026, db/72): el lapso en que cada persona declaró estar
  // en ruta se pinta en tinta y lleva hitos de hora con la velocidad media. Ver trazos.js.
  const { porUsuario: tramos, abiertos: transporteAbierto } = useTramosTransporte(fecha, idEmpresaActiva)
  const tinta = tintaTransporte(theme)
  const leafletTrails = useMemo(
    () => construirLeaflet({ trails, snapped, focoId: foco?.id || null, tramos, tinta }),
    [trails, snapped, foco, tramos, tinta]
  )
  const hayVelocidad = useMemo(() => hayVelocidadesDeReparto(trails, tramos), [trails, tramos])
  const hitos = useMemo(
    () => (velocidadOn ? construirHitosTransporte(trails, tramos, tinta) : []),
    [velocidadOn, trails, tramos, tinta]
  )
  // Marcador "▶ 08:47" en el arranque de cada jornada (./trazos, compartido con Desktop). Sale de
  // `trails`, así que ya viene filtrado por chip y con los puntos limpios. Barato (una entrada por
  // persona), pero memoizado igual: el padre re-renderiza con cada posición que llega por Realtime.
  const inicios = useMemo(() => construirInicios(trails), [trails])
  // Y su simétrico "■ 17:20" en el último punto del día. ⚠️ Último punto RECIBIDO, no fin declarado.
  const fines = useMemo(() => construirFines(trails), [trails])
  const pin = moversArr.find((m) => m.id === pinId) || null

  // % de batería del móvil seleccionado. El `pin` sale de `movers` (useEquipoEnVivo), cuyo
  // select NO trae `bateria`, así que la sacamos del último punto con dato del recorrido del
  // día (byUser). Se recorre de atrás para adelante porque el último fix puede no tenerlo.
  //
  // GUARD DE FRESCURA (24/07/2026): solo se acepta batería de puntos de los últimos 30 min. Sin esto,
  // cuando los puntos recientes venían con `bateria=null` (el uploader nativo <1.5.48 no la mandaba),
  // el escaneo hacia atrás encontraba un valor de HORAS antes y mostraba una batería rancia y falsa
  // (Gabriel figuraba 92% teniendo 78%). Al pasar la ventana → null (no se muestra nada, ni "—" ni "0%").
  const pinBateria = useMemo(() => {
    const pts = (pinId && byUser[pinId]?.points) || null
    if (!pts) return null
    const limite = Date.now() - 30 * 60000
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i]
      const t = p?.ts ? new Date(p.ts).getTime() : 0
      if (t && t < limite) break // ya entramos en puntos viejos: nada fresco → sin dato
      const b = p?.bateria
      if (b !== null && b !== undefined) return b
    }
    return null
  }, [pinId, byUser])

  // Alterna el tamaño de la tarjeta del pin y lo deja guardado.
  const togglePinK = useCallback(() => {
    setPinK((k) => {
      const nuevo = k === 1 ? 1.5 : 1
      // Modo privado / almacenamiento lleno: el tamaño igual vale para esta sesión.
      try { localStorage.setItem(PIN_ZOOM_KEY, String(nuevo)) } catch (_) { /* no pasa nada */ }
      return nuevo
    })
  }, [])

  // Resumen del día de la persona del pin: km recorridos y paradas. Solo se calcula con la
  // tarjeta AMPLIADA — agrandarla sirve para mostrar más, no solo para mostrar lo mismo más
  // grande. Y el detector de paradas cuesta ~250 ms sobre una jornada real (ver MetricasEquipo),
  // así que no puede correr mientras la tarjeta está chica.
  const pinResumen = useMemo(() => {
    if (!pinId || pinK === 1) return null
    const pts = byUser[pinId]?.points
    if (!pts || pts.length < 2) return null
    return { km: kmDeTrazo(pts), paradas: metricasParadas(pts) }
  }, [pinId, pinK, byUser])

  // Abre el date picker NATIVO sobre el <input type="date"> oculto del rail.
  // 1) showPicker()  → WebView/Chrome moderno (gesto de usuario ⇒ permitido).
  // 2) .click()      → WebView viejo sin showPicker; el input está oculto por opacidad
  //                    (no display:none), así que sigue siendo "focusable"/clickeable.
  // 3) popover       → último recurso: input inline visible, el usuario lo toca él mismo.
  function abrirFecha() {
    const el = dateRef.current
    if (!el) { setDatePop(true); return }
    try {
      if (typeof el.showPicker === 'function') { el.showPicker(); return }
    } catch { /* NotAllowedError / no soportado → seguimos con el fallback */ }
    try {
      el.focus({ preventScroll: true })
      el.click()
      return
    } catch { /* ni click → popover */ }
    setDatePop(true)
  }

  const cambiarFecha = (v) => { setFecha(v || hoyStr()); setFitDone(false); setPinId(null); setDatePop(false) }

  // Tocar un aviso de la campanita → ver a esa persona en el mapa.
  //
  // Los incidentes son SIEMPRE de hoy (la ventana de rastreo se cierra a la noche), así que si se
  // está mirando un día pasado hay que volver: enfocar sobre otra fecha mostraría un recorrido que
  // no es el del aviso, y sería peor que no hacer nada.
  const enfocarAviso = (a) => {
    if (!a) return
    if (fecha !== hoyStr()) cambiarFecha(hoyStr())
    enfocarUsuario(a.id_usuario)
  }

  function doSync() {
    if (syncing) return
    setSyncing(true)
    Promise.resolve(recargarPosiciones()).finally(() => setTimeout(() => { setSyncing(false); showToast('Ubicaciones actualizadas · hace 0s') }, 700))
  }

  const nombre = perfil?.nombre || identidadVisible(user?.email) || 'Usuario'
  const roleLabel = role ? etiquetaRol(role) : 'Supervisión' // tabla única: lib/roles.js
  const title = { mapa: 'Monitoreo en vivo', equipo: 'Equipo', dash: 'Dashboard', gestion: 'Gestión' }[section] || 'Monitoreo en vivo'
  const cerrarTodo = () => { setAcctOpen(false); setDatePop(false); setPinId(null) }

  // BARRA INFERIOR (01/10/2026, decisión del dueño sobre la pregunta 7 del brief v2; hojas
  // "Cuenta y Navegación" 3c/3d y 4a). Mapa · Equipo · Dashboard · Gestión:
  //   - "Equipo" sale de partir el viejo Dashboard (informe 06 D3/D4): el estado del equipo y la
  //     lista de quién está en la calle, que ya existían, sin ningún dato nuevo.
  //   - "Dashboard" queda con los números: ventas (DashboardEquipo) y rendimiento del día.
  //   - "Gestión" reemplaza al botón "Menú" (el popover de vidrio "+"): la lista agrupada
  //     Operación / Equipo / Sistema, la misma que el panel de dirección (ListaGestion).
  // Los tres son PANELES entre el header y la barra, no hojas: la barra queda a la vista y se cambia
  // de destino con un toque, como en la hoja. El mapa sigue montado debajo (no se pierde el
  // encuadre ni el día elegido).
  const destinos = [
    { k: 'mapa', etiqueta: 'Mapa', icono: Mapa },
    { k: 'equipo', etiqueta: 'Equipo', icono: Equipo },
    { k: 'dash', etiqueta: 'Dashboard', icono: Dashboard },
    { k: 'gestion', etiqueta: 'Gestión', icono: Gestion },
  ]
  const irADestino = (k) => { cerrarTodo(); setSection(k) }

  // El asistente: dónde está la persona y cómo llevarla. En el mapa, la derecha es del rail.
  const enMapa = !gestion && section === 'mapa'
  useLugarAsistente({
    clave: gestion || section,
    nombre: gestion ? GESTION_TITLES[gestion] : { mapa: 'Mapa', equipo: 'Equipo', dash: 'Dashboard', gestion: 'Gestión' }[section],
    ir: (k) => {
      cerrarTodo()
      setInmersivo(false)
      if (k === 'mapa' || k === 'dash') { setGestion(null); setSection(k) } else setGestion(k)
    },
    rincon: enMapa ? 'mapa' : 'general',
    columnaDerecha: enMapa ? RAIL_W + 12 : 0,
  })
  useTapaAsistente(inmersivo || datePop)

  // ATRÁS de Android parado en Equipo, Dashboard o Gestión: vuelve al mapa (reglas 26-27). Es lo
  // que hacía el Overlay del viejo sheet del Dashboard; sin esto el atrás minimizaba la app.
  useEffect(() => {
    if (section === 'mapa') return undefined
    return apilarAtras(() => setSection('mapa'))
  }, [section])

  // Modo INMERSIVO: el mapa a pantalla completa, sin header, sin rail y sin bottom-nav.
  //
  // Al entrar se cierra todo lo que esté abierto (si no, un popover quedaría flotando sobre un
  // mapa sin el chrome que le da referencia) y se fuerza la sección 'mapa': entrar en inmersivo
  // desde el Dashboard mostraría el sheet tapando justo lo que se quería ver.
  //
  // La tarjeta del pin NO se oculta: es información sobre lo que el usuario acaba de tocar, no un
  // control. Ocultarla haría que tocar un móvil en inmersivo no tuviera ningún efecto visible.
  const entrarInmersivo = () => { cerrarTodo(); setSection('mapa'); setInmersivo(true) }

  // Botón ATRÁS de Android. Esta pantalla no apilaba nada, así que el atrás minimizaba la app
  // (services/atras.js con pila vacía → minimizeApp, regla 27). En inmersivo eso sería
  // desconcertante: la salida natural de "pantalla completa" es el atrás.
  useEffect(() => {
    if (!inmersivo) return
    return apilarAtras(() => setInmersivo(false))
  }, [inmersivo])

  // (02/10/2026) ATRÁS con la tarjeta del pin (o la del comercio de cartera) abierta: la cierra,
  // como cualquier hoja (regla 26). No se apilaba y el atrás minimizaba la app con la tarjeta
  // todavía abierta (informe 09 del emulador). Que no se oculte al entrar en inmersivo (arriba) es
  // otra cosa: tiene ✕ y se comporta como hoja, así que el atrás también la cierra.
  const hayPin = !!pin

  // (02/10/2026) ALTO MEDIDO DEL HEADER (informe 09 del emulador). Todo lo que va debajo del header
  // (el mapa con sus controles de zoom y capas, los paneles, el aviso de GPS y el toast) arrancaba en
  // `HEADER_H` = 56 px fijos. Con letra del sistema 1,5 el header mide más y lo de abajo le tapaba el
  // subtítulo ("Administrador · en vivo"); el header, a su vez, tapaba el "+" del zoom. Ahora se
  // mide (incluye la safe-area); `HEADER_H` queda como respaldo del primer cuadro.
  const [headerRef, headerAlto] = useAltoMedido()
  const bajoHeader = (extra = 0) => (headerAlto ? `${headerAlto + extra}px` : safeTop(HEADER_H + extra))
  // Lo mismo abajo con la barra (`NAV_H` = 56; medida: 57 con letra 1,0, 61 con 1,5 y 67 con 2,0):
  // la tarjeta del pin quedaba con su último renglón debajo de la barra. Incluye la safe-area.
  const [navRef, navAlto] = useAltoMedido()
  const sobreNav = (extra = 0) => (navAlto ? `${navAlto + extra}px` : safeBottom(NAV_H + extra))
  const hayComercio = !!comercioSel && !pin
  useEffect(() => {
    if (!hayPin) return undefined
    return apilarAtras(() => setPinId(null))
  }, [hayPin])
  useEffect(() => {
    if (!hayComercio) return undefined
    return apilarAtras(soltarComercio)
  }, [hayComercio, soltarComercio])

  return (
    <div style={{ position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, background: 'var(--map-bg)', color: 'var(--text)', fontFamily: 'var(--font-body)', overflow: 'hidden', userSelect: 'none' }}>

      {/* ===== CAPA 0 · MAPA =====
          isolation:isolate crea un stacking context propio → confina los z-index internos
          de Leaflet (panes/controles 200–1000) DEBAJO del chrome (header/chips/nav), si no
          el mapa tapa los menús. */}
      <div style={{ position: 'absolute', top: inmersivo ? 0 : bajoHeader(), bottom: inmersivo ? 0 : sobreNav(), left: 0, right: 0, isolation: 'isolate' }}>
        <LeafletMap
          theme={theme}
          height="100%"
          radius={0}
          center={base}
          trails={leafletTrails.length ? leafletTrails : null}
          markers={mapMarkers}
          clients={clientMarkers}
          dwells={dwells}
          dwellSel={dwellSel}
          onDwellClick={(i) => setDwellSel((s) => (s === i ? null : i))}
          inicios={inicios}
          fines={fines}
          hitos={hitos}
          // Prop suelta (no dentro de `dwells`): con el foco adentro, cada toque en una persona
          // recalcularía `calcularDwells` — ~250 ms por persona-día. Ver el 🩸 en LeafletMap.
          focoId={foco?.id || null}
          fit={!fitDone}
          focus={focusData}
          seguir={seguirData}
          onSeguirCancelado={() => setSeguirId(null)}
          // Reserva para el chrome que flota encima. A la derecha, el rail MÁS media burbuja: el
          // encuadre mide la COORDENADA y la burbuja de perfil mide 130 px de ancho, así que una
          // persona encuadrada justo contra el borde quedaba con su burbuja metida abajo de los
          // botones. Abajo, la columna de la tarjeta + las burbujas del equipo (§2).
          edgePadding={{
            top: 16,
            right: RAIL_W + 24 + 65,
            bottom: 24 + (pin ? (pinK > 1 ? 150 : 84) : 0) + (inmersivo ? 96 : 0),
            left: 16,
          }}
          onMarkerClick={(i) => { const m = moversFil[i]; if (m) { setPinId(m.id); soltarComercio(); setAcctOpen(false) } }}
          // Tocar un comercio de la capa de cartera: su tarjeta reemplaza a la del móvil (una sola
          // tarjeta abajo, si no se tapa el mapa).
          onClientClick={(i) => { elegirComercio(i); setPinId(null); setAcctOpen(false) }}
        />

        {/* Referencia de colores de la capa de cartera (sólo en modo estado). Va DENTRO de la capa
            del mapa para que se vaya con él en inmersivo, y corrida a la derecha del control de
            zoom de Leaflet. */}
        <LeyendaCartera modo={modoClientes} conteo={conteoEstado} zonasEnMapa={zonasEnMapa} sinUbicar={sinUbicarCartera} fecha={fecha} esHoy={esHoy} isDark={isDark} conTransporte={Object.keys(tramos).length > 0} deQuien={focoCartera ? nombres[focoCartera] : null} />

        {/* estado vacío / de ERROR del overlay. Antes un fallo de carga se veía IGUAL que "no hay
            datos" (mapa vacío mudo): ahora se distingue y se puede reintentar. */}
        {/* Con puntos YA en pantalla (falló un tick de 60 s, no la carga) el aviso es una píldora ámbar
            arriba, que no tapa el recorrido: el mapa está bien, sólo no se actualizó. */}
        {recorridosError && Object.keys(byUserCrudo).length ? (
          <button type="button" onClick={() => recargarPosiciones()} style={{ position: 'absolute', left: '50%', top: 10, transform: 'translateX(-50%)', maxWidth: 'calc(100% - 24px)', minHeight: 44, display: 'flex', alignItems: 'center', gap: 8, ...plano, border: '1px solid var(--warning)', borderRadius: 999, padding: '7px 14px', color: 'var(--text)', fontFamily: 'inherit', fontSize: 11.5, fontWeight: 600, textAlign: 'left', cursor: 'pointer' }}>
            <AlertaCirculo size={14} color="var(--warning)" style={{ flex: 'none' }} />
            <span>Sin actualizar{recorridosAt ? <> · <HaceSegundos ts={recorridosAt} /></> : ''} · tocá para reintentar</span>
          </button>
        ) : recorridosError ? (
          <div style={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%,-50%)', width: 250, textAlign: 'center', ...plano, border: '1px solid var(--danger)', borderRadius: 16, padding: '20px 18px' }}>
            <AlertaCirculo size={34} w={1.5} color="var(--danger)" style={{ marginBottom: 8 }} />
            <div style={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: 14, color: 'var(--danger)' }}>No se pudieron cargar las ubicaciones</div>
            <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4, lineHeight: 1.4 }}>{textoDeErrorRecorridos(recorridosError)}</div>
            <button onClick={() => recargarPosiciones()} style={{ marginTop: 12, minHeight: 44, padding: '8px 16px', borderRadius: 10, border: '1px solid var(--danger)', background: 'transparent', color: 'var(--danger)', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>Reintentar</button>
          </div>
        ) : !mapMarkers.length && !trails.length && (
          <div style={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%,-50%)', width: 240, textAlign: 'center', ...plano, borderRadius: 16, padding: '20px 18px' }}>
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="var(--faint)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginBottom: 8 }}><path d="M12 21s-7-6.7-7-11a7 7 0 0 1 14 0c0 4.3-7 11-7 11Z" /><circle cx="12" cy="10" r="2.4" /></svg>
            <div style={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: 14 }}>{esHoy ? 'Sin personal en la calle' : 'Sin recorridos ese día'}</div>
            <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4, lineHeight: 1.4 }}>{esHoy ? 'Cuando vendedores o repartidores inicien jornada, aparecerán acá en vivo.' : 'No hay recorridos registrados para la fecha elegida. Probá con otro día o volvé a “Hoy”.'}</div>
          </div>
        )}
      </div>

      {/* ===== HEADER GLASS ===== */}
      {!inmersivo && (
      <div ref={headerRef} style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 'var(--z-chrome)', background: 'var(--glass-bg)', ...glass, borderBottom: '0.5px solid var(--glass-brd)', paddingTop: 'env(safe-area-inset-top)' }}>
        {/* (02/10/2026) `gap` con margen en el bloque del título (no `gap` de flex: Chrome < 84) y el
            título con `flex:1;min-width:0`: con letra 2,0 parte en renglones dentro de su columna en
            vez de empujar los botones o encimarse con el subtítulo. */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px 11px' }}>
          <Logo size={34} radius={11} />
          <div style={{ flex: '1 1 0', minWidth: 0, margin: '0 8px', textAlign: 'center', lineHeight: 1.15, overflowWrap: 'anywhere' }}>
            <div style={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: 15 }}>{title}</div>
            {/* 11 px (01/10/2026): piso de texto del brief (decisión 15); era 9,5. */}
            <div style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--font-mono)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', gap: 5, marginTop: 1 }}>
              <span style={{ width: 5, height: 5, borderRadius: 99, background: mqttOn ? 'var(--success)' : 'var(--faint)', animation: mqttOn ? 'lu-blink 2s infinite' : 'none' }} />{roleLabel} · en vivo
            </div>
            {/* Mirando OTRA empresa: el aviso va en el header y no escondido en un menú, porque de
                otro modo es facilísimo sacar conclusiones sobre el equipo equivocado. */}
            {esOverride && (
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.04em', color: 'var(--warning)', fontFamily: 'var(--font-mono)', marginTop: 2, overflowWrap: 'anywhere', maxWidth: 170 }}>
                {nombreActiva || 'otra empresa'}
              </div>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {/* Campanita de avisos: quién dejó de reportar y quién lleva demasiado parado. El push
                ya se lo mandó `alertas-equipo`, pero esto es el registro — y en la PWA de escritorio
                es lo ÚNICO que hay, porque una web no recibe FCM. */}
            <AlertasEquipo
              alertas={avisos.alertas}
              sinVer={avisos.sinVer}
              nombres={nombres}
              onMarcarVista={avisos.marcarVista}
              onEnfocar={enfocarAviso}
            />
            <button type="button" aria-label="Mi cuenta" aria-haspopup="dialog" aria-expanded={acctOpen} onClick={() => { setAcctOpen((v) => !v); setPinId(null) }} style={{ width: 44, height: 44, flex: 'none', padding: 0, borderRadius: 99, background: 'var(--tlight)', color: 'var(--deep)', border: `1.5px solid ${acctOpen ? 'var(--primary)' : 'var(--line2)'}`, display: 'grid', placeItems: 'center', cursor: 'pointer', fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 13, position: 'relative' }}>
              {initials(nombre)}
              <span style={{ position: 'absolute', bottom: 0, right: 0, width: 10, height: 10, borderRadius: 99, background: 'var(--success)', border: '2px solid var(--surface)' }} />
            </button>
          </div>
        </div>
      </div>
      )}

      {/* ===== MENÚ DE CUENTA =====
          El único (perfil/MenuCuenta, 01/10/2026), como hoja inferior. Reemplaza al panel de vidrio
          que vivía acá: le faltaban "Cambiar contraseña" (se sumó después a mano), "Compartir
          ubicación" para el encargado y el estado de la OTA, y tenía un "Ayuda y soporte" que era un
          stub. Sin fila "Vista": esto es la APK. El selector de empresa (superadmin) y "Ir a mi
          jornada" (encargado) siguen adentro. */}
      <MenuCuenta open={acctOpen} onClose={() => setAcctOpen(false)} onToast={showToast} onIrAJornada={onIrAJornada} />

      {/* ===== ALERTA GPS APAGADO (si hay) ===== */}
      {Object.values(gpsOff).length > 0 && section === 'mapa' && !inmersivo && (
        <div style={{ position: 'absolute', top: bajoHeader(16), left: 14, right: 14, zIndex: 'var(--z-chrome)', background: 'var(--danger-tint)', border: '1px solid var(--danger)', color: 'var(--danger)', borderRadius: 12, padding: '9px 12px', fontSize: 11.5, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8, boxShadow: 'var(--shadow-lg)' }}>
          <Alerta size={15} style={{ flex: 'none' }} />
          {Object.values(gpsOff).map((u) => `${u.nombre} (${u.rol})`).join(', ')} · GPS desactivado
        </div>
      )}

      {/* ===== RAIL DE CONTROLES (vertical, abajo a la derecha) =====
          El markup vive en ./components/RailMapa (regla 31: lo comparten esta pantalla, su modo
          inmersivo y el mapa del panel de dirección).

          🩸 EN INMERSIVO YA NO DESAPARECE (30/07/2026). Antes todo el rail estaba envuelto en
          `{!inmersivo && …}`, así que al abrir el mapa a pantalla completa se iban los botones de
          clientes, paradas, calles y el selector de fecha — justo cuando el mapa es lo único que
          se está mirando. Ahora pasa a modo `compacto`: quedan los controles de LECTURA y se van
          los de operación (filtros por rol, sincronizar). */}
      {section === 'mapa' && (
      <RailMapa
        compacto={inmersivo}
        style={{ position: 'absolute', right: 12, bottom: inmersivo ? safeBottom(14 + RAIL_W + 8) : sobreNav(14), zIndex: 'var(--z-chrome)' }}
        filter={filter}
        vendCount={vendCount}
        repCount={repCount}
        onFiltro={(f) => { setFilter(f); setPinId(null) }}
        fecha={fecha}
        esHoy={esHoy}
        isDark={isDark}
        dateRef={dateRef}
        onAbrirFecha={abrirFecha}
        onCambiarFecha={cambiarFecha}
        hayTrazos={trails.length > 0}
        dwellOn={dwellOn}
        onDwell={() => setDwellOn((v) => !v)}
        hayVelocidad={hayVelocidad}
        velocidadOn={velocidadOn}
        onVelocidad={() => setVelocidadOn((v) => !v)}
        modoClientes={modoClientes}
        clientesCount={clientesCount}
        onClientes={alternarClientes}
        seguirActivo={!!seguirId}
        puedeSeguir={!!objetivoSeguir}
        nombreSeguido={objetivoSeguir ? (nombres[objetivoSeguir.id] || null) : null}
        onSeguir={alternarSeguir}
        syncing={syncing}
        onSync={doSync}
        onInmersivo={entrarInmersivo}
      />
      )}

      {/* En inmersivo queda ESTE botón y nada más. Se posiciona contra el borde real de la
          pantalla (ya no hay bottom-nav que lo empuje) respetando la safe-area. */}
      {inmersivo && (
        <BtnInmersivo
          activo
          onToggle={() => setInmersivo(false)}
          style={{ position: 'absolute', right: 12, bottom: safeBottom(14), zIndex: 'var(--z-chrome)' }}
        />
      )}

      {/* ===== CHROME DE ABAJO: UNA SOLA COLUMNA =====
          🩸 03/08/2026. Antes eran DOS piezas absolutas independientes —la tarjeta del pin y las
          burbujas del equipo— cada una adivinando las medidas de la otra y del rail. La tarjeta
          había quedado con `right: 14` (todo el ancho) y `--z-popover`, que son las medidas de
          cuando el rail DESAPARECÍA en pantalla completa; el 30/07 se lo hizo quedar y esto no se
          actualizó. Resultado: a pantalla completa la tarjeta tapaba los dos botones de abajo del
          rail —está 100 puntos de z por encima— y además se montaba sobre las burbujas.

          Como columna, el ancho del rail queda reservado POR CONSTRUCCIÓN en los dos modos y nada
          puede pisar a nada: son hermanas en un flujo, no capas superpuestas. No hay dos números
          que se puedan desincronizar otra vez.

          `pointerEvents:'none'` en el contenedor (regla 30): ocupa todo el ancho a esta altura y
          sin esto se tragaría los toques del mapa donde no hay contenido. Cada hija se lo vuelve
          a encender. */}
      {section === 'mapa' && (
      <div style={{
        position: 'absolute', left: 14, right: RAIL_W + 24,
        bottom: inmersivo ? safeBottom(14) : sobreNav(14),
        zIndex: 'var(--z-chrome)', pointerEvents: 'none',
        display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start',
      }}>
        {/* TARJETA DEL PIN — quién es el móvil que se acaba de tocar. En inmersivo se mantiene (es
            información sobre lo que el usuario acaba de tocar, no un control). El contenido vive en
            ./components/TarjetaPin; acá queda solo dónde va.

            El `key` es el que hace la animación: al cambiar `pinK`, React remonta la tarjeta y
            `lu-rise` se vuelve a ejecutar, o sea que "vuelve a entrar" con su nuevo tamaño. */}
        {/* TARJETA DEL COMERCIO tocado en la capa de cartera: quién lo visitó y a qué hora. Misma
            columna y mismo lugar que la del móvil; son excluyentes. */}
        {comercioSel && !pin && (
          <TarjetaComercio
            key={`com-${comercioSel.id}`}
            c={comercioSel}
            modo={modoClientes}
            nombres={nombres}
            esHoy={esHoy}
            isDark={isDark}
            onClose={soltarComercio}
            style={{ alignSelf: 'stretch', pointerEvents: 'auto' }}
          />
        )}

        {pin && (
          <TarjetaPin
            key={`pin-${pin.id}-${pinK}`}
            pin={pin}
            nombre={nombres[pin.id]}
            bateria={pinBateria}
            resumen={pinResumen}
            transporte={transporteAbierto[pin.id] || null}
            k={pinK}
            onToggle={togglePinK}
            onClose={() => setPinId(null)}
            style={{ alignSelf: 'stretch', pointerEvents: 'auto' }}
          />
        )}

        {/* BURBUJAS DEL EQUIPO (solo en inmersivo): con el chrome escondido, es el único acceso al
            enfoque por persona. */}
        {/* PARADAS DE LA PERSONA TOCADA (18/08/2026). Es la continuación natural del gesto: toco a
            alguien, veo sus paradas, toco una y voy.

            ⚠️ VA ANTES de la tira de equipo, o sea ARRIBA: este contenedor es una columna anclada
            al borde inferior, así que el último hijo queda pegado al borde. La tira de equipo es la
            que tiene que quedar ahí —es donde el usuario ya la busca— y las paradas se apilan
            encima. En `SupervisionDesktop` el mismo orden se logra con `bottom: 74` vs `bottom: 16`.
            Las dos vistas tienen que verse IGUAL (regla 31): tenerlas invertidas es exactamente
            cómo empiezan las divergencias que después cuestan una sesión.

            El componente devuelve null si no hay foco, así que no hace falta otra condición acá. */}
        {inmersivo && (
          <BurbujasParadas
            dwells={dwells}
            focoId={foco?.id || null}
            sel={dwellSel}
            onIr={irAParada}
            style={{ alignSelf: 'stretch' }}
          />
        )}

        {inmersivo && (
          <BurbujasEquipo
            movers={moversFil}
            nombres={nombres}
            fotos={fotos}
            byUser={byUser}
            transporte={transporteAbierto}
            focoId={foco?.id || null}
            onSelect={(id) => (foco?.id === id ? setFoco(null) : enfocarUsuario(id))}
            style={{ alignSelf: 'stretch' }}
          />
        )}
        {/* Las tarjetas quedan arriba del botón del asistente. */}
        <div className="lu-hueco-boton" />
      </div>
      )}

      {/* Fallback final del selector de fecha: WebView sin showPicker() ni click() programático
          → input inline visible para que el usuario lo toque él mismo. */}
      {datePop && (
        <div style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 'var(--z-popover)' }}>
          <div onClick={() => setDatePop(false)} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, background: 'var(--scrim)' }} />
          <div style={{ position: 'absolute', right: RAIL_W + 20, bottom: sobreNav(14), ...plano, borderRadius: 14, padding: '10px 12px' }} className="lu-rise">
            <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '.07em', textTransform: 'uppercase', color: 'var(--faint)', marginBottom: 6 }}>Fecha</div>
            <input
              type="date" value={fecha} max={hoyStr()} autoFocus
              onChange={(e) => cambiarFecha(e.target.value)}
              style={{ background: 'transparent', border: 'none', color: 'var(--text)', fontSize: 'max(14px, var(--piso-entrada))', fontWeight: 600, fontFamily: 'var(--font-body)', outline: 'none', minHeight: 44, colorScheme: isDark ? 'dark' : 'light' }}
            />
          </div>
        </div>
      )}

      {/* ===== BARRA INFERIOR =====
          `NavInferior` (components/ui), la misma de todos los roles: reemplaza al `NavBtn` propio
          (un <div onClick> sin foco ni rol, copia del de MarketingView). PLANA, no de vidrio: el
          vidrio de esta pantalla lo gasta el header (ver el presupuesto arriba), y la barra no
          está SOBRE el mapa sino debajo (la capa del mapa termina en NAV_H). Con el teclado
          abierto no se dibuja (useTecladoAbierto, adentro de NavInferior). */}
      {!inmersivo && (
        <NavInferior
          ref={navRef}
          items={destinos}
          activo={section}
          onCambiar={irADestino}
          style={{ position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 'var(--z-chrome)' }}
        />
      )}

      {/* ===== DESTINOS EQUIPO · DASHBOARD · GESTIÓN =====
          Paneles planos entre el header y la barra (ver `destinos`). Tapan el mapa, que sigue
          montado debajo. Antes el Dashboard era un sheet de vidrio (`Overlay glass`) con los cuatro
          bloques juntos, y tres de ellos eran la misma lista de personas (informe 06 D3/D4). */}
      {!inmersivo && section !== 'mapa' && (
        <div
          key={section}
          className="lu-rise lu-despeje"
          style={{ position: 'absolute', top: bajoHeader(), bottom: sobreNav(), left: 0, right: 0, zIndex: 'var(--z-chrome)', overflowY: 'auto', WebkitOverflowScrolling: 'touch', background: 'var(--bg-app)', padding: '16px 14px 24px', boxSizing: 'border-box' }}
        >
          {section === 'equipo' && (
            <>
              {/* Informe: por qué no llega la señal (lo ve también el panel de dirección). Click en
                  una persona → vuelve al mapa y encuadra su recorrido. */}
              <div style={{ marginBottom: 12 }}><EstadoEquipo onSelectUsuario={enfocarUsuario} /></div>

              {/* Equipo en la calle (real) */}
              <div style={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 16, padding: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, marginBottom: 6 }}>
                  <span style={sheetLabel}>Equipo en la calle</span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 600, color: 'var(--deep)' }}>{moversArr.length} en vivo</span>
                </div>
                {moversArr.length === 0 ? (
                  <div style={{ padding: '10px 2px', fontSize: 12, color: 'var(--muted)' }}>Nadie está compartiendo ubicación ahora.</div>
                ) : moversArr.map((m) => (
                  <button type="button" key={m.id} onClick={() => enfocarUsuario(m.id)} className="lu-press" title="Ver su recorrido en el mapa" style={{ width: '100%', minHeight: 48, display: 'flex', alignItems: 'center', gap: 11, padding: '8px 0', background: 'transparent', border: 'none', borderBottom: '1px solid var(--line)', color: 'var(--text)', fontFamily: 'inherit', textAlign: 'left', cursor: 'pointer' }}>
                    <span style={{ width: 12, height: 12, flex: 'none', borderRadius: 99, background: colorPorId(m.id), boxShadow: `0 0 0 4px ${colorPorId(m.id)}22` }} />
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: 13, fontWeight: 600, overflowWrap: 'anywhere' }}>{nombres[m.id] || m.rol}</span>
                      <span style={{ display: 'block', fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--font-mono)' }}>{m.rol}</span>
                    </span>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--muted)' }}><HaceSegundos ts={m.ts} /></span>
                  </button>
                ))}
              </div>
            </>
          )}

          {section === 'dash' && (
            <>
              {/* Ventas del período con gráficos: vendido, pedidos, ticket, la serie por día y los
                  estados. Sólo se monta con el destino abierto: cerrado no consulta nada. */}
              <div style={{ marginBottom: 12 }}>
                <Suspense fallback={<div className="lu-sk" style={{ height: 160, borderRadius: 16, background: 'var(--sk)' }} />}>
                  <DashboardEquipo layout="compacto" horizonte="hoy" nombres={nombres} onAbrirPersona={enfocarUsuario} activo={!!idEmpresaActiva} />
                </Suspense>
              </div>

              {/* Métricas reales del día: km + tiempo de parada por persona (Feature B). */}
              <div style={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 16, padding: 14 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                  <span style={sheetLabel}>Rendimiento del día</span>
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>km · tiempo de parada</span>
                </div>
                <MetricasEquipo byUser={byUser} nombres={nombres} pasaFiltro={pasaFiltro} filter={filter} onSelect={enfocarUsuario} />
              </div>
            </>
          )}

          {section === 'gestion' && (
            <ListaGestion onAbrir={setGestion} />
          )}
        </div>
      )}

      {/* ===== GESTIÓN (pantalla nativa, abierta desde el destino "Gestión") ===== */}
      {/* 'invitar' NO usa GestionHost: es una ventana flotante (InvitarModal), se maneja abajo. */}
      {gestion && gestion !== 'invitar' && (
        <GestionHost title={GESTION_TITLES[gestion]} onClose={() => { setGestion(null); setModalCliente(false); setModalProducto(false) }}>
          <DespachoGestion
            vista={gestion}
            reportes={{
              fecha,
              onFecha: setFecha,
              byUser,
              nombres,
              cartera,
              pasaFiltro,
              filter,
              plantelIds: plantel,
              roles,
              onVerEnMapa: (id) => { setGestion(null); enfocarUsuario(id) },
            }}
            onToast={showToast}
            onNuevoCliente={() => setModalCliente(true)}
            onNuevoProducto={() => setModalProducto(true)}
            onEditarProducto={(p) => setModalProducto(p)}
            onIrA={setGestion}
          />
        </GestionHost>
      )}

      {/* Invitar: ventana flotante con el QR de descarga (encargado/admin/superadmin). */}
      <InvitarModal open={gestion === 'invitar'} onClose={() => setGestion(null)} onToast={showToast} />

      {/* Modales de alta (se abren desde Clientes / Catálogo). Van por Overlay, que
          los pone en --z-modal (500), por encima del GestionHost (--z-screen, 400). */}
      {(modalCliente || modalProducto) && (
        <Suspense fallback={null}>
          {modalCliente && <NuevoCliente onClose={() => setModalCliente(false)} onToast={showToast} center={null} />}
          {/* `true` = alta; un objeto producto = edición (mismo patrón que AdminView). */}
          {modalProducto && <NuevoProducto onClose={() => setModalProducto(false)} onToast={showToast} producto={modalProducto === true ? null : modalProducto} />}
        </Suspense>
      )}

      {/* ===== TOAST ===== */}
      {toast && (
        <div style={{ position: 'absolute', top: bajoHeader(14), left: 16, right: 16, zIndex: 'var(--z-toast)', ...plano, borderRadius: 13, padding: '11px 14px', display: 'flex', alignItems: 'center', gap: 9 }} className="lu-rise">
          <Check size={16} color="var(--success)" />
          <span style={{ fontSize: 12.5, fontWeight: 500 }}>{toast}</span>
        </div>
      )}
    </div>
  )
}

// ---- piezas chicas ----
const sheetLabel = { fontSize: 11, fontWeight: 600, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--muted)' }
