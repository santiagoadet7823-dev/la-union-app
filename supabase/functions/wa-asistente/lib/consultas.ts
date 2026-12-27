// lib/consultas.ts — las únicas consultas que puede hacer el asistente. Sin SQL generado por la IA.
//
// 🔑 `empresa` sale de `wa_asistente_usuarios`, nunca del mensaje ni del modelo. Los argumentos del
// modelo se validan acá como cualquier dato de afuera.
import * as R from './respuestas.ts'

const TZ = 'America/Argentina/Salta'
// `ultimos_N` (plan 48): "los últimos 30 días" contando hoy. Antes se contestaba "este mes", que el 07/11
// eran 7 días.
export const PERIODOS = ['hoy', 'ayer', 'semana', 'semana_pasada', 'mes', 'mes_pasado',
  'ultimos_7', 'ultimos_15', 'ultimos_30', 'ultimos_60', 'ultimos_90'] as const
type Periodo = (typeof PERIODOS)[number]

const NOMBRE_PERIODO: Record<Periodo, string> = {
  hoy: 'de hoy', ayer: 'de ayer', semana: 'de esta semana', semana_pasada: 'de la semana pasada',
  mes: 'de este mes', mes_pasado: 'del mes pasado', ultimos_7: 'de los últimos 7 días',
  ultimos_15: 'de los últimos 15 días', ultimos_30: 'de los últimos 30 días',
  ultimos_60: 'de los últimos 60 días', ultimos_90: 'de los últimos 90 días',
}

export const hoyEn = (ahora = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora)

const sumar = (f: string, n: number) => {
  const d = new Date(`${f}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Rango en fechas de Salta. La semana empieza el lunes. */
export function rangoDe(periodo: Periodo, ahora = new Date()) {
  const hoy = hoyEn(ahora)
  const diaSemana = (new Date(`${hoy}T12:00:00Z`).getUTCDay() + 6) % 7 // lunes = 0
  const lunes = sumar(hoy, -diaSemana)
  const primero = `${hoy.slice(0, 7)}-01`
  switch (periodo) {
    case 'hoy': return { desde: hoy, hasta: hoy }
    case 'ayer': return { desde: sumar(hoy, -1), hasta: sumar(hoy, -1) }
    case 'semana': return { desde: lunes, hasta: hoy }
    case 'semana_pasada': return { desde: sumar(lunes, -7), hasta: sumar(lunes, -1) }
    case 'mes': return { desde: primero, hasta: hoy }
    case 'mes_pasado': {
      const ultimo = sumar(primero, -1)
      return { desde: `${ultimo.slice(0, 7)}-01`, hasta: ultimo }
    }
    default: {
      const n = Number(periodo.slice('ultimos_'.length)) || 30
      return { desde: sumar(hoy, -(n - 1)), hasta: hoy }
    }
  }
}

// Plan 53: rango libre leído del texto («desde el 22 de noviembre hasta hoy»), lo pone correcciones.ts.
// Plan 55: decía /^d{4}-d{2}-d{2}$/ (sin barras) y nunca coincidía: el rango libre no se aplicaba.
const FECHA = /^\d{4}-\d{2}-\d{2}$/
const ddmm = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}`
export function rangoLibreDe(a: Record<string, unknown>) {
  const d = String(a._desde ?? ''), h = String(a._hasta ?? '')
  if (!FECHA.test(d) || !FECHA.test(h) || d > h) return null
  return { desde: d, hasta: h, nombre: d === h ? `del ${ddmm(d)}` : `del ${ddmm(d)} al ${ddmm(h)}` }
}

const periodoDe = (a: Record<string, unknown>): Periodo =>
  PERIODOS.includes(a.periodo as Periodo) ? (a.periodo as Periodo) : 'hoy'
const textoDe = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)

async function rpc(db: any, nombre: string, args: Record<string, unknown>) {
  const { data, error } = await db.rpc(nombre, args)
  if (error) throw new Error(`${nombre}: ${error.message}`)
  return data
}

// ── Alias aprendidos (plan 44): "Gabi" → "Gabriel". Se compara el texto entero, sin acentos. ──
const sinAcentos = (t: string) => t.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
type TipoAlias = 'persona' | 'cliente' | 'producto' | 'zona'
let cacheAlias: { empresa: string; hasta: number; lista: { tipo: string; dice: string; es: string }[] } | null = null
export function olvidarAlias() { cacheAlias = null }
async function alias(db: any, empresa: string, tipo: TipoAlias, texto: string) {
  if (!texto) return texto
  if (!cacheAlias || cacheAlias.empresa !== empresa || cacheAlias.hasta < Date.now()) {
    // Si la tabla falla, se sigue sin alias: nunca deja al asistente sin contestar.
    const { data } = await db.from('wa_alias').select('tipo, dice, es').eq('id_empresa', empresa).eq('activo', true)
    cacheAlias = { empresa, hasta: Date.now() + 5 * 60_000, lista: data ?? [] }
  }
  const t = sinAcentos(texto)
  return cacheAlias.lista.find((a) => a.tipo === tipo && sinAcentos(a.dice) === t)?.es ?? texto
}

/** Persona por nombre, solo entre la gente que el perfil ve (db/103). Vacío = todo el equipo. */
async function persona(db: any, empresa: string, perfil: string, v: unknown): Promise<{ id: string | null; nombre?: string } | { respuesta: R.Respuesta }> {
  const texto = await alias(db, empresa, 'persona', textoDe(v))
  if (!texto || /^(todos|todo el equipo|equipo|el equipo|vendedores|los vendedores|cada uno|cada vendedor)$/i.test(texto)) return { id: null }
  const b = await rpc(db, 'wa_buscar_personas', { p_empresa: empresa, p_texto: texto, p_perfil: perfil })
  let lista = b?.personas ?? []
  // Plan 48: «agustin Vazquez» no encontraba a «Agustin Vasquez». Un apellido mal escrito o mal
  // transcripto del audio no puede dejar sin respuesta: se reintenta con el nombre de pila solo.
  const pila = texto.trim().split(/\s+/)[0]
  if (!lista.length && pila && pila !== texto.trim() && pila.length >= 3) {
    lista = (await rpc(db, 'wa_buscar_personas', { p_empresa: empresa, p_texto: pila, p_perfil: perfil }))?.personas ?? []
  }
  if (!lista.length) return { respuesta: { texto: `No encontré a nadie de tu equipo con "${texto}".`, voz: 'No encontré a nadie de tu equipo con ese nombre.', tipo: 'no_encontrado' } }
  if (lista.length > 1) return { respuesta: { ...R.personaAmbigua(lista, texto), tipo: 'repregunta' } }
  return { id: lista[0].id, nombre: lista[0].nombre }
}

/** "todos" → el máximo que entra en un WhatsApp. */
const MAX_PRODUCTOS = 50
/** Sin cantidad, 5; 0 o negativo = "todos". */
const cantidadDe = (v: unknown) => {
  if (v === undefined || v === null || v === '') return 5
  const n = Math.round(Number(v))
  if (!Number.isFinite(n)) return 5
  return n <= 0 ? MAX_PRODUCTOS : Math.min(n, MAX_PRODUCTOS)
}

// `perfil` define el alcance (db/102): admin ve la empresa, el encargado solo a su gente. Buscar
// clientes y precios no lo usa: los clientes son de la distribuidora (db/40).
/** `junto`: las otras consultas pedidas en el mismo mensaje. */
const VENTAS_HOY = new Set(['ventas_resumen', 'ventas_por_vendedor', 'ventas_por_categoria', 'productos_mas_vendidos'])

/** Plan 49: «Sin ventas de hoy» un domingo es cierto pero no ayuda (mensaje 259 del 15/11). */
export function ayudaSinDatosHoy(r: R.Respuesta, consulta: string, periodo: string, hoy = hoyEn()): R.Respuesta {
  if (periodo !== 'hoy' || !VENTAS_HOY.has(consulta) || !/^Sin (ventas|pedidos)/.test(r.texto)) return r
  const domingo = new Date(`${hoy}T12:00:00Z`).getUTCDay() === 0
  const extra = `${domingo ? 'Hoy es domingo. ' : 'Todavía no hay pedidos cargados hoy. '}Preguntame por «ayer», «esta semana» o «este mes».`
  return { ...r, texto: `${r.texto}
${extra}`, voz: `${r.voz} ${extra}` }
}

export async function ejecutar(db: any, empresa: string, perfil: string, consulta: string, a: Record<string, unknown>, junto: string[] = []): Promise<R.Respuesta> {
  return ayudaSinDatosHoy(await ejecutarUna(db, empresa, perfil, consulta, a, junto), consulta, periodoDe(a))
}

async function ejecutarUna(db: any, empresa: string, perfil: string, consulta: string, a: Record<string, unknown>, junto: string[] = []): Promise<R.Respuesta> {
  const periodo = periodoDe(a)
  const libre = rangoLibreDe(a)
  const rango = libre ?? rangoDe(periodo)
  const conRango = { p_empresa: empresa, p_desde: rango.desde, p_hasta: rango.hasta, p_perfil: perfil }
  const nombre = libre?.nombre ?? NOMBRE_PERIODO[periodo]

  switch (consulta) {
    case 'ventas_resumen':
      return R.ventasResumen(await rpc(db, 'wa_ventas', conRango), nombre)
    case 'ventas_por_vendedor': {
      // Plan 49: «cuánto vendió Agustín en los últimos 7 días» devolvía el ranking de los 8.
      const quien = await persona(db, empresa, perfil, a.persona)
      if ('respuesta' in quien) return quien.respuesta
      const d = await rpc(db, 'wa_ventas', conRango)
      return quien.id ? R.ventaDeVendedor(d, nombre, quien.nombre ?? textoDe(a.persona)) : R.ventasPorVendedor(d, nombre)
    }
    case 'ventas_por_categoria':
      return R.ventasPorCategoria(await rpc(db, 'wa_ventas_categoria', conRango), nombre)
    case 'productos_mas_vendidos': {
      // Sin nada especial, la respuesta de siempre (5 más vendidos + los que cayeron). Con orden "menos", otra
      // cantidad o un vendedor, el ranking nuevo (db/110). cantidad 0 = "todos".
      const orden = a.orden === 'menos' ? 'menos' : 'mas'
      const limite = cantidadDe(a.cantidad)
      const quien = await persona(db, empresa, perfil, a.persona)
      if ('respuesta' in quien) return quien.respuesta
      if (orden === 'mas' && limite <= 5 && !quien.id) {
        return R.productosVendidos(await rpc(db, 'wa_productos_ventas', conRango), nombre, rango.hasta < hoyEn())
      }
      const d = await rpc(db, 'wa_productos_ranking', { ...conRango, p_persona: quien.id, p_orden: orden, p_limite: limite })
      return R.productosRanking(d, nombre, orden, quien.id ? quien.nombre ?? textoDe(a.persona) : null)
    }
    case 'primer_pedido_dia': {
      const dia = a.dia === 'ayer' ? 'ayer' : 'hoy'
      const quien = await persona(db, empresa, perfil, a.persona)
      if ('respuesta' in quien) return quien.respuesta
      const d = await rpc(db, 'wa_primer_pedido', { p_empresa: empresa, p_fecha: rangoDe(dia).desde, p_perfil: perfil, p_persona: quien.id })
      const lejos = (await db.from('wa_parametros').select('lejos_m').eq('id_empresa', empresa).maybeSingle()).data?.lejos_m ?? 150
      return R.primerPedido(d, NOMBRE_PERIODO[dia], Number(lejos))
    }
    case 'disculpa':
      return { texto: R.TEXTOS.disculpa, voz: R.TEXTOS.disculpa, tipo: 'repregunta' }
    case 'buscar_pedido': {
      const numero = textoDe(a.numero)
      if (!/\d/.test(numero)) return { texto: '¿Qué número de pedido querés ver?', voz: '¿Qué número de pedido querés ver?', tipo: 'repregunta' }
      const d = await rpc(db, 'wa_pedido', { p_empresa: empresa, p_numero: numero, p_perfil: perfil })
      return d ? R.pedido(d, numero) : { ...R.pedido(d, numero), tipo: 'no_encontrado' }
    }
    case 'pedidos_de_cliente': {
      const texto = await alias(db, empresa, 'cliente', textoDe(a.cliente))
      const b = await rpc(db, 'wa_buscar_clientes', { p_empresa: empresa, p_texto: texto })
      const clientes = b?.clientes ?? []
      if (!clientes.length) return { texto: `No encontré clientes con "${texto}".`, voz: 'No encontré clientes con ese nombre.', tipo: 'no_encontrado' }
      // Un código exacto es uno solo aunque otros nombres también contengan esos dígitos.
      const exacto = clientes[0].por_codigo ? clientes[0] : null
      if (!exacto && clientes.length > 1) return { ...R.clienteAmbiguo(b, texto), tipo: 'repregunta' }
      const elegido = exacto ?? clientes[0]
      return R.pedidosCliente(elegido, await rpc(db, 'wa_pedidos_cliente', { p_empresa: empresa, p_cliente: elegido.id, p_perfil: perfil }))
    }
    case 'precio_producto': {
      const texto = await alias(db, empresa, 'producto', textoDe(a.producto))
      const b = await rpc(db, 'wa_buscar_productos', { p_empresa: empresa, p_texto: texto })
      const nada = !(b?.productos ?? []).length && !(b?.de_baja ?? []).length
      return nada ? { ...R.productos(b, texto), tipo: 'no_encontrado' } : R.productos(b, texto)
    }
    case 'equipo_en_calle':
      return R.equipo(await rpc(db, 'wa_equipo', { p_empresa: empresa, p_perfil: perfil }))
    case 'clientes_sin_comprar': {
      const dias = Math.min(Math.max(Math.round(Number(a.dias)) || 30, 1), 365)
      return R.clientesSinComprar(await rpc(db, 'wa_clientes_sin_comprar', { p_empresa: empresa, p_dias: dias, p_perfil: perfil }))
    }
    // ── Plan 40: rendimiento, control de visitas, avisos y zonas ──
    case 'rendimiento_vendedor':
    case 'control_visitas': {
      // Sin período explícito, un mes: con un día no se puede comparar ni sacar conclusiones.
      const p = PERIODOS.includes(a.periodo as Periodo) ? (a.periodo as Periodo) : 'mes'
      const r = libre ?? rangoDe(p)
      const nomP = libre?.nombre ?? NOMBRE_PERIODO[p]
      const quien = await persona(db, empresa, perfil, a.persona)
      if ('respuesta' in quien) return quien.respuesta
      const args = { p_empresa: empresa, p_desde: r.desde, p_hasta: r.hasta, p_perfil: perfil, p_persona: quien.id }
      // Si en el mismo mensaje también pidieron control_visitas, el rendimiento no repite "dónde tomó los pedidos".
      const control = consulta === 'control_visitas' || !junto.includes('control_visitas') ? await rpc(db, 'wa_control_visitas', args) : null
      if (consulta === 'control_visitas') return R.controlVisitas(control, nomP, !!quien.id)
      return R.rendimiento(await rpc(db, 'wa_rendimiento', args), control, nomP, p, !!quien.id)
    }
    case 'clientes_sin_visitar': {
      // Plan 53: los clientes que le tocaban ese día (clientes.dias_visita) y no se visitaron ni compraron.
      const d = a.dia === 'ayer' ? 'ayer' : 'hoy'
      const quien = await persona(db, empresa, perfil, a.persona)
      if ('respuesta' in quien) return quien.respuesta
      return R.clientesSinVisitar(await rpc(db, 'wa_clientes_sin_visitar', { p_empresa: empresa, p_fecha: rangoDe(d).desde, p_perfil: perfil, p_persona: quien.id }), NOMBRE_PERIODO[d], !!quien.id)
    }
    // ── Plan 55: el reparto (db/117). Día de cada pedido = entrega, si no la fecha pedida, si no el siguiente a la toma (db/130). ──
    case 'entregas_reparto': {
      const quien = await persona(db, empresa, perfil, a.persona)
      if ('respuesta' in quien) return quien.respuesta
      return R.entregasReparto(await rpc(db, 'wa_entregas_reparto', { ...conRango, p_persona: quien.id }), nombre, quien.id ? quien.nombre ?? textoDe(a.persona) : null)
    }
    case 'incidentes_reparto': {
      // Sin período, la semana: un solo día casi nunca tiene incidentes y «no hubo» no dice nada.
      const p = PERIODOS.includes(a.periodo as Periodo) ? (a.periodo as Periodo) : 'semana'
      const r = libre ?? rangoDe(p)
      const quien = await persona(db, empresa, perfil, a.persona)
      if ('respuesta' in quien) return quien.respuesta
      const soloGraves = a.solo_graves === true || a.solo_graves === 'true'
      const d = await rpc(db, 'wa_novedades_reparto', { p_empresa: empresa, p_desde: r.desde, p_hasta: r.hasta, p_perfil: perfil, p_persona: quien.id, p_solo_graves: soloGraves })
      return R.incidentesReparto(d, libre?.nombre ?? NOMBRE_PERIODO[p], soloGraves, quien.id ? quien.nombre ?? textoDe(a.persona) : null)
    }
    case 'avisos_equipo':
      return R.avisos(await rpc(db, 'wa_avisos', { p_empresa: empresa, p_desde: rango.desde, p_hasta: rango.hasta, p_perfil: perfil }), nombre)
    case 'analisis_zonas': {
      const texto = await alias(db, empresa, 'zona', textoDe(a.zona))
      return R.zonas(await rpc(db, 'wa_zonas', { p_empresa: empresa, p_perfil: perfil, p_texto: texto }), texto)
    }
    // Pedido del 07/11: el precio del servicio lo cotiza Santiago al terminar el mes de prueba.
    case 'precio_servicio':
      return { texto: R.TEXTOS.precioServicio, voz: R.TEXTOS.precioServicio }
    case 'dato_no_disponible':
    case 'consulta_stock': // nombre viejo, por si queda en el historial de una charla
      // Plan 55: las entregas ya se tienen. Un «entregas» viejo del historial va a la consulta nueva.
      if (a.tema === 'entregas') return ejecutarUna(db, empresa, perfil, 'entregas_reparto', { periodo: 'hoy' }, junto)
      return { ...R.datoNoDisponible(String(a.tema ?? 'stock')), tipo: 'dato_no_disponible' }
    case 'ayuda':
      return { texto: R.TEXTOS.ayuda, voz: 'Hola. Preguntame por ventas, pedidos, clientes, precios, el equipo o el reparto, por escrito o por audio.' }
    default:
      return { texto: R.TEXTOS.fueraDeTema, voz: R.TEXTOS.fueraDeTema }
  }
}
