/**
 * DE LOS DATOS A LA RESPUESTA, LO DEL EQUIPO (plan 59 §14, parte 3). Funciones puras, con la misma
 * forma que respuestas.js. Los desvíos se informan como indicio, con sus datos y sin acusar a nadie:
 * los cortes son los de `indicio()` y `cambio()` de `wa-asistente/lib/respuestas.ts`.
 */
import { sumarDias } from '../../lib/comparar'
import { fmtCant, fmtHora, hoyStr } from '../../lib/format'
import { normalizar } from '../../lib/texto'
import { EN_CALLE_MS, estadoPersona } from '../admin/usuarios/modelo'
import { ETIQUETA_NOVEDAD } from '../repartidor/novedades'
import { parecido } from '../reparto/asistente/vocabulario'
import {
  cuantos, DIAS_DASHBOARD, enFrase, fechaCorta, nombrePeriodo, plata, pregunta, rechazo, recortar, respuesta, sinRepetir,
} from './respuestas'

const TOPE_PERSONAS = 15
const TOPE_ZONAS = 5
const VISITAS_PARA_COMPARAR = 10 // con menos, los km por lo vendido de una zona no dicen nada

const num = (n) => (Number(n) || 0).toLocaleString('es-AR', { maximumFractionDigits: 1 })
const km = (n) => `${fmtCant(Math.round(Number(n) || 0))} km`
const metros = (n) => `${fmtCant(Math.round(Number(n) || 0))} m`
const gente = (lineas) => recortar(lineas, lineas.length, undefined, TOPE_PERSONAS)
const sujetoDe = (persona, periodo, hoy) => (persona ? `${persona.nombre}, ${enFrase(periodo, hoy)}` : nombrePeriodo(periodo, hoy))
const dePersona = ({ id, nombre }) => ({ id, nombre })

export const sinGente = () => rechazo('No veo gente del equipo para rastrear. Si recién abriste la app, probá de nuevo.')
export const deAUna = () => rechazo('El día lo miro de a una persona: «el día de», y el nombre.')

/** Quien pregunta no tiene recorrido propio: se le muestra cómo pedir el de alguien del equipo. */
export function sinPropio(personas, comienzo, que) {
  // `que`: 'un recorrido propio' o 'una zona propia'.
  const ejemplo = personas.find((p) => p.rol === 'vendedor') || personas[0]
  return rechazo(`No tenés ${que}. Decime de quién: «${comienzo} ${ejemplo?.nombre || '…'}».`)
}

/* ── En la calle ──────────────────────────────────────────────────────────────────────────────── */

const ORDEN_ESTADO = { sinrep: 0, calle: 1, fin: 2, nodata: 3 }
const NOTA_SIN_REPORTAR = 'Sin reportar: el celular no mandó ubicación (apagado, sin señal o sin datos).'

/** El estado lo decide `estadoPersona`, el de la pantalla Equipo: así los dos cuentan lo mismo. */
function estadoDe(persona, { ultimos, alertas, ahora }) {
  const ultimo = ultimos.find((u) => u.id_usuario === persona.id)
  const { k } = estadoPersona({ ...persona, activo: true }, { ultimo, alertas: alertas.filter((a) => a.id_usuario === persona.id), ahora })
  return { k, hora: ultimo?.ultimo_ts ? fmtHora(ultimo.ultimo_ts) : null }
}

const CON_ESTADO = {
  calle: (h) => `en la calle, último punto ${h}`,
  sinrep: (h) => (h ? `sin reportar, último punto ${h}` : 'sin reportar, sin puntos hoy'),
  fin: (h) => `último punto ${h}`,
  nodata: () => 'sin datos hoy',
}
const estadoEnTexto = ({ k, hora }) => (CON_ESTADO[k] || CON_ESTADO.nodata)(hora)

/** `personas`: los activos que se rastrean. `mapa`: si se ofrece ir. */
export function enCalle(personas, { persona, mapa, ...estados }) {
  if (persona) {
    const e = estadoDe(personas.find((p) => p.id === persona.id) || persona, estados)
    const texto = e.k === 'calle' ? `${persona.nombre} está en la calle: último punto ${e.hora}.`
      : e.k === 'sinrep' ? `${persona.nombre} está ${estadoEnTexto(e)}.`
        : e.k === 'fin' ? `${persona.nombre} no está en la calle: último punto ${e.hora}.`
          : `${persona.nombre}: sin datos hoy.`
    return respuesta(texto, [e.k === 'sinrep' && NOTA_SIN_REPORTAR], mapa ? [{ etiqueta: 'Ver el Mapa', ir: 'mapa' }] : [])
  }
  if (!personas.length) return sinGente()
  const filas = personas.map((p) => ({ nombre: p.nombre, ...estadoDe(p, estados) }))
    .sort((a, b) => ORDEN_ESTADO[a.k] - ORDEN_ESTADO[b.k] || a.nombre.localeCompare(b.nombre))
  const enLaCalle = filas.filter((f) => f.k === 'calle').length
  const sin = filas.filter((f) => f.k === 'sinrep').length
  return respuesta(`${fmtCant(enLaCalle)} de ${fmtCant(filas.length)} en la calle.${sin ? ` ${fmtCant(sin)} sin reportar.` : ''}`, [
    ...gente(filas.map((f) => `${f.nombre}: ${estadoEnTexto(f)}`)),
    `En la calle: último punto hace ${EN_CALLE_MS / 60000} minutos o menos.`,
    sin && NOTA_SIN_REPORTAR,
  ])
}

/* ── Avisos ───────────────────────────────────────────────────────────────────────────────────── */

const AVISOS = { sin_reportar: 'sin reportar', quieto: 'quieto mucho tiempo', transporte_sin_declarar: 'viaje sin declarar' }
const suyos = (filas, { aviso, persona }) => filas.filter((a) => (!aviso || a.tipo === aviso) && (!persona || a.id_usuario === persona.id))
const delTipo = (aviso) => (aviso ? ` de «${AVISOS[aviso]}»` : '')

/** Los que siguen abiertos, como en la campanita. */
export function avisosAbiertos(filas, { aviso, persona, nombres, hoy }) {
  const lista = suyos(filas, { aviso, persona })
  const de = delTipo(aviso)
  if (!lista.length) return respuesta(persona ? `${persona.nombre} no tiene avisos abiertos${de}.` : `Sin avisos abiertos${de}.`)
  const desde = (a) => {
    const dia = hoyStr(new Date(a.desde))
    return dia === hoy ? `desde las ${fmtHora(a.desde)}` : `desde el ${fechaCorta(dia, hoy)} a las ${fmtHora(a.desde)}`
  }
  return respuesta(`${cuantos(lista.length, 'aviso abierto', 'avisos abiertos')}${persona ? ` de ${persona.nombre}` : ''}${de}.`, [
    ...gente(lista.map((a) => `${nombres.get(a.id_usuario) || 'Sin nombre'}: ${AVISOS[a.tipo] || a.tipo}, ${desde(a)}`)),
    lista.some((a) => a.tipo === 'sin_reportar') && NOTA_SIN_REPORTAR,
  ])
}

/** Los de un período, contados por persona. Los de gente que ya no está activa no entran. */
export function avisos(filas, { aviso, persona, nombres, periodo, hoy }) {
  const lista = suyos(filas, { aviso, persona }).filter((a) => nombres.has(a.id_usuario))
  const de = delTipo(aviso)
  const cuando = enFrase(periodo, hoy)
  if (!lista.length) return respuesta(persona ? `${persona.nombre} no tuvo avisos${de} ${cuando}.` : `Sin avisos${de} ${cuando}.`)
  const porPersona = new Map()
  for (const a of lista) {
    const u = porPersona.get(a.id_usuario) || { nombre: nombres.get(a.id_usuario), total: 0, tipos: {} }
    u.total++
    u.tipos[a.tipo] = (u.tipos[a.tipo] || 0) + 1
    porPersona.set(a.id_usuario, u)
  }
  const orden = [...porPersona.values()].sort((a, b) => b.total - a.total || a.nombre.localeCompare(b.nombre))
  return respuesta(`${sujetoDe(persona, periodo, hoy)}: ${cuantos(lista.length, 'aviso')}${de}.`, [
    ...gente(orden.map((u) => `${u.nombre}: ${Object.keys(AVISOS).filter((t) => u.tipos[t]).map((t) => `${AVISOS[t]} (${fmtCant(u.tipos[t])})`).join(', ')}`)),
    lista.some((a) => a.tipo === 'sin_reportar') && NOTA_SIN_REPORTAR,
  ])
}

/* ── Visitas ──────────────────────────────────────────────────────────────────────────────────── */

function sumarVisitas(filas, desde, hasta) {
  const total = { visitas: 0, con: 0, monto: 0, pedidos: 0 }
  for (const f of filas) {
    if (f.dia < desde || f.dia > hasta) continue
    total.visitas += Number(f.visitas) || 0
    total.con += Number(f.visitas_con_pedido) || 0
    total.monto += Number(f.monto) || 0
    total.pedidos += Number(f.pedidos) || 0
  }
  return total
}

/** La cuenta del Dashboard. */
const efectividad = ({ visitas, con }) => (visitas ? Math.round((100 * con) / visitas) : 0)

/** `filas`: día × vendedor de `metricas_venta_equipo`, del rango de `rangoAPedir`. */
export function visitas(filas, { periodo, hoy, persona, nombres, orden, sinPedido }) {
  const suyas = persona ? filas.filter((f) => f.id_vendedor === persona.id) : filas
  const total = sumarVisitas(suyas, periodo.desde, periodo.hasta)
  const dias = DIAS_DASHBOARD[periodo.clave]
  const delTablero = dias ? sumarDias(hoy, 1 - dias) : null
  const enTablero = delTablero && delTablero !== periodo.desde ? sumarVisitas(suyas, delTablero, hoy) : null
  const tablero = enTablero && `Últimos ${dias} días, como en el Dashboard: ${cuantos(enTablero.visitas, 'visita')}, ${efectividad(enTablero)} % de efectividad.`
  const cuando = enFrase(periodo, hoy)
  if (!total.visitas) return respuesta(persona ? `${persona.nombre}: sin visitas ${cuando}.` : `Sin visitas ${cuando}.`, [tablero])

  const texto = sinPedido
    ? `${sujetoDe(persona, periodo, hoy)}: ${cuantos(total.visitas - total.con, 'visita')} sin pedido, de ${fmtCant(total.visitas)}.`
    : `${sujetoDe(persona, periodo, hoy)}: ${cuantos(total.visitas, 'visita')}, ${fmtCant(total.con)} con pedido (${efectividad(total)} % de efectividad).`
  const ids = persona ? [] : [...new Set(suyas.map((f) => f.id_vendedor))]
  const cifra = (u) => (sinPedido ? u.visitas - u.con : u.visitas)
  const lista = ids.map((id) => ({ nombre: nombres.get(id) || 'Sin nombre', ...sumarVisitas(suyas.filter((f) => f.id_vendedor === id), periodo.desde, periodo.hasta) }))
    .filter((u) => u.visitas > 0)
    .sort((a, b) => cifra(b) - cifra(a))
  if (orden === 'menos') lista.reverse()
  return respuesta(texto, [
    ...gente(lista.map((u) => (sinPedido
      ? `${u.nombre}: ${fmtCant(u.visitas - u.con)} sin pedido de ${fmtCant(u.visitas)}`
      : `${u.nombre}: ${cuantos(u.visitas, 'visita')}, ${fmtCant(u.con)} con pedido (${efectividad(u)} %)`))),
    orden === 'menos' && lista.length > 1 && 'Cuentan sólo quienes tienen visitas.',
    tablero,
  ])
}

/* ── Indicio: dónde se tomaron los pedidos ────────────────────────────────────────────────────── */

const CIERRE_INDICIO = 'Es un indicio para revisar, no una prueba: también pueden ser pedidos por teléfono o comercios mal ubicados en el mapa.'
const BASE_GPS = 'Sale del GPS del celular al confirmar cada pedido (sólo lecturas con error menor a 30 m).'

/** Lo que dicen los pedidos de una persona. `d`: lo que devuelve `asistente_control_visitas`. */
export function indicio(f, d) {
  const conDato = Number(f.con_dato) || 0
  if (conDato < Number(d.min_pedidos || 10)) {
    return { pocos: true, alerta: false, cuenta: `Pocos pedidos con GPS confiable (${fmtCant(conDato)}): no alcanza para sacar conclusiones.`, punto: [] }
  }
  const pct = Number(f.pct_lejos) || 0
  const equipo = d.pct_equipo != null ? Number(d.pct_equipo) : null
  // Muchos más pedidos lejos que el resto: 1,5 veces la mediana del equipo y al menos 25 %.
  const lejosAlto = equipo != null && pct >= 25 && pct >= 1.5 * equipo
  const clientes = Number(f.punto_clientes) || 0
  const hayPunto = clientes >= Number(d.punto_min_clientes || 5) && Number(f.punto_mediana_m) > 1000
  return {
    pocos: false,
    alerta: lejosAlto || (hayPunto && !f.punto_compartido),
    cuenta: `${fmtCant(f.lejos)} de ${cuantos(conDato, 'pedido')} (${Math.round(pct)} %) se tomaron a más de ${metros(d.lejos_m)} del comercio${equipo != null ? ` (equipo: ${Math.round(equipo)} %)` : ''}.`,
    punto: hayPunto ? [
      `${cuantos(Number(f.punto_pedidos), 'pedido')} de ${cuantos(clientes, 'comercio')} distintos salieron de un mismo lugar, a unos ${metros(f.punto_mediana_m)} de los comercios, en ${cuantos(Number(f.punto_dias), 'día')}.`,
      f.punto_compartido ? 'Desde ese lugar también cargan pedidos otros del equipo: posiblemente sea la oficina o el depósito.' : 'Ese lugar no lo usa nadie más del equipo.',
    ] : [],
  }
}

/** `metros`: la distancia que se pidió. `foco`: 'lejos', 'km' u 'horas', según lo preguntado. */
export function control(d, { periodo, hoy, persona, metros: pedidos, foco = 'lejos', orden }) {
  const filas = d?.personas || []
  const lejosM = Number(d?.lejos_m) || 150
  const corte = pedidos && pedidos !== lejosM && `El control usa un solo corte: más de ${metros(lejosM)}.`
  if (persona) return controlDe(d, filas.find((x) => x.id === persona.id), { periodo, hoy, persona, foco, corte, lejosM })
  if (!filas.length) return respuesta(`Sin pedidos tomados ${enFrase(periodo, hoy)}.`)
  const titulo = nombrePeriodo(periodo, hoy)

  if (foco !== 'lejos') {
    const lista = filas.filter((f) => f[foco] != null).sort((a, b) => Number(b[foco]) - Number(a[foco]))
    if (orden === 'menos') lista.reverse()
    if (!lista.length) return respuesta(`${titulo}: sin datos de recorrido.`)
    const dicho = (f) => (foco === 'km' ? km(f.km) : `${num(f.horas)} h en la calle`)
    const quien = `quien ${orden === 'menos' ? 'menos' : 'más'} ${foco === 'km' ? 'km hizo' : 'horas estuvo en la calle'}`
    return respuesta(`${titulo}: ${quien} fue ${lista[0].nombre}, ${dicho(lista[0])}.`, [
      ...gente(lista.map((f) => `${f.nombre}: ${dicho(f)}`)),
      'Cuentan sólo quienes tomaron pedidos.',
    ])
  }

  // Los que tienen pocos datos, al final: no dicen nada.
  const vistas = filas.map((f) => ({ f, ...indicio(f, d) })).sort((a, b) => a.pocos - b.pocos)
  const marcados = vistas.filter((x) => x.alerta)
  const texto = marcados.length ? `${titulo}: para revisar, ${marcados.map((x) => x.f.nombre).join(', ')}.`
    : d.pct_equipo == null || vistas.every((x) => x.pocos) ? `${titulo}: hay pocos pedidos con GPS confiable para sacar conclusiones.`
      : `${titulo}: nadie se aparta mucho del resto del equipo.`
  return respuesta(texto, [
    `Pedidos tomados a más de ${metros(lejosM)} del comercio:`,
    ...gente(vistas.map(({ f, pocos, alerta }) => `${f.nombre}: ${pocos ? 'pocos datos' : `${Math.round(Number(f.pct_lejos) || 0)} % lejos`}${alerta ? ', para revisar' : ''}${f.km != null ? ` · ${km(f.km)}` : ''}`)),
    d.pct_equipo != null && `Mediana del equipo: ${Math.round(Number(d.pct_equipo))} %.`,
    marcados.length && CIERRE_INDICIO,
    corte,
    BASE_GPS,
  ], sinRepetir(marcados.slice(0, 4).map(({ f }) => ({ etiqueta: `Ver a ${f.nombre}`, consulta: { tipo: 'control', periodo, persona: dePersona(f), foco } }))))
}

function controlDe(d, f, { periodo, hoy, persona, foco, corte, lejosM }) {
  const cuando = enFrase(periodo, hoy)
  const sujeto = `${persona.nombre}, ${cuando}`
  if (!f) return respuesta(`${persona.nombre} no tiene pedidos ${cuando}.`, ['El control sale de los pedidos: sin ellos no tengo dónde mirar, ni sus km ni sus horas.'])
  const dias = cuantos(Number(f.dias_gps), 'día')
  const paradas = cuantos(Number(f.paradas), 'parada')
  const visitados = Number(f.visitas) > 0 && `${cuantos(Number(f.visitas), 'visita')}, ${fmtCant(f.check_in_lejos)} con la llegada marcada lejos del comercio.`

  if (foco !== 'lejos') {
    if (f.km == null) return respuesta(`${sujeto}: sin datos de recorrido.`, [visitados])
    return foco === 'km'
      ? respuesta(`${sujeto}: recorrió ${km(f.km)} en ${dias}.`, [`${num(f.horas)} h en la calle y ${paradas}.`, visitados])
      : respuesta(`${sujeto}: ${num(f.horas)} h en la calle en ${dias}.`, [`Recorrió ${km(f.km)}, con ${paradas}.`, visitados])
  }

  const conDato = Number(f.con_dato) || 0
  const { pocos, alerta, cuenta, punto } = indicio(f, d)
  const texto = conDato
    ? `${sujeto}: ${fmtCant(f.lejos)} de ${cuantos(conDato, 'pedido')}${pocos ? '' : ` (${Math.round(Number(f.pct_lejos) || 0)} %)`} a más de ${metros(lejosM)} del comercio.`
    : `${sujeto}: ningún pedido con GPS confiable.`
  return respuesta(texto, [
    pocos && cuenta,
    !pocos && d.pct_equipo != null && `Mediana del equipo: ${Math.round(Number(d.pct_equipo))} %.`,
    ...punto,
    f.km != null && `Recorrió ${km(f.km)} en ${dias}, ${num(f.horas)} h en la calle y ${paradas}.`,
    visitados,
    alerta ? CIERRE_INDICIO : !pocos && d.pct_equipo != null && 'Nada fuera de lo común frente al resto del equipo.',
    corte,
    BASE_GPS,
  ])
}

/* ── Rendimiento contra sus cuatro semanas anteriores ─────────────────────────────────────────── */

const porDia = (v, dias) => (Number(dias) > 0 ? Number(v) / Number(dias) : 0)

/** Baja: menos del 70 % de lo de antes; suba: más del 130 %. Arranca tarde: más de 45 minutos. */
export function comparar(f) {
  const tasa = (campo) => {
    const ahora = porDia(f[campo], f.dias)
    const antes = porDia(f[`${campo}_base`], f.dias_base)
    return { ahora, antes, baja: antes > 0 && ahora / antes < 0.7, sube: antes > 0 && ahora / antes > 1.3 }
  }
  const [ped, vis, mon] = ['pedidos', 'visitas', 'monto'].map(tasa)
  const tarde = f.arranque_min != null && f.arranque_base != null && Number(f.arranque_min) > Number(f.arranque_base) + 45
  const vende = ped.baja || mon.baja ? 'menos' : ped.sube || mon.sube ? 'mas' : 'igual'
  return { ped, vis, mon, tarde, vende }
}

/** Algo bajó, aunque sean sólo las visitas o la hora de arranque. */
export const algoBajo = (f) => {
  if (!f || !(Number(f.dias) > 0)) return false
  const r = comparar(f)
  return r.vende === 'menos' || r.vis.baja || r.tarde
}

const reloj = (min) => {
  const m = Math.round(Number(min))
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

const BASE_RENDIMIENTO = 'Sale de las visitas y los pedidos cargados, comparados por día trabajado con las 4 semanas anteriores.'

/** `filas`: `asistente_rendimiento`. `donde`: el control, que sólo se lee si algo bajó. */
export function rendimiento(filas, { periodo, hoy, persona, donde }) {
  const cuando = enFrase(periodo, hoy)
  const enCurso = periodo.hasta === hoy && 'El período está en curso: comparo por día trabajado.'
  if (persona) {
    const f = filas.find((x) => x.id === persona.id)
    if (!f || !Number(f.dias)) {
      return respuesta(`${persona.nombre} no tiene visitas ni pedidos ${cuando}.`, [
        Number(f?.dias_base) > 0 && `En las 4 semanas anteriores trabajó ${cuantos(Number(f.dias_base), 'día')}.`,
      ])
    }
    const r = comparar(f)
    // Vender el triple con menos visitas no es "venir más bajo": las visitas y la hora van aparte.
    const matices = [r.vis.baja && 'con menos visitas', r.tarde && 'arrancando más tarde'].filter(Boolean)
    const como = !Number(f.dias_base) ? 'no tiene semanas anteriores con qué comparar' : [
      { menos: 'viene más bajo que en las 4 semanas anteriores', mas: 'viene mejor que en las 4 semanas anteriores', igual: 'viene parejo con las 4 semanas anteriores' }[r.vende],
      matices.join(' y '),
    ].filter(Boolean).join(', ')
    const tasa = (rotulo, t, fmt = num) => `${rotulo} por día: ${fmt(t.ahora)}${t.baja ? ` (antes ${fmt(t.antes)}, bajó)` : t.sube ? ` (antes ${fmt(t.antes)}, subió)` : ''}`
    const fc = donde?.personas?.find((x) => x.id === persona.id)
    const ind = fc ? indicio(fc, donde) : null
    return respuesta(`${persona.nombre}, ${cuando}: ${como}.`, [
      `${cuantos(Number(f.dias), 'día trabajado', 'días trabajados')}: ${plata(f.monto)} en ${cuantos(Number(f.pedidos), 'pedido')}.`,
      tasa('Visitas', r.vis),
      tasa('Pedidos', r.ped),
      tasa('Venta', r.mon, plata),
      Number(f.visitas) > 0 && `${cuantos(Number(f.sin_pedido), 'visita')} sin pedido, de ${fmtCant(f.visitas)}.`,
      f.arranque_min != null && `Arranca a las ${reloj(f.arranque_min)}${f.arranque_base != null ? ` (antes ${reloj(f.arranque_base)})` : ''}${r.tarde ? ', más tarde' : ''}.`,
      ...(ind && (algoBajo(f) || ind.alerta) ? ['Dónde tomó los pedidos:', ind.cuenta, ...ind.punto, ind.alerta && CIERRE_INDICIO] : []),
      enCurso,
      BASE_RENDIMIENTO,
    ], [{ etiqueta: 'Desde dónde toma los pedidos', consulta: { tipo: 'control', periodo, persona, foco: 'lejos' } }])
  }

  const activos = filas.filter((f) => Number(f.dias) > 0)
  const quietos = filas.filter((f) => !Number(f.dias) && Number(f.dias_base) > 0)
  const sinActividad = quietos.length > 0 && `Sin actividad: ${quietos.map((f) => f.nombre).join(', ')}.`
  if (!activos.length) return respuesta(`Sin actividad ${cuando}.`, [sinActividad])
  const bajaron = activos.filter((f) => comparar(f).vende === 'menos')
  const quienes = bajaron.length
    ? `${bajaron.length === 1 ? 'bajó' : 'bajaron'} en pedidos o ventas ${bajaron.map((f) => f.nombre).join(', ')}, frente a las 4 semanas anteriores`
    : 'nadie bajó en pedidos ni ventas frente a las 4 semanas anteriores'
  return respuesta(`${nombrePeriodo(periodo, hoy)}: ${quienes}.`, [
    ...gente(activos.map((f) => {
      const r = comparar(f)
      const marcas = [{ menos: 'bajó', mas: 'subió' }[r.vende], r.vis.baja && 'menos visitas', r.tarde && 'arranca tarde'].filter(Boolean)
      const alDia = num(porDia(f.pedidos, f.dias))
      return [`${f.nombre}: ${plata(f.monto)}`, `${alDia} ${alDia === '1' ? 'pedido' : 'pedidos'} por día`, ...marcas].join(' · ')
    })),
    sinActividad,
    enCurso,
    BASE_RENDIMIENTO,
  ], sinRepetir(bajaron.slice(0, 4).map((f) => ({ etiqueta: `Cómo viene ${f.nombre}`, consulta: { tipo: 'rendimiento', periodo, persona: dePersona(f) } }))))
}

/* ── Zonas ────────────────────────────────────────────────────────────────────────────────────── */

const rotuloZona = (z) => (/^zona\b/i.test(z.nombre) ? z.nombre : `Zona ${z.nombre}`)

/** Por número, por nombre entero, por sus palabras o por parecido. */
export function buscarZonas(zonas, buscado) {
  const palabras = normalizar(buscado).split(' ').filter(Boolean)
  if (!palabras.length) return []
  if (palabras.length === 1 && /^\d+$/.test(palabras[0])) {
    const conNumero = zonas.filter((z) => z.numero != null && Number(z.numero) === Number(palabras[0]))
    if (conNumero.length) return conNumero
  }
  const con = zonas.map((z) => ({ z, partes: normalizar(z.nombre).split(' ') }))
  // Un número del nombre tiene que estar entero: el "1" no es el "11".
  const pasadas = [
    ({ partes }) => partes.join(' ') === palabras.join(' '),
    ({ partes }) => palabras.every((w) => partes.some((p) => (/^\d+$/.test(w) ? p === w : p.startsWith(w)))),
    ({ partes }) => palabras.every((w) => partes.some((p) => parecido(w, p) != null)),
  ]
  for (const coincide of pasadas) {
    const halladas = con.filter(coincide)
    if (halladas.length) return halladas.map((x) => x.z)
  }
  return []
}

function unaZona(z, { foco, nota }) {
  const texto = foco !== 'vendedor' ? `${rotuloZona(z)}: ${plata(z.monto)} vendidos en los últimos 30 días.`
    : z.vendedor ? `${rotuloZona(z)} es de ${z.vendedor}.` : `${rotuloZona(z)} no tiene vendedor asignado.`
  return respuesta(texto, [
    foco === 'vendedor' ? `Vendido: ${plata(z.monto)}.` : `Vendedor: ${z.vendedor || 'sin asignar'}.`,
    `${cuantos(Number(z.clientes), 'comercio')}, ${cuantos(Number(z.pedidos), 'pedido')} y ${cuantos(Number(z.visitas), 'visita')}.`,
    `${km(z.km)} recorridos y ${num(z.horas)} h.`,
    nota,
  ])
}

const renglonZona = (z) => `${z.nombre}: ${plata(z.monto)} · ${cuantos(Number(z.clientes), 'comercio')} · ${cuantos(Number(z.visitas), 'visita')} · ${km(z.km)}`

/** `datos`: `asistente_zonas`, siempre de los últimos 30 días. */
export function zonas(datos, { buscado, persona, periodo, orden, foco, zonaId }) {
  const filas = datos?.zonas || []
  const nota = periodo && periodo.clave !== 'ultimos_30'
    ? 'Pediste otro período: las zonas son siempre de los últimos 30 días.'
    : 'Las zonas son siempre de los últimos 30 días.'
  if (!filas.length) return respuesta('No hay zonas con comercios para mirar.')
  const botones = (lista) => sinRepetir(lista.slice(0, 6).map((z) => ({ etiqueta: rotuloZona(z), consulta: { tipo: 'zonas', zonaId: z.id, periodo, foco } })))
  if (zonaId) {
    const z = filas.find((x) => x.id === zonaId)
    return z ? unaZona(z, { foco, nota }) : rechazo('Esa zona ya no está.')
  }

  if (persona || buscado) {
    // "La zona Juan" es la zona que se llama así; si no hay ninguna, las de Juan.
    const exactas = buscado ? filas.filter((z) => normalizar(z.nombre) === normalizar(buscado)) : []
    const halladas = exactas.length ? exactas : persona ? filas.filter((z) => z.vendedor === persona.nombre) : buscarZonas(filas, buscado)
    if (!halladas.length) {
      return rechazo(persona ? `${persona.nombre} no tiene zonas con comercios.` : `No encontré la zona «${buscado}».`, ['Cuentan las zonas que tienen comercios.'])
    }
    if (halladas.length === 1) return unaZona(halladas[0], { foco, nota })
    if (persona && !exactas.length) {
      return respuesta(`${persona.nombre} tiene ${cuantos(halladas.length, 'zona')}.`, [...gente(halladas.map(renglonZona)), nota], botones(halladas))
    }
    return pregunta(`Hay ${fmtCant(halladas.length)} zonas con «${buscado}». ¿Cuál?`, botones(halladas), [nota])
  }

  const menos = orden === 'menos'
  const porVenta = [...filas].sort((a, b) => (menos ? 1 : -1) * (Number(a.monto) - Number(b.monto)))
  const porKm = (z) => Number(z.km) / Number(z.monto)
  const caras = filas.filter((z) => Number(z.visitas) >= VISITAS_PARA_COMPARAR && Number(z.monto) > 0 && Number(z.km) > 0)
    .sort((a, b) => porKm(b) - porKm(a))
    .slice(0, 3)
  return respuesta(`Últimos 30 días: la zona que ${menos ? 'menos' : 'más'} vendió es ${porVenta[0].nombre}, ${plata(porVenta[0].monto)}.`, [
    ...recortar(porVenta.map((z, i) => `${i + 1}. ${z.nombre}: ${plata(z.monto)}`), porVenta.length, undefined, TOPE_ZONAS),
    caras.length > 0 && `Las que más km recorren por lo que venden (con ${VISITAS_PARA_COMPARAR} visitas o más):`,
    ...caras.map((z) => `${z.nombre}: ${km(z.km)} para ${plata(z.monto)} vendidos`),
    nota,
  ])
}

/* ── Entregas ─────────────────────────────────────────────────────────────────────────────────── */

export const NOTA_ENTREGAS = 'El día de cada pedido es el de la entrega; si no se entregó, la fecha de entrega pedida.'

export function detalleEntregas(r) {
  const n = (campo) => Number(r[campo]) || 0
  return [
    n('no_entregados') && cuantos(n('no_entregados'), 'no entregado', 'no entregados'),
    n('pendientes') && cuantos(n('pendientes'), 'pendiente'),
    n('con_faltante') && `${fmtCant(n('con_faltante'))} con faltante`,
    n('entregados') && `${fmtCant(n('con_comprobante'))} con comprobante${n('sin_comprobante') ? `, ${fmtCant(n('sin_comprobante'))} sin foto` : ''}`,
  ].filter(Boolean)
}

/** `datos`: `asistente_entregas`. `foco`: lo que se preguntó primero. */
export function entregas(datos, { periodo, hoy, persona, foco }) {
  const rs = datos?.repartidores || []
  const cuando = enFrase(periodo, hoy)
  if (!rs.length) return respuesta(persona ? `${persona.nombre} no tiene pedidos para repartir ${cuando}.` : `Sin pedidos asignados a repartidores ${cuando}.`)
  const tot = (campo) => rs.reduce((a, r) => a + (Number(r[campo]) || 0), 0)
  const asignados = tot('asignados')
  const entregados = tot('entregados')
  const de = `de ${fmtCant(asignados)}`
  const dice = foco === 'sin_foto' ? `${cuantos(tot('sin_comprobante'), 'entrega')} sin foto del comprobante, de ${cuantos(entregados, 'entregado')}`
    : foco === 'sin_entregar' ? `${cuantos(tot('no_entregados') + tot('pendientes'), 'pedido')} sin entregar, ${de}`
      : foco === 'faltante' ? `${cuantos(tot('con_faltante'), 'pedido')} con faltante, ${de}`
        : persona ? `entregó ${fmtCant(entregados)} de ${cuantos(asignados, 'pedido')}`
          : `${cuantos(entregados, 'entregado')} de ${cuantos(asignados, 'pedido')}`
  return respuesta(`${sujetoDe(persona, periodo, hoy)}: ${dice}.`, [
    ...(persona ? detalleEntregas(rs[0]) : gente(rs.map((r) => [`${r.repartidor}: ${fmtCant(r.entregados)} de ${cuantos(Number(r.asignados), 'entregado')}`, ...detalleEntregas(r)].join(' · ')))),
    NOTA_ENTREGAS,
  ], [{ etiqueta: 'Incidentes', consulta: { tipo: 'incidentes', periodo, persona } }])
}

/* ── Incidentes ───────────────────────────────────────────────────────────────────────────────── */

const NOTA_GRAVES = 'Graves: rotura, rechazo, devolución, cobro de menos, producto distinto o sin foto del comprobante, o las marcadas a mano.'

function renglonNovedad(n, persona) {
  const tipos = (n.tipos || []).map((t) => ETIQUETA_NOVEDAD[t] ?? t).join(', ') || 'Observación'
  const cobro = [n.efectivo != null && `efectivo ${plata(n.efectivo)}`, n.transferencia != null && `transferencia ${plata(n.transferencia)}`].filter(Boolean).join(' y ')
  const quien = [n.grave && 'Grave', n.fecha, !persona && n.repartidor, `${n.cliente || 'Sin cliente'}${n.pedido ? ` (pedido ${n.pedido})` : ''}`].filter(Boolean).join(' · ')
  return [`${quien}: ${tipos}`, n.detalle, cobro, Number(n.fotos) > 0 && cuantos(Number(n.fotos), 'foto')].filter(Boolean).join(' · ')
}

/** `datos`: `asistente_incidentes`, con hasta 15 en la lista. */
export function incidentes(datos, { periodo, hoy, persona, soloGraves }) {
  const total = Number(datos?.total) || 0
  const graves = Number(datos?.graves) || 0
  const de = persona ? ` de ${persona.nombre}` : ''
  const cuando = enFrase(periodo, hoy)
  if (!total) return respuesta(soloGraves ? `Sin incidentes graves del reparto${de} ${cuando}.` : `Sin novedades del reparto${de} ${cuando}.`)
  const texto = soloGraves
    ? `${cuantos(graves, 'incidente grave', 'incidentes graves')} del reparto${de} ${cuando}.`
    : `${cuantos(total, 'novedad', 'novedades')} del reparto${de} ${cuando}, ${graves ? cuantos(graves, 'grave') : 'ninguna grave'}.`
  return respuesta(texto, [
    ...recortar((datos.lista || []).map((n) => renglonNovedad(n, persona)), total, (n) => `y ${fmtCant(n)} más: el detalle completo está en Reportes.`),
    NOTA_GRAVES,
  ], !soloGraves && graves > 0 && graves < total ? [{ etiqueta: 'Sólo las graves', consulta: { tipo: 'incidentes', periodo, persona, soloGraves: true } }] : [])
}

/* ── El día de una persona ────────────────────────────────────────────────────────────────────── */

/**
 * `metricas`, `sinVisitar` (vendedor o encargado) o `entregas` (repartidor): lo de ese día.
 * `estados`: `{ ultimos, alertas, ahora }`, sólo si el día es hoy.
 */
export function miDia({ persona, propio, periodo, hoy, foco, metricas, sinVisitar, entregas: reparto, estados }) {
  const cuando = enFrase(periodo, hoy)
  const sujeto = `${propio ? 'Tu día' : persona.nombre}, ${cuando}`
  const ahora = estados && `Ahora: ${estadoEnTexto(estadoDe(persona, estados))}.`
  const a = (mio, suyo) => (propio ? `Te ${mio}` : `A ${persona.nombre} le ${suyo}`)
  const no = (mio, suyo) => (propio ? `No te ${mio}` : `A ${persona.nombre} no le ${suyo}`)

  if (persona.rol === 'repartidor') {
    const r = reparto?.repartidores?.[0]
    if (!r) return respuesta(`${sujeto}: sin pedidos para repartir.`, [ahora])
    const quedan = Number(r.pendientes) || 0
    const texto = foco !== 'falta' ? `${sujeto}: ${propio ? 'entregaste' : 'entregó'} ${fmtCant(r.entregados)} de ${cuantos(Number(r.asignados), 'pedido')}.`
      : quedan ? `${a(quedan === 1 ? 'queda' : 'quedan', quedan === 1 ? 'queda' : 'quedan')} ${cuantos(quedan, 'pedido')} por entregar ${cuando}.`
        : `${no('queda', 'queda')} nada por entregar ${cuando}.`
    return respuesta(texto, [...detalleEntregas(r), ahora])
  }

  const dia = sumarVisitas(metricas.filter((f) => f.id_vendedor === persona.id), periodo.desde, periodo.hasta)
  const tocaban = Number(sinVisitar?.tocaban) || 0
  const faltan = Number(sinVisitar?.sin_visitar) || 0
  if (foco === 'falta') {
    const texto = !tocaban ? `${no('tocaba', 'tocaba')} visitar a nadie ${cuando}.`
      : !faltan ? `${no('falta', 'falta')} visitar a nadie: ${tocaban === 1 ? 'se visitó el comercio que tocaba' : `se visitaron los ${fmtCant(tocaban)} que tocaban`} ${cuando}.`
        : `${a(faltan === 1 ? 'falta' : 'faltan', faltan === 1 ? 'falta' : 'faltan')} visitar ${cuantos(faltan, 'comercio')} de ${fmtCant(tocaban)} que tocaban ${cuando}.`
    const lista = sinVisitar?.vendedores?.[0]?.lista || []
    return respuesta(texto, [
      ...recortar(lista.map((c) => [c.nombre, c.localidad].filter(Boolean).join(' · ')), faltan),
      `${propio ? 'Hiciste' : 'Hizo'} ${cuantos(dia.visitas, 'visita')} y ${cuantos(dia.pedidos, 'pedido')} por ${plata(dia.monto)}.`,
      ahora,
    ])
  }
  return respuesta(`${sujeto}: ${cuantos(dia.visitas, 'visita')}, ${plata(dia.monto)} en ${cuantos(dia.pedidos, 'pedido')}.`, [
    dia.visitas > 0 && `${fmtCant(dia.con)} con pedido (${efectividad(dia)} % de efectividad).`,
    !tocaban ? 'No tocaba visitar a nadie.'
      : faltan ? `Sin visitar: ${fmtCant(faltan)} de ${fmtCant(tocaban)} que tocaban.`
        : `Sin visitar: ninguno, de ${fmtCant(tocaban)} que tocaban.`,
    ahora,
  ], faltan ? [{ etiqueta: 'Los que faltan', consulta: { tipo: 'mi_dia', persona, propio, periodo, foco: 'falta' } }] : [])
}
