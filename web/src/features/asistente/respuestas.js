/**
 * DE LOS DATOS A LA RESPUESTA (plan 59 §14, parte 2). Funciones puras: `{ texto, lineas, seguir,
 * resultado }`. `seguir` son botones que corren otra consulta: `{ etiqueta, consulta }`.
 */
import { aFecha, nombreDiaSemana, sumarDias } from '../../lib/comparar'
import { fmtCant, fmtHora, fmtPesos, hoyStr } from '../../lib/format'
import { escaleraDe, precioPara } from '../../lib/precios'
import { codigoKey, normalizar } from '../../lib/texto'
import { donaCategorias } from '../dashboard/agrupar'
import { estadoDePedido } from '../pedidos/estadoPedido'
import { parecido } from '../reparto/asistente/vocabulario'
import { periodoDeFabrica } from './consultas'

export const TOPE_LINEAS = 8
export const TOPE_DORMIDOS = 500 // el techo de `clientes_dormidos_empresa`
const TOPE_BOTONES = 6

/** El Dashboard cuenta "Semana" como los últimos 7 días y "Mes" como los últimos 30, contando hoy. */
export const DIAS_DASHBOARD = { semana: 7, mes: 30 }

export const plata = (n) => fmtPesos(Math.round(Number(n) || 0))
// Las cantidades van con punto de miles, como en la pantalla. Los números de pedido y los códigos, no.
export const cuantos = (n, uno, varios = `${uno}s`) => `${fmtCant(n)} ${n === 1 ? uno : varios}`
export const mayuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1)

export const respuesta = (texto, lineas = [], seguir = [], resultado = 'ok') => ({ texto, lineas: lineas.filter(Boolean), seguir, resultado })
export const rechazo = (texto, lineas, seguir) => respuesta(texto, lineas, seguir, 'rechazado')
export const pregunta = (texto, seguir, lineas) => respuesta(texto, lineas, seguir, 'pregunto')

/** Hasta ocho renglones y después cuántos quedan. */
export function recortar(lineas, total = lineas.length, resto = (n) => `y ${fmtCant(n)} más.`, tope = TOPE_LINEAS) {
  const vistas = lineas.slice(0, tope)
  return total > vistas.length ? [...vistas, resto(total - vistas.length)] : vistas
}

/* ── Períodos ─────────────────────────────────────────────────────────────────────────────────── */

export const fechaCorta = (dia, hoy) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}${dia.slice(0, 4) === hoy.slice(0, 4) ? '' : `/${dia.slice(0, 4)}`}`
const diasEntre = (desde, hasta) => Math.round((aFecha(hasta) - aFecha(desde)) / 86400000)
const MES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']

export function nombrePeriodo({ clave, desde, hasta }, hoy) {
  const d = fechaCorta(desde, hoy)
  const h = fechaCorta(hasta, hoy)
  switch (clave) {
    case 'hoy': return `Hoy (${d})`
    case 'ayer': return `Ayer (${d})`
    case 'anteayer': return `Anteayer (${d})`
    case 'semana': return `Esta semana (lunes ${d} a hoy)`
    case 'semana_pasada': return `La semana pasada (${d} al ${h})`
    case 'mes': return `Este mes (${d} a hoy)`
    case 'mes_pasado': return `El mes pasado (${d} al ${h})`
    case 'dia': return `El ${nombreDiaSemana(desde)} ${d}`
    case 'rango': return `Del ${d} al ${h}`
    case 'mes_dicho': return `${MES[+desde.slice(5, 7) - 1]} (${d} ${hasta === hoy ? 'a hoy' : `al ${h}`})`
    default: return `Últimos ${clave.slice('ultimos_'.length)} días (${d} al ${h})`
  }
}

export const enFrase = (periodo, hoy) => {
  const n = nombrePeriodo(periodo, hoy)
  const frase = n.charAt(0).toLowerCase() + n.slice(1)
  return periodo.clave === 'mes_dicho' ? `en ${frase}` : frase // "sin ventas en noviembre"
}

/** Las fechas a pedir para contestar lo dicho y además el número que muestra el Dashboard. */
export function rangoAPedir({ clave, desde, hasta }, hoy) {
  const dias = DIAS_DASHBOARD[clave]
  const delTablero = dias ? sumarDias(hoy, 1 - dias) : desde
  return { desde: delTablero < desde ? delTablero : desde, hasta }
}

const notaDashboard = ({ clave }) => (DIAS_DASHBOARD[clave] ? `El Dashboard cuenta los últimos ${DIAS_DASHBOARD[clave]} días.` : '')

/* ── Lo que no se puede contestar ─────────────────────────────────────────────────────────────── */

const PISTAS = {
  ventas: 'No separo por rubro ni marca lo que vendió una persona.',
  vendedores: 'El ranking es por vendedor y período.',
  mas_vendido: 'Lo más vendido lo separo por vendedor y período.',
  primero: 'El primer pedido lo busco por vendedor y día.',
  sin_comprar: 'Se pide en días: «sin comprar hace 30 días».',
  sin_visitar: 'Se pide por vendedor y período: «sin visitar esta semana».',
  en_calle: 'Se pide así: «quién está en la calle» o «dónde está», y el nombre.',
  avisos: 'Los avisos se piden por persona y período: «avisos de la semana».',
  visitas: 'Las visitas se piden por persona y período: «visitas de ayer».',
  rendimiento: 'Se pide de una persona o del equipo: «cómo viene el equipo».',
  control: 'Se pide por persona y período: «quién toma pedidos lejos del comercio».',
  entregas: 'Las entregas se piden por repartidor y período: «entregas de ayer».',
  incidentes: 'Los incidentes se piden por repartidor y período: «incidentes de la semana».',
  mi_dia: 'El día lo miro de a una persona: «el día de», y el nombre.',
}

export function noEntendido(c) {
  const texto = `No entendí «${c.buscado}».`
  if (c.tipo !== 'pedido') return rechazo(texto, [PISTAS[c.tipo]])
  return pregunta(texto, [{ etiqueta: `Ver el pedido ${c.numero}`, consulta: { tipo: 'pedido', numero: c.numero } }])
}

export const sinRepetir = (opciones) => opciones.map((o, i) => (
  opciones.findIndex((x) => x.etiqueta === o.etiqueta) === i ? o : { ...o, etiqueta: `${o.etiqueta} (${i + 1})` }
))

export function cualPersona(c) {
  return pregunta('¿Cuál de ellos?', sinRepetir(c.personas.slice(0, TOPE_BOTONES)
    .map((p) => ({ etiqueta: p.nombre, consulta: { ...c, persona: p, personas: null } }))))
}

export function sinPersona(c) {
  const sola = { ...c, persona: null, personas: null }
  if (c.tipo === 'sin_comprar') {
    return rechazo('La lista de sin comprar es de toda la empresa: no la separo por vendedor.', [], [{ etiqueta: 'Sin comprar, de toda la empresa', consulta: sola }])
  }
  return rechazo('Por rubro no separo por vendedor.', [], [
    { etiqueta: 'Por rubro, de todo el equipo', consulta: sola },
    { etiqueta: `Ventas de ${c.persona.nombre}`, consulta: { tipo: 'ventas', periodo: c.periodo, persona: c.persona } },
  ])
}

const NO_ESTA_EN_LA_APP = {
  stock: 'El stock no está en la app.',
  cobranzas: 'Las cobranzas no están en la app.',
  sueldos: 'Los sueldos y comisiones no están en la app.',
}
export const noEstaEnLaApp = (dato) => rechazo(NO_ESTA_EN_LA_APP[dato])

/* ── Ventas ───────────────────────────────────────────────────────────────────────────────────── */

function sumar(filas, desde, hasta) {
  const total = { monto: 0, pedidos: 0, anulados: 0 }
  for (const f of filas) {
    if (f.dia < desde || f.dia > hasta) continue
    total.monto += Number(f.monto) || 0
    total.pedidos += Number(f.pedidos) || 0
    total.anulados += Number(f.anulados) || 0
  }
  return total
}

/** `filas`: día × vendedor de `metricas_venta_equipo`, del rango de `rangoAPedir`. */
export function ventas(filas, { periodo, hoy, persona }) {
  const suyas = persona ? filas.filter((f) => f.id_vendedor === persona.id) : filas
  const total = sumar(suyas, periodo.desde, periodo.hasta)
  const cuando = enFrase(periodo, hoy)
  const resumen = `${plata(total.monto)} en ${cuantos(total.pedidos, 'pedido')}`
  const texto = !total.pedidos
    ? (persona ? `${persona.nombre}: sin ventas ${cuando}.` : `Sin ventas ${cuando}.`)
    : persona ? `${persona.nombre}, ${cuando}: ${resumen}.` : `${nombrePeriodo(periodo, hoy)}: ${resumen}.`

  const dias = DIAS_DASHBOARD[periodo.clave]
  const delTablero = dias ? sumarDias(hoy, 1 - dias) : null
  const seguir = !total.pedidos ? [] : [
    ...(persona ? [] : [
      { etiqueta: 'Por vendedor', consulta: { tipo: 'vendedores', periodo } },
      { etiqueta: 'Por rubro', consulta: { tipo: 'rubros', periodo, por: 'categoria' } },
    ]),
    { etiqueta: 'Lo más vendido', consulta: { tipo: 'mas_vendido', periodo, persona } },
  ]
  return respuesta(texto, [
    total.anulados && `${cuantos(total.anulados, 'anulado')}, no ${total.anulados === 1 ? 'suma' : 'suman'}.`,
    delTablero && delTablero !== periodo.desde && `Últimos ${dias} días, como en el Dashboard: ${plata(sumar(suyas, delTablero, hoy).monto)}.`,
  ], seguir)
}

export function vendedores(filas, { periodo, hoy, orden, nombres }) {
  const porId = new Map()
  for (const f of filas) {
    const u = porId.get(f.id_vendedor) || { id: f.id_vendedor, monto: 0, pedidos: 0 }
    u.monto += Number(f.monto) || 0
    u.pedidos += Number(f.pedidos) || 0
    porId.set(f.id_vendedor, u)
  }
  const ranking = [...porId.values()].filter((u) => u.monto > 0 || u.pedidos > 0).sort((a, b) => b.monto - a.monto)
  if (!ranking.length) return respuesta(`Sin ventas ${enFrase(periodo, hoy)}.`)
  const menos = orden === 'menos'
  if (menos) ranking.reverse()
  const nombre = (u) => nombres.get(u.id) || 'Sin nombre'
  const [primero] = ranking
  const verbo = ranking.length === 1 ? 'sólo vendió' : menos ? 'vendió menos' : 'vendió más'
  const total = ranking.reduce((a, u) => ({ monto: a.monto + u.monto, pedidos: a.pedidos + u.pedidos }), { monto: 0, pedidos: 0 })
  return respuesta(`${nombrePeriodo(periodo, hoy)}: ${verbo} ${nombre(primero)}, ${plata(primero.monto)} en ${cuantos(primero.pedidos, 'pedido')}.`, [
    ...recortar(ranking.map((u, i) => `${i + 1}. ${nombre(u)}: ${plata(u.monto)} (${cuantos(u.pedidos, 'pedido')})`)),
    `Total: ${plata(total.monto)} en ${cuantos(total.pedidos, 'pedido')}.`,
    menos && 'Cuentan sólo quienes tomaron pedidos.',
    notaDashboard(periodo),
  ])
}

/* ── Rubros y marcas ──────────────────────────────────────────────────────────────────────────── */

const SIN_DATO = ['Sin marca', 'Sin categoría']
const NIEGAN = ['sin', 'no', 'ni', 'menos', 'salvo', 'excepto', 'nunca', 'tampoco']
const ENLACES = [...NIEGAN, 'desde', 'hasta', 'entre', 'contra', 'vs', 'versus', 'comparado', 'respecto']
const raiz = (w) => (w.length > 3 ? w.replace(/(es|s)$/, '') : w)

/** `{ grupos }` con las categorías o marcas que nombra lo buscado, o null. */
export function buscarRubro(filas, buscado, por) {
  const palabras = normalizar(buscado).split(' ').filter(Boolean)
  if (!palabras.length) return null
  const campos = por === 'marca' ? ['marca', 'categoria'] : ['categoria', 'marca']
  const entero = palabras.join(' ')
  // Con una negación sólo vale el nombre entero: "sin bebidas" no puede contestar las bebidas.
  const niega = palabras.some((w) => NIEGAN.includes(w))
  const pasadas = [
    (partes, nombre) => nombre === entero,
    (partes) => !niega && palabras.every((w) => partes.some((p) => p.startsWith(raiz(w)))),
    (partes) => !niega && palabras.every((w) => partes.some((p) => parecido(w, p) != null)),
  ]
  for (const coincide of pasadas) {
    for (const campo of campos) {
      const grupos = donaCategorias(filas, campo).filter((g) => {
        const nombre = normalizar(g.label)
        return !SIN_DATO.includes(g.label) && coincide(nombre.split(' '), nombre)
      })
      if (grupos.length) return { campo, grupos }
    }
  }
  return null
}

const enumerar = (nombres) => (nombres.length === 1 ? nombres[0]
  : nombres.length <= 3 ? `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`
    : `${nombres.slice(0, 2).join(', ')} y ${nombres.length - 2} más`)

/** `filas`: `ventas_por_categoria`. Con `buscado`, sólo esa categoría o marca. */
export function rubros(filas, { periodo, hoy, por, orden, buscado, contaba }) {
  const cuando = enFrase(periodo, hoy)
  const titulo = nombrePeriodo(periodo, hoy)
  const total = donaCategorias(filas).reduce((a, g) => a + g.valor, 0)
  if (buscado) {
    if (normalizar(buscado).split(' ').every((w) => ENLACES.includes(w))) return rechazo(`No entendí «${buscado}».`)
    const hallado = buscarRubro(filas, buscado, por)
    if (!hallado) return rechazo(`No encontré «${buscado}» en tu equipo ni entre los rubros y marcas vendidos en ese período.`, [`Período: ${titulo}.`])
    const monto = hallado.grupos.reduce((a, g) => a + g.valor, 0)
    return respuesta(`${titulo}: ${plata(monto)} de ${enumerar(hallado.grupos.map((g) => g.label))}.`, [
      total > 0 && `Es el ${Math.round((monto / total) * 100)} % de ${plata(total)} vendidos.`,
      contaba && 'Por rubro no cuento pedidos.',
      notaDashboard(periodo),
    ])
  }
  const grupos = donaCategorias(filas, por || 'categoria').sort((a, b) => b.valor - a.valor)
  if (!grupos.length) return respuesta(`Sin ventas ${cuando}.`)
  if (orden === 'menos') grupos.reverse()
  return respuesta(
    `${titulo}: ${por === 'marca' ? 'la marca' : 'el rubro'} que ${orden === 'menos' ? 'menos' : 'más'} se vendió es ${grupos[0].label}, ${plata(grupos[0].valor)}.`,
    [...recortar(grupos.map((g, i) => `${i + 1}. ${g.label}: ${plata(g.valor)}`)), notaDashboard(periodo)],
  )
}

/** `datos`: lo que devuelve `asistente_mas_vendido`. */
export function masVendido(datos, { periodo, hoy, persona, orden, limite }) {
  const productos = datos?.productos || []
  const de = persona ? ` de ${persona.nombre}` : ''
  if (!productos.length) return respuesta(`Sin ventas de productos${de} ${enFrase(periodo, hoy)}.`)
  const menos = orden === 'menos'
  // Si pidió cuántos, van todos los pedidos: "los 20 menos vendidos" no se contesta con ocho.
  const vistos = productos.slice(0, limite || TOPE_LINEAS)
  const quedan = (Number(datos.total) || productos.length) - vistos.length
  return respuesta(`${nombrePeriodo(periodo, hoy)}: lo ${menos ? 'menos' : 'más'} vendido${de} es ${productos[0].descripcion}.`, [
    ...vistos.map((p, i) => `${i + 1}. ${p.descripcion}: ${fmtCant(p.cantidad)} u. · ${plata(p.monto)}`),
    quedan > 0 && `y ${cuantos(quedan, 'producto')} más.`,
    `Total vendido${de}: ${plata(datos.monto_total)}.`,
    menos && 'Cuentan sólo los productos que se vendieron al menos una vez.',
    'Ordenado por importe.',
  ])
}

/* ── Pedidos y comercios ──────────────────────────────────────────────────────────────────────── */

const estadoDe = (p) => estadoDePedido(p).texto.replace(/^[^A-Za-z]+/, '').replace(/ · se puede corregir$/, '')
const conCodigo = (nombre, codigo) => (codigo ? `${nombre} (cód. ${codigo})` : nombre)

export const faltaNumero = () => pregunta('Decime el número: por ejemplo, «pedido 677».', [])

export function pedido(p, numero, { hoy }) {
  if (!p) return rechazo(`No encontré el pedido ${numero}.`)
  const c = p.cliente
  const toma = new Date(p.created_at)
  const comercio = c && { id: c.id, codigo: c.codigo, name: c.nombre_comercio, loc: c.localidad || '' }
  return respuesta(`Pedido ${numero}: ${estadoDe(p)}.`, [
    c ? [conCodigo(c.nombre_comercio, c.codigo), c.localidad].filter(Boolean).join(' · ') : 'Comercio dado de baja',
    `${plata(p.monto_total)} · tomado el ${fechaCorta(hoyStr(toma), hoy)} a las ${fmtHora(toma)}${p.vendedor?.nombre ? ` por ${p.vendedor.nombre}` : ''}.`,
    p.fecha_entrega && `Entrega pedida: ${fechaCorta(String(p.fecha_entrega).slice(0, 10), hoy)}.`,
  ], comercio?.id ? [{ etiqueta: 'Pedidos de este comercio', consulta: { tipo: 'cliente', comercio } }] : [])
}

/** Los comercios que nombra lo buscado: por código, por las palabras del nombre o por parecido. */
export function buscarComercios(comercios, buscado) {
  const codigo = codigoKey(buscado)
  const porCodigo = comercios.filter((c) => c.codigo && codigoKey(c.codigo) === codigo)
  if (porCodigo.length) return porCodigo
  const palabras = normalizar(buscado).split(' ').filter(Boolean)
  if (!palabras.length) return []
  const conNombre = comercios.map((c) => ({ c, nombre: normalizar(c.name) }))
  const contienen = conNombre.filter(({ nombre }) => palabras.every((w) => nombre.includes(w)))
  const exactos = contienen.filter(({ nombre }) => nombre === palabras.join(' '))
  const hallados = exactos.length ? exactos : contienen.length ? contienen
    : conNombre.filter(({ nombre }) => palabras.every((w) => nombre.split(' ').some((p) => parecido(w, p) != null)))
  return hallados.map((x) => x.c)
}

export function cualComercio(hallados, buscado) {
  const quedan = hallados.length - TOPE_BOTONES
  return pregunta(
    `Hay ${fmtCant(hallados.length)} comercios con «${buscado}». ¿Cuál?`,
    sinRepetir(hallados.slice(0, TOPE_BOTONES).map((c) => ({
      etiqueta: c.codigo ? `${c.name} (${c.codigo})` : [c.name, c.loc].filter(Boolean).join(' · '),
      consulta: { tipo: 'cliente', comercio: c },
    }))),
    [quedan > 0 && `y ${fmtCant(quedan)} más. Escribí el nombre más completo o el código.`],
  )
}

export function sinComercio(buscado, personas, { hoy }) {
  if (!buscado) return pregunta('¿De qué comercio? Escribí «comercio» y el nombre o el código.', [])
  return rechazo(`No encontré ningún comercio con «${buscado}».`, [], sinRepetir(personas.slice(0, 3)
    .map((p) => ({ etiqueta: `Ventas de ${p.nombre} hoy`, consulta: { tipo: 'ventas', persona: p, periodo: periodoDeFabrica('hoy', hoy) } }))))
}

const hace = (dias) => (dias <= 0 ? 'hoy' : dias === 1 ? 'ayer' : `hace ${fmtCant(dias)} días`)

/** `pedidos`: los últimos del comercio, del más nuevo al más viejo, con los anulados. */
export function pedidosDeComercio(comercio, pedidos, { hoy, conFecha }) {
  const nombre = conCodigo(comercio.name, comercio.codigo)
  if (!pedidos.length) return respuesta(`${nombre} no tiene pedidos cargados.`)
  const diaDe = (p) => hoyStr(new Date(p.created_at))
  const ultima = pedidos.find((p) => p.estado !== 'Anulado')
  const texto = ultima
    ? `${nombre} compró por última vez el ${fechaCorta(diaDe(ultima), hoy)} (${hace(diasEntre(diaDe(ultima), hoy))}), ${plata(ultima.monto_total)}.`
    : `${nombre}: ${pedidos.length === 1 ? 'su único pedido está anulado' : `sus últimos ${pedidos.length} pedidos están anulados`}.`
  return respuesta(texto, [
    ...pedidos.map((p) => [p.numero || 'sin número', fechaCorta(diaDe(p), hoy), plata(p.monto_total), estadoDe(p)].join(' · ')),
    conFecha && 'No filtro por fecha: son sus últimos pedidos.',
  ])
}

export function comercioSinSenal(comercio) {
  return rechazo(`${[conCodigo(comercio.name, comercio.codigo), comercio.loc].filter(Boolean).join(' · ')}.`, ['Sin señal: no pude leer sus pedidos.'])
}

/** `filas`: los pedidos vivos de un día, del más temprano al más tarde. */
export function primero(filas, { periodo, hoy, persona }) {
  if (periodo.desde !== periodo.hasta) {
    return rechazo('El primer pedido lo busco de a un día: hoy, ayer, el viernes o una fecha como 15/12.')
  }
  const porId = new Map()
  for (const f of filas) {
    if (!f.id_vendedor) continue
    const u = porId.get(f.id_vendedor)
    if (u) u.pedidos++
    else porId.set(f.id_vendedor, { f, pedidos: 1 })
  }
  const cuando = enFrase(periodo, hoy)
  const hora = (f) => fmtHora(f.created_at)
  const nombre = (f) => f.vendedor?.nombre || 'Sin nombre'
  const comercio = (f) => f.cliente?.nombre_comercio || 'Comercio dado de baja'
  const NOTA = 'La hora es la del primer pedido tomado.'
  if (persona) {
    const u = porId.get(persona.id)
    if (!u) return respuesta(`${persona.nombre} no tiene pedidos ${cuando}.`)
    return respuesta(`${persona.nombre} arrancó ${cuando} a las ${hora(u.f)}.`, [
      `Pedido ${u.f.numero || 'sin número'} · ${comercio(u.f)}`, `${cuantos(u.pedidos, 'pedido')} en el día.`, NOTA,
    ])
  }
  const lista = [...porId.values()].sort((a, b) => (a.f.created_at < b.f.created_at ? -1 : 1))
  if (!lista.length) return respuesta(`Sin pedidos ${cuando}.`)
  return respuesta(`${nombrePeriodo(periodo, hoy)}: el primero fue ${nombre(lista[0].f)}, a las ${hora(lista[0].f)}.`, [
    ...recortar(lista.map(({ f, pedidos }) => `${nombre(f)}: ${hora(f)} · ${comercio(f)} · ${f.numero || 'sin número'} · ${cuantos(pedidos, 'pedido')}`)),
    NOTA,
  ])
}

/* ── Clientes ─────────────────────────────────────────────────────────────────────────────────── */

/** `filas`: `clientes_dormidos_empresa`. `comercios`: los vigentes (los archivados no cuentan). */
export function sinComprar(filas, comercios, { dias }) {
  const porId = new Map(comercios.map((c) => [c.id, c]))
  const dormidos = filas.filter((f) => porId.has(f.id_cliente))
  const hayMas = filas.length >= TOPE_DORMIDOS
  const lapso = `${cuantos(dias, 'día')} o más`
  if (!dormidos.length && !hayMas) return respuesta(`Ningún comercio lleva ${lapso} sin comprar.`, ['Cuentan los que alguna vez compraron.'])
  const n = dormidos.length
  const cuenta = hayMas ? `${fmtCant(n)} o más comercios` : cuantos(n, 'comercio')
  return respuesta(`${cuenta} sin comprar hace ${lapso}.`, [
    ...recortar(dormidos.map((f) => {
      const c = porId.get(f.id_cliente)
      return [c.name, c.loc, `hace ${cuantos(f.dias_sin_comprar, 'día')}`].filter(Boolean).join(' · ')
    })),
    'Primero los que más compraron. Cuentan los que alguna vez compraron.',
  ])
}

/** `datos`: lo que devuelve `asistente_sin_visitar` (la lista viene cortada: el total manda). */
export function sinVisitar(datos, { periodo, hoy, persona }) {
  const vendedores = datos?.vendedores || []
  const cuando = enFrase(periodo, hoy)
  const sujeto = persona ? `${persona.nombre}, ${cuando}` : nombrePeriodo(periodo, hoy)
  const sinDias = Number(datos?.sin_dias) || 0
  const aclaracion = sinDias > 0 && (sinDias === 1
    ? '1 comercio no tiene días de visita cargados y no entra en la cuenta.'
    : `${fmtCant(sinDias)} comercios no tienen días de visita cargados y no entran en la cuenta.`)
  const tocaban = Number(datos?.tocaban) || 0
  const faltan = Number(datos?.sin_visitar) || 0
  if (!tocaban) return respuesta(mayuscula(`${persona ? `${persona.nombre}: ` : ''}no tocaba visitar a nadie ${cuando}.`), [aclaracion])
  if (!faltan) return respuesta(`${sujeto}: ${tocaban === 1 ? 'se visitó el comercio que tocaba' : `se visitaron los ${fmtCant(tocaban)} comercios que tocaban`}.`, [aclaracion])

  const texto = `${sujeto}: ${cuantos(faltan, 'comercio')} sin visitar de ${fmtCant(tocaban)} que tocaban.`
  const conFaltantes = vendedores.filter((v) => v.sin_visitar > 0)
  if (persona || vendedores.length === 1) {
    const [v] = vendedores
    return respuesta(texto, [
      !persona && `Son de ${v.nombre}.`,
      ...recortar((v.lista || []).map((c) => [c.nombre, c.localidad].filter(Boolean).join(' · ')), v.sin_visitar),
      aclaracion,
    ])
  }
  return respuesta(texto, [
    ...recortar(conFaltantes.map((v) => `${v.nombre}: ${fmtCant(v.sin_visitar)} de ${fmtCant(v.tocaban)}`)),
    aclaracion,
  ], sinRepetir(conFaltantes.slice(0, 4)
    .map((v) => ({ etiqueta: `Los de ${v.nombre}`, consulta: { tipo: 'sin_visitar', periodo, persona: { id: v.id, nombre: v.nombre } } }))))
}

/* ── Precios ──────────────────────────────────────────────────────────────────────────────────── */

const UNIDADES = { l: 'lt', lts: 'lt', ltr: 'lt', litro: 'lt', litros: 'lt', kilo: 'kg', kilos: 'kg', kgs: 'kg', gr: 'g', grs: 'g', gramo: 'g', gramos: 'g' }
const MEDIDAS = new Set(Object.values(UNIDADES))
/** "2Lt" y "2 litros" quedan iguales: `['2', 'lt']`. */
const piezas = (s) => normalizar(s).replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2')
  .split(' ').filter(Boolean).map((w) => (Object.prototype.hasOwnProperty.call(UNIDADES, w) ? UNIDADES[w] : w))

const esta = (w, partes) => (/^\d+$/.test(w) || w.length <= 2 ? partes.includes(w)
  : partes.some((p) => p.startsWith(raiz(w)) || (w.length >= 4 && p.includes(raiz(w)))))

export function buscarProductos(productos, buscado) {
  const codigo = codigoKey(buscado)
  let hallados = productos.filter((p) => p.codigo && codigoKey(p.codigo) === codigo)
  if (!hallados.length) {
    const palabras = piezas(buscado)
    const contienen = (buscadas) => (buscadas.length
      ? productos.filter((p) => { const partes = piezas(`${p.name} ${p.marca || ''}`); return buscadas.every((w) => esta(w, partes)) })
      : [])
    hallados = contienen(palabras)
    // La lista del ERP no siempre dice la medida ("COCA 2,25"): sin ella, el número tiene que estar igual.
    if (!hallados.length && palabras.some((w) => /^\d+$/.test(w))) hallados = contienen(palabras.filter((w) => !MEDIDAS.has(w)))
  }
  return { vigentes: hallados.filter((p) => !p.descontinuado), bajas: hallados.filter((p) => p.descontinuado) }
}

const enEscalas = (p) => escaleraDe(p).map((e) => `desde ${fmtCant(e.desde)}: ${fmtPesos(e.precio)}`).join(' · ')

function renglonPrecio(p) {
  const { precio, base, motivo } = precioPara(p, 1)
  return [
    `${p.name}: ${precio ? fmtPesos(precio) : 'sin precio cargado'}${motivo === 'oferta' ? ` (en oferta, lista ${fmtPesos(base)})` : ''}`,
    enEscalas(p),
  ].filter(Boolean).join(' · ')
}

/** "¿Qué ofertas hay?": los vigentes que hoy se venden a precio de oferta. */
function enOferta(productos) {
  const lista = productos.filter((p) => !p.descontinuado && precioPara(p, 1).motivo === 'oferta')
  if (!lista.length) return respuesta('No hay artículos en oferta.')
  return respuesta(`${cuantos(lista.length, 'artículo')} en oferta.`, recortar(lista.map(renglonPrecio)))
}

export function precios(productos, { buscado, oferta, conFecha }) {
  if (!buscado && oferta) return enOferta(productos)
  if (!buscado) return pregunta('¿De qué artículo? Escribí «precio de» y el nombre o el código.', [])
  const { vigentes, bajas } = buscarProductos(productos, buscado)
  if (!vigentes.length) {
    if (!bajas.length) return rechazo(`No encontré ningún artículo con «${buscado}».`)
    return respuesta(bajas.length === 1 ? `${bajas[0].name} está dado de baja.` : `Están dados de baja: ${enumerar(bajas.map((p) => p.name))}.`)
  }
  const lista = oferta ? vigentes.filter((p) => precioPara(p, 1).motivo === 'oferta' || escaleraDe(p).length) : vigentes
  if (!lista.length) return respuesta(`No hay ofertas en «${buscado}».`)
  const anterior = conFecha && 'No guardo precios anteriores: es el de hoy.'
  if (lista.length > 1) {
    return respuesta(`${fmtCant(lista.length)} artículos con «${buscado}»${oferta ? ' en oferta' : ''}.`, [
      ...recortar(lista.map(renglonPrecio), lista.length, (n) => `y ${fmtCant(n)} más. Escribí un nombre más exacto.`),
      anterior,
    ])
  }
  const [p] = lista
  const { precio, base, motivo } = precioPara(p, 1)
  return respuesta(precio ? `${p.name}: ${fmtPesos(precio)}.` : `${p.name} no tiene precio cargado.`, [
    motivo === 'oferta' && `En oferta (lista ${fmtPesos(base)}).`,
    enEscalas(p) && `Por cantidad, ${enEscalas(p)}.`,
    anterior,
  ])
}
