/**
 * LAS CONSULTAS DE LA VENTANA (plan 59 §14, parte 2), sin React: lee lo que haga falta, arma la
 * respuesta y la escribe en la conversación. No cambia nada.
 *
 * `datos()`: idEmpresa, esTodas, esOverride, personas, comercios, productos, cargandoCatalogo, rol,
 * idUsuario, quien
 * `anotar`: el registro de la charla. `irA(pantalla)` y `puedeIr(pantalla)`: para los botones que llevan.
 * Las consultas del equipo (parte 3) usan lo de `*Equipo.js`, y las de vendedor y repartidor, lo de
 * `*Propio*.js`.
 */
import { aFecha } from '../../lib/comparar'
import { conTimeout } from '../../lib/conTimeout'
import { esFalloDeRed } from '../../lib/erroresAuth'
import { hoyStr } from '../../lib/format'
import { entenderConsulta } from './consultas'
import { entenderPropia } from './consultasPropias'
import { resolverPropio } from './consultorPropio'
import * as lecturasDeVentas from './datosConsultas'
import * as lecturasDelEquipo from './datosEquipo'
import * as lecturasPropias from './datosPropios'
import * as R from './respuestas'
import * as E from './respuestasEquipo'
import { esPropio } from './roles'

export const ESPERA_CONSULTA_MS = 15000
const TOPE_RANKING = 50 // el de `asistente_mas_vendido` (db/133)
const DIAS_SIN_VISITAR = 31 // el de `asistente_sin_visitar`
const DIAS_EQUIPO = 62 // el de las funciones de db/134
const lecturasReales = { ...lecturasDeVentas, ...lecturasDelEquipo, ...lecturasPropias }

const ADMITEN_BUSCADO = new Set(['rubros', 'cliente', 'precio', 'zonas'])
const CON_PERSONA = new Set([
  'ventas', 'vendedores', 'rubros', 'mas_vendido', 'primero', 'sin_comprar', 'sin_visitar',
  'en_calle', 'avisos', 'visitas', 'rendimiento', 'control', 'zonas', 'entregas', 'incidentes', 'mi_dia',
])

export const sinSenal = (err) => esFalloDeRed(err) || (typeof navigator !== 'undefined' && navigator.onLine === false)

export function textoError(err) {
  if (err?.aviso) return err.aviso
  if (/^timeout consulta/.test(err?.message || '')) return 'Tardó demasiado. Probá de nuevo.'
  if (sinSenal(err)) return 'Sin señal: no pude consultar.'
  if (err?.code === '42501' || /sin permiso|permission denied/i.test(err?.message || '')) return 'Tu usuario no puede ver ese dato.'
  console.error('[asistente] la consulta falló', err)
  return 'No pude consultar. Probá de nuevo.'
}

const CON_FECHAS = new Set(['dia', 'rango', 'mes_dicho'])
const periodoAnotado = (p) => (CON_FECHAS.has(p.clave) ? `${p.desde}..${p.hasta}` : p.clave)

const diasEntre = ({ desde, hasta }) => (aFecha(hasta) - aFecha(desde)) / 86400000
const nombresDe = (d) => new Map((d.personas || []).map((p) => [p.id, p.nombre]))

export function crearConsultor({ motor, datos, anotar, lecturas = lecturasReales, hoy = hoyStr, ahora = Date.now, irA, puedeIr = () => false }) {
  const leidos = new Map() // lo de otra empresa, mientras dure la charla

  function unaVez(clave, leer) {
    let x = leidos.get(clave)
    if (!x) {
      x = { filas: null }
      x.promesa = Promise.resolve().then(leer).then(
        (filas) => { x.filas = filas; return filas },
        (err) => { leidos.delete(clave); throw err }, // la próxima se vuelve a pedir
      )
      leidos.set(clave, x)
    }
    return x.promesa
  }

  /* `useCatalog` trae siempre lo de la empresa propia: mirando otra, hay que leerlo. */
  function delCatalogo(cosa, d) {
    if (d.esOverride) return unaVez(`${cosa}|${d.idEmpresa}`, () => lecturas[cosa](d.idEmpresa))
    const filas = d[cosa] || []
    if (d.cargandoCatalogo && !filas.length) return Promise.reject({ aviso: 'El catálogo todavía se está cargando. Probá de nuevo.' })
    return Promise.resolve(filas)
  }
  const comercios = (d) => delCatalogo('comercios', d)
  const productos = (d) => delCatalogo('productos', d)

  /** Lo que hace falta para saber cómo está cada uno ahora. */
  async function estadosDeHoy(d, dia) {
    const [ultimos, alertas] = await Promise.all([lecturas.ultimoPunto(d.idEmpresa, dia), lecturas.alertasAbiertas(d.idEmpresa)])
    return { ultimos: ultimos || [], alertas: alertas || [], ahora: ahora() }
  }

  /** Las de db/134 miran hasta 62 días. */
  async function hastaDosMeses(c, leer) {
    if (diasEntre(c.periodo) >= DIAS_EQUIPO) return R.rechazo(`Eso lo miro de hasta ${DIAS_EQUIPO} días. Probá con esta semana o el mes pasado.`)
    return leer({ desde: c.periodo.desde, hasta: c.periodo.hasta, persona: c.persona?.id || null, soloGraves: c.soloGraves })
  }

  const CONSULTAS = {
    async ventas(c, d) {
      const { desde, hasta } = R.rangoAPedir(c.periodo, c.hoy)
      return R.ventas(await lecturas.metricas(d.idEmpresa, desde, hasta), c)
    },
    async vendedores(c, d) {
      const filas = await lecturas.metricas(d.idEmpresa, c.periodo.desde, c.periodo.hasta)
      return R.vendedores(filas, { ...c, nombres: new Map((d.personas || []).map((p) => [p.id, p.nombre])) })
    },
    async rubros(c, d) {
      return R.rubros(await lecturas.porCategoria(d.idEmpresa, c.periodo.desde, c.periodo.hasta), c)
    },
    async mas_vendido(c, d) {
      const ranking = await lecturas.masVendido(d.idEmpresa, {
        desde: c.periodo.desde,
        hasta: c.periodo.hasta,
        persona: c.persona?.id || null,
        orden: c.orden === 'menos' ? 'menos' : 'mas',
        limite: Math.min(c.limite || R.TOPE_LINEAS, TOPE_RANKING),
      })
      return R.masVendido(ranking, c)
    },
    async pedido(c, d) {
      if (!c.numero) return R.faltaNumero()
      const fila = await lecturas.pedido(d.idEmpresa, c.numero)
      return { ...R.pedido(fila, c.numero, c), idPedidos: fila ? [fila.id] : [] }
    },
    async cliente(c, d) {
      let { comercio } = c
      if (!comercio) {
        if (!c.buscado) return R.sinComercio('', [], c)
        const hallados = R.buscarComercios(await comercios(d), c.buscado)
        if (!hallados.length) return R.sinComercio(c.buscado, c.tambien || [], c)
        if (hallados.length > 1) return R.cualComercio(hallados, c.buscado)
        ;[comercio] = hallados
      }
      try {
        return R.pedidosDeComercio(comercio, await lecturas.pedidosDeComercio(d.idEmpresa, comercio.id), c)
      } catch (err) {
        if (!sinSenal(err)) throw err
        return R.comercioSinSenal(comercio)
      }
    },
    async primero(c, d) {
      const unDia = c.periodo.desde === c.periodo.hasta
      return R.primero(unDia ? await lecturas.pedidosDelDia(d.idEmpresa, c.periodo.desde) : [], c)
    },
    async sin_comprar(c, d) {
      const [filas, lista] = await Promise.all([lecturas.dormidos(d.idEmpresa, c.dias, R.TOPE_DORMIDOS), comercios(d)])
      return R.sinComprar(filas || [], lista, c)
    },
    async sin_visitar(c, d) {
      const { desde, hasta } = c.periodo
      if (diasEntre(c.periodo) >= DIAS_SIN_VISITAR) {
        return R.rechazo(`Sin visitar lo miro de hasta ${DIAS_SIN_VISITAR} días. Probá con esta semana o este mes.`)
      }
      return R.sinVisitar(await lecturas.sinVisitar(d.idEmpresa, { desde, hasta, persona: c.persona?.id || null }), c)
    },
    async precio(c, d) {
      return R.precios(c.buscado || c.oferta ? await productos(d) : [], c)
    },
    async en_calle(c, d) {
      if (c.periodo && (c.periodo.desde !== c.hoy || c.periodo.hasta !== c.hoy)) return R.rechazo('Sólo sé quién está en la calle ahora.')
      if (!d.personas?.length) return E.sinGente()
      // Como en la pantalla Equipo, el encargado no se cuenta a sí mismo.
      const personas = d.rol === 'encargado' && !c.persona ? d.personas.filter((p) => p.id !== d.idUsuario) : d.personas
      return E.enCalle(personas, { ...await estadosDeHoy(d, c.hoy), persona: c.persona, mapa: puedeIr('mapa') })
    },
    async avisos(c, d) {
      const todo = { ...c, nombres: nombresDe(d) }
      if (!c.periodo) return E.avisosAbiertos(await lecturas.alertasAbiertas(d.idEmpresa), todo)
      return E.avisos(await lecturas.alertasEntre(d.idEmpresa, c.periodo.desde, c.periodo.hasta), todo)
    },
    async visitas(c, d) {
      const { desde, hasta } = R.rangoAPedir(c.periodo, c.hoy)
      return E.visitas(await lecturas.metricas(d.idEmpresa, desde, hasta), { ...c, nombres: nombresDe(d) })
    },
    rendimiento: (c, d) => hastaDosMeses(c, async (pedido) => {
      const filas = await lecturas.rendimiento(d.idEmpresa, pedido) || []
      // Dónde tomó los pedidos se mira sólo si algo bajó. Si esa lectura falla, va el resto igual.
      const bajo = c.persona && E.algoBajo(filas.find((f) => f.id === c.persona.id))
      const donde = bajo ? await lecturas.controlVisitas(d.idEmpresa, pedido).catch(() => null) : null
      return E.rendimiento(filas, { ...c, donde })
    }),
    control: (c, d) => hastaDosMeses(c, async (pedido) => E.control(await lecturas.controlVisitas(d.idEmpresa, pedido), c)),
    async zonas(c, d) {
      let { persona } = c
      if (c.propio && !persona && !c.buscado) {
        persona = d.personas?.find((p) => p.id === d.idUsuario)
        if (!persona) return E.sinPropio(d.personas || [], 'la zona de', 'una zona propia')
      }
      return E.zonas(await lecturas.zonas(d.idEmpresa), { ...c, persona })
    },
    entregas: (c, d) => hastaDosMeses(c, async (pedido) => E.entregas(await lecturas.entregas(d.idEmpresa, pedido), c)),
    incidentes: (c, d) => hastaDosMeses(c, async (pedido) => E.incidentes(await lecturas.incidentes(d.idEmpresa, pedido), c)),
    async mi_dia(c, d) {
      const id = c.propio ? d.idUsuario : c.persona?.id
      const persona = (d.personas || []).find((p) => p.id === id)
      if (!persona) return c.propio ? E.sinPropio(d.personas || [], 'el día de', 'un recorrido propio') : E.deAUna()
      const { desde, hasta } = c.periodo
      if (desde !== hasta) return R.rechazo('El día de alguien lo miro de a un día: hoy, ayer o una fecha como 15/12.')
      const dia = { desde, hasta, persona: persona.id }
      const esReparto = persona.rol === 'repartidor'
      const [estados, entregas, metricas, sinVisitar] = await Promise.all([
        desde === c.hoy ? estadosDeHoy(d, c.hoy) : null,
        esReparto ? lecturas.entregas(d.idEmpresa, dia) : null,
        esReparto ? [] : lecturas.metricas(d.idEmpresa, desde, hasta),
        esReparto ? null : lecturas.sinVisitar(d.idEmpresa, dia),
      ])
      return E.miDia({ ...c, persona, estados, entregas, metricas, sinVisitar })
    },
  }

  function resolver(c, d) {
    // Vendedor y repartidor van por su lado: nada de lo de abajo se les lee (roles.js).
    if (esPropio(d.rol)) return resolverPropio(c, d, { lecturas, comercios, productos, sinSenal })
    if (c.fechaMala) return R.rechazo(`No existe la fecha ${c.fechaMala}.`)
    if (c.desglose) return R.rechazo('No separo por día, semana, mes ni hora. Pedime un período.')
    if (c.varios) return R.rechazo('De a un período por vez.')
    if (c.varias) return R.rechazo('De a una persona por vez.')
    if (c.compara) return R.rechazo('Todavía no comparo períodos. Pedime uno y después el otro.')
    if (c.personas) return R.cualPersona(c)
    if (c.buscado && !ADMITEN_BUSCADO.has(c.tipo)) return R.noEntendido(c)
    if (c.persona && (c.tipo === 'rubros' || c.tipo === 'sin_comprar')) return R.sinPersona(c)
    return CONSULTAS[c.tipo](c, d)
  }

  // `consulta`: sus botones sólo consultan, así que se ven aunque haya una tarjeta sin confirmar.
  const contestar = (r) => motor.decir(r.texto, { lineas: r.lineas, opciones: r.seguir.map(boton), consulta: true })

  const boton = ({ etiqueta, consulta, ir }) => ({
    etiqueta,
    hacer: () => {
      if (motor.leer().trabajando) return
      if (ir) { irA(ir); return }
      motor.dicho(etiqueta)
      correr(consulta)
    },
  })

  function registrar(c, r, frase, origen) {
    // Lo que no se reconoció puede ser el nombre de alguien: tampoco se guarda.
    const nombraGente = CON_PERSONA.has(c.tipo) || c.dato === 'cobranzas' || c.dato === 'sueldos'
    const quizaNombre = r.resultado === 'rechazado' && nombraGente ? c.palabras || [] : []
    anotar(frase, origen, {
      accion: 'consulta',
      consulta: c.tipo,
      ...(c.periodo ? { periodo: periodoAnotado(c.periodo) } : null),
      ...(c.persona || c.personas ? { persona: true } : null),
    }, r.resultado, null, {
      idPedidos: r.idPedidos,
      usados: { persona: [...(c.palabrasPersona || []), ...quizaNombre], comercio: c.tipo === 'cliente' ? c.palabras || [] : [] },
    })
  }

  /** Corre una consulta y la contesta. Devuelve false si todavía está con otra. */
  function correr(consulta, { frase = '', origen = 'boton' } = {}) {
    if (motor.leer().trabajando) return false
    // Lo que la app no tiene se dice sin leer nada, de la empresa que sea.
    if (consulta.tipo === 'sin_dato') {
      const r = R.noEstaEnLaApp(consulta.dato)
      contestar(r)
      registrar(consulta, r, frase, origen)
      return true
    }
    const d = datos()
    if (d.esTodas || !d.idEmpresa) {
      motor.decir('Elegí una empresa para consultarla.')
      return true
    }
    const c = { ...consulta, hoy: hoy() }
    motor.ocupar(async () => {
      let r
      try {
        r = await conTimeout(Promise.resolve(resolver(c, d)), ESPERA_CONSULTA_MS, 'consulta')
      } catch (err) {
        r = R.rechazo(textoError(err))
      }
      contestar(r)
      registrar(c, r, frase, origen)
    })
    return true
  }

  return {
    entender: (texto, opciones) => {
      const d = datos()
      if (esPropio(d.rol)) return entenderPropia(texto, { rol: d.rol, hoy: hoy() })
      return entenderConsulta(texto, { ...opciones, hoy: hoy(), personas: d.personas || [] })
    },
    correr,
    /** Los comercios de otra empresa, si ya se leyeron: sirven para no guardar sus nombres. */
    comerciosLeidos: (idEmpresa) => leidos.get(`comercios|${idEmpresa}`)?.filas || [],
  }
}
