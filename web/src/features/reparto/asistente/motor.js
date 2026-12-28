/**
 * LA CONVERSACIÓN DEL ASISTENTE (plan 59, etapa 1), sin React: qué se contesta, qué se pregunta y
 * cuándo se escribe. Las lecturas y escrituras entran por `puertos`, así se prueba que nada cambia
 * sin confirmar.
 *
 * `puertos`: pantalla() · pueblos() · asignar(filas, idRepartidor) · leerPedido(id) ·
 * leerPedidos(ids) · registrar(fila) · uid() · ahora()
 *
 * La pantalla es una sola: acá no se dibuja ninguna lista, se maneja la de Reparto del día. Fuera de
 * esa pantalla (`salir`) no queda ni se arma ninguna tarjeta: sin sus datos no se confirma nada.
 */
import { conTimeout } from '../../../lib/conTimeout'
import { esFalloDeRed } from '../../../lib/erroresAuth'
import { hoyStr } from '../../../lib/format'
import { diaCorto, elegibleReparto, faltanAsignar } from '../etapas'
import {
  comercioDe, cuandoEs, cuantos, diaLargo, firmaPlan, lineasRecordatorio, MOTIVOS_QUITAR, numeroDe, pendientesDeRecordar,
  planAsignar, planDeshacer, planSacar, quitadosParaRecordar, textoAfuera, textoAsignado, textoDudosos, textoMostrar,
  textoMotivo, textoNoSeSaca, textoRecordatorio, textoSacado, textoYaSon, vistaAsignar, vistaSacar,
} from './cambios'
import { aplicarParche, entender } from './entender'
import {
  dudososDe, FILTRO_VACIO, hayCriterios, hayLugar, nombreParaMostrar, pasaFiltro, pueblosConPedidos, pueblosDeZonas, textoFiltro,
} from './lugares'
import { filaRegistro } from './registro'
import { ESPERA_RELECTURA_MS } from './tiempos'
import { palabrasDe, parecido, RELLENO, VERBOS } from './vocabulario'

export { ESPERA_RELECTURA_MS }
const PIDEN_DIA = new Set(['mostrar', 'seleccionar', 'descargar', 'asignar', 'sacar', 'buscar', 'dudoso', 'termine', 'anular'])
const ESPERA_PUEBLOS_MS = 1500
export const AVISO_SALIO = 'Saliste de Reparto del día: descarté la tarjeta. No cambié nada.'
const TOPE_MENSAJES = 60

const limpia = (s) => palabrasDe(String(s).replace(/\(\d+\)\s*$/, '')).filter((w) => !['el', 'la', 'los', 'las'].includes(w)).join(' ')

/** La opción que la persona escribió (o dictó) en vez de tocar, si es una sola. */
function opcionDicha(texto, opciones) {
  const dicho = limpia(texto)
  const igual = opciones.find((o) => limpia(o.etiqueta) === dicho)
  if (igual) return igual
  const w = palabrasDe(texto).filter((x) => !RELLENO.has(x))
  if (!w.length) return null
  const sirven = opciones.filter((o) => {
    const palabras = palabrasDe(o.etiqueta)
    return w.every((x) => palabras.some((y) => parecido(x, y) != null || (/^\d{3,}$/.test(x) && y.endsWith(x))))
  })
  return sirven.length === 1 ? sirven[0] : null
}

const motivoDicho = (texto) => {
  const dicho = limpia(texto)
  return dicho === 'otro motivo' ? 'otro' : MOTIVOS_QUITAR.find((m) => limpia(m.rotulo) === dicho)?.k || null
}

const sueltos = (e) => !e.pedidos.length && !e.numeros.length && !hayCriterios(e.filtro)

export function crearMotor(puertos) {
  let estado = { mensajes: [], tarjeta: null, trabajando: false, buscando: false }
  const oyentes = new Set()
  let afuera = false // la persona no está en Reparto del día
  const poner = (cambio) => {
    estado = { ...estado, ...cambio, ...(afuera && cambio.tarjeta ? { tarjeta: null } : null) }
    oyentes.forEach((f) => f())
  }

  let n = 0
  let pregunta = null // { tipo, opciones, e }
  let espera = null // { meta, dia }: una frase que aguarda los pedidos de ese día
  let ultima = null // lo último que se cambió, para deshacerlo
  let pueblosLeidos = null
  let masTarde = false
  let recordados = []
  const comerciosVistos = new Set()

  const ver = () => puertos.pantalla()
  const pueblosDe = (filas) => (pueblosLeidos?.length ? pueblosLeidos : pueblosDeZonas(filas || []))
  const claveDia = (s) => (s.vista === 'atrasados' ? 'atrasados' : s.dia)
  const cuandoVe = (s) => cuandoEs(s.vista === 'atrasados' ? null : s.dia)
  const mismoDia = (dia, s) => (dia.vista === 'atrasados' ? s.vista === 'atrasados' : s.vista !== 'atrasados' && s.dia === dia.fecha)

  const agregar = (mensaje) => poner({ mensajes: [...estado.mensajes, { id: ++n, ...mensaje }].slice(-TOPE_MENSAJES) })
  const dicho = (texto) => agregar({ de: 'persona', texto })
  const decir = (texto, extra = {}) => agregar({ de: 'asistente', texto, lineas: [], opciones: [], ...extra })
  const preguntar = (texto, opciones, extra = {}) => {
    // Los botones que acompañan un "No entendí" son sugerencias: no dejan al motor esperando respuesta.
    pregunta = { tipo: extra.tipo, e: extra.e, opciones, sugerencia: extra.resultado === 'no_entendio' }
    decir(texto, { opciones, lineas: extra.lineas || [] })
    return { resultado: extra.resultado || 'pregunto' }
  }

  async function leerPueblos() {
    if (pueblosLeidos) return
    let reloj
    const tope = new Promise((r) => { reloj = setTimeout(() => r(null), ESPERA_PUEBLOS_MS) })
    const leidos = await Promise.race([puertos.pueblos().catch(() => null), tope])
    clearTimeout(reloj)
    if (leidos) pueblosLeidos = leidos
  }

  function contexto() {
    const s = ver()
    const filas = s.filas || []
    for (const p of filas) if (p.comercio?.name) comerciosVistos.add(p.comercio.name)
    return { filas, pueblos: pueblosDe(filas), repartidores: s.repartidores, hoy: s.hoy }
  }

  function listas() {
    const s = ver()
    const filas = [...(s.filas || []), ...recordados]
    return {
      comercios: [...comerciosVistos, ...filas.map((p) => p.comercio?.name).filter(Boolean)],
      personas: [...s.repartidores.map((r) => r.nombre), ...(s.equipo || []), ...filas.map((p) => p.nombreVendedor), s.quien].filter(Boolean),
      pueblos: pueblosDe(filas),
    }
  }

  function anotar(e, meta, { resultado, ids }) {
    const s = ver()
    puertos.registrar(filaRegistro({
      id: puertos.uid(), idEmpresa: s.idEmpresa, idUsuario: s.idUsuario, origen: meta.origen, frase: meta.frase,
      entendido: e, resultado, eligio: meta.eligio, idPedidos: ids || e?.pedidos, listas: listas(),
    }))
  }

  async function ejecutar(e, meta) {
    let salida
    try {
      salida = await resolver(e, meta)
    } catch (err) {
      decir(`No se pudo: ${esFalloDeRed(err) ? 'sin señal' : err?.message || 'error desconocido'}.`)
      salida = { resultado: 'rechazado' }
    }
    if (salida) anotar(salida.e || e, meta, salida)
  }

  /** Un botón que completa lo que faltaba y vuelve a correr la frase. */
  const opcion = (e, meta, duda, parche, clave, etiqueta) => ({
    etiqueta,
    clave,
    hacer: ({ escrito } = {}) => {
      if (!escrito) dicho(etiqueta)
      pregunta = null
      return ejecutar(aplicarParche(e, duda, parche), { ...meta, origen: escrito ? 'texto' : 'boton', eligio: clave })
    },
  })

  /* ── La lista de la pantalla ────────────────────────────────────────────────────────────────── */

  const filasDe = (fuente, filas) => {
    if (fuente.criterios) {
      const pueblos = pueblosDe(filas)
      return filas.filter((p) => pasaFiltro(p, fuente.criterios, pueblos))
    }
    const ids = new Set(fuente.ids)
    return filas.filter((p) => ids.has(p.id))
  }

  function mostrarEnLista(criterios) {
    const s = ver()
    const pueblos = pueblosDe(s.filas)
    const elegidas = s.filas.filter((p) => pasaFiltro(p, criterios, pueblos))
    if (hayCriterios(criterios)) {
      s.ponerFiltro({ criterios, pueblos, texto: textoFiltro(criterios, s.nombres) })
      s.abrirZonas([...new Set(elegidas.map((p) => p.zona?.id || 'sin'))])
    } else s.sacarFiltros()
    return elegidas
  }

  const tomarFilas = (fuente) => (fuente.criterios ? mostrarEnLista(fuente.criterios) : filasDe(fuente, ver().filas))
  const dudososDeFuente = (fuente) => (fuente.criterios ? dudososDe(ver().filas, fuente.criterios, pueblosDe(ver().filas)) : [])

  /** De qué pedidos habla: los nombrados, los del filtro dicho, los tildados o los de la pantalla. */
  function conjunto(e) {
    const s = ver()
    if (e.pedidos.length) return { ids: e.pedidos }
    if (hayCriterios(e.filtro)) {
      const antes = s.filtro?.criterios
      // "Asigná los sin repartidor" con un pueblo a la vista es de ese pueblo: el conjunto más chico.
      if (!hayLugar(e.filtro) && hayLugar(antes)) {
        const { pueblos, zonas, zonasNum, zonasAbrev, sumados } = antes
        return { criterios: { ...e.filtro, pueblos, zonas, zonasNum, zonasAbrev, sumados } }
      }
      return { criterios: e.filtro }
    }
    if (s.seleccionados.length) return { ids: s.seleccionados.map((p) => p.id), tildados: true }
    if (s.filtro) return { criterios: s.filtro.criterios }
    return e.todos ? { criterios: FILTRO_VACIO } : null
  }

  function preguntarCuales(e, meta) {
    const s = ver()
    if (!s.filas.length) { decir(textoMostrar([], null, cuandoVe(s))); return { resultado: 'rechazado' } }
    const sin = faltanAsignar(s.filas).length
    const todos = s.vista === 'atrasados' ? 'Todos los atrasados' : `Todos los del ${diaLargo(s.dia)}`
    return preguntar('¿Cuáles?', [
      opcion(e, meta, null, { todos: true }, 'todos', `${todos} (${s.filas.length})`),
      ...(sin ? [opcion(e, meta, null, { filtro: { sinRepartidor: true } }, 'sin_repartidor', `Sin repartidor (${sin})`)] : []),
      ...pueblosConPedidos(s.filas, pueblosDe(s.filas)).slice(0, 6)
        .map((x) => opcion(e, meta, null, { filtro: { pueblos: [x.nombre] } }, `pueblo:${x.nombre}`, `${nombreParaMostrar(x.nombre)} (${x.n})`)),
    ], { tipo: 'cuales', e })
  }

  function preguntarDestino(e, meta) {
    const activos = ver().repartidores.filter((r) => r.activo !== false)
    if (!activos.length) { decir('No hay repartidores activos. Se dan de alta en Equipo.'); return { resultado: 'rechazado' } }
    const completo = { ...e, accion: 'asignar', noEntendido: [], bloquea: false }
    const desconocido = e.noEntendido.length ? `No conozco «${e.noEntendido.join(' ')}». ` : ''
    return preguntar(`${desconocido}¿A quién se los asigno?`,
      activos.map((r) => opcion(completo, meta, null, { destino: r.id }, `repartidor:${r.id}`, r.nombre)))
  }

  /* ── Mirar ──────────────────────────────────────────────────────────────────────────────────── */

  function mostrar(e, meta) {
    const s = ver()
    let criterios = e.filtro
    let elegidas
    if (hayCriterios(e.filtro)) elegidas = mostrarEnLista(e.filtro)
    else if (e.referencia && !e.todos && (s.seleccionados.length || s.filtro)) {
      elegidas = s.seleccionados.length ? s.seleccionados : s.visibles
      criterios = s.seleccionados.length ? null : s.filtro.criterios
    } else {
      s.sacarFiltros()
      elegidas = s.filas
    }
    // "Los de prioridad": los atrasados quedan a la vista y tildados.
    const prioridad = e.dia?.vista === 'atrasados'
    if (prioridad) s.tildar(elegidas.filter(elegibleReparto).map((p) => p.id))

    const lineas = []
    const opciones = []
    const otros = criterios ? dudososDeFuente({ criterios }) : []
    if (otros.length) {
      lineas.push(textoDudosos(otros.length, criterios.pueblos))
      opciones.push({
        etiqueta: 'Sumarlos',
        clave: 'sumar',
        hacer: () => {
          dicho('Sumarlos')
          const sumados = [...criterios.sumados, ...otros.map((p) => p.id)]
          return ejecutar({ ...e, filtro: { ...criterios, sumados } }, { ...meta, origen: 'boton', eligio: 'sumar' })
        },
      })
    }
    if (e.noEntendido.length) lineas.push(`No entendí «${e.noEntendido.join(' ')}».`)
    if (prioridad && elegidas.length) lineas.push('Quedaron tildados.')
    decir(textoMostrar(elegidas, criterios, cuandoVe(s), s.nombres), { lineas, opciones })
    return { resultado: 'ok' }
  }

  function seleccionar(e, meta) {
    const fuente = conjunto(e)
    if (!fuente) return preguntarCuales(e, meta)
    const elegidas = tomarFilas(fuente)
    const ids = elegidas.filter(elegibleReparto).map((p) => p.id)
    if (!fuente.criterios) {
      const aLaVista = new Set(ver().visibles.map((p) => p.id))
      if (ids.some((id) => !aLaVista.has(id))) ver().sacarFiltros()
    }
    ver().tildar(ids)
    const afuera = elegidas.length - ids.length
    decir(ids.length ? `Tildé ${cuantos(ids.length)}.` : 'No hay ninguno para tildar.', {
      lineas: afuera ? [`${afuera} ya ${afuera === 1 ? 'salió o se entregó' : 'salieron o se entregaron'}: no se ${afuera === 1 ? 'tilda' : 'tildan'}.`] : [],
    })
    return { resultado: 'ok', ids }
  }

  function descargar(e, meta) {
    const fuente = conjunto(e)
    if (!fuente) return preguntarCuales(e, meta)
    const s = ver()
    const elegidas = tomarFilas(fuente)
    if (!elegidas.length) { decir(textoMostrar([], fuente.criterios, cuandoVe(s), s.nombres)); return { resultado: 'rechazado' } }
    const dias = elegidas.map((p) => hoyStr(new Date(p.created_at))).sort()
    const [desdeDia, hastaDia] = [dias[0], dias[dias.length - 1]]
    const dd = (d) => `${diaCorto(d)}/${d.slice(0, 4)}`
    s.descargar(elegidas, {
      desdeDia,
      hastaDia,
      rangoTexto: desdeDia === hastaDia ? dd(desdeDia) : `${dd(desdeDia)} al ${dd(hastaDia)}`,
      personasTexto: 'Todas las personas',
      otrosFiltros: [
        s.vista === 'atrasados' ? 'Atrasados' : `Reparto del ${diaLargo(s.dia)}`,
        fuente.criterios ? textoFiltro(fuente.criterios, s.nombres) : fuente.tildados ? 'Pedidos tildados' : 'Pedidos elegidos',
      ].filter(Boolean),
      quien: s.quien || '',
    })
    decir(`Abro la lista para preparar de ${cuantos(elegidas.length)}.`)
    return { resultado: 'ok', ids: elegidas.map((p) => p.id) }
  }

  const abrirFicha = (p) => ver().abrirPedido(p)

  const botonFicha = (p, e, meta, etiqueta = `Abrir la ficha del ${numeroDe(p)}`, clave = 'ficha') => ({
    etiqueta,
    clave,
    hacer: () => {
      abrirFicha(p)
      anotar(e, { ...meta, origen: 'boton', eligio: clave }, { resultado: 'ok', ids: [p.id] })
    },
  })

  function preguntarPedido(e, texto) {
    const tildados = ver().seleccionados
    const opciones = tildados.length && e.accion === 'sacar'
      ? [opcion(e, { frase: texto, origen: 'boton' }, null, { pedidos: tildados.map((p) => p.id) }, 'tildados', `Los ${tildados.length} tildados`)]
      : []
    ver().enfocarEntrada?.()
    return preguntar(e.numeroCorto ? 'Para un pedido decí las últimas 3 cifras o más.' : texto, opciones, { tipo: 'pedido', e })
  }

  function buscar(e, meta) {
    const filas = ver().filas
    const hallados = e.pedidos.map((id) => filas.find((p) => p.id === id)).filter(Boolean)
    if (hallados.length === 1) {
      decir(`Abro el ${numeroDe(hallados[0])} de ${comercioDe(hallados[0])}.`)
      abrirFicha(hallados[0])
      return { resultado: 'ok' }
    }
    if (hallados.length > 1) {
      return preguntar('¿Cuál abro?', hallados.slice(0, 8)
        .map((p) => botonFicha(p, e, meta, `${numeroDe(p)} · ${comercioDe(p)}`, `pedido:${p.numero}`)))
    }
    return preguntarPedido(e, '¿Qué pedido busco? Decí las últimas 3 cifras o el comercio.')
  }

  /* ── Cambiar: siempre con tarjeta ───────────────────────────────────────────────────────────── */

  function armarAsignar(fuente, destino, e, meta) {
    const s = ver()
    const elegidas = tomarFilas(fuente)
    const plan = planAsignar(elegidas, destino, s.sacados)
    if (!plan.cambian.length) {
      const nombre = s.nombres.get(destino) || 'el repartidor'
      const afuera = textoAfuera(plan)
      const vacio = !elegidas.length ? textoMostrar([], fuente.criterios, cuandoVe(s), s.nombres)
        : destino === 'sin' ? 'No hay ninguno para dejar sin repartidor.' : 'No hay ninguno para asignar.'
      decir(vacio, {
        lineas: [plan.yaSon && textoYaSon(plan.yaSon, destino, nombre), afuera && `Quedan afuera: ${afuera}.`].filter(Boolean),
      })
      poner({ tarjeta: null })
      return { resultado: 'rechazado' }
    }
    pregunta = null
    poner({
      tarjeta: { tipo: 'asignar', fuente, destino, plan, firma: firmaPlan(plan), vista: claveDia(s), e, meta, dudosos: dudososDeFuente(fuente) },
    })
    return { resultado: 'pregunto', ids: plan.cambian.map((p) => p.id) }
  }

  function asignar(e, meta) {
    const fuente = conjunto(e)
    if (!fuente) return preguntarCuales(e, meta)
    if (!e.destino) return preguntarDestino(e, meta)
    return armarAsignar(fuente, e.destino, e, meta)
  }

  function armarSacar(fuente, e, meta, motivo) {
    const s = ver()
    const elegidas = tomarFilas(fuente)
    const plan = planSacar(elegidas, s.sacados)
    const avisos = [
      ...textoNoSeSaca(plan),
      ...e.noEncontrados.map((x) => `No encuentro ningún pedido terminado en ${x} ${cuandoVe(s).enFrase}.`),
    ]
    if (!plan.van.length) {
      const trabados = [...plan.enCamino, ...plan.entregados]
      decir(avisos.length ? 'No hay nada para sacar.' : textoMostrar([], fuente.criterios, cuandoVe(s), s.nombres), {
        lineas: avisos,
        opciones: trabados.length === 1 ? [botonFicha(trabados[0], e, meta)] : [],
      })
      poner({ tarjeta: null })
      return { resultado: 'rechazado' }
    }
    pregunta = null
    // En los atrasados, sacar es sacarlo del reparto de hoy.
    const dia = s.vista === 'atrasados' ? s.hoy : s.dia
    poner({
      tarjeta: { tipo: 'sacar', fuente, van: plan.van, motivo, avisos, dia, vista: claveDia(s), e, meta, dudosos: dudososDeFuente(fuente) },
    })
    return { resultado: 'pregunto', ids: plan.van.map((p) => p.id) }
  }

  function sacar(e, meta) {
    let fuente = null
    if (e.pedidos.length || hayCriterios(e.filtro)) fuente = conjunto(e)
    else if (e.referencia || e.todos) {
      fuente = conjunto(e)
      // "Sacalo" con varios a la vista no alcanza para saber cuál.
      if (fuente && e.referencia === 'singular' && filasDe(fuente, ver().filas).length > 1) fuente = null
    }
    if (!fuente) return preguntarPedido(e, '¿Qué pedido saco? Decí las últimas 3 cifras o el comercio.')
    return armarSacar(fuente, e, meta, e.motivo)
  }

  /** Los pedidos como están ahora en la base; sin señal, como están en la pantalla. */
  async function alDia(base, leer) {
    const s = ver()
    try {
      const frescos = await conTimeout(s.leerAlDia(leer), ESPERA_RELECTURA_MS, `${ESPERA_RELECTURA_MS}ms al releer`)
      const porId = new Map(frescos.map((x) => [x.id, x]))
      return base.filter((p) => porId.has(p.id))
        .map((p) => ({ ...p, estado: porId.get(p.id).estado, id_repartidor: porId.get(p.id).id_repartidor || null }))
    } catch (err) {
      if (!esFalloDeRed(err)) throw err
      const enLista = new Map((ver().filas || []).map((x) => [x.id, x]))
      return base.map((x) => enLista.get(x.id) || x)
    }
  }
  const releerVarios = (base) => alDia(base, () => puertos.leerPedidos(base.map((p) => p.id)))

  async function confirmarSacar(t) {
    const base = t.van
    const actuales = await alDia(base, async () => (await Promise.all(base.map((p) => puertos.leerPedido(p.id)))).filter(Boolean))
    const s = ver()
    const plan = planSacar(actuales, s.sacados)
    const perdidos = base.length - actuales.length
    const lineas = [...textoNoSeSaca(plan), ...(perdidos ? [perdidos === 1 ? '1 pedido ya no está.' : `${perdidos} pedidos ya no están.`] : [])]
    if (!plan.van.length) {
      const trabados = [...plan.enCamino, ...plan.entregados]
      poner({ tarjeta: null })
      decir('No saqué nada.', { lineas, opciones: trabados.length === 1 ? [botonFicha(trabados[0], t.e, t.meta)] : [] })
      return { resultado: 'rechazado', e: t.e, ids: base.map((p) => p.id) }
    }
    const ts = puertos.ahora()
    const renglones = plan.van.map((p) => ({
      id: puertos.uid(), id_empresa: s.idEmpresa, id_pedido: p.id, dia: t.dia, motivo: t.motivo, detalle: null,
      id_repartidor: p.id_repartidor || null, quitado_por: s.idUsuario, quitado_ts: ts,
    }))
    // Primero el motivo: si no se puede anotar, el pedido no queda sin repartidor y sin explicación.
    await s.quitados.agregar(renglones)
    const conRepartidor = plan.van.filter((p) => p.id_repartidor)
    if (conRepartidor.length) s.aplicar(await puertos.asignar(conRepartidor, null))
    ultima = { id: ++n, tipo: 'sacar', antes: plan.van, puesto: null, quitados: renglones.map((q) => q.id) }
    poner({ tarjeta: null })
    decir(textoSacado(plan.van, `del ${diaLargo(t.dia)}`), { lineas, deshacer: ultima.id })
    return { resultado: 'confirmado', e: t.e, ids: plan.van.map((p) => p.id) }
  }

  async function confirmarAsignar(t) {
    const elegidas = t.recordatorio ? await releerVarios(t.base) : filasDe(t.fuente, ver().filas || [])
    const s = ver()
    const plan = planAsignar(elegidas, t.destino, t.recordatorio ? new Map() : s.sacados)
    const firma = firmaPlan(plan)
    if (firma !== t.firma) {
      if (!plan.cambian.length) {
        poner({ tarjeta: null })
        decir('La lista cambió y ya no queda ninguno para cambiar.')
        return { resultado: 'rechazado', e: t.e }
      }
      if (afuera) { decir(AVISO_SALIO); return { resultado: 'cancelado', e: t.e } }
      poner({ tarjeta: { ...t, plan, firma } })
      decir('Cambió la lista desde que armé la tarjeta. Revisala y confirmá de nuevo.')
      return { resultado: 'pregunto', e: t.e }
    }
    const idRepartidor = t.destino === 'sin' ? null : t.destino
    const hechas = await puertos.asignar(plan.cambian, idRepartidor)
    s.aplicar(hechas)
    s.tildar([])
    ultima = { id: ++n, tipo: 'asignar', antes: plan.cambian, puesto: idRepartidor }
    poner({ tarjeta: null })
    decir(textoAsignado(hechas.length, t.destino, s.nombres.get(t.destino) || 'el repartidor'), { deshacer: ultima.id })
    return { resultado: 'confirmado', e: t.e, ids: plan.cambian.map((p) => p.id) }
  }

  async function confirmar() {
    const t = estado.tarjeta
    if (!t) { decir('No hay nada esperando confirmación.'); return { resultado: 'rechazado' } }
    if (estado.trabajando) return null
    if (t.tipo === 'sacar' && !t.motivo) { decir('Elegí el motivo.'); return { resultado: 'pregunto', e: t.e } }
    poner({ trabajando: true })
    try {
      return await (t.tipo === 'sacar' ? confirmarSacar(t) : confirmarAsignar(t))
    } finally {
      poner({ trabajando: false })
    }
  }

  async function deshacer() {
    const u = ultima
    if (!u) { decir('No hay nada para deshacer.'); return { resultado: 'rechazado' } }
    if (estado.trabajando) return null
    poner({ trabajando: true })
    try {
      const actuales = await releerVarios(u.antes.map((p) => ({ ...p, id_repartidor: u.puesto })))
      const { grupos, omitidos } = planDeshacer(u.antes, actuales, u.puesto)
      const s = ver()
      for (const [idRepartidor, filas] of grupos) s.aplicar(await puertos.asignar(filas, idRepartidor))
      if (u.quitados) await s.quitados.deshacer(u.quitados)
      ultima = null
      decir('Deshecho.', {
        lineas: omitidos ? [omitidos === 1 ? '1 no se devolvió porque cambió después.' : `${omitidos} no se devolvieron porque cambiaron después.`] : [],
      })
      return { resultado: 'deshecho', ids: u.antes.map((p) => p.id) }
    } finally {
      poner({ trabajando: false })
    }
  }

  function cancelar(e) {
    const t = estado.tarjeta
    if (!t && e.cierraPregunta) { decir('No cambié nada.'); return { resultado: 'cancelado' } }
    if (!t) { decir('No hay nada para cancelar.'); return { resultado: 'rechazado' } }
    poner({ tarjeta: null })
    decir('No cambié nada.')
    return { resultado: 'cancelado', e: t.e }
  }

  /* ── Lo demás ───────────────────────────────────────────────────────────────────────────────── */

  function ayuda() {
    const s = ver()
    const primero = pueblosConPedidos(s.filas || [], pueblosDe(s.filas))[0]
    const pueblo = primero ? nombreParaMostrar(primero.nombre) : 'un pueblo'
    const rep = s.repartidores.find((r) => r.activo !== false)?.nombre || 'un repartidor'
    decir('Podés escribir, por ejemplo:', {
      lineas: [
        `Mostrame los de ${pueblo} sin repartidor`,
        'Sacá el 677, no entró en el camión',
        `Asignalos a ${rep}`,
        'Descargalos para preparar',
        'Terminé',
        'Deshacer',
      ],
    })
    return { resultado: 'ok' }
  }

  const opcionesDePueblo = (e, meta, s) => pueblosConPedidos(s.filas || [], pueblosDe(s.filas)).slice(0, 8)
    .map((x) => opcion(e, meta, null, { filtro: { pueblos: [x.nombre] }, entendido: true }, `pueblo:${x.nombre}`, `${nombreParaMostrar(x.nombre)} (${x.n})`))

  function irADia(e, meta) {
    const s = ver()
    if (e.dia.vista === 'atrasados' && !s.rango) {
      decir(s.repartoDesde === null
        ? 'Falta cargar en Empresas el día en que arranca el reparto. Sin esa fecha no sé cuáles están atrasados.'
        : s.repartoDesde === undefined
          ? 'No pude leer desde qué día arranca el reparto. Probá cuando vuelva la señal.'
          : `El reparto arranca el ${diaCorto(s.repartoDesde)}: todavía no hay atrasados.`)
      return { resultado: 'rechazado' }
    }
    espera = { meta, e, dia: e.dia }
    s.irADia(e.dia.vista, e.dia.fecha)
    return null
  }

  async function resolver(e, meta) {
    if (e.accion === 'confirmar') return confirmar()
    if (e.accion === 'cancelar') return cancelar(e)
    if (e.accion === 'ayuda') return ayuda()

    const t = estado.tarjeta
    if (t) {
      // El motivo o el destino sueltos completan la tarjeta abierta.
      if (t.tipo === 'sacar' && e.motivo && sueltos(e)) {
        poner({ tarjeta: { ...t, motivo: e.motivo } })
        decir(`Motivo: ${textoMotivo(e.motivo)}. Falta confirmar.`)
        return { resultado: 'pregunto' }
      }
      if (t.tipo === 'asignar' && e.accion === 'asignar' && e.destino && sueltos(e)) {
        if (t.recordatorio) return armarRecordados(t.base, e.destino)
        return armarAsignar(t.fuente, e.destino, { ...t.e, destino: e.destino }, meta)
      }
      if (e.accion === 'no_entendio') {
        decir('No entendí. La tarjeta sigue esperando: confirmá o cancelá.')
        return { resultado: 'no_entendio' }
      }
      // Cualquier otro pedido la deja sin hacer: un "sí" posterior no puede ejecutar algo viejo.
      poner({ tarjeta: null })
      if (e.accion !== 'negado') decir('Dejé sin hacer la tarjeta anterior.')
    }

    if (e.accion === 'negado') { decir('No hice nada.'); return { resultado: 'rechazado' } }
    if (e.accion === 'erp') {
      decir('La bajada al ERP no se hace desde acá. Acá se arma la lista para preparar.')
      return { resultado: 'rechazado' }
    }
    if (e.accion === 'reprogramar') {
      decir('No cambio la fecha de entrega. Si no sale, se saca del reparto y queda pendiente.', {
        opciones: e.pedidos.length
          ? [opcion({ ...e, accion: 'sacar' }, meta, null, {}, 'accion:sacar', 'Sacar del reparto')]
          : [],
      })
      return { resultado: 'rechazado' }
    }
    if (e.accion === 'deshacer') return deshacer()
    const s = ver()
    if (e.accion === 'sacar_filtros') { s.sacarFiltros(); decir('Saqué los filtros.'); return { resultado: 'ok' } }
    if (e.accion === 'no_entendio') {
      const que = e.noEntendido.length ? `No entendí «${e.noEntendido.join(' ')}».`
        : e.numeroCorto ? 'Para un pedido decí las últimas 3 cifras o más.' : 'No entendí.'
      return preguntar(`${que} Probá con un pueblo, un repartidor o un número de pedido.`,
        opcionesDePueblo({ ...e, accion: 'mostrar' }, meta, s), { resultado: 'no_entendio' })
    }
    if (e.dia && PIDEN_DIA.has(e.accion) && !mismoDia(e.dia, s)) return irADia(e, meta)
    if (!s.filas) {
      if (s.error) { decir('No pude leer los pedidos de ese día.'); return { resultado: 'rechazado' } }
      espera = { meta, e, dia: null } // todavía se están leyendo
      return null
    }
    if (e.bloquea) {
      return preguntar(`No conozco «${e.noEntendido.join(' ')}».`, opcionesDePueblo(e, meta, s), { resultado: 'no_entendio' })
    }
    // Ante una frase que podría alcanzar más de lo pedido, no se arma nada.
    if (e.excepcion) {
      decir(`Todavía no sé hacer excepciones («${e.excepcion}»). Pedime los que sí, o tildalos en la lista.`)
      return { resultado: 'no_entendio' }
    }
    if (e.variosDestinos) {
      decir('Asigno de a un repartidor por vez. Pedime primero uno y después el otro.')
      return { resultado: 'rechazado' }
    }
    if (e.pedidoCorto) return preguntarPedido(e, 'Para un pedido decí las últimas 3 cifras o más.')
    if (e.destinoInactivo) { decir(`${e.destinoInactivo} no está activo como repartidor.`); return { resultado: 'rechazado' } }
    if (e.accion === 'anular') {
      const p = e.pedidos.length === 1 ? s.filas.find((x) => x.id === e.pedidos[0]) : null
      decir('No anulo ni borro pedidos. Eso se hace en la ficha del pedido.', { opciones: p ? [botonFicha(p, e, meta)] : [] })
      return { resultado: 'rechazado' }
    }
    if (e.noEncontrados.length && !e.pedidos.length && !e.dudas.length) {
      for (const x of e.noEncontrados) decir(`No encuentro ningún pedido terminado en ${x} ${cuandoVe(s).enFrase}.`)
      return { resultado: 'rechazado' }
    }
    if (e.dudas.length) {
      const [duda] = e.dudas
      return preguntar(duda.pregunta, duda.opciones.map((o) => opcion(e, meta, duda, o.parche, o.clave, o.etiqueta)))
    }

    switch (e.accion) {
      case 'mostrar': return mostrar(e, meta)
      case 'seleccionar': return seleccionar(e, meta)
      case 'descargar': return descargar(e, meta)
      case 'asignar': return asignar(e, meta)
      case 'sacar': return sacar(e, meta)
      case 'buscar': return buscar(e, meta)
      case 'termine': {
        const completo = { ...e, accion: 'asignar' }
        return conjunto(completo) ? preguntarDestino(completo, meta) : preguntarCuales(completo, meta)
      }
      default: decir('No entendí.'); return { resultado: 'no_entendio' }
    }
  }

  /* ── Lo que la pantalla le pide ─────────────────────────────────────────────────────────────── */

  async function enviar(frase, origen = 'texto', rotulo = null) {
    const texto = String(frase || '').trim()
    if (!texto || estado.trabajando) return
    dicho(rotulo || texto)
    await leerPueblos()
    if (afuera) { decir('Saliste de Reparto del día: no hice nada.'); return }
    const previa = pregunta
    pregunta = null
    espera = null
    const t = estado.tarjeta
    const motivo = t?.tipo === 'sacar' && motivoDicho(texto)
    if (motivo) {
      poner({ tarjeta: { ...t, motivo } })
      decir(`Motivo: ${textoMotivo(motivo)}. Falta confirmar.`)
      anotar(t.e, { frase: texto, origen, eligio: `motivo:${motivo}` }, { resultado: 'pregunto' })
      return
    }
    if (previa && origen !== 'boton') {
      const elegida = opcionDicha(texto, previa.opciones)
      if (elegida) return elegida.hacer({ escrito: true })
    }
    let e = entender(texto, contexto())
    if (previa && !estado.tarjeta && e.accion === 'cancelar') e = { ...e, cierraPregunta: true }
    // La respuesta suelta a "¿qué pedido?" o a "¿cuáles?" sigue con la acción que se había pedido.
    const mira = e.accion === 'buscar' || e.accion === 'mostrar'
    if (previa?.tipo === 'pedido' && mira && (e.pedidos.length || e.noEncontrados.length)) {
      e = { ...e, accion: previa.e.accion, motivo: e.motivo || previa.e.motivo }
    } else if (previa?.tipo === 'cuales' && mira && (hayCriterios(e.filtro) || e.pedidos.length || e.todos)
      && !palabrasDe(texto).some((w) => VERBOS.mostrar.has(w))) {
      e = { ...e, accion: previa.e.accion, destino: e.destino || previa.e.destino, motivo: e.motivo || previa.e.motivo }
    }
    await ejecutar(e, { frase: texto, origen })
  }

  function botonDeTarjeta(accion, clave) {
    const t = estado.tarjeta
    if (!t || estado.trabajando) return undefined
    return ejecutar({ ...entender(''), accion }, { frase: t.meta.frase, origen: 'boton', eligio: clave })
  }

  function sumarDudosos() {
    const t = estado.tarjeta
    if (!t?.dudosos?.length || estado.trabajando) return
    const sumados = [...t.fuente.criterios.sumados, ...t.dudosos.map((p) => p.id)]
    const fuente = { criterios: { ...t.fuente.criterios, sumados } }
    const meta = { ...t.meta, origen: 'boton', eligio: 'sumar' }
    const salida = t.tipo === 'asignar' ? armarAsignar(fuente, t.destino, t.e, meta) : armarSacar(fuente, t.e, meta, t.motivo)
    anotar(t.e, meta, salida)
  }

  function armarRecordados(base, destino) {
    const s = ver()
    const plan = planAsignar(base, destino, new Map())
    if (!plan.cambian.length) { poner({ tarjeta: null }); decir('No hay ninguno para asignar.'); return { resultado: 'rechazado' } }
    pregunta = null
    const e = { ...entender(''), accion: 'asignar', destino, pedidos: base.map((p) => p.id) }
    const meta = { frase: '', origen: 'boton' }
    poner({
      tarjeta: { tipo: 'asignar', recordatorio: true, base, destino, plan, firma: firmaPlan(plan), vista: claveDia(s), e, meta, dudosos: [] },
    })
    return { resultado: 'pregunto', e, ids: plan.cambian.map((p) => p.id) }
  }

  /** Al abrir el asistente: lo que se sacó en días anteriores y sigue sin repartidor. */
  async function recordar() {
    const lista = quitadosParaRecordar(ver().quitados.filas, ver().hoy)
    if (masTarde || estado.tarjeta || !lista.length) return
    await leerPueblos()
    try {
      recordados = await ver().leerAlDia(() => puertos.leerPedidos(lista.map((q) => q.id_pedido)))
    } catch (_) { /* sin señal: con lo leído la vez anterior */ }
    if (afuera) return
    const s = ver()
    const pendientes = pendientesDeRecordar(lista, recordados, s.hoy)
    if (!pendientes.length || estado.tarjeta) return
    const clave = pendientes.map((x) => x.pedido.id).join()
    const ultimoMensaje = estado.mensajes[estado.mensajes.length - 1]
    if (ultimoMensaje?.recordatorio === clave && ultimoMensaje.opciones.length) return
    // El que quedó sin botones al salir de la pantalla se cambia por uno nuevo.
    poner({ mensajes: estado.mensajes.filter((m) => !(m.recordatorio === clave && !m.opciones.length)) })
    const base = pendientes.map((x) => x.pedido)
    const uno = base.length === 1
    const opciones = [
      ...s.repartidores.filter((r) => r.activo !== false).map((r) => ({
        etiqueta: r.nombre,
        clave: `repartidor:${r.id}`,
        hacer: ({ escrito } = {}) => {
          if (!escrito) dicho(r.nombre)
          pregunta = null
          const salida = armarRecordados(base, r.id)
          anotar(salida.e, { frase: '', origen: escrito ? 'texto' : 'boton', eligio: `repartidor:${r.id}` }, salida)
        },
      })),
      {
        etiqueta: 'Más tarde',
        clave: 'mas_tarde',
        hacer: ({ escrito } = {}) => {
          if (!escrito) dicho('Más tarde')
          pregunta = null
          masTarde = true
          decir(uno ? 'Queda sin repartidor.' : 'Quedan sin repartidor.')
          anotar(null, { frase: '', origen: escrito ? 'texto' : 'boton', eligio: 'mas_tarde' }, { resultado: 'cancelado', ids: base.map((p) => p.id) })
        },
      },
    ]
    pregunta = { tipo: 'recordatorio', opciones }
    decir(textoRecordatorio(pendientes, s.hoy), {
      lineas: [...lineasRecordatorio(pendientes, pueblosDe(s.filas || base)), uno ? '¿A quién se lo asigno?' : '¿A quién se los asigno?'],
      opciones,
      recordatorio: clave,
    })
  }

  /**
   * La persona se fue de Reparto del día. Lo que estaba sin confirmar se descarta, y las preguntas y
   * sus botones dejan de valer. Lo que ya se había confirmado termina de guardarse.
   */
  function salir() {
    afuera = true
    pregunta = null
    espera = null
    const sinConfirmar = !!estado.tarjeta && !estado.trabajando
    poner({ tarjeta: null, mensajes: estado.mensajes.map((m) => (m.opciones?.length ? { ...m, opciones: [] } : m)) })
    if (sinConfirmar) decir(AVISO_SALIO)
  }

  /** La pantalla cambió de día o terminó de leer. */
  function alCambiarPantalla() {
    const s = ver()
    const t = estado.tarjeta
    if (t && !t.recordatorio && t.vista !== claveDia(s)) {
      poner({ tarjeta: null })
      decir('Cambiaste de día, así que descarté la tarjeta.')
    }
    if (!espera) return
    if (espera.dia && !mismoDia(espera.dia, s)) { espera = null; return } // se fue a otro día
    if (s.filas) {
      const { meta, e: antes } = espera
      espera = null
      const e = entender(meta.frase, contexto())
      ejecutar({ ...e, accion: antes.accion, motivo: e.motivo || antes.motivo, destino: e.destino || antes.destino }, meta)
    } else if (s.error) {
      espera = null
      decir('No pude leer los pedidos de ese día.')
    }
  }

  /** La tarjeta lista para dibujar, o null. */
  function tarjetaVista() {
    const t = estado.tarjeta
    if (!t) return null
    const s = ver()
    const pueblos = pueblosDe(s.filas || t.base)
    const comun = {
      tipo: t.tipo,
      noEntendido: t.e.noEntendido,
      dudosos: t.dudosos.length ? textoDudosos(t.dudosos.length, t.fuente.criterios.pueblos) : null,
    }
    if (t.tipo === 'asignar') {
      const nombre = s.nombres.get(t.destino) || 'el repartidor'
      return { ...comun, ...vistaAsignar(t.plan, { destino: t.destino, nombre, pueblos }) }
    }
    return {
      ...comun,
      titulo: 'Sacar del reparto',
      pedidos: vistaSacar(t.van, { nombres: s.nombres, pueblos }),
      motivo: t.motivo,
      avisos: t.avisos,
      confirmar: t.van.length > 1 ? `Sacar ${t.van.length}` : 'Sacar',
    }
  }

  /**
   * ¿Espera una respuesta o está haciendo algo? Entonces la frase que llegue es para acá. No cuentan una
   * tarjeta sin confirmar ni el recordatorio de lo sacado, que aparece solo al abrir.
   */
  const ocupado = () => !!((pregunta && !pregunta.sugerencia && pregunta.tipo !== 'recordatorio') || espera || estado.trabajando)

  /** Una consulta de la charla: mientras corre no entra otra frase. */
  async function ocupar(tarea) {
    poner({ trabajando: true, buscando: true })
    try {
      return await tarea()
    } finally {
      poner({ trabajando: false, buscando: false })
    }
  }

  return {
    suscribir: (f) => { oyentes.add(f); return () => oyentes.delete(f) },
    leer: () => estado,
    tarjetaVista,
    enviar,
    confirmar: () => botonDeTarjeta('confirmar', 'confirmar'),
    cancelar: () => botonDeTarjeta('cancelar', 'cancelar'),
    deshacer: () => { dicho('Deshacer'); return ejecutar({ ...entender(''), accion: 'deshacer' }, { frase: 'deshacer', origen: 'boton' }) },
    ponerMotivo: (motivo) => { if (estado.tarjeta?.tipo === 'sacar') poner({ tarjeta: { ...estado.tarjeta, motivo } }) },
    sumarDudosos,
    recordar,
    alCambiarPantalla,
    idDeshacer: () => ultima?.id || null,
    precargar: leerPueblos,
    salir,
    volver: () => { afuera = false },
    // La charla de las otras pantallas se escribe en la misma conversación.
    dicho,
    decir,
    ocupado,
    ocupar,
  }
}
