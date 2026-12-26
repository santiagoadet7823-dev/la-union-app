import { memo, useCallback, useDeferredValue, useMemo, useState } from 'react'
import { sx } from '../../lib/sx'
import { fmtPesos, hoyStr } from '../../lib/format'
import { useAuth } from '../../context/AuthContext'
import { useTenant } from '../../context/TenantContext'
import TicketPedido from './TicketPedido'
import DetallePedido, { fmtFecha } from './DetallePedido'
import EditarPedidoSheet from './EditarPedidoSheet'
import { usePedidos, itemsDePedido, vendedoresDe } from './usePedidos'
import { textoPapelera, porVencer, DIAS_PAPELERA } from './papelera'
import { exportarPedidosAscii } from './exportarPedidos'
import { Bajar, Whatsapp } from '../../components/icons'
import AvisoCuarentena from '../../components/AvisoCuarentena'
import SelectorPersonas from './SelectorPersonas'
import ConsolidadoSheet from './ConsolidadoSheet'
import usePerfilesEquipo from '../../hooks/usePerfilesEquipo'
import useLotesExport from './useLotesExport'
import { motivoRetencion, TEXTO_RETENCION } from './exportado'
import { useEnvioClientesErp } from '../../hooks/useCodigoClienteMin'
import { normalizar } from '../../lib/texto'
import { asignarRepartidorMasivo } from '../repartidor/useEntregas'
import useListaProgresiva from '../../hooks/useListaProgresiva'
import { useARevisar, DIAS_A_REVISAR } from './useARevisar'

/**
 * REVISAR LOS PEDIDOS. Pantalla de gestión (encargado / admin / superadmin).
 *
 * 🩸 POR QUÉ EXISTE (20/08/2026). Los pedidos se empezaron a guardar ayer y no había forma de
 * mirarlos: cero consultas a `pedidos` en toda la app fuera de un bloque del informe de jornada.
 * El reporte del dueño fue literal — "acabo de hacer un pedido y no encuentro dónde eliminarlo".
 *
 * QUIÉN VE QUÉ **NO SE DECIDE ACÁ**. Lo decide `pedidos_sel` en el servidor (`db/45`), que desde
 * hoy obedece la jerarquía de `ids_a_mi_cargo()`: el encargado ve a su gente, el admin su empresa,
 * el superadmin todo. Esta pantalla no filtra por rol ni una sola vez — si lo hiciera, habría dos
 * verdades sobre lo mismo y una se quedaría vieja. Lo único que mira el rol es el botón de borrar,
 * y ahí es para no OFRECER algo que la base va a rechazar, no para autorizarlo.
 *
 * 🔴 ANULAR NO ES BORRAR, y la pantalla lo dice con todas las letras. Un pedido anulado sigue
 * estando, con motivo y con firma; uno borrado no deja nada, y sin rastro no hay forma de notar que
 * alguien se limpia los días flojos. Por eso borrar exige que el pedido ya esté anulado — hay que
 * dejar el rastro antes de poder destruirlo (`pedidos_del`, db/63).
 *
 * 🩸 DOS PESTAÑAS, NO UN CHECKBOX (11/09/2026). Hasta hoy los anulados venían mezclados con los
 * vivos —tachados y en gris— y se escondían destildando "Ver anulados". El dueño pidió que queden
 * APARTADOS, y con la purga de `db/63` dejó de ser una cuestión de gusto: un pedido anulado ahora
 * tiene fecha de vencimiento, y algo que va a desaparecer solo en 30 días no puede estar en la misma
 * lista que lo que no. La papelera muestra esa cuenta regresiva en cada fila, que es lo único que
 * convierte un borrado automático en algo que la gente puede prever en vez de sufrir.
 *
 * props: { onToast }
 */

// Los rangos que se ofrecen: tres atajos de un toque y "Elegir fechas".
// 🩸 EL CALENDARIO VOLVIÓ (23/10/2026, plan 21). Se había dejado afuera porque lo reciente se
// revisa con un toque, pero en La Unión "no se acostumbran a hoy, 7 días y 30": piensan en fechas
// ("los del martes", "del 1 al 15"). Los atajos quedan; "Elegir fechas" abre Desde/Hasta con el
// calendario nativo del teléfono o la PC (`<input type="date">`, sin librerías).
const RANGOS = [
  { key: 'hoy', label: 'Hoy', dias: 0 },
  { key: '7', label: '7 días', dias: 6 },
  { key: '30', label: '30 días', dias: 29 },
  { key: 'fechas', label: 'Elegir fechas' },
]

/* 🩸 BUSCADOR Y FILTROS EN MEMORIA (16/09/2026). `usePedidos` ya trae todas las filas del rango
 * (paginadas de a 1.000), así que buscar por número/comercio/persona y filtrar por estado de
 * entrega, repartidor o "sin exportar" no cuesta una consulta: es un `filter` sobre lo cargado.
 * Hasta hoy la única forma de encontrar un pedido era recorrer la lista a ojo — con nueve
 * vendedores y un mes de rango son cientos de filas. El filtro SÍ alcanza a la exportación:
 * "Exportar para facturar" baja lo que la lista muestra, o sea que ahora se puede filtrar
 * "Sin exportar" y bajar exactamente eso. */
const ESTADOS_ENTREGA = ['Pendiente', 'En camino', 'Entregado', 'No entregado']

/* 🩸 ASIGNAR EN MASA (28/10/2026, plan 31). El repartidor se asignaba abriendo pedido por pedido;
 * con decenas por día nadie lo hacía (0 pedidos con repartidor en 30 días). Se elige sólo lo que
 * todavía no salió: un `En camino` cambiado de mano a mitad de recorrido desaparece de la hoja de
 * quien lo lleva encima, y un `Entregado` ya no se reparte. */
const ELEGIBLES_REPARTO = ['Pendiente', 'No entregado']
const elegibleReparto = (p) => ELEGIBLES_REPARTO.includes(p.estado) && !p.sinSubir

/** El día de entrega de un pedido como `YYYY-MM-DD` (`fecha_entrega` es un `date`), o ''. */
const diaEntrega = (p) => (p.fecha_entrega ? String(p.fecha_entrega).slice(0, 10) : '')

/** Tono de la pill de estado. Mismos colores que la dona "Pedidos por estado" del dashboard. */
export function tonoEstado(estado) {
  switch (estado) {
    case 'Entregado':    return ['var(--success)', 'var(--success-tint)']
    case 'En camino':    return ['var(--info)', 'var(--info-tint)']
    case 'No entregado': return ['var(--warning)', 'var(--warning-tint)']
    case 'Anulado':      return ['var(--danger)', 'var(--danger-tint)']
    default:             return ['var(--deep)', 'var(--primary-tint)']
  }
}

/** [desde, hasta) en hora LOCAL. Salta es UTC−3: un rango en UTC se comería tres horas del día. */
function rangoDe(dias) {
  const h = new Date()
  const hasta = new Date(h.getFullYear(), h.getMonth(), h.getDate() + 1)
  const desde = new Date(h.getFullYear(), h.getMonth(), h.getDate() - dias)
  return { desde: desde.toISOString(), hasta: hasta.toISOString() }
}

/** [desde, hasta) de dos días 'YYYY-MM-DD' elegidos en el calendario, inclusive los dos, en hora
 *  LOCAL. Si vienen al revés se dan vuelta: nadie quiere un "no hay pedidos" por eso. */
function rangoDeFechas(a, b) {
  const dia = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d) }
  let [d1, d2] = [dia(a), dia(b)]
  if (d1 > d2) [d1, d2] = [d2, d1]
  const hasta = new Date(d2.getFullYear(), d2.getMonth(), d2.getDate() + 1)
  return { desde: d1.toISOString(), hasta: hasta.toISOString() }
}

export default function PedidosView({ onToast }) {
  const { user, rol, idEmpresa, perfil } = useAuth()
  const { esTodas, idEmpresaActiva } = useTenant()
  const aRevisar = useARevisar({ idEmpresa: idEmpresaActiva, esTodas, userId: user?.id })
  const [soloRevisar, setSoloRevisar] = useState(false)
  // La llave del envío de clientes (db/92): con ella prendida, un pedido espera a que su cliente
  // nuevo llegue al ERP. Va como argumento para que la lista diga lo mismo que `pedido_exportable`.
  const { activo: clientesActivo } = useEnvioClientesErp(idEmpresa)
  const retencion = useCallback((p) => motivoRetencion(p, { clientesActivo }), [clientesActivo])
  const [rango, setRango] = useState('7')
  // "Elegir fechas": arranca en la última semana, así al tocarlo no cambia lo que se está viendo.
  const [fechaDesde, setFechaDesde] = useState(() => hoyStr(new Date(Date.now() - 6 * 86400000)))
  const [fechaHasta, setFechaHasta] = useState(() => hoyStr())
  // Personas elegidas (plan 42): un Set de ids, vacío = todas. Se filtra EN MEMORIA, no en la
  // consulta: con varias personas, filtrar en el servidor sacaría del selector a las no tildadas
  // (el selector sale de lo cargado) y ya no habría cómo sumarlas sin volver a "todas".
  const [vendedoresSel, setVendedoresSel] = useState(() => new Set())
  const [busqueda, setBusqueda] = useState('')
  const [filtroEstado, setFiltroEstado] = useState('')         // '' | uno de ESTADOS_ENTREGA
  const [filtroRepartidor, setFiltroRepartidor] = useState('') // '' | id | 'sin'
  // Filtro de exportación (18/09/2026): '' todos · 'sin' sin exportar · 'ret' retenidos (db/74) ·
  // '<n>' un lote concreto. Antes era un checkbox "sin exportar"; la administración pidió ver lo que
  // ya solicitó POR BAJADA, que es lo que ellos tienen enfrente en su sistema.
  const [filtroLote, setFiltroLote] = useState('')
  // Filtro por día de ENTREGA (plan 31): '' cualquiera · 'hoy' · 'manana' · 'fecha' (el de abajo).
  // El rango de arriba es por día de toma; para armar el reparto importa cuándo se entrega.
  const [filtroEntrega, setFiltroEntrega] = useState('')
  const [diaEntregaElegido, setDiaEntregaElegido] = useState(() => hoyStr())
  // Selección para asignar repartidor en masa. Se guardan ids; lo que cuenta es lo que además
  // sigue VISIBLE y elegible (`seleccionados`, más abajo): nunca se asigna algo que no se ve.
  const [seleccionando, setSeleccionando] = useState(false)
  const [seleccion, setSeleccion] = useState(() => new Set())
  const [repartidorMasivo, setRepartidorMasivo] = useState('')
  const [asignandoMasivo, setAsignandoMasivo] = useState(false)
  const lotes = useLotesExport()
  const equipo = usePerfilesEquipo()
  const repartidores = useMemo(() => (equipo || []).filter((u) => u.rol === 'repartidor'), [equipo])
  const [vista, setVista] = useState('activos')  // 'activos' | 'papelera'
  const [detalle, setDetalle] = useState(null)   // { pedido, lineas } — el pedido abierto
  const [ticket, setTicket] = useState(null)     // { pedido, lineas } — el comprobante
  const [editando, setEditando] = useState(null)  // { pedido, lineas } — el que se está corrigiendo
  const [cargandoDetalle, setCargandoDetalle] = useState(false)
  const [exportando, setExportando] = useState(false)
  const [consolidado, setConsolidado] = useState(null) // { pedidos, meta } — foto de la lista al abrir

  const dias = RANGOS.find((r) => r.key === rango)?.dias ?? 6
  // `useMemo` sobre el rango: sin él, cada render arma dos Date nuevas, cambian las dependencias
  // del efecto de `usePedidos` y la pantalla consulta en loop.
  const conFechas = rango === 'fechas' && !!fechaDesde && !!fechaHasta
  const { desde, hasta } = useMemo(
    () => (conFechas ? rangoDeFechas(fechaDesde, fechaHasta) : rangoDe(dias)),
    [conFechas, fechaDesde, fechaHasta, dias],
  )
  /* Dos consultas, una por pestaña, y las dos montadas siempre. La de la papelera no está de más:
     sin ella no habría con qué numerar la pestaña, y una papelera que no dice cuánto tiene adentro
     es una que nadie abre. Entre las dos traen las mismas filas que traía la consulta única de
     antes — el costo no cambió, se repartió. */
  const { pedidos: activosRango, cargando, completo, total: totalRango, error, recargar, aplicar: aplicarActivo, quitar: quitarActivo } = usePedidos({
    desde, hasta, idVendedor: null,
  })
  const { pedidos: anuladosRango, cargando: cargandoPapelera, completo: completoPapelera, error: errorPapelera, recargar: recargarPapelera, aplicar: aplicarAnulado, quitar: quitarAnulado } =
    usePedidos({ desde, hasta, idVendedor: null, papelera: true })

  /* 🩸 FILTROS DIFERIDOS (19/11/2026, plan 50). Con 30 días (4 519 pedidos) cada letra del buscador,
     cada filtro y cada persona tildada volvía a filtrar y dibujar todo ANTES de mostrar la letra: el
     teclado se trababa. Con `useDeferredValue` (el mismo recurso de Supervisión) el control responde
     al instante y la lista se pone al día detrás, interrumpible si llega otra letra. Lo que se calcula
     sobre la lista (resumen, consolidado, exportar) usa los diferidos: coincide con lo que se ve. */
  const busquedaDif = useDeferredValue(busqueda)
  const vendedoresSelDif = useDeferredValue(vendedoresSel)
  const filtroEstadoDif = useDeferredValue(filtroEstado)
  const filtroRepartidorDif = useDeferredValue(filtroRepartidor)
  const filtroLoteDif = useDeferredValue(filtroLote)
  const vistaDif = useDeferredValue(vista)
  // Las personas salen de las dos listas COMPLETAS del rango: si alguien sólo tiene pedidos
  // anulados, tiene que seguir estando en el selector — si no, filtrar por esa persona sería
  // imposible justo cuando se la quiere revisar.
  const personas = useMemo(() => vendedoresDe([...activosRango, ...anuladosRango]), [activosRango, anuladosRango])
  // Lo mismo que antes hacía la consulta con `id_vendedor`: el resto de la pantalla (pestañas,
  // retenidos, "de N", Vendido, Exportar) sigue viendo sólo a las personas elegidas.
  const dePersonas = useCallback((lista) => (vendedoresSelDif.size ? lista.filter((p) => vendedoresSelDif.has(p.id_vendedor)) : lista), [vendedoresSelDif])
  const activos = useMemo(() => dePersonas(activosRango), [dePersonas, activosRango])
  const anulados = useMemo(() => dePersonas(anuladosRango), [dePersonas, anuladosRango])

  const enPapelera = vista === 'papelera'
  // La lista sigue a la pestaña diferida: cambiar de pestaña con 4 500 filas tampoco traba el toque.
  const enPapeleraLista = vistaDif === 'papelera'
  const pedidosVista = enPapeleraLista ? anulados : activos

  // Lo que se ve: la pestaña, pasada por el buscador y los filtros. Los filtros de estado, de
  // repartidor y de exportación son de la lista viva; en la papelera sólo aplica el buscador.
  const hayFiltro = !!(busqueda.trim() || (!enPapelera && (filtroEstado || filtroRepartidor || filtroLote || filtroEntrega || soloRevisar)))
  const hayFiltroLista = !!(busquedaDif.trim() || (!enPapeleraLista && (filtroEstadoDif || filtroRepartidorDif || filtroLoteDif || filtroEntrega || soloRevisar)))
  const diaEntregaFiltro = filtroEntrega === 'hoy' ? hoyStr()
    : filtroEntrega === 'manana' ? hoyStr(new Date(Date.now() + 86400000))
    : filtroEntrega === 'fecha' ? diaEntregaElegido : ''
  const pedidos = useMemo(() => {
    const q = normalizar(busquedaDif.trim())
    return pedidosVista.filter((p) => {
      if (q) {
        const pajar = normalizar(`${p.numero || ''} ${p.comercio?.name || ''} ${p.comercio?.codigo || ''} ${p.nombreVendedor || ''}`)
        if (!pajar.includes(q)) return false
      }
      if (enPapeleraLista) return true
      if (filtroEstadoDif && p.estado !== filtroEstadoDif) return false
      if (filtroRepartidorDif === 'sin' ? !!p.id_repartidor : (filtroRepartidorDif && p.id_repartidor !== filtroRepartidorDif)) return false
      if (filtroLoteDif === 'sin' && p.exportado_ts) return false
      if (filtroLoteDif === 'ret' && !retencion(p)) return false
      if (filtroLoteDif === 'erp_sin' && (!p.exportado_ts || p.erp_estado)) return false
      if (filtroLoteDif === 'erp_igual' && p.erp_estado !== 'igual') return false
      if (filtroLoteDif === 'erp_mod' && p.erp_estado !== 'modificado') return false
      if (filtroLoteDif === 'erp_asignar' && (!p.erp_estado || p.id_repartidor)) return false
      if (filtroLoteDif && !ETIQUETA_FILTRO_ERP[filtroLoteDif] && filtroLoteDif !== 'sin' && filtroLoteDif !== 'ret' && String(p.export_lote || '') !== filtroLoteDif) return false
      if (diaEntregaFiltro && diaEntrega(p) !== diaEntregaFiltro) return false
      if (soloRevisar && !aRevisar.has(p.id)) return false
      return true
    })
  }, [pedidosVista, busquedaDif, enPapeleraLista, filtroEstadoDif, filtroRepartidorDif, filtroLoteDif, diaEntregaFiltro, retencion, soloRevisar, aRevisar])
  // La lista se dibuja de a poco (60 y de a 100 al bajar). Cambiar un filtro vuelve arriba; la carga
  // progresiva (la lista que crece sola mientras llegan páginas) no.
  const claveLista = `${vistaDif}|${desde}|${hasta}|${busquedaDif}|${filtroEstadoDif}|${filtroRepartidorDif}|${filtroLoteDif}|${diaEntregaFiltro}|${soloRevisar}|${[...vendedoresSelDif].join(',')}`
  const { visibles: pedidosDibujados, hayMas, faltan, mostrarMas, centinelaRef } = useListaProgresiva(pedidos, { clave: claveLista })
  // ¿La lista ya refleja lo último que se tocó? Mientras no, consolidar o exportar esperan un instante.
  const listaAlDia = busqueda === busquedaDif && vendedoresSel === vendedoresSelDif && filtroEstado === filtroEstadoDif
    && filtroRepartidor === filtroRepartidorDif && filtroLote === filtroLoteDif && vista === vistaDif

  // Lo que se asigna: lo tildado que sigue en pantalla y se puede repartir. Cambiar un filtro no
  // borra la tilde, pero lo que dejó de verse no entra.
  const seleccionados = useMemo(
    () => (seleccionando && !enPapeleraLista ? pedidos.filter((p) => seleccion.has(p.id) && elegibleReparto(p)) : []),
    [seleccionando, enPapeleraLista, pedidos, seleccion],
  )
  const elegiblesVisibles = useMemo(() => pedidos.filter(elegibleReparto), [pedidos])
  const puedeAsignar = ['superadmin', 'admin', 'encargado'].includes(rol)

  const alternar = useCallback((id) => {
    setSeleccion((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  }, [])

  function salirDeSeleccion() {
    setSeleccionando(false)
    setSeleccion(new Set())
  }
  const cargandoAhora = enPapeleraLista ? cargandoPapelera : cargando
  // Todas las páginas del rango llegaron (las dos pestañas): recién ahí se consolida o se exporta.
  const listaCompleta = completo && completoPapelera

  /* RETENIDOS (18/09/2026, db/74): pedidos vivos que el canal al ERP NO va a mandar hasta que alguien
     cargue el código que falta. Se cuentan sobre la lista completa del rango (no la filtrada) y se
     agrupan por lo que falta, con los nombres: "falta el código de vendedor de Nelson y Javier" es
     accionable; "3 retenidos" no. Es la contracara de retenerlos en la base — que nadie los pierda. */
  const retenidos = useMemo(() => activos.filter((p) => retencion(p)), [activos, retencion])
  const avisoRetenidos = useMemo(() => {
    if (!retenidos.length) return null
    const vend = new Set(), cli = new Set()
    // db/92: los que esperan a que su cliente salga al ERP. No falta cargar nada: se cuentan aparte
    // para no mandar a nadie a "cargar un código" que ya está.
    let esperanCliente = 0
    for (const p of retenidos) {
      const m = retencion(p)
      if (m === 'vendedor') vend.add(p.nombreVendedor || 'alguien sin nombre')
      else if (m === 'clienteSinEnviar') esperanCliente++
      else cli.add(p.comercio?.name || 'un comercio sin nombre')
    }
    const frases = []
    const partes = []
    if (vend.size) partes.push(`el código de vendedor de ${[...vend].join(', ')} (Menú → Usuarios → "Código ERP")`)
    if (cli.size) partes.push(`el código de cliente de ${[...cli].join(', ')} (Menú → Clientes)`)
    const nCargar = retenidos.length - esperanCliente
    if (nCargar) frases.push(`${nCargar} pedido${nCargar === 1 ? '' : 's'} no sale${nCargar === 1 ? '' : 'n'} al ERP hasta cargar ${partes.join(' y ')}.`)
    if (esperanCliente) frases.push(`${esperanCliente} espera${esperanCliente === 1 ? '' : 'n'} a que su cliente nuevo llegue al ERP (sale solo, cada 30 minutos).`)
    return frases.join(' ')
  }, [retenidos, retencion])
  const errorAhora = enPapeleraLista ? errorPapelera : error

  // db/126: los marcados de los últimos 90 días, menos los que ya se anularon en esta pantalla.
  const idsRevisar = useMemo(() => {
    const anuladosYa = new Set(anuladosRango.map((p) => p.id))
    return [...aRevisar.keys()].filter((id) => !anuladosYa.has(id))
  }, [aRevisar, anuladosRango])

  /** Muestra los marcados. Si alguno queda fuera del rango elegido, el rango pasa a cubrir esos días. */
  function verARevisar() {
    setVista('activos')
    setBusqueda(''); setFiltroEstado(''); setFiltroRepartidor(''); setFiltroLote(''); setFiltroEntrega('')
    setVendedoresSel(new Set())
    const fechas = idsRevisar.map((id) => new Date(aRevisar.get(id).created_at)).sort((a, b) => a - b)
    if (fechas.some((f) => f < new Date(desde) || f >= new Date(hasta))) {
      setFechaDesde(hoyStr(fechas[0]))
      setFechaHasta(hoyStr(fechas[fechas.length - 1]))
      setRango('fechas')
    }
    setSoloRevisar(true)
  }

  /* Las dos listas se recargan juntas SIEMPRE (botón "Reintentar"). Anular saca una fila de una y la
     mete en la otra, y borrar la saca de la papelera: refrescar sólo la pestaña que se está mirando
     dejaría la otra mostrando el pedido que se acaba de mover. */
  const recargarTodo = useCallback(() => { recargar(); recargarPapelera() }, [recargar, recargarPapelera])

  /* 🩸 DESPUÉS DE UNA ACCIÓN NO SE RELEE: SE APLICA (13/09/2026). Hasta hoy anular, corregir,
     asignar o borrar terminaban en `recargarTodo()` — las dos consultas paginadas otra vez, la
     lista pasando por "Cargando pedidos…", y sin red la pantalla vacía. Las mutaciones ya devuelven
     la fila como queda; acá se la aplica a LAS DOS listas (cada `aplicar` decide si la fila le
     corresponde por estado) y al detalle abierto, si es el mismo pedido. El rechazo silencioso de
     RLS lo detecta la cola (ver usePedidos.js). */
  const alAplicado = useCallback(({ accion, pedido }) => {
    if (!pedido?.id) return
    if (accion === 'borrar') { quitarActivo(pedido.id); quitarAnulado(pedido.id); return }
    aplicarActivo(pedido)
    aplicarAnulado(pedido)
    setDetalle((d) => (d && d.pedido?.id === pedido.id ? { ...d, pedido: { ...d.pedido, ...pedido } } : d))
  }, [aplicarActivo, aplicarAnulado, quitarActivo, quitarAnulado])

  // Sobre lo que se ve: con un filtro puesto, "Vendido" es lo vendido de esa selección.
  const totalVendido = useMemo(() => (enPapeleraLista ? activos : pedidos).reduce((a, p) => a + Number(p.monto_total || 0), 0), [enPapeleraLista, activos, pedidos])

  /**
   * Bajar el archivo para facturar en el sistema del cliente, en el formato ASCII de 25 campos que
   * espera su ERP (`lib/asciiPedidos.js`, verificado contra el archivo real del 09/09/2026).
   *
   * ⚠️ ESTO NO MARCA LOS PEDIDOS COMO ENVIADOS. Es la vía de REVISIÓN; la que lleva la cuenta de lo
   * que ya se mandó es la automática (`export-pedidos`, db/62). Si este botón marcara, alguien
   * bajando 30 días para mirarlos dejaría fuera del ERP todo lo pendiente, sin enterarse.
   *
   * Se exporta lo que está EN PANTALLA — mismo rango, misma persona — y no "los de hoy" por su
   * cuenta: si el botón bajara algo distinto de lo que la lista muestra, no habría forma de revisar
   * antes de facturar, que es justo para lo que sirve esta pantalla.
   *
   * Sale de `activos` y no de `pedidos`, que ahora depende de la pestaña: un pedido anulado no se
   * factura —mandarlo al otro sistema es el error que la anulación viene a evitar— y estando parado
   * en la papelera, `pedidos` son TODOS anulados. El botón igual sólo se ofrece en la otra pestaña;
   * esto es el cinturón además del tirante.
   */
  async function exportar() {
    // `pedidos` ya es la lista viva filtrada (la pestaña de papelera no ofrece el botón).
    const paraExportar = pedidos.filter((p) => p.estado !== 'Anulado')
    if (!paraExportar.length) { onToast?.('No hay pedidos para exportar en este rango.'); return }
    setExportando(true)
    try {
      const r = await exportarPedidosAscii(paraExportar)
      onToast?.(`${r.pedidos} pedidos · ${r.filas} renglones` + (r.sinLineas ? ` · ⚠ ${r.sinLineas} sin líneas` : ''))
    } catch (e) {
      onToast?.('No se pudo exportar: ' + (e?.message || 'sin conexión'))
    } finally {
      setExportando(false)
    }
  }

  /**
   * CONSOLIDADO DE ARTÍCULOS (plan 42). Mismo criterio que `exportar()`: lo que la lista muestra
   * (rango, personas y filtros), sin anulados. Se abre con una FOTO de la lista: si un pedido cambia
   * mientras está abierto, el consolidado no se recalcula por debajo de quien lo está leyendo.
   */
  function abrirConsolidado() {
    const lista = pedidos.filter((p) => p.estado !== 'Anulado')
    if (!lista.length) { onToast?.('No hay pedidos en la lista para consolidar.'); return }
    const dd = (s) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`
    // Los días del rango, en hora local (el `hasta` es exclusivo: se le resta un instante).
    const desdeDia = hoyStr(new Date(desde))
    const hastaDia = hoyStr(new Date(new Date(hasta).getTime() - 1))
    const elegidas = personas.filter((p) => vendedoresSelDif.has(p.id)).map((p) => p.nombre)
    const nombreRep = (id) => repartidores.find((r) => r.id === id)?.nombre || 'repartidor'
    const otros = []
    if (filtroEstadoDif) otros.push(`Estado: ${filtroEstadoDif}`)
    if (filtroRepartidorDif) otros.push(filtroRepartidorDif === 'sin' ? 'Sin repartidor' : `Repartidor: ${nombreRep(filtroRepartidorDif)}`)
    if (filtroLoteDif) otros.push(filtroLoteDif === 'sin' ? 'ERP: sin exportar' : filtroLoteDif === 'ret' ? 'ERP: retenidos' : ETIQUETA_FILTRO_ERP[filtroLoteDif] || `ERP: lote #${filtroLoteDif}`)
    if (diaEntregaFiltro) otros.push(`Entrega: ${dd(diaEntregaFiltro)}`)
    if (soloRevisar) otros.push('Para revisar')
    if (busquedaDif.trim()) otros.push(`Búsqueda: "${busquedaDif.trim()}"`)
    setConsolidado({
      pedidos: lista,
      meta: {
        desdeDia, hastaDia,
        rangoTexto: desdeDia === hastaDia ? dd(desdeDia) : `${dd(desdeDia)} al ${dd(hastaDia)}`,
        personasTexto: !vendedoresSelDif.size ? 'Todas las personas' : elegidas.join(', ') || `${vendedoresSelDif.size} personas`,
        otrosFiltros: otros,
        quien: perfil?.nombre || '',
      },
    })
  }

  /** Asigna (o saca) el repartidor a todo lo seleccionado, en UNA mutación (`updateMany`). Como el
   *  resto de las acciones, no relee: aplica las filas resultantes a la lista. */
  async function asignarMasivo() {
    if (!seleccionados.length) return
    setAsignandoMasivo(true)
    try {
      const filas = await asignarRepartidorMasivo(seleccionados, repartidorMasivo || null)
      for (const p of filas) alAplicado({ accion: 'asignar', pedido: p })
      const quien = repartidores.find((r) => r.id === repartidorMasivo)?.nombre
      const n = `${filas.length} pedido${filas.length === 1 ? '' : 's'}`
      onToast?.(repartidorMasivo ? `${n} asignado${filas.length === 1 ? '' : 's'} a ${quien || 'el repartidor'}` : `${n} sin repartidor`)
      salirDeSeleccion()
    } catch (e) {
      onToast?.('No se pudo asignar: ' + (e?.message || 'sin conexión'))
    } finally {
      setAsignandoMasivo(false)
    }
  }

  const abrir = useCallback(async (pedido) => {
    setCargandoDetalle(true)
    try {
      setDetalle({ pedido, lineas: await itemsDePedido(pedido.id) })
    } catch (e) {
      onToast?.('No se pudieron leer las líneas: ' + (e?.message || 'sin conexión'))
    } finally {
      setCargandoDetalle(false)
    }
  }, [onToast])

  // Lo que necesita cada fila, estable entre dibujos: así `FilaPedido` (memo) sólo se vuelve a
  // dibujar si cambió SU pedido o su tilde, no todas cada vez que se toca una.
  const conTilde = seleccionando && !enPapeleraLista
  const onTocar = useCallback((p, elegible) => (conTilde ? (elegible && alternar(p.id)) : abrir(p)), [conTilde, alternar, abrir])
  const nombreRepartidor = useMemo(() => new Map(repartidores.map((r) => [r.id, r.nombre])), [repartidores])

  return (
    <div style={sx('padding:14px;max-width:900px;margin:0 auto')}>
      {/* Va PRIMERO, arriba de los filtros: si una anulación o un borrado quedaron afuera, esa es
          la noticia más importante de la pantalla — todo lo de abajo puede estar mostrando algo
          distinto de lo que la persona cree haber hecho. */}
      <AvisoCuarentena tabla="pedidos" />

      {/* ── Filtros ─────────────────────────────────────────────────────────────────────── */}
      <div style={sx('display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:12px')}>
        <div style={sx('display:flex;gap:6px')}>
          {RANGOS.map((r) => (
            <button
              key={r.key}
              onClick={() => setRango(r.key)}
              className="lu-press"
              style={{
                ...sx('padding:7px 13px;border-radius:99px;font-size:12.5px;font-weight:600;cursor:pointer'),
                border: `1px solid ${rango === r.key ? 'var(--primary)' : 'var(--line2)'}`,
                background: rango === r.key ? 'var(--primary-tint)' : 'transparent',
                color: rango === r.key ? 'var(--deep)' : 'var(--muted)',
              }}
            >{r.label}</button>
          ))}
        </div>

        {rango === 'fechas' && (
          <div style={sx('display:flex;gap:6px;align-items:center;flex-wrap:wrap')}>
            <label style={sx('display:flex;gap:5px;align-items:center;font-size:12px;color:var(--muted)')}>
              Desde
              <input type="date" value={fechaDesde} max={hoyStr()} onChange={(e) => setFechaDesde(e.target.value)} className="lu-input"
                style={sx('padding:6px 8px;border:1px solid var(--line2);border-radius:10px;background:var(--surface);color:var(--text);font-size:max(12.5px, var(--piso-entrada))')} />
            </label>
            <label style={sx('display:flex;gap:5px;align-items:center;font-size:12px;color:var(--muted)')}>
              Hasta
              <input type="date" value={fechaHasta} max={hoyStr()} onChange={(e) => setFechaHasta(e.target.value)} className="lu-input"
                style={sx('padding:6px 8px;border:1px solid var(--line2);border-radius:10px;background:var(--surface);color:var(--text);font-size:max(12.5px, var(--piso-entrada))')} />
            </label>
          </div>
        )}

        <SelectorPersonas personas={personas} valor={vendedoresSel} onCambio={setVendedoresSel} />

        <input
          type="search"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder="Buscar número, comercio o persona"
          aria-label="Buscar pedidos"
          style={sx('flex:1;min-width:170px;padding:7px 10px;border:1px solid var(--line2);border-radius:10px;background:var(--surface);color:var(--text);font-size:max(12.5px, var(--piso-entrada))')}
        />

        {/* Para facturar en el sistema del cliente. Va con los filtros y no arriba del todo porque
            lo que baja es EXACTAMENTE lo que la lista muestra. No aparece en la papelera: ahí no hay
            nada que facturar, y un botón de exportar sobre pedidos anulados sólo puede terminar mal. */}
        {/* Consolidado de artículos (plan 42): lo mismo que la lista, sumado por artículo. Con
            "todas las empresas" (superadmin) mezclaría distribuidoras: se pide elegir una. */}
        {!enPapelera && (
        <button
          onClick={abrirConsolidado}
          disabled={!listaCompleta || !listaAlDia || esTodas || !pedidos.length}
          title={esTodas ? 'Elegí una empresa para sacar el consolidado' : !listaCompleta ? 'Esperá a que terminen de llegar los pedidos' : 'Total por artículo de los pedidos de la lista'}
          className="lu-press"
          style={{
            ...sx('margin-left:auto;display:flex;align-items:center;gap:7px;padding:7px 13px;border-radius:10px;font-size:12.5px;font-weight:600;cursor:pointer'),
            border: '1px solid var(--primary)',
            background: 'var(--primary-tint)',
            color: 'var(--deep)',
            opacity: !listaCompleta || !listaAlDia || esTodas || !pedidos.length ? 0.5 : 1,
          }}
        >
          Consolidado
        </button>
        )}
        {!enPapelera && (
        <button
          onClick={exportar}
          disabled={exportando || !listaCompleta || !listaAlDia}
          className="lu-press"
          style={{
            ...sx('display:flex;align-items:center;gap:7px;padding:7px 13px;border-radius:10px;font-size:12.5px;font-weight:600;cursor:pointer'),
            border: '1px solid var(--line2)',
            background: 'var(--surface)',
            color: 'var(--muted)',
            opacity: exportando || !listaCompleta || !listaAlDia ? 0.5 : 1,
          }}
        >
          <Bajar size={14} />
          {exportando ? 'Armando…' : 'Exportar para facturar'}
        </button>
        )}
      </div>

      {/* ── Las dos pestañas ────────────────────────────────────────────────────────────────
          La papelera lleva el número adentro: es la única forma de que alguien note que hay algo
          esperando el mes. Sin el contador, una pestaña que casi siempre está vacía se vuelve
          invisible justo el día que no lo está. */}
      <div style={sx('display:flex;gap:6px;margin-bottom:12px;border-bottom:1px solid var(--line)')}>
        {[
          { key: 'activos',  label: 'Pedidos',  n: activos.length,  color: 'var(--primary)', on: 'var(--on-primary)' },
          { key: 'papelera', label: 'Papelera', n: anulados.length, color: 'var(--danger)', on: 'var(--on-danger)' },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => setVista(t.key)}
            className="lu-press"
            style={{
              ...sx('padding:8px 14px;border:none;background:transparent;font-size:13px;font-weight:600;cursor:pointer;margin-bottom:-1px'),
              borderBottom: `2px solid ${vista === t.key ? t.color : 'transparent'}`,
              color: vista === t.key ? 'var(--text)' : 'var(--muted)',
            }}
          >
            {t.label}
            {t.n > 0 && (
              <span style={{
                ...sx('margin-left:6px;padding:1px 7px;border-radius:99px;font-size:11px;font-family:var(--font-mono)'),
                background: vista === t.key ? t.color : 'var(--surface2)',
                color: vista === t.key ? t.on : 'var(--faint)',
              }}>{t.n}</span>
            )}
          </button>
        ))}
      </div>

      {/* ── Filtros de la lista viva: estado de entrega · repartidor · sin exportar ─────── */}
      {!enPapelera && (
        <div style={sx('display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:12px')}>
          {['', ...ESTADOS_ENTREGA].map((e) => {
            const on = filtroEstado === e
            const [color, tint] = e ? tonoEstado(e) : ['var(--text)', 'var(--surface2)']
            return (
              <button
                key={e || 'todos'}
                onClick={() => setFiltroEstado(e)}
                className="lu-press"
                style={{
                  ...sx('padding:5px 11px;border-radius:99px;font-size:11.5px;font-weight:600;cursor:pointer'),
                  border: `1px solid ${on ? color : 'var(--line2)'}`,
                  background: on ? tint : 'transparent',
                  color: on ? color : 'var(--muted)',
                }}
              >{e || 'Todos'}</button>
            )
          })}
          <select
            value={filtroRepartidor}
            onChange={(e) => setFiltroRepartidor(e.target.value)}
            style={sx('padding:5px 9px;border:1px solid var(--line2);border-radius:10px;background:var(--surface);color:var(--text);font-size:max(11.5px, var(--piso-entrada))')}
          >
            <option value="">Cualquier repartidor</option>
            <option value="sin">Sin repartidor</option>
            {repartidores.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
          </select>
          {/* Lote ERP: "lo que administración ya solicitó", por bajada. Los lotes los ve el admin
              (policy db/62); "sin exportar" y "retenidos" salen de la fila y los ve cualquiera. */}
          <select
            value={filtroLote}
            onChange={(e) => {
              const v = e.target.value
              setFiltroLote(v)
              // Un lote más viejo que el rango mostraría una lista vacía sin explicación: el rango
              // se abre solo a 30 días (más atrás no hay rango; el lote igual queda en el select).
              const l = lotes.find((x) => String(x.lote) === v)
              if (l && l.ts < desde) setRango('30')
            }}
            title="Exportación al sistema de gestión (ERP)"
            style={sx('padding:5px 9px;border:1px solid var(--line2);border-radius:10px;background:var(--surface);color:var(--text);font-size:max(11.5px, var(--piso-entrada))')}
          >
            <option value="">ERP: todos</option>
            <option value="sin">Sin exportar</option>
            {retenidos.length > 0 && <option value="ret">Retenidos · {retenidos.length}</option>}
            {Object.entries(ETIQUETA_FILTRO_ERP).map(([v, t]) => <option key={v} value={v}>{t.replace('ERP: ', '')}</option>)}
            {lotes.map((l) => <option key={l.lote} value={String(l.lote)}>Lote #{l.lote} · {fmtFecha(l.ts)} · {l.pedidos}</option>)}
          </select>
          {/* Día de entrega (plan 31): el reparto se arma por cuándo se entrega, no por cuándo se tomó. */}
          <select
            value={filtroEntrega}
            onChange={(e) => setFiltroEntrega(e.target.value)}
            title="Día de entrega del pedido"
            style={sx('padding:5px 9px;border:1px solid var(--line2);border-radius:10px;background:var(--surface);color:var(--text);font-size:max(11.5px, var(--piso-entrada))')}
          >
            <option value="">Entrega: cualquier día</option>
            <option value="hoy">Entrega: hoy</option>
            <option value="manana">Entrega: mañana</option>
            <option value="fecha">Entrega: elegir día</option>
          </select>
          {filtroEntrega === 'fecha' && (
            <input type="date" value={diaEntregaElegido} onChange={(e) => setDiaEntregaElegido(e.target.value)} aria-label="Día de entrega" className="lu-input"
              style={sx('padding:5px 8px;border:1px solid var(--line2);border-radius:10px;background:var(--surface);color:var(--text);font-size:max(11.5px, var(--piso-entrada))')} />
          )}
          {puedeAsignar && (
            <button
              onClick={() => (seleccionando ? salirDeSeleccion() : setSeleccionando(true))}
              className="lu-press"
              style={{
                ...sx('padding:5px 11px;border-radius:99px;font-size:11.5px;font-weight:600;cursor:pointer'),
                border: `1px solid ${seleccionando ? 'var(--primary)' : 'var(--line2)'}`,
                background: seleccionando ? 'var(--primary-tint)' : 'transparent',
                color: seleccionando ? 'var(--deep)' : 'var(--muted)',
              }}
            >{seleccionando ? 'Cancelar selección' : 'Seleccionar para reparto'}</button>
          )}
          {hayFiltro && (
            <button
              onClick={() => { setBusqueda(''); setFiltroEstado(''); setFiltroRepartidor(''); setFiltroLote(''); setFiltroEntrega(''); setSoloRevisar(false) }}
              className="lu-press"
              style={sx('margin-left:auto;padding:5px 10px;border:none;background:transparent;color:var(--deep);font-size:11.5px;font-weight:600;cursor:pointer')}
            >Limpiar filtros</button>
          )}
        </div>
      )}

      {/* ── Retenidos ───────────────────────────────────────────────────────────────────── */}
      {!enPapelera && avisoRetenidos && (
        <div role="status" style={sx('display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 13px;background:var(--warning-tint);border:1px solid var(--warning);border-radius:var(--r-lg);margin-bottom:12px;font-size:12px;color:var(--text);line-height:1.5')}>
          <span style={sx('flex:1;min-width:200px')}><b>Retenidos.</b> {avisoRetenidos}</span>
          {filtroLote !== 'ret' && (
            <button onClick={() => setFiltroLote('ret')} className="lu-press" style={sx('padding:5px 10px;border:1px solid var(--warning);border-radius:99px;background:transparent;color:var(--warning);font-size:11.5px;font-weight:700;cursor:pointer')}>Ver cuáles</button>
          )}
        </div>
      )}

      {/* ── Para revisar ─────────────────────────────────────────────────────────────────
          Discreto a propósito: no frena nada, es para mirarlo cuando haya un rato. */}
      {!enPapelera && idsRevisar.length > 0 && (
        <div style={sx('display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:8px 12px;margin-bottom:12px;border:1px solid var(--line2);border-radius:var(--r-lg);font-size:12px;color:var(--muted);line-height:1.5')}>
          <span style={sx('flex:1;min-width:200px')}>
            <b style={sx('color:var(--warning)')}>{idsRevisar.length === 1 ? '1 pedido para revisar' : `${idsRevisar.length} pedidos para revisar`}</b>
            {' '}en los últimos {DIAS_A_REVISAR} días: el total no coincide con los renglones o falta un producto.
          </span>
          <button type="button" onClick={soloRevisar ? () => setSoloRevisar(false) : verARevisar} aria-pressed={soloRevisar} className="lu-press"
            style={sx('min-height:32px;padding:5px 11px;border:1px solid var(--line2);border-radius:99px;background:transparent;color:var(--deep);font-size:11.5px;font-weight:600;cursor:pointer')}
          >{soloRevisar ? 'Ver todos' : 'Ver cuáles'}</button>
        </div>
      )}

      {/* Carga progresiva (plan 50): la primera página ya se ve; el resto llega detrás. */}
      {!cargandoAhora && !errorAhora && !(enPapeleraLista ? completoPapelera : completo) && (
        <div role="status" style={sx('display:flex;align-items:center;gap:10px;padding:8px 12px;margin-bottom:9px;border:1px solid var(--line);border-radius:var(--r-lg);background:var(--surface2);font-size:12px;color:var(--muted)')}>
          <span style={sx('flex:1;min-width:0')}>
            Cargando pedidos… <b style={sx('font-family:var(--font-mono);color:var(--text)')}>{(enPapeleraLista ? anuladosRango : activosRango).length.toLocaleString('es-AR')}</b>
            {!enPapeleraLista && totalRango ? <> de <b style={sx('font-family:var(--font-mono);color:var(--text)')}>{totalRango.toLocaleString('es-AR')}</b></> : null}
          </span>
          {!enPapeleraLista && totalRango ? (
            <span style={sx('flex:none;width:90px;height:6px;border-radius:99px;background:var(--line);overflow:hidden')}>
              <span style={{ ...sx('display:block;height:100%;background:var(--primary);transition:width .25s ease'), width: `${Math.min(100, Math.round((activosRango.length / totalRango) * 100))}%` }} />
            </span>
          ) : null}
        </div>
      )}

      {/* ── Resumen ─────────────────────────────────────────────────────────────────────── */}
      {!enPapeleraLista ? (
        <div style={sx('display:flex;gap:18px;flex-wrap:wrap;padding:12px 14px;background:var(--surface);border:1px solid var(--line);border-radius:var(--r-lg);margin-bottom:12px;font-family:var(--font-mono);font-variant-numeric:tabular-nums')}>
          <div>
            <div style={sx('font-size:11px;color:var(--faint)')}>{hayFiltroLista ? 'Pedidos (filtrados)' : 'Pedidos'}</div>
            <div style={sx('font-size:19px;font-weight:700')}>{pedidos.length}{hayFiltroLista ? <span style={sx('font-size:11px;color:var(--faint);font-weight:400')}> de {activos.length}</span> : null}</div>
          </div>
          <div>
            <div style={sx('font-size:11px;color:var(--faint)')}>Vendido</div>
            <div style={sx('font-size:19px;font-weight:700')}>{fmtPesos(totalVendido)}</div>
          </div>
          {anulados.length > 0 && (
            <div>
              <div style={sx('font-size:11px;color:var(--faint)')}>Anulados</div>
              <div style={sx('font-size:19px;font-weight:700;color:var(--danger)')}>{anulados.length}</div>
            </div>
          )}
        </div>
      ) : (
        /* La papelera se explica sola arriba de todo. Un borrado automático que la gente descubre
           cuando ya pasó es un bug de comunicación, aunque el código haga lo correcto. */
        <div style={sx('padding:11px 13px;background:var(--surface);border:1px solid var(--line);border-radius:var(--r-lg);margin-bottom:12px;font-size:12px;color:var(--muted);line-height:1.55')}>
          Los pedidos anulados quedan acá <b>{DIAS_PAPELERA} días</b> y después se eliminan solos.
          Siguen sin contar para las ventas ni para facturación. Abriendo uno se puede ver el motivo,
          quién lo anuló, y borrarlo antes de tiempo.
        </div>
      )}

      {/* ── La lista ────────────────────────────────────────────────────────────────────── */}
      {/* El error NO tapa la lista (13/09/2026): sin red `usePedidos` conserva lo que había, así que
          lo que se ve es lo último que se leyó más lo que se aplicó localmente. El botón relee. */}
      {errorAhora && (
        <div style={sx('padding:13px;border:1px solid var(--danger);border-radius:var(--r-lg);color:var(--danger);font-size:12.5px;display:flex;align-items:center;gap:10px;flex-wrap:wrap')}>
          <span style={sx('flex:1;min-width:0')}>No se pudieron leer los pedidos: {errorAhora}</span>
          <button type="button" className="lu-press" onClick={recargarTodo} style={sx('padding:6px 10px;border:1px solid var(--danger);border-radius:var(--r-md);background:transparent;color:var(--danger);font-size:12px;font-weight:600;cursor:pointer')}>
            Reintentar
          </button>
        </div>
      )}

      {cargandoAhora && (
        <div style={sx('padding:26px;text-align:center;color:var(--faint);font-size:13px')}>Cargando pedidos…</div>
      )}

      {!errorAhora && !cargandoAhora && !pedidosVista.length && enPapeleraLista && !hayFiltroLista && (
        <div style={sx('padding:24px 16px;text-align:center;color:var(--muted);font-size:13px;line-height:1.6;background:var(--surface);border:1px solid var(--line);border-radius:var(--r-lg)')}>
          <b>La papelera está vacía.</b><br />
          No se anuló ningún pedido en este rango.
        </div>
      )}

      {!errorAhora && !cargandoAhora && !pedidos.length && hayFiltroLista && (
        <div style={sx('padding:24px 16px;text-align:center;color:var(--muted);font-size:13px;line-height:1.6;background:var(--surface);border:1px solid var(--line);border-radius:var(--r-lg)')}>
          <b>Ningún pedido coincide con la búsqueda o los filtros.</b><br />
          Hay {pedidosVista.length} en este rango{enPapeleraLista ? ' en la papelera' : ''}.
        </div>
      )}

      {!errorAhora && !cargandoAhora && !pedidosVista.length && !enPapeleraLista && !hayFiltroLista && (
        <div style={sx('padding:24px 16px;text-align:center;color:var(--muted);font-size:13px;line-height:1.6;background:var(--surface);border:1px solid var(--line);border-radius:var(--r-lg)')}>
          <b>No hay pedidos en este rango.</b><br />
          Los pedidos se empezaron a guardar el <b>19/08/2026</b>; antes de esa fecha la app los
          tomaba pero no los persistía, así que no hay historial anterior que mostrar.
        </div>
      )}

      {!cargandoAhora && pedidosDibujados.map((p) => {
        const elegible = conTilde && elegibleReparto(p)
        return (
          <FilaPedido
            key={p.id}
            p={p}
            enPapelera={enPapeleraLista}
            conTilde={conTilde}
            elegible={elegible}
            marcado={elegible && seleccion.has(p.id)}
            motivoRet={retencion(p)}
            revisar={aRevisar.has(p.id)}
            nombreRepartidor={p.id_repartidor ? (nombreRepartidor.get(p.id_repartidor) || '—') : ''}
            onTocar={onTocar}
          />
        )
      })}
      {!cargandoAhora && hayMas && (
        <div ref={centinelaRef} style={sx('padding:10px 0 4px;text-align:center')}>
          <button type="button" className="lu-press" onClick={mostrarMas}
            style={sx('padding:7px 14px;border:1px solid var(--line2);border-radius:99px;background:var(--surface);color:var(--deep);font-size:12px;font-weight:600;cursor:pointer')}>
            Mostrar más · faltan {faltan.toLocaleString('es-AR')}
          </button>
        </div>
      )}

      {/* ── Barra de asignación en masa ─────────────────────────────────────────────────
          Pegada abajo mientras se elige: el número y el botón tienen que estar a la vista aunque
          la lista sea larga. "Todos" toma los elegibles de lo que se ve, con los filtros puestos. */}
      {seleccionando && !enPapelera && (
        <div style={sx('position:sticky;bottom:0;z-index:5;margin-top:10px;padding:11px 13px;background:var(--surface);border:1px solid var(--primary);border-radius:var(--r-lg);box-shadow:var(--shadow-lg);display:flex;flex-wrap:wrap;gap:8px;align-items:center')}>
          <b style={sx('font-size:13px;font-family:var(--font-mono)')}>{seleccionados.length} seleccionado{seleccionados.length === 1 ? '' : 's'}</b>
          <button
            onClick={() => setSeleccion(new Set(elegiblesVisibles.map((p) => p.id)))}
            disabled={!elegiblesVisibles.length}
            className="lu-press"
            style={sx('padding:5px 10px;border:1px solid var(--line2);border-radius:99px;background:transparent;color:var(--deep);font-size:11.5px;font-weight:600;cursor:pointer')}
          >Todos los de la lista · {elegiblesVisibles.length}</button>
          <button
            onClick={() => setSeleccion(new Set())}
            disabled={!seleccionados.length}
            className="lu-press"
            style={sx('padding:5px 10px;border:1px solid var(--line2);border-radius:99px;background:transparent;color:var(--muted);font-size:11.5px;font-weight:600;cursor:pointer')}
          >Ninguno</button>
          <select
            value={repartidorMasivo}
            onChange={(e) => setRepartidorMasivo(e.target.value)}
            aria-label="Repartidor a asignar"
            style={sx('flex:1;min-width:150px;padding:7px 10px;border:1px solid var(--line2);border-radius:10px;background:var(--surface);color:var(--text);font-size:max(12.5px, var(--piso-entrada))')}
          >
            <option value="">Sin repartidor (quitar)</option>
            {repartidores.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
          </select>
          <button
            onClick={asignarMasivo}
            disabled={!seleccionados.length || asignandoMasivo}
            className="lu-press"
            style={{
              ...sx('padding:8px 14px;border:none;border-radius:10px;font-size:12.5px;font-weight:700;cursor:pointer'),
              background: 'var(--primary)',
              color: 'var(--on-primary)',
              opacity: !seleccionados.length || asignandoMasivo ? 0.5 : 1,
            }}
          >{asignandoMasivo ? 'Asignando…' : 'Asignar'}</button>
          {repartidores.length === 0 && (
            <div style={sx('flex-basis:100%;font-size:11.5px;color:var(--muted)')}>
              No hay ningún repartidor activo en el equipo. Se dan de alta desde <b>Usuarios</b>.
            </div>
          )}
        </div>
      )}

      {cargandoDetalle && (
        <div style={sx('padding:10px;text-align:center;color:var(--faint);font-size:12px')}>Abriendo…</div>
      )}

      {consolidado && (
        <ConsolidadoSheet
          pedidos={consolidado.pedidos}
          meta={consolidado.meta}
          onCerrar={() => setConsolidado(null)}
          onToast={onToast}
          nombreRepartidor={nombreRepartidor}
          onAbrirPedido={abrir}
        />
      )}

      {/* ── El pedido abierto ───────────────────────────────────────────────────────────── */}
      <DetallePedido
        detalle={detalle}
        rol={rol}
        userId={user?.id || null}
        revision={aRevisar.get(detalle?.pedido?.id)?.motivos}
        onCerrar={() => setDetalle(null)}
        onToast={onToast}
        onAplicado={alAplicado}
        onTicket={(d) => { setDetalle(null); setTicket(d) }}
        onEditar={(d) => { setDetalle(null); setEditando(d) }}
      />

      {/* La MISMA corrección que hace el vendedor. Quién puede lo decide la base: `items_upd` y
          `items_del` (db/55) van por `ids_a_mi_cargo()`, así que el encargado corrige los pedidos de
          su gente y el admin los de su empresa, sin una condición de rol escrita acá. */}
      {editando && (
        <EditarPedidoSheet
          pedido={editando.pedido}
          lineas={editando.lineas}
          userId={user?.id || null}
          onCerrar={() => setEditando(null)}
          onGuardado={(p) => alAplicado({ accion: 'editar', pedido: p })}
          onToast={onToast}
        />
      )}


      {/* El comprobante, con el MISMO componente que imprime el vendedor al confirmar. Un segundo
          ticket "para gestión" serían dos papeles que dicen cosas distintas del mismo pedido. */}
      {ticket && (
        <TicketPedido
          pedido={ticket.pedido}
          comercio={ticket.pedido.comercio}
          vendedor={{ nombre: ticket.pedido.nombreVendedor }}
          lineas={ticket.lineas}
          onCerrar={() => setTicket(null)}
        />
      )}
    </div>
  )
}

/**
 * Una fila de la lista. `memo` (plan 50): con miles de pedidos, tildar uno o abrir otro no vuelve a
 * dibujar los demás. Todo lo que recibe es estable o primitivo (`onTocar` es un useCallback, la
 * retención y el repartidor vienen ya resueltos).
 */
const ETIQUETA_FILTRO_ERP = {
  erp_sin: 'ERP: sin confirmar',
  erp_igual: 'ERP: confirmado igual',
  erp_mod: 'ERP: modificado',
  erp_asignar: 'ERP: confirmados sin repartidor',
}

function ChipErp({ p }) {
  if (!p?.erp_estado) return null
  const igual = p.erp_estado === 'igual'
  const comp = (p.erp_comprobantes || []).join(', ')
  return (
    <span
      title={`${igual ? 'Llegó igual al pedido tomado' : 'Modificado en el ERP'} · ${fmtFecha(p.erp_confirmado_ts)}${comp ? ` · ${comp}` : ''}`}
      style={{ ...sx('padding:1px 7px;border-radius:99px;font-size:11px;font-weight:700'), color: igual ? 'var(--success)' : 'var(--warning)', background: igual ? 'var(--success-tint)' : 'var(--warning-tint)' }}
    >
      {igual ? '✓ ERP igual' : `✎ ERP modificado · ${p.erp_diferencias || 0}`}
    </span>
  )
}

const FilaPedido = memo(function FilaPedido({ p, enPapelera, conTilde, elegible, marcado, motivoRet, revisar, nombreRepartidor, onTocar }) {
  const anulado = p.estado === 'Anulado'
  return (
    <div
      onClick={() => onTocar(p, elegible)}
      className="lu-press"
      role={conTilde ? 'checkbox' : 'button'}
      aria-checked={conTilde ? marcado : undefined}
      aria-disabled={conTilde && !elegible ? true : undefined}
      title={conTilde && !elegible ? `No se reasigna: está ${p.estado}` : undefined}
      style={{
        ...sx('display:flex;align-items:center;gap:11px;padding:11px 13px;margin-bottom:7px;background:var(--surface);border-radius:12px'),
        border: `1px solid ${anulado ? 'var(--danger)' : marcado ? 'var(--primary)' : 'var(--line)'}`,
        background: marcado ? 'var(--primary-tint)' : 'var(--surface)',
        opacity: anulado || (conTilde && !elegible) ? 0.5 : 1,
        cursor: conTilde && !elegible ? 'not-allowed' : 'pointer',
      }}
    >
      {conTilde && (
        <input type="checkbox" checked={marcado} disabled={!elegible} readOnly tabIndex={-1}
          style={sx('flex:none;width:18px;height:18px;accent-color:var(--primary);pointer-events:none')} />
      )}
      <div style={sx('flex:1;min-width:0')}>
        <div style={sx('display:flex;align-items:baseline;gap:7px')}>
          <span style={sx('font-family:var(--font-mono);font-size:11px;color:var(--faint)')}>#{p.numero || '—'}</span>
          <span style={{ ...sx('font-size:13.5px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap'), textDecoration: anulado ? 'line-through' : 'none' }}>
            {p.comercio?.name || 'Comercio dado de baja'}
          </span>
        </div>
        <div style={sx('display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:11px;color:var(--muted);margin-top:3px;font-family:var(--font-mono)')}>
          {/* Estado de entrega y marca de exportación (16/09/2026): hasta hoy la fila no decía
              si el pedido salió, llegó o ya se facturó — había que abrir cada uno. La pill
              sólo va en la lista viva; en la papelera el estado es siempre "Anulado" y ya lo
              dice la línea roja de abajo. */}
          {!anulado && (
            <span style={{ ...sx('padding:1px 7px;border-radius:99px;font-size:11px;font-weight:700;letter-spacing:.02em'), color: tonoEstado(p.estado)[0], background: tonoEstado(p.estado)[1] }}>
              {p.estado}
            </span>
          )}
          {p.exportado_ts && (
            <span title={`Exportado al ERP · ${fmtFecha(p.exportado_ts)}${p.export_lote ? ` · lote ${p.export_lote}` : ''}`} style={sx('padding:1px 7px;border-radius:99px;font-size:11px;font-weight:700;color:var(--muted);background:var(--surface2);border:1px solid var(--line2)')}>
              ERP{p.export_lote ? ` #${p.export_lote}` : ''}
            </span>
          )}
          <ChipErp p={p} />
          {revisar && !anulado && (
            <span style={{ ...sx('padding:1px 7px;border-radius:99px;font-size:11px;font-weight:700;border:1px solid var(--warning)'), color: 'var(--warning)' }}>Revisar</span>
          )}
          {/* Retenido (db/74): el canal no lo manda hasta que se cargue el código que falta.
              db/92: o hasta que su cliente nuevo llegue al ERP, que no pide cargar nada. */}
          {motivoRet && (
            <span title={motivoRet === 'clienteSinEnviar'
              ? 'No sale al ERP hasta que su cliente nuevo llegue al sistema de gestión. Sale solo en el próximo lote.'
              : `No sale al ERP: ${TEXTO_RETENCION[motivoRet]}. Cargalo y entra solo en el próximo lote.`} style={{ ...sx('padding:1px 7px;border-radius:99px;font-size:11px;font-weight:700'), color: 'var(--warning)', background: 'var(--warning-tint)' }}>
              Retenido · {TEXTO_RETENCION[motivoRet]}
            </span>
          )}
          <span>
          {fmtFecha(p.created_at)} · {p.nombreVendedor || '—'}
          {p.origen === 'vidriera' ? ' · tablet' : ''}
          {p.origen === 'whatsapp' && <> · <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#25D366', fontWeight: 600 }}><Whatsapp size={11} />WhatsApp</span></>}
          {/* La distancia informa; no acusa. Se muestra el número y nada más — el GPS de
              estos equipos miente hasta 30 m y el comercio puede no tener ubicación. */}
          {p.distancia_m != null ? ` · ${Math.round(p.distancia_m)} m` : ''}
          {/* Para armar el reparto (plan 31): cuándo se entrega y quién lo lleva, sin abrirlo. */}
          {diaEntrega(p) ? ` · entrega ${diaEntrega(p).slice(8, 10)}/${diaEntrega(p).slice(5, 7)}` : ''}
          {nombreRepartidor ? ` · reparte ${nombreRepartidor}` : ''}
          </span>
        </div>
        {anulado && (
          <div style={sx('font-size:11px;color:var(--danger);margin-top:3px')}>
            ANULADO{p.motivo_anulacion ? ` · ${p.motivo_anulacion}` : ''}
          </div>
        )}
        {/* La cuenta regresiva, sólo en la papelera: en la lista viva no hay ninguna que
            mostrar. Se pinta de rojo la última semana — que un pedido esté por desaparecer
            para siempre es lo único de esta pantalla que tiene urgencia real. */}
        {anulado && enPapelera && (
          <div style={{
            ...sx('font-size:11px;margin-top:2px;font-family:var(--font-mono)'),
            color: porVencer(p) ? 'var(--danger)' : 'var(--faint)',
            fontWeight: porVencer(p) ? 600 : 400,
          }}>
            {textoPapelera(p)}
          </div>
        )}
      </div>
      <div style={sx('flex:none;font-family:var(--font-mono);font-variant-numeric:tabular-nums;font-size:15px;font-weight:700')}>
        {fmtPesos(p.monto_total)}
      </div>
    </div>
  )
})
