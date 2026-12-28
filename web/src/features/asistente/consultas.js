/**
 * QUÉ SE PREGUNTA (plan 59 §14, parte 2): de una frase a una consulta. Funciones puras.
 *
 * La regla: nunca contestar otra cosa que la pedida. Cada tipo declara qué palabras son suyas; lo que
 * sobra (que no es relleno, período ni persona) queda en `buscado`, y quien contesta lo usa o avisa
 * que no lo entendió.
 */
import { aFecha, sumarDias } from '../../lib/comparar'
import { hoyStr } from '../../lib/format'
import { DE_COMERCIO, DIAS_SEMANA, lista, NUMEROS_DICHOS, palabrasDe, parecido, RELLENO, tokenizar } from '../reparto/asistente/vocabulario'
import {
  corregirEquipo, detalleEquipo, faltaSujeto, inequivocaEquipo, leerMetros, PERIODO_EQUIPO, PERIODO_OPCIONAL,
  PROPIAS_EQUIPO, TIPOS_EQUIPO, tipoDeEquipo,
} from './consultasEquipo'
import { esDeReparto, hayVerboDeReparto } from './navegacion'

// El relleno de Reparto trae palabras que acá cambian la pregunta ("sin", "no", "más", "cliente").
const CON_SENTIDO = lista(
  'sin no ni nunca tampoco jamas mas repartidor repartidores chofer reparto camion camioneta cliente clientes comercio comercios '
  + 'pedido pedidos numero nro cuando donde quien entro entra toca tocan todavia quedo quedaron porque',
)
const DE_SOBRA = new Set([
  ...[...RELLENO].filter((w) => !CON_SENTIDO.has(w)),
  ...('dame decime dime mostrame mostra mostrar pasame saber cuanta total totales monto plata pesos fue fueron son estamos '
    + 'venimos viene vienen llevamos hubo ese esa eso dia dias actual momento todo todos toda todas cada uno dio dan da').split(' '),
])
// En un nombre de comercio o de artículo se saca mucho menos: "todo" o "más" pueden ser del nombre.
const NOMBRE_SOBRA = lista(
  'a ante al de del el la los las un una unos unas que q y e o u en con por para pa favor porfa porfis porfavor che hola buenas '
  + 'buenos gracias me le les se mi vos dame decime dime mostrame mostra mostrar ver pasame quiero queres necesito saber podes podrias',
)

const VENTA = lista('venta ventas vendi vendimos vendio vendieron vendido vendidos vendida vendidas vendiendo vende venden vendemos facturamos facturaron facturo facturado facturacion')
// Las que hablan de un artículo que sale: "ventas menos las de Juan" no pide lo menos vendido.
const SALE = lista('vendi vendimos vendio vendieron vendido vendidos vendida vendidas vendiendo vende venden vendemos sale salen')
const PRECIO = lista('precio precios oferta ofertas promo promos promocion')
const PRODUCTO = lista('producto productos articulo articulos mercaderia')
const RUBRO = lista('rubro rubros categoria categorias marca marcas')
const VENDEDOR = lista('vendedor vendedores persona personas')
const COMERCIO = lista('cliente comercio')
const PERDIDOS = lista('perdidos dormidos inactivos')
const ENTRADA = lista('entraron entro hubo hay tenemos tomaron tomamos tomo tomados hicimos hizo van llevamos lleva llevan cargaron')
const ULTIMOS = lista('ultimos ultimas ultimo ultima')
const BUSCAR = lista('busca buscar buscame buscalo')
const DEL_NUMERO = lista('pedido pedidos numero nro')
const ANTES_DE_PEDIDO = lista('el del')

const PROPIAS = {
  ventas: [...VENTA, ...lista('pedido pedidos equipo empresa distribuidora vale cerro cerramos andamos hicieron'), ...ENTRADA],
  vendedores: [...VENTA, ...VENDEDOR, ...lista('ranking quien quienes mas menos mejor peor pedido pedidos equipo empresa hizo hicimos hicieron andamos')],
  rubros: [...VENTA, ...RUBRO, ...lista('mas menos ranking cual cuales pedido pedidos equipo empresa'), ...ENTRADA],
  mas_vendido: [...VENTA, ...PRODUCTO, ...lista('mas menos peor sale salen estrella ranking top primeros cual cuales equipo empresa')],
  primero: lista('primer primero primera pedido pedidos venta hora horario arranco arranca arrancaron arrancamos empezo empezaron inicio arranque jornada quien quienes vendedor vendedores tomado tomo cuando ubicacion equipo'),
  sin_comprar: lista('sin comprar no compran compra compraron compro dejaron dejo perdidos dormidos inactivos cliente clientes comercio comercios quienes quien nos mas desde'),
  sin_visitar: lista('sin visitar visita visitas visitan no visito visitaron visitamos visite falta faltan queda quedan quedo quedaron dejo dejaron cliente clientes comercio comercios quienes quien todavia tocaba tocaban tocan toca equipo'),
  pedido: lista('pedido pedidos numero nro anda estado entrego entregaron entregado entrega sale salen salio salieron llego ya busca buscar buscame buscalo que deposito quien tomo cuando se donde'),
  cliente: new Set([...VENTA, ...lista('cliente comercio pedido pedidos ultimos ultimas ultimo ultima compro compra compraron pidio pidieron vez cuando busca buscar buscame buscalo codigo cuanto cuantos cual cuales historial fue hace no')]),
  precio: new Set([...PRECIO, ...lista('venta cuanto sale salen cuesta cuestan vale valen esta estan hay tiene tienen tenemos tenes actual hoy lista vendemos va queda articulo producto codigo')]),
  sin_dato: lista('stock existencias queda quedan mercaderia deposito hay deuda deudas deudor deudores debe deben cobranza cobranzas cobramos cobrado cobraron cobros moroso morosos cuenta cuentas corriente corrientes sueldo sueldos salario salarios comision comisiones aguinaldo cobra toca nos tiene tenemos quien'),
  ...PROPIAS_EQUIPO,
}
for (const tipo of Object.keys(PROPIAS)) PROPIAS[tipo] = new Set(PROPIAS[tipo])

const CON_PERSONA = lista('ventas vendedores rubros mas_vendido primero sin_comprar sin_visitar en_calle avisos visitas rendimiento control entregas incidentes mi_dia')
const POR_NOMBRE = lista('cliente precio zonas')
const PERIODO_DE_FABRICA = { ventas: 'hoy', vendedores: 'hoy', primero: 'hoy', rubros: 'ultimos_30', mas_vendido: 'ultimos_30', sin_visitar: 'semana', ...PERIODO_EQUIPO }

/* ── Errores de tipeo ─────────────────────────────────────────────────────────────────────────── */

// Sólo se corrige una familia si ninguna de sus palabras está bien escrita: con "ventas" a la vista,
// "vendimia" es una marca y no un "vendimos" mal tipeado.
const TIPEOS = [
  ['vendimos', 'vendieron', 'vendidos', 'vendido', 'ventas', 'facturamos'],
  ['precio', 'precios'],
  ['categoria'],
  ['rubros', 'rubro'],
  ['ranking'],
  ['visitar'],
  ['comprar'],
]
export const CONOCIDAS = new Set([...DE_SOBRA, ...CON_SENTIDO, ...Object.values(PROPIAS).flatMap((s) => [...s]), ...TIPEOS.flat()])

function corregir(dichas) {
  const w = [...dichas]
  if (!w.includes('hoy')) {
    const i = w.findIndex((x) => x === 'oi' || x === 'hoi')
    if (i >= 0) w[i] = 'hoy'
  }
  for (const familia of TIPEOS) {
    const esDeVentas = familia.includes('ventas')
    if (w.some((x) => familia.includes(x) || (esDeVentas && VENTA.has(x)))) continue
    for (const palabra of familia) {
      const i = w.findIndex((x) => x.length >= 5 && !CONOCIDAS.has(x) && parecido(x, palabra) != null)
      if (i >= 0) { w[i] = palabra; break }
    }
  }
  return w
}

/* ── Períodos ─────────────────────────────────────────────────────────────────────────────────── */

const EN_LETRAS = { ...NUMEROS_DICHOS, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, sesenta: 60, noventa: 90 }
const UNIDAD = { dia: 1, dias: 1, semana: 7, semanas: 7, mes: 30, meses: 30 }
const tiene = (objeto, clave) => Object.prototype.hasOwnProperty.call(objeto, clave)
const numeroDicho = (x) => (/^\d{1,4}$/.test(x) ? +x : tiene(EN_LETRAS, x) ? EN_LETRAS[x] : null)
const MESES = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 }
const ANIO = /^20\d\d$/

/** El día `n` más reciente que no pase de `tope`: del mes de `tope` o del anterior que lo tenga. */
function diaDelMes(n, tope) {
  const [anio, mes] = tope.split('-').map(Number)
  for (let atras = 0; atras <= 12; atras++) {
    const f = new Date(anio, mes - 1 - atras, n)
    if (f.getDate() === n && hoyStr(f) <= tope) return hoyStr(f)
  }
  return null
}

/** "Hace dos meses", "en 60 días": una cantidad de días, que sólo usa "sin comprar". */
function leerDias(w) {
  for (let i = 0; i < w.length - 1; i++) {
    const n = w[i] === 'un' || w[i] === 'una' ? 1 : numeroDicho(w[i])
    if (!n || !tiene(UNIDAD, w[i + 1]) || ULTIMOS.has(w[i - 1])) continue
    const indices = [i, i + 1]
    for (let j = i - 1; j >= 0 && ['hace', 'mas', 'de', 'en'].includes(w[j]); j--) indices.unshift(j)
    return { n: n * UNIDAD[w[i + 1]], indices }
  }
  return { n: null, indices: [] }
}

/** 'YYYY-MM-DD' de una fecha dicha; sin año, la más reciente que no sea futura. Null si no existe. */
function fechaDicha({ d, m, a }, hoy) {
  const armar = (anio) => {
    const f = new Date(anio, m - 1, d)
    return f.getDate() === d && f.getMonth() === m - 1 ? hoyStr(f) : null
  }
  if (a) return armar(a)
  const anio = +hoy.slice(0, 4)
  const este = armar(anio)
  return este && este <= hoy ? este : armar(anio - 1)
}

/**
 * `suelto`: puede ser parte de un nombre ("Kiosco Domingo", "25 de Mayo"). `delMes`: un número de día
 * sin mes, que en un comercio, un precio o un pedido es otra cosa. `nombres`: los del equipo.
 */
function leerPeriodos(w, fechas, hoy, ocupados, nombres) {
  const hallados = []
  const tomados = new Set(ocupados)
  const poner = (clave, desde, hasta, indices, extra) => {
    hallados.push({ clave, desde, hasta, indices, suelto: false, delMes: false, ...extra })
    indices.forEach((i) => tomados.add(i))
  }
  const esDia = (i) => /^\d{1,2}$/.test(w[i] || '') && +w[i] >= 1 && +w[i] <= 31
  const conArticulo = (i) => w[i - 1] === 'el' || w[i - 1] === 'del'
  /** El año que sigue al mes: "noviembre 2025", "de noviembre del 2025". */
  const anioTras = (i) => {
    const salto = w[i + 1] === 'de' || w[i + 1] === 'del' ? 2 : 1
    if (!ANIO.test(w[i + salto] || '')) return { anio: null, indices: [] }
    return { anio: +w[i + salto], indices: salto === 2 ? [i + 1, i + 2] : [i + 1] }
  }
  /** "de noviembre" detrás de un día. */
  const mesTras = (i) => {
    if (w[i + 1] !== 'de' || !tiene(MESES, w[i + 2] || '')) return null
    const { anio, indices } = anioTras(i + 2)
    return { mes: MESES[w[i + 2]], anio, indices: [i + 1, i + 2, ...indices] }
  }
  /** "el 24", "25 de mayo", "del 1 al 15", "entre el 1 y el 15 de diciembre". */
  const leerDiaDicho = (i) => {
    let j = i + 1
    while (['al', 'a', 'hasta', 'y', 'el'].includes(w[j])) j++
    const fin = j > i + 1 && conArticulo(i) && esDia(j) ? j : null
    const ultimo = fin || i
    const mes = mesTras(ultimo)
    const sigue = w[ultimo + 1] || ''
    if (!mes && (!conArticulo(i) || tiene(UNIDAD, sigue) || sigue === 'mas' || sigue === 'menos')) return
    const indices = []
    for (let k = i; k <= ultimo; k++) indices.push(k)
    if (mes) indices.push(...mes.indices)
    if (w[i - 2] === 'entre') indices.push(i - 2)
    const extra = { suelto: !conArticulo(i), delMes: !mes }
    const hasta = mes ? fechaDicha({ d: +w[ultimo], m: mes.mes, a: mes.anio }, hoy) : diaDelMes(+w[ultimo], hoy)
    if (!hasta) poner('mala', hoy, hoy, indices, { ...extra, texto: `${w[ultimo]}/${mes.mes}` })
    else if (fin) poner('rango', diaDelMes(+w[i], hasta), hasta, indices, extra)
    else poner('dia', hasta, hasta, indices, extra)
  }
  /** "noviembre", "el mes de noviembre": del 1 al último día, o hasta hoy. Sin año, el que ya llegó. */
  const leerMes = (i) => {
    const mes = MESES[w[i]]
    const { anio, indices } = anioTras(i)
    const conMes = w[i - 1] === 'de' && w[i - 2] === 'mes'
    // Alguien del equipo que se llama Julio o Abril gana, salvo que la frase diga que es un mes.
    if (nombres.has(w[i]) && w[i - 1] !== 'en' && !conMes && !anio) return
    const a = anio || +hoy.slice(0, 4) - (mes > +hoy.slice(5, 7) ? 1 : 0)
    const desde = hoyStr(new Date(a, mes - 1, 1))
    const fin = hoyStr(new Date(a, mes, 0))
    poner('mes_dicho', desde, fin > hoy && desde <= hoy ? hoy : fin, [...(conMes ? [i - 2, i - 1] : []), i, ...indices], {
      suelto: !anio && !conMes && !['el', 'del', 'en'].includes(w[i - 1]),
    })
  }
  const diaSemana = aFecha(hoy).getDay()
  const lunes = sumarDias(hoy, -((diaSemana + 6) % 7))
  const primero = `${hoy.slice(0, 8)}01`
  const ultimos = (n, indices) => {
    const dias = Math.min(Math.max(n, 1), 400)
    poner(dias === 1 ? 'hoy' : `ultimos_${dias}`, sumarDias(hoy, 1 - dias), hoy, indices)
  }
  const fechaEn = (i) => {
    const m = /^_F(\d+)_$/.exec(w[i] || '')
    return m ? fechaDicha(fechas[+m[1]], hoy) : null
  }

  for (let i = 0; i < w.length; i++) {
    if (tomados.has(i)) continue
    const x = w[i]
    const sig = w[i + 1]
    const desde = fechaEn(i)
    if (desde) {
      // "del 1/12 al 15/12"
      let j = i + 1
      while (j < w.length && ['al', 'a', 'hasta', 'y', 'el'].includes(w[j])) j++
      const hasta = j > i + 1 ? fechaEn(j) : null
      if (!hasta) { poner('dia', desde, desde, [i]); continue }
      // "del 20/12 al 5/1": sin año, el comienzo es del año anterior.
      let ini = desde > hasta ? `${+desde.slice(0, 4) - 1}${desde.slice(4)}` : desde
      if (ini < sumarDias(hasta, -399)) ini = sumarDias(hasta, -399)
      const indices = []
      for (let k = i; k <= j; k++) indices.push(k)
      // "Entre el 1/3 y el 10/3": el "entre" es del rango.
      const entre = w[i - 1] === 'entre' ? i - 1 : w[i - 1] === 'el' && w[i - 2] === 'entre' ? i - 2 : null
      if (entre != null) indices.push(entre)
      poner('rango', ini, hasta, indices)
      continue
    }
    if (ULTIMOS.has(x)) {
      const n = numeroDicho(sig || '')
      if (n != null && tiene(UNIDAD, w[i + 2] || '')) ultimos(n * UNIDAD[w[i + 2]], [i, i + 1, i + 2])
      else if ((sig === 'semana' || sig === 'mes') && !['pasada', 'pasado'].includes(w[i + 2])) ultimos(UNIDAD[sig], [i, i + 1])
    } else if (x === 'semana') {
      const pasada = sig === 'pasada' || sig === 'anterior' ? [i, i + 1] : w[i - 1] === 'pasada' ? [i - 1, i] : null
      if (pasada) poner('semana_pasada', sumarDias(lunes, -7), sumarDias(lunes, -1), pasada)
      else poner('semana', lunes, hoy, [i])
    } else if (x === 'mes') {
      if (sig === 'de' && tiene(MESES, w[i + 2] || '')) continue // "el mes de noviembre"
      const pasado = sig === 'pasado' || sig === 'anterior' ? [i, i + 1] : w[i - 1] === 'pasado' ? [i - 1, i] : null
      if (pasado) {
        const ultimo = sumarDias(primero, -1)
        poner('mes_pasado', `${ultimo.slice(0, 8)}01`, ultimo, pasado)
      } else poner('mes', primero, hoy, [i])
    } else if (x === 'hoy') {
      poner('hoy', hoy, hoy, [i])
    } else if (x === 'ayer') {
      const antes = w[i - 1] === 'de' && w[i - 2] === 'antes'
      const dia = sumarDias(hoy, antes ? -2 : -1)
      poner(antes ? 'anteayer' : 'ayer', dia, dia, antes ? [i - 2, i - 1, i] : [i])
    } else if (x === 'anteayer' || x === 'antier') {
      const dia = sumarDias(hoy, -2)
      poner('anteayer', dia, dia, [i])
    } else if (tiene(DIAS_SEMANA, x)) {
      let atras = (diaSemana - DIAS_SEMANA[x] + 7) % 7
      if (sig === 'pasado' && !atras) atras = 7
      const dia = sumarDias(hoy, -atras)
      poner('dia', dia, dia, sig === 'pasado' ? [i, i + 1] : [i], { suelto: !conArticulo(i) })
    } else if (esDia(i)) {
      leerDiaDicho(i)
    } else if (tiene(MESES, x)) {
      leerMes(i)
    }
  }
  return hallados
}

/* ── Qué tipo de consulta es ──────────────────────────────────────────────────────────────────── */

const SIN_VISITAR = / (sin|falta|faltan) (visitar|visita|visitas) | no (se )?(visito|visitaron|visitamos|visite|visita|visitan) | quedo sin visitar /
const SIN_COMPRAR = / sin comprar | no (nos )?(compran|compra|compraron|compro) | (dejaron|dejo) de comprar /
const PRIMERO = / (primer|primero|primera) (pedido|pedidos|venta) | (arranco|arranca|arrancaron|arrancamos|empezo|empezaron) | (inicio|arranque) (de )?(la )?jornada | primero (de |del )?(hoy|ayer) /
const DE_UN_COMERCIO = / le (vendimos|vendio|vendieron) | (vendimos|vendio|vendieron|vendemos) al? (?!la fecha|hoy|ayer|esta hora|este momento)| cuando (fue la )?(ultima )?(compro|pidio|compra) | ultima (compra|vez) | que (pidio|compro) /
const PRECIO_SUELTO = / a cuanto (esta|estan|sale|salen|va|queda|tenes|tenemos|vendemos|anda) | (cuanto|que) (sale|salen|cuesta|cuestan|vale|valen) | (cuesta|cuestan) /
const PEDIDOS_DE_CUANDO = / pedidos (de |del |de la )?(hoy|ayer|anteayer|esta semana|la semana|semana|este mes|el mes|mes) /
const COMO_VAMOS = / como (vamos|venimos|andamos) /
const CUANTO_HIZO = / (cuanto|quien) (hizo|hicimos|hicieron) /

// Datos que la app no tiene. En este orden: "cuánto cobra de sueldo" es de sueldos.
const NO_ESTAN = [
  ['sueldos', / (sueldo|sueldos|salario|salarios|comision|comisiones|aguinaldo) /],
  ['cobranzas', / (deuda|deudas|deudor|deudores|debe|deben|cobranza|cobranzas|cobramos|cobrado|cobraron|cobros|moroso|morosos) | cuentas? corrientes? /],
  ['stock', / (stock|existencias) | (hay|queda|quedan) mercaderia | mercaderia (queda|quedan) /],
]
const CUANTO_QUEDA = / cuant[oa]s? (\w+ ){1,3}quedan? | cuant[oa]s? quedan? de /
// "Cuántos comercios quedan" o "cuánto queda para la meta" no preguntan por mercadería.
const NO_ES_STOCK = lista('pedido pedidos cliente clientes comercio comercios para plata visitar repartir entregar asignar visita visitas entrega entregas')

function datoQueNoEsta(w) {
  const s = ` ${w.join(' ')} `
  const hallado = NO_ESTAN.find(([, re]) => re.test(s))
  if (hallado) return hallado[0]
  return CUANTO_QUEDA.test(s) && !w.some((x) => NO_ES_STOCK.has(x)) ? 'stock' : null
}

/** Sacando las fechas no queda nada más que relleno (y esas palabras). */
function soloFecha(w, periodos, ...ademas) {
  const deFecha = new Set(periodos.flatMap((p) => p.indices))
  return periodos.length > 0 && w.every((x, i) => deFecha.has(i) || ademas.includes(x) || DE_SOBRA.has(x))
}

/** "Almacén Central" o "buscame kiosco Sol": empieza nombrando un comercio. */
function nombraUnComercio(w) {
  const resto = w.slice(BUSCAR.has(w[0]) ? 1 : 0).filter((x) => !NOMBRE_SOBRA.has(x))
  return resto.length > 1 && DE_COMERCIO.has(resto[0])
}

const SOLO_UN_NUMERO = /^\d{3,6}$/

/** El índice del número de pedido dicho, o -1. */
function numeroDePedido(w, numeros) {
  if (w.length === 1 && SOLO_UN_NUMERO.test(w[0])) return 0
  const pedido = w.includes('pedido') || w.includes('pedidos')
  const otraCosa = w.some((x) => VENTA.has(x) || COMERCIO.has(x) || PRECIO.has(x))
  // Pegado a "pedido" o a "el": en "pedidos a más de 150 metros" el 150 no es ningún pedido, y en
  // "cuántos pedidos hubo el 24" el 24 es un día.
  const i = numeros.find((n) => DEL_NUMERO.has(w[n - 1])
    || (ANTES_DE_PEDIDO.has(w[n - 1]) && w[n].length >= 3 && (pedido || !otraCosa)))
  return i == null ? -1 : i
}

function tipoDe(w, numeros, periodos, equipo) {
  const s = ` ${w.join(' ')} `
  const hay = (conjunto) => w.some((x) => conjunto.has(x))
  const dice = (re) => re.test(s)
  const venta = hay(VENTA)
  const pedido = w.includes('pedido') || w.includes('pedidos')
  const quien = w.includes('quien') || w.includes('quienes')
  const comparado = w.includes('mas') || w.includes('menos')

  if (numeroDePedido(w, numeros) >= 0) return 'pedido'
  if (datoQueNoEsta(w)) return 'sin_dato'
  if (hay(PRECIO)) return 'precio'
  // "Sospecho que no visita" no pide la lista de sin visitar: pide el control.
  if (dice(SIN_VISITAR) && !w.some((x) => x.startsWith('sospech'))) return 'sin_visitar'
  if (dice(SIN_COMPRAR) || (hay(PERDIDOS) && (hay(COMERCIO) || w.includes('clientes') || w.includes('comercios')))) return 'sin_comprar'
  if (dice(PRIMERO)) return 'primero'
  const delEquipo = tipoDeEquipo(w, { ...equipo, periodos, venta })
  if (delEquipo) return delEquipo
  if (dice(DE_UN_COMERCIO) || hay(COMERCIO)) return quien || w.includes('donde') ? null : 'cliente'

  const deQuien = quien || hay(VENDEDOR) || dice(/ cada uno /)
  const esVenta = venta || dice(CUANTO_HIZO) || (periodos.length > 0 && dice(COMO_VAMOS))
  if (!hay(RUBRO) && ((comparado && hay(SALE) && !deQuien) || w.includes('estrella')
    || (hay(PRODUCTO) && (venta || hay(SALE) || comparado || w.includes('ranking') || w.includes('top'))))) return 'mas_vendido'
  if (hay(RUBRO) && (venta || comparado || periodos.length || w.includes('ranking') || dice(/ por (rubro|categoria|marca) /))) return 'rubros'
  if (dice(PRECIO_SUELTO) && !dice(/ (venta|ventas|vendimos|vendio|facturamos) /) && !pedido) return 'precio'
  if (w.includes('ranking') || (deQuien && esVenta) || (hay(VENDEDOR) && (w.includes('mejor') || w.includes('peor')))) return 'vendedores'
  if (esVenta || (periodos.length && (w.includes('total') || w.includes('cerro') || w.includes('cerramos')))
    || (pedido && (hay(ENTRADA) || dice(PEDIDOS_DE_CUANDO) || soloFecha(w, periodos, 'pedidos')))) return 'ventas'
  // "Noviembre 2025" a secas es el resumen de ese mes.
  if (periodos.some((p) => p.clave === 'mes_dicho') && soloFecha(w, periodos)) return 'ventas'
  // "El pedido del 24" no es el comercio 24: con sólo una fecha detrás no se sabe qué pide.
  if ((dice(/ pedidos? (de|del) /) && !soloFecha(w, periodos, 'pedido')) || dice(/ ultimos pedidos /)) return 'cliente'
  if (pedido && dice(/ (busca|buscar|buscame|buscalo|anda|estado) /)) return 'pedido'
  return nombraUnComercio(w) ? 'cliente' : null
}

/** En Reparto del día sólo se contesta acá lo que no puede ser una frase para Reparto. */
function inequivoca(tipo, w) {
  if (tipo === 'sin_comprar' || tipo === 'sin_visitar') return true
  if (tipo === 'precio') return w.some((x) => ['precio', 'precios', 'cuesta', 'cuestan'].includes(x)) || / a cuanto /.test(` ${w.join(' ')} `)
  return ['ventas', 'vendedores', 'rubros', 'mas_vendido'].includes(tipo) && w.some((x) => VENTA.has(x))
}

/* ── Personas ─────────────────────────────────────────────────────────────────────────────────── */

/**
 * De las palabras que quedan, cuáles nombran a alguien del equipo. `{ personas, indices, varias }`:
 * con más de una en `personas` hay que preguntar; `varias` = nombró a dos personas distintas.
 */
function leerPersona(resto, w, personas) {
  const halladas = personas.map((p) => {
    const nombre = palabrasDe(p.nombre).filter((n) => n.length > 1 && !DE_SOBRA.has(n))
    const suyas = resto.filter((i) => nombre.some((n) => parecido(w[i], n) != null))
    const completo = suyas.length > 0 && nombre.every((n) => suyas.some((i) => parecido(w[i], n) != null))
    return { persona: { id: p.id, nombre: p.nombre }, suyas, completo }
  }).filter((h) => h.suyas.length)
  if (!halladas.length) return null
  const enteras = halladas.filter((h) => h.completo)
  const candidatas = enteras.length ? enteras : halladas
  const tope = Math.max(...candidatas.map((h) => h.suyas.length))
  const mejores = candidatas.filter((h) => h.suyas.length === tope)
  return {
    personas: mejores.map((h) => h.persona),
    indices: [...new Set(mejores.flatMap((h) => h.suyas))],
    varias: mejores.length > 1 && !mejores[0].suyas.some((i) => mejores.every((h) => h.suyas.includes(i))),
  }
}

/** Quién se nombró: uno, o varios para preguntar cuál. */
function anotarPersona(c, quienes, dichas) {
  c.palabrasPersona = quienes.indices.map((i) => dichas[i])
  c.varias = quienes.varias
  if (quienes.personas.length === 1) [c.persona] = quienes.personas
  else c.personas = quienes.personas
}

/* ── Pedidos de cambio ────────────────────────────────────────────────────────────────────────── */

const DUROS = lista('anula anular anulalo anulalos anulame borra borrar borralo borralos borrame elimina eliminar eliminalo eliminalos cancela cancelar cancelalo cambia cambiar cambiale cambiales cambialo cambialos cambiame modifica modificar modificale modificalo edita editar editalo editale corregi corregir corregilo corregile actualiza actualizar actualizalo crea crear creame agrega agregar agregale agregame registra registrar archiva archivar archivalo')
// Solos son de Reparto o no dicen nada: piden un cambio cuando hablan de un precio o de una oferta.
const BLANDOS = lista('baja bajar bajale bajalo subi subir subile subilo sube aumenta aumentar aumentale pone poner ponele ponelo poneme saca sacar sacale sacalo quita quitar quitale carga cargar cargale')
const DEL_CATALOGO = lista('precio precios oferta ofertas promo catalogo')

/** ¿Pide cambiar algo que no es de Reparto? `{ pantalla }` (dónde se hace, o null) o null. */
export function pideCambio(texto) {
  const w = palabrasDe(texto)
  if (w.length < 2) return null
  const hay = (conjunto) => w.some((x) => conjunto.has(x))
  const alta = / (dar|da|dalo|dale) de (baja|alta) /.test(` ${w.join(' ')} `)
  if (!alta && !(hay(BLANDOS) && hay(DEL_CATALOGO)) && !(hay(DUROS) && !esDeReparto(texto))) return null
  const pantalla = hay(DEL_CATALOGO) || hay(PRODUCTO) ? 'catalogo'
    : w.includes('pedido') || w.includes('pedidos') ? 'pedidos'
      : hay(COMERCIO) || w.includes('clientes') || w.includes('comercios') ? 'clientes'
        : w.some((x) => /^\d{3,}$/.test(x)) ? 'pedidos' : null
  return { pantalla }
}

/* ── La frase entera ──────────────────────────────────────────────────────────────────────────── */

const VACIA = {
  periodo: null, persona: null, personas: null, buscado: '', palabras: [], palabrasPersona: [], dias: null,
  orden: 'mas', limite: null, por: 'categoria', oferta: false, numero: null, conFecha: false, contaba: false,
  varios: false, varias: false, compara: false, desglose: false, fechaMala: null, dato: null,
}

/** En un comercio o un artículo, sólo es fecha lo que no puede ser parte del nombre. */
const fueraDeUnNombre = (p) => !p.suelto && !p.delMes

/**
 * `{ tipo, periodo, persona, personas, buscado, dias, orden, limite, … }` o null si la frase no es
 * una consulta. `periodo`: `{ clave, desde, hasta }`. `enReparto`: sólo las inequívocas. `deFabrica`:
 * por tipo, el período cuando no se dijo ninguno, si no es el de siempre.
 */
export function entenderConsulta(texto, { hoy = hoyStr(), personas = [], enReparto = false, deFabrica = {} } = {}) {
  if (pideCambio(texto)) return null
  const { tokens, fechas } = tokenizar(texto)
  if (!tokens.length) return null
  const dichas = tokens.map((t) => t.t)
  let w = corregir(dichas)
  // "¿Por qué no compran?" pide un motivo, que no tenemos: la lista sería otra cosa.
  if (/ (por que|porque) /.test(` ${w.join(' ')} `)) return null

  const dias = leerDias(w)
  const nombres = new Set(personas.flatMap((p) => palabrasDe(p.nombre)))
  const periodos = leerPeriodos(w, fechas, hoy, dias.indices, nombres)
  const ocupados = new Set([...dias.indices, ...periodos.flatMap((p) => p.indices)])
  const numeros = w.map((x, i) => (/^\d{1,6}$/.test(x) && !ocupados.has(i) ? i : null)).filter((i) => i != null)
  const libres = w.map((_, i) => i).filter((i) => !ocupados.has(i))
  const equipo = { hayPersona: !!leerPersona(libres, w, personas), nombres, texto }
  let tipo = tipoDe(w, numeros, periodos, equipo)
  if (!tipo) {
    const otra = corregir(corregirEquipo(dichas, CONOCIDAS))
    const corregido = tipoDe(otra, numeros, periodos, equipo)
    if (TIPOS_EQUIPO.has(corregido)) { w = otra; tipo = corregido }
  }
  if (!tipo || (enReparto && !(TIPOS_EQUIPO.has(tipo) ? inequivocaEquipo : inequivoca)(tipo, w))) return null
  // "Sacá el de Gaona, no hay stock" es un pedido para Reparto, no una pregunta por el stock.
  if (tipo === 'sin_dato' && hayVerboDeReparto(texto)) return null

  const c = { ...VACIA, tipo }
  const consumidos = new Set()
  const consumir = (indices) => indices.forEach((i) => consumidos.add(i))
  const restantes = (deTipo) => {
    const porNombre = POR_NOMBRE.has(deTipo)
    const base = porNombre ? dichas : w
    const sobra = porNombre ? NOMBRE_SOBRA : DE_SOBRA
    // "Hace 3 días" que este tipo no usa sobra entero: sin el "hace" no se entendería qué se pidió.
    const deDias = (i) => dias.indices.includes(i) && w[i] !== 'de' && w[i] !== 'en'
    const hastaAca = (i) => w[i] === 'hasta' && (w[i + 1] === 'ahora' || w[i + 1] === 'hoy')
    // "Zonas este mes": el "este" es del período. "Zona Este" es un nombre.
    const esteMes = (i) => deTipo === 'zonas' && w[i] === 'este' && consumidos.has(i + 1)
    return dichas.map((_, i) => i).filter((i) => !consumidos.has(i) && !hastaAca(i) && !esteMes(i) && (deDias(i) || (!PROPIAS[deTipo].has(base[i]) && !sobra.has(base[i])
      && !(deTipo === 'precio' && w[i] !== dichas[i] && PRECIO.has(w[i]))
      // "Analicis de zonas": la palabra mal tipeada no es el nombre de una zona.
      && !(deTipo === 'zonas' && PROPIAS.zonas.has(corregirEquipo([dichas[i]], CONOCIDAS)[0])))))
  }

  /* Los períodos y los días. */
  let usados = periodos
  if (tipo === 'sin_comprar') {
    c.dias = dias.n
    consumir(dias.indices)
    // Acá "esta semana" y "este mes" son 7 y 30 días; la respuesta lo dice.
    usados = periodos.filter((p) => p.clave === 'semana' || p.clave === 'mes' || p.clave.startsWith('ultimos_'))
    const [dicho] = usados
    c.dias = dias.n || (!dicho ? 30 : dicho.clave === 'semana' ? 7 : dicho.clave === 'mes' ? 30 : +dicho.clave.slice('ultimos_'.length))
  } else if (POR_NOMBRE.has(tipo)) {
    usados = periodos.filter(fueraDeUnNombre)
    c.conFecha = usados.some((p) => tipo !== 'precio' || p.clave !== 'hoy')
  } else if (tipo === 'pedido') {
    usados = periodos.filter((p) => !p.delMes)
  }
  usados.forEach((p) => consumir(p.indices))
  if (tipo === 'cliente') {
    consumir(w.map((x, i) => (ULTIMOS.has(w[i - 1]) && /^\d+$/.test(x) && w[i + 1] === 'pedidos' ? i : null)).filter((i) => i != null))
  }
  if (tipo === 'pedido') {
    const i = numeroDePedido(w, numeros)
    if (i >= 0) { c.numero = w[i].padStart(6, '0'); consumir([i]) }
  }
  c.orden = w.includes('menos') || w.includes('peor') ? 'menos' : 'mas'
  c.por = w.includes('marca') || w.includes('marcas') ? 'marca' : 'categoria'
  c.oferta = w.some((x) => PRECIO.has(x) && !x.startsWith('precio'))
  if (tipo === 'control') consumir(leerMetros(w).indices)
  if (tipo === 'sin_dato') c.dato = datoQueNoEsta(w)

  let resto = restantes(tipo)

  /* Las personas. */
  if (CON_PERSONA.has(tipo)) {
    const quienes = leerPersona(resto, w, personas)
    if (quienes) {
      resto = resto.filter((i) => !quienes.indices.includes(i))
      anotarPersona(c, quienes, dichas)
      if (tipo === 'vendedores') tipo = 'ventas'
    }
  }
  // En "la zona de Juan" el nombre queda además en lo buscado: puede ser el de una zona.
  if (tipo === 'zonas') {
    const quienes = leerPersona(resto, w, personas)
    if (quienes) anotarPersona(c, quienes, dichas)
  }

  // "Hace cuánto no compra Don Pepe" pregunta por uno, y "pedidos de Juan de hoy" por un vendedor.
  if (tipo === 'sin_comprar' && resto.length && !c.persona && !c.personas && / no (nos )?(compra|compro) /.test(` ${w.join(' ')} `)
    && !w.some((x) => x === 'clientes' || x === 'comercios' || x === 'quienes')) {
    tipo = 'cliente'
    c.dias = null
    consumir(dias.indices)
    resto = restantes(tipo)
  }
  if (tipo === 'cliente' && periodos.length && / pedidos (de|del) /.test(` ${w.join(' ')} `) && !w.some((x) => COMERCIO.has(x))) {
    const sinFechas = resto.filter((i) => !periodos.some((p) => p.indices.includes(i)))
    const quienes = leerPersona(sinFechas, w, personas)
    if (quienes && sinFechas.every((i) => quienes.indices.includes(i))) {
      tipo = 'ventas'
      usados = periodos
      c.conFecha = false
      anotarPersona(c, quienes, dichas)
      resto = []
    }
  }
  // "Ventas de kiosco Sol": un nombre de comercio no es un rubro.
  if (tipo === 'ventas' && !c.persona && !c.personas && resto.some((i) => DE_COMERCIO.has(dichas[i]))) {
    tipo = 'cliente'
    // Siendo un nombre, "25 de Mayo" no es una fecha: se reparte de nuevo.
    periodos.forEach((p) => p.indices.forEach((i) => consumidos.delete(i)))
    usados = periodos.filter(fueraDeUnNombre)
    usados.forEach((p) => consumir(p.indices))
    c.conFecha = usados.length > 0
    resto = restantes(tipo)
  }
  if (tipo === 'mas_vendido') {
    const i = resto.find((j) => /^\d{1,3}$/.test(w[j]) && +w[j] >= 1 && +w[j] <= 100)
    if (i != null) {
      c.limite = +w[i]
      resto = resto.filter((j) => j !== i)
    }
  }

  // Una fecha que no se pudo usar vuelve a ser texto: "31/4".
  const textoDe = (i) => {
    const m = /^_F(\d+)_$/.exec(tokens[i].orig)
    return m ? `${fechas[+m[1]].d}/${fechas[+m[1]].m}` : tokens[i].orig
  }
  const mala = resto.find((i) => /^_F\d+_$/.test(w[i]))
  if (mala != null && (tipo in PERIODO_DE_FABRICA || PERIODO_OPCIONAL.has(tipo))) c.fechaMala = textoDe(mala)
  c.buscado = resto.map(textoDe).join(' ')
  c.palabras = resto.map((i) => dichas[i])
  // Lo que sobra en "ventas" y no es de nadie se busca como rubro o marca.
  if (tipo === 'ventas' && c.buscado && !c.persona && !c.personas) {
    tipo = 'rubros'
    c.por = null
    c.contaba = w.includes('pedido') || w.includes('pedidos')
  }
  // Para "pedidos de Juan" sin fecha: si no hay comercio con ese nombre, se ofrece el vendedor.
  if (tipo === 'cliente') c.tambien = leerPersona(resto, w, personas)?.personas || []

  c.tipo = tipo
  if (TIPOS_EQUIPO.has(tipo)) {
    detalleEquipo(c, w)
    if (faltaSujeto(c, w)) return null
    // "Cómo viene Las Pircas" en Reparto del día es del motor.
    if (enReparto && c.buscado && tipo !== 'zonas') return null
  }
  const porDefecto = deFabrica[tipo] || PERIODO_DE_FABRICA[tipo]
  if (!porDefecto && !PERIODO_OPCIONAL.has(tipo)) return c
  const frase = ` ${w.join(' ')} `
  const inexistente = usados.find((p) => p.clave === 'mala')
  if (inexistente) c.fechaMala = inexistente.texto
  const buenas = usados.filter((p) => p !== inexistente)
  c.varios = new Set(buenas.map((p) => `${p.desde}..${p.hasta}`)).size > 1
  c.compara = / (mas|menos|mejor|peor) que /.test(frase) && !(tipo === 'rendimiento' && / que antes /.test(frase))
  c.desglose = / por (dia|dias|semana|mes|hora) /.test(frase)
  const [dicho] = buenas
  c.periodo = dicho ? { clave: dicho.clave, desde: dicho.desde, hasta: dicho.hasta } : porDefecto ? periodoDeFabrica(porDefecto, hoy) : null
  return c
}

/** El período de los que no dijeron ninguno. */
export function periodoDeFabrica(clave, hoy = hoyStr()) {
  if (clave === 'semana') return { clave, desde: sumarDias(hoy, -((aFecha(hoy).getDay() + 6) % 7)), hasta: hoy }
  if (clave === 'ultimos_30') return { clave, desde: sumarDias(hoy, -29), hasta: hoy }
  return { clave: 'hoy', desde: hoy, hasta: hoy }
}
