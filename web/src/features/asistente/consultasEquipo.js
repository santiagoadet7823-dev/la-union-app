/**
 * LO DEL EQUIPO (plan 59 §14, parte 3): quién está en la calle, avisos, visitas, rendimiento, control,
 * zonas, entregas, incidentes y el día de una persona. Funciones puras; las usa consultas.js.
 *
 * Cada tipo se activa con palabras propias: lo que ya contestaba la parte 2 no tiene que cambiar.
 */
import { DE_COMERCIO, lista, parecido } from '../reparto/asistente/vocabulario'
import { esDeReparto } from './navegacion'

export const TIPOS_EQUIPO = lista('en_calle avisos visitas rendimiento control zonas entregas incidentes mi_dia')
export const PERIODO_EQUIPO = { visitas: 'hoy', entregas: 'hoy', mi_dia: 'hoy', rendimiento: 'semana', control: 'semana', incidentes: 'semana' }
/** Sin período dicho no se pone ninguno: "avisos" son los abiertos ahora y las zonas tienen el suyo. */
export const PERIODO_OPCIONAL = lista('avisos en_calle zonas')

const GENTE = 'vendedor vendedores repartidor repartidores encargado encargados equipo gente persona personas quien quienes alguien alguno alguna algun nadie cada uno'
const GRUPO = lista('equipo vendedor vendedores repartidor repartidores encargado encargados gente persona personas quien quienes alguien algun alguno nadie')

/** Las palabras de cada tipo: lo que no esté acá ni sea relleno, período o persona, no se entendió. */
export const PROPIAS_EQUIPO = {
  en_calle: `${GENTE} donde como calle ahora mismo en esta estan anda andan andando trabajando trabajan trabaja reportando reporta reportan reportar estado activo activos conectado conectados ubicacion posicion cuantos hay`,
  avisos: `${GENTE} aviso avisos alerta alertas no sin dejo dejaron dejado nunca tampoco reporto reporta reportan reportar reportando reportaron reportado mando mandan mandaron ubicacion posicion senal quieto quietos quieta quietas parado parados mucho tiempo rato apago apagaron apagado apagaba celular celulares telefono telefonos viaje viajes transporte declarar declaro declararon declarado estuvo estuvieron esta estan hay hubo abierto abiertos tuvo tuvieron mas`,
  visitas: `${GENTE} visita visitas visito visitaron visitamos visite visitados visitadas visitar efectividad pedido pedidos sin con comercio comercios cliente clientes hicimos hizo hicieron hecho hechas hubo hay mas menos mejor peor por ranking van vamos llevamos lleva llevan como viene vienen va`,
  rendimiento: `${GENTE} como viene vienen va le les fue rendimiento rinde rinden rindiendo flojo floja flojos flojas flojea flojeando desempeno bajo bajaron cayo cayeron venta ventas pedido pedidos visitas esta estan anda andan trabajando trabaja trabajan menos mas mejor peor que antes`,
  control: `${GENTE} desde donde toma toman tomo tomaron tomando pedido pedidos lejos comercio comercios cliente clientes metro metros m mt mts km kms kilometro kilometros recorrio recorrieron recorrido recorridos recorre recorren hizo hicieron hicimos hora horas estuvo estuvieron calle trabajo trabajaron trabajando en va van de verdad visita visitas visito visitan visitando visitar control controla controlame controlar controlan controlalo casa carga cargan cargando cargados sin ir yendo sospecho sospecha sospechamos no mas que anda andan esta estan cuanto cuantos cuantas`,
  zonas: 'zona zonas analisis analizar analiza analizame resumen informe vende venden vendio vendieron vendido vendidos vendida vendidas vendimos vendemos venta ventas mas menos mejor mejores peor peores quien quienes es son cual cuales cuanto cuantos cuantas como esta estan tiene tienen hay comercio comercios cliente clientes km kms kilometros horas pedido pedidos visitas va van viene vienen anda andan ranking recorre recorren recorrido recorridos todo todos toda todas cada una uno ahora vendedor',
  entregas: `${GENTE} entrega entregas entrego entregaron entregado entregados entregada entregadas entregar entregan repartio repartieron reparto camion camioneta chofer pedido pedidos sin con foto fotos comprobante comprobantes ticket faltante faltantes pendiente pendientes quedo quedaron queda quedan como viene va anda vamos venimos hizo hicieron hicimos no se mas menos`,
  incidentes: `${GENTE} incidente incidentes novedad novedades problema problemas grave graves rotura roturas roto rotos rechazo rechazos devolucion devoluciones entrega entregas reparto camion chofer tuvo tuvieron hubo hay algo reporto reportaron`,
  mi_dia: `${GENTE} que hizo haciendo esta mi dia jornada como va le me les falta faltan visitar entregar anda ahora viene queda quedan quedo`,
}
for (const tipo of Object.keys(PROPIAS_EQUIPO)) PROPIAS_EQUIPO[tipo] = lista(PROPIAS_EQUIPO[tipo])

const ZONA = lista('zona zonas')
const TOMA = lista('toma toman tomo tomaron tomando carga cargan cargando')
const KM = lista('km kms kilometro kilometros recorrio recorrieron recorrido recorridos recorre recorren')
const COMERCIOS = lista('comercio comercios cliente clientes')
const VISITA = lista('visita visitas visito visitan visitando visitar')
const VISITA_HECHA = lista('visita visitas visito visitaron visitamos visite visitados visitadas efectividad')
const CONTROLA = lista('control controla controlame controlar controlan controlalo')
const AVISO = lista('aviso avisos alerta alertas')
const NEGAR = lista('no sin dejo dejaron dejado nunca tampoco')
const QUIETO = lista('quieto quietos quieta quietas')
const PARADO = lista('parado parados')
const APAGO = lista('apago apagaron apagado apagaba')
const CELULAR = lista('celular celulares telefono telefonos')
const INCIDENTE = lista('incidente incidentes novedad novedades')
const PROBLEMA = lista('problema problemas rotura roturas rechazo rechazos devolucion devoluciones')
const GRAVE = lista('grave graves')
const DEL_REPARTO = lista('entrega entregas reparto repartidor repartidores')
const ENTREGO = lista('entrego entregaron entregado entregados entregada entregadas')
const REPARTIO = lista('repartio repartieron')
const COMPROBANTE = lista('comprobante comprobantes')
const RINDE = lista('rendimiento rinde rinden rindiendo flojo floja flojos flojas flojea flojeando desempeno')
const BAJO = lista('bajo bajaron cayo cayeron')
const TRABAJA = lista('trabajando trabaja trabajan')
const ACTIVO = lista('activo activos conectado conectados')
// Pasar una zona a WhatsApp y los costos quedan afuera de la ventana.
const AFUERA = lista('whatsapp wasap wsp conviene convendria ahorro ahorrar ahorraria cuesta cuestan costo costos caro cara caros caras perdida perdidas ganancia margen')

const SIN_ENTREGAR = / (sin entregar|no se entregaron|no se entrego|no entregados|no entregado) /
const MANDA_UBICACION = / (mando|mandan|mandaron) (la )?(ubicacion|senal) /

const reporta = (w) => w.some((x) => x.startsWith('report') && !x.startsWith('reporte')) || MANDA_UBICACION.test(` ${w.join(' ')} `)

const METROS = { m: 1, mt: 1, mts: 1, metro: 1, metros: 1, km: 1000, kms: 1000, kilometro: 1000, kilometros: 1000 }

/** "A más de 150 metros", "150mt", "1 km": la distancia dicha, y qué palabras son suyas. */
export function leerMetros(w) {
  for (let i = 0; i < w.length; i++) {
    const junto = /^(\d+)(m|mt|mts|metro|metros|km|kms)$/.exec(w[i])
    if (junto) return { n: +junto[1] * METROS[junto[2]], indices: [i] }
    if (!/^\d+$/.test(w[i])) continue
    if (Object.hasOwn(METROS, w[i + 1] || '')) return { n: +w[i] * METROS[w[i + 1]], indices: [i, i + 1] }
    if (w[i - 2] === 'mas' && w[i - 1] === 'de' && +w[i] >= 20 && !(w[i + 1] || '').startsWith('pedido')) return { n: +w[i], indices: [i] }
  }
  return { n: null, indices: [] }
}

/**
 * El tipo del equipo que pide la frase, o null. `periodos`: los dichos. `venta`: habla de ventas.
 * `hayPersona`: nombra a alguien del equipo. `nombres`: las palabras de esos nombres.
 */
export function tipoDeEquipo(w, { periodos, venta, hayPersona, nombres, texto }) {
  const s = ` ${w.join(' ')} `
  const hay = (conjunto) => w.some((x) => conjunto.has(x))
  const dice = (re) => re.test(s)
  const pedido = w.includes('pedido') || w.includes('pedidos')
  const quien = w.includes('quien') || w.includes('quienes')
  const cuanto = w.some((x) => /^cuant[oa]s?$/.test(x))

  // "Lo que quedó sin entregar" es de Reparto; preguntado y con período es una consulta.
  if (periodos.length && dice(/^ (que|cuant[oa]s?) /) && dice(SIN_ENTREGAR)) return 'entregas'
  if (esDeReparto(texto) || hay(AFUERA)) return null

  // Con un comercio nombrado ("visitas al kiosco Sol") no se contesta por el equipo. "Mercado" puede ser un apellido.
  const enComercio = w.findIndex((x) => x === 'comercio' || x === 'cliente' || (DE_COMERCIO.has(x) && !nombres.has(x)))
  const comercio = enComercio >= 0
  const zona = w.findIndex((x) => ZONA.has(x))
  const metros = leerMetros(w).n

  if ((dice(/ de verdad /) && (hay(COMERCIOS) || hay(VISITA) || w.includes('va') || w.includes('van')))
    || dice(/ desde la casa | sin ir | (esta|estan) visitando /) || w.some((x) => x.startsWith('sospech'))
    || (hay(CONTROLA) && hay(VISITA))
    || (metros && (pedido || w.includes('lejos')))
    || (w.includes('lejos') && (quien || hayPersona || hay(TOMA) || hay(COMERCIOS)))
    || (dice(/ desde donde /) && (pedido || hay(TOMA)))
    || (zona < 0 && (hay(KM) || (w.includes('horas') && (quien || hayPersona || dice(/ (calle|estuvo|estuvieron|trabajo|trabajaron) /)))))) return 'control'

  if (hay(AVISO) || (reporta(w) && hay(NEGAR)) || hay(QUIETO) || (hay(PARADO) && (w.includes('mucho') || w.includes('tiempo') || quien))
    || (hay(APAGO) && hay(CELULAR)) || dice(/ sin declarar | no (declaro|declararon) /)) return 'avisos'

  if (hay(INCIDENTE) || (hay(PROBLEMA) && (hay(DEL_REPARTO) || hay(GRAVE) || w.includes('hubo') || w.includes('hay')))
    || (hay(GRAVE) && hay(DEL_REPARTO))) return 'incidentes'

  if (!comercio && (w.includes('entregas') || hay(REPARTIO) || hay(COMPROBANTE)
    || (hay(ENTREGO) && (quien || cuanto || hayPersona || w.includes('repartidor') || w.includes('repartidores')))
    || dice(/ como (viene|va|anda) (el |la |los |las )?(reparto|entrega|repartidor|repartidores) /))) return 'entregas'

  // Detrás de "zona", "don" o "super" son parte del nombre de la zona.
  if (zona >= 0 && (!comercio || enComercio > zona)) return 'zonas'

  // "Llevame a mi jornada" pide una pantalla, no el recorrido del día.
  if ((dice(/ mi (dia|jornada) /) && !dice(/ (llevame|abri|abrime|abrir|ir) /)) || (!comercio && !pedido && dice(/ (le|me|les) (falta|faltan) /))) return 'mi_dia'
  if (!comercio && hay(VISITA_HECHA)) return 'visitas'
  if (!comercio && !venta && !pedido && dice(/ (el|del) dia de /)) return 'mi_dia'

  if (!comercio && (hay(RINDE) || ((quien || hayPersona) && hay(BAJO))
    || (hay(TRABAJA) && (w.includes('menos') || dice(/ que antes /))))) return 'rendimiento'
  // "Cómo está el equipo" es quién está en la calle; "cómo está Juan" y "qué hizo Juan ayer", su día.
  if (!comercio && !venta && !pedido) {
    if (dice(/ como (esta|estan) (el |la |los |mi )?(equipo|gente|vendedores|repartidores) /)) return 'en_calle'
    if (hayPersona && !hay(GRUPO) && periodos.every((p) => p.desde === p.hasta) && dice(/ que (hizo|esta haciendo|anda haciendo) | como esta /)) return 'mi_dia'
  }
  // "Cómo va Juan" es su día; con una semana o un mes, o con "viene" o "le fue", es cómo rinde.
  if (!comercio && !venta && (!pedido || hayPersona)) {
    if (dice(/ como (le )?(va|anda) /) && !hay(GRUPO) && periodos.every((p) => p.desde === p.hasta)) return 'mi_dia'
    if (dice(/ como (le )?(va|anda|andan|viene|vienen) | (le|les) fue /)) return 'rendimiento'
  }

  if (pedido) return null
  const gente = quien || hayPersona || hay(GRUPO)
  if ((dice(/ en la calle /) && (gente || cuanto))
    || (!comercio && dice(/ donde (\w+ )?(esta|estan|anda|andan) /))
    || (hay(TRABAJA) && (gente || w.includes('ahora')))
    || (reporta(w) && gente) || dice(/ estado (del |de la |de mi |de los |de )?(equipo|vendedores|repartidores|gente) /)
    || (gente && hay(ACTIVO))) return 'en_calle'
  return null
}

/** Lo que cada tipo saca de la frase además de la persona y el período. Lo escribe en `c`. */
export function detalleEquipo(c, w) {
  const s = ` ${w.join(' ')} `
  const hay = (conjunto) => w.some((x) => conjunto.has(x))
  const dice = (re) => re.test(s)
  if (c.tipo === 'control') {
    c.metros = leerMetros(w).n
    c.foco = c.metros || w.includes('lejos') ? 'lejos' : hay(KM) ? 'km' : w.includes('horas') ? 'horas' : 'lejos'
  } else if (c.tipo === 'avisos') {
    c.aviso = hay(QUIETO) || hay(PARADO) ? 'quieto'
      : dice(/ declarar | declaro | declararon | declarado | viajes? | transporte /) ? 'transporte_sin_declarar'
        : reporta(w) || hay(APAGO) ? 'sin_reportar' : null
  } else if (c.tipo === 'visitas') {
    c.sinPedido = dice(/ sin pedidos? /)
  } else if (c.tipo === 'entregas') {
    c.foco = dice(/ sin (la )?(foto|fotos|comprobante|comprobantes|ticket) /) || (hay(COMPROBANTE) && w.includes('sin')) ? 'sin_foto'
      : dice(SIN_ENTREGAR) ? 'sin_entregar' : w.includes('faltante') || w.includes('faltantes') ? 'faltante' : null
  } else if (c.tipo === 'incidentes') {
    c.soloGraves = hay(GRAVE)
  } else if (c.tipo === 'zonas') {
    c.foco = w.includes('quien') ? 'vendedor' : null
    c.propio = w.includes('mi')
    if (w.includes('peores')) c.orden = 'menos'
  } else if (c.tipo === 'mi_dia') {
    c.propio = dice(/ mi (dia|jornada) | me (falta|faltan) /)
    c.foco = dice(/ (le|me|les) (falta|faltan) /) ? 'falta' : null
  }
}

/** "Cómo viene" o "dónde está" sin decir quién no es una consulta. */
export const faltaSujeto = (c, w) => ['rendimiento', 'mi_dia', 'en_calle'].includes(c.tipo)
  && !c.persona && !c.personas && !c.buscado && !c.propio && !w.some((x) => GRUPO.has(x) || RINDE.has(x) || x === 'calle')

/** En Reparto del día sólo se contesta acá lo que no puede ser una frase para Reparto. */
export function inequivocaEquipo(tipo, w) {
  if (['avisos', 'control', 'rendimiento', 'incidentes'].includes(tipo)) return true
  if (tipo === 'zonas') return w.includes('analisis')
  return tipo === 'en_calle' && / en la calle /.test(` ${w.join(' ')} `)
}

const CORREGIBLES = 'avisos alertas incidentes novedades entregas visitas rendimiento efectividad analisis reportando reportaron trabajando quieto flojo vendedores repartidores jornada'.split(' ')

/** Errores de tipeo en las palabras del equipo. Sólo se mira cuando la frase, tal cual, no dijo nada. */
export function corregirEquipo(w, conocidas) {
  return w.map((x) => {
    if (x.length < 5 || conocidas.has(x)) return x
    return CORREGIBLES.find((buena) => { const d = parecido(x, buena); return d != null && d <= 1 }) || x
  })
}
