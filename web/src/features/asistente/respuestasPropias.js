/**
 * LO QUE SE LE CONTESTA A VENDEDOR Y REPARTIDOR (plan 59 §14, parte 4). Funciones puras, con la forma de
 * respuestas.js. Hablan de esa persona: nunca «vendimos» ni un total que parezca de la empresa.
 */
import { fmtCant, fmtHora, hoyStr } from '../../lib/format'
import { periodoDeFabrica } from './consultas'
import * as R from './respuestas'
import * as E from './respuestasEquipo'

const { cuantos, enFrase, fechaCorta, nombrePeriodo, plata, rechazo, recortar, respuesta } = R

/** El tope de `clientes_dormidos` (db/136 le pide ése). */
export const TOPE_PROPIOS_DORMIDOS = 50

/** «Todavía no» si el período es hoy. */
const aunNo = (periodo) => (periodo.clave === 'hoy' ? 'Todavía no' : 'No')
const conCodigo = (c) => (c.codigo ? `${c.name} (cód. ${c.codigo})` : c.name)

/* ── Lo que no es de quien pregunta ───────────────────────────────────────────────────────────── */

function loQueHay(rol, hoy) {
  const periodo = periodoDeFabrica('hoy', hoy)
  const miDia = { etiqueta: 'Mi día', consulta: { tipo: 'mi_dia', propio: true, periodo } }
  if (rol === 'repartidor') return [miDia, { etiqueta: 'Cuántas me quedan', consulta: { tipo: 'entregas', periodo, foco: 'quedan' } }]
  return [
    miDia,
    { etiqueta: 'Cuánto vendí hoy', consulta: { tipo: 'ventas', periodo } },
    { etiqueta: 'Me falta visitar', consulta: { tipo: 'sin_visitar', periodo } },
  ]
}

export const ajena = (rol, hoy) => rechazo('Eso lo ve quien supervisa. Yo te muestro lo tuyo.', [], loQueHay(rol, hoy))

/** Sobran palabras: pueden ser el nombre de otra persona, así que no se contesta con lo propio. */
export const sobra = (buscado, rol, hoy) => rechazo(`No entendí «${buscado}». De otra persona no contesto: sólo te muestro lo tuyo.`, [], loQueHay(rol, hoy))

/* ── Vendedor ─────────────────────────────────────────────────────────────────────────────────── */

/** `filas`: día por día de `asistente_mis_ventas`. */
function sumar(filas, { desde, hasta }) {
  const t = { monto: 0, pedidos: 0, anulados: 0, visitas: 0, con: 0 }
  for (const f of filas) {
    if (f.dia < desde || f.dia > hasta) continue
    t.monto += Number(f.monto) || 0
    t.pedidos += Number(f.pedidos) || 0
    t.anulados += Number(f.anulados) || 0
    t.visitas += Number(f.visitas) || 0
    t.con += Number(f.visitas_con_pedido) || 0
  }
  return t
}

export function ventas(filas, { periodo, hoy }) {
  const t = sumar(filas, periodo)
  const texto = t.pedidos
    ? `${nombrePeriodo(periodo, hoy)} vendiste ${plata(t.monto)} en ${cuantos(t.pedidos, 'pedido')}.`
    : `${aunNo(periodo)} vendiste nada ${enFrase(periodo, hoy)}.`
  return respuesta(texto, [
    t.anulados && `${cuantos(t.anulados, 'anulado')}, no ${t.anulados === 1 ? 'suma' : 'suman'}.`,
  ], !t.pedidos ? [] : [
    { etiqueta: 'Lo más vendido', consulta: { tipo: 'mas_vendido', periodo } },
    { etiqueta: 'Mis visitas', consulta: { tipo: 'visitas', periodo } },
  ])
}

export function visitas(filas, { periodo, hoy, sinPedido }) {
  const t = sumar(filas, periodo)
  const tomados = t.pedidos > 0 && `Tomaste ${cuantos(t.pedidos, 'pedido')} por ${plata(t.monto)}.`
  if (!t.visitas) return respuesta(`${aunNo(periodo)} registraste visitas ${enFrase(periodo, hoy)}.`, [tomados])
  const titulo = nombrePeriodo(periodo, hoy)
  return respuesta(
    sinPedido ? `${titulo} hiciste ${cuantos(t.visitas - t.con, 'visita')} sin pedido, de ${fmtCant(t.visitas)}.` : `${titulo} hiciste ${cuantos(t.visitas, 'visita')}.`,
    [`${fmtCant(t.con)} con pedido (${Math.round((100 * t.con) / t.visitas)} % de efectividad).`, tomados],
    periodo.desde === hoy ? [{ etiqueta: 'Me falta visitar', consulta: { tipo: 'sin_visitar', periodo } }] : [],
  )
}

/** `datos`: lo que devuelve `asistente_mis_productos`. */
export function masVendido(datos, { periodo, hoy, orden, limite }) {
  const productos = datos?.productos || []
  if (!productos.length) return respuesta(`${aunNo(periodo)} vendiste productos ${enFrase(periodo, hoy)}.`)
  const menos = orden === 'menos'
  const vistos = productos.slice(0, limite || R.TOPE_LINEAS)
  const quedan = (Number(datos.total) || productos.length) - vistos.length
  return respuesta(`${nombrePeriodo(periodo, hoy)}: lo que ${menos ? 'menos' : 'más'} vendiste es ${productos[0].descripcion}.`, [
    ...vistos.map((p, i) => `${i + 1}. ${p.descripcion}: ${fmtCant(p.cantidad)} u. · ${plata(p.monto)}`),
    quedan > 0 && `y ${cuantos(quedan, 'producto')} más.`,
    `En total vendiste ${plata(datos.monto_total)} en productos.`,
    menos && 'Cuentan sólo los que vendiste al menos una vez.',
    'Ordenado por importe.',
  ])
}

/** `datos`: lo que devuelve `asistente_mis_sin_visitar`. */
export function sinVisitar(datos, { periodo, hoy }) {
  const titulo = nombrePeriodo(periodo, hoy)
  const tocaban = Number(datos?.tocaban) || 0
  const faltan = Number(datos?.sin_visitar) || 0
  const sinDias = Number(datos?.sin_dias) || 0
  const aclaracion = sinDias > 0 && (sinDias === 1
    ? '1 comercio tuyo no tiene días de visita cargados y no entra en la cuenta.'
    : `${fmtCant(sinDias)} comercios tuyos no tienen días de visita cargados y no entran en la cuenta.`)
  if (!tocaban) return respuesta(`${titulo} no te tocaba visitar a nadie.`, [aclaracion])
  if (!faltan) return respuesta(`${titulo}: ya visitaste ${tocaban === 1 ? 'el comercio que te tocaba' : `los ${fmtCant(tocaban)} comercios que te tocaban`}.`, [aclaracion])
  const lista = datos.vendedores?.[0]?.lista || []
  return respuesta(`${titulo}: te ${faltan === 1 ? 'falta' : 'faltan'} visitar ${cuantos(faltan, 'comercio')} de ${fmtCant(tocaban)} que te tocaban.`, [
    ...recortar(lista.map((c) => [c.nombre, c.localidad].filter(Boolean).join(' · ')), faltan),
    aclaracion,
  ])
}

/** `filas`: `asistente_mis_dormidos`. `comercios`: los vigentes (los archivados no cuentan). */
export function sinComprar(filas, comercios, { dias }) {
  const porId = new Map(comercios.map((c) => [c.id, c]))
  const dormidos = filas.filter((f) => porId.has(f.id_cliente))
  const hayMas = filas.length >= TOPE_PROPIOS_DORMIDOS
  const lapso = `${cuantos(dias, 'día')} o más`
  if (!dormidos.length && !hayMas) return respuesta(`Ninguno de tus comercios lleva ${lapso} sin comprarte.`, ['Cuentan los que alguna vez te compraron.'])
  const n = dormidos.length
  const quienes = hayMas ? `${fmtCant(n)} o más comercios no te compran` : n === 1 ? '1 comercio no te compra' : `${fmtCant(n)} comercios no te compran`
  return respuesta(`${quienes} hace ${lapso}.`, [
    ...recortar(dormidos.map((f) => {
      const c = porId.get(f.id_cliente)
      return [c.name, c.loc, `hace ${cuantos(f.dias_sin_comprar, 'día')}`].filter(Boolean).join(' · ')
    })),
    'Primero los que más te compraron. Cuentan sólo tus ventas.',
  ])
}

/** `filas`: los pedidos vivos propios de un día, del más temprano al más tarde. */
export function primero(filas, { periodo, hoy }) {
  if (periodo.desde !== periodo.hasta) return rechazo('El primer pedido lo busco de a un día: hoy, ayer, el viernes o una fecha como 15/12.')
  if (!filas.length) return respuesta(`${aunNo(periodo)} tomaste pedidos ${enFrase(periodo, hoy)}.`)
  const [f] = filas
  return respuesta(`${nombrePeriodo(periodo, hoy)}: tu primer pedido fue a las ${fmtHora(f.created_at)}.`, [
    `Pedido ${f.numero || 'sin número'} · ${f.cliente?.nombre_comercio || 'Comercio dado de baja'}`,
    `${cuantos(filas.length, 'pedido')} en el día.`,
    'La hora es la del primer pedido tomado.',
  ])
}

/* ── Pedidos y comercios ──────────────────────────────────────────────────────────────────────── */

export function pedido(fila, numero, c, rol) {
  if (!fila) return rechazo(`No encontré el pedido ${numero} entre ${rol === 'repartidor' ? 'los que te asignaron' : 'los tuyos'}.`)
  return R.pedido(fila, numero, c)
}

/** `pedidos`: los últimos propios de ese comercio, del más nuevo al más viejo, con los anulados. */
export function pedidosDeComercio(comercio, pedidos, { hoy, conFecha, rol }) {
  const nombre = conCodigo(comercio)
  const suyo = rol === 'repartidor' ? 'que te asignaron' : 'que tomaste'
  if (!pedidos.length) return respuesta(`${nombre}: no hay pedidos ${suyo}.`)
  const ultimo = pedidos.find((p) => p.estado !== 'Anulado')
  const texto = ultimo
    ? `${nombre}: el último pedido ${suyo} es del ${fechaCorta(hoyStr(new Date(ultimo.created_at)), hoy)}, ${plata(ultimo.monto_total)}.`
    : `${nombre}: los pedidos ${suyo} están anulados.`
  return { ...R.pedidosDeComercio(comercio, pedidos, { hoy, conFecha }), texto }
}

/* ── Repartidor ───────────────────────────────────────────────────────────────────────────────── */

const deOtroDia = (n) => (n === 1 ? '1 de las que quedan es de un día anterior.' : `${fmtCant(n)} de las que quedan son de días anteriores.`)

/** `datos`: `asistente_mis_entregas`. Con `hoja`, es lo que tiene hoy en la pantalla. */
export function entregas(datos, { periodo, hoy, foco }) {
  const hoja = datos?.hoja === true
  const r = datos?.repartidores?.[0]
  if (!r) return respuesta(hoja ? 'No tenés entregas en tu hoja de hoy.' : `No tenés pedidos para repartir ${enFrase(periodo, hoy)}.`)
  const n = (campo) => Number(r[campo]) || 0
  const de = `de ${fmtCant(n('asignados'))}`
  const quedan = n('pendientes')
  const dice = foco === 'quedan' ? (quedan ? `te ${quedan === 1 ? 'queda' : 'quedan'} ${cuantos(quedan, 'entrega')}, ${de}` : `no te queda ninguna entrega, ${de}`)
    : foco === 'sin_entregar' ? `${cuantos(quedan + n('no_entregados'), 'pedido')} sin entregar, ${de}`
      : foco === 'sin_foto' ? `${cuantos(n('sin_comprobante'), 'entrega')} sin foto del comprobante, de ${cuantos(n('entregados'), 'entregado')}`
        : foco === 'faltante' ? `${cuantos(n('con_faltante'), 'pedido')} con faltante, ${de}`
          : `entregaste ${fmtCant(n('entregados'))} de ${cuantos(n('asignados'), 'pedido')}`
  return respuesta(`${nombrePeriodo(periodo, hoy)}: ${dice}.`, [
    ...E.detalleEntregas(r),
    n('de_otro_dia') > 0 && deOtroDia(n('de_otro_dia')),
    hoja ? 'Es tu hoja de hoy, con lo que quedó de días anteriores.' : E.NOTA_ENTREGAS,
  ])
}

/* ── Mi día ───────────────────────────────────────────────────────────────────────────────────── */

/** El de `miDia` de la ventana, con lo que al repartidor le quedó de otros días. */
export function miDia(datos) {
  const base = E.miDia(datos)
  const otros = Number(datos.entregas?.repartidores?.[0]?.de_otro_dia) || 0
  return otros ? { ...base, lineas: [...base.lineas, deOtroDia(otros)] } : base
}
