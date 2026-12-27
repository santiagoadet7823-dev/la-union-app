/**
 * QUÉ SE VE EN CADA MOMENTO DE LA DEMOSTRACIÓN. Función pura de (escena, milisegundos, hoy): pausar
 * o saltar de escena es pedir otro cuadro. Usa `entender` y los mismos planes y textos que lo real.
 */
import { sumarDias } from '../etapas'
import {
  cuandoEs, diaLargo, lineasRecordatorio, pendientesDeRecordar, planAsignar, planSacar, sacadosDelDia, textoAsignado,
  textoMostrar, textoRecordatorio, textoSacado, vistaAsignar, vistaSacar,
} from './cambios'
import { entender } from './entender'
import { DURACION_ESCENA_MS, ESCENAS, PEDIDOS_DEMO, PEDIDOS_DIA_SIGUIENTE, PUEBLOS_DEMO, REPARTIDORES_DEMO } from './guionDemo'
import { pasaFiltro, textoFiltro } from './lugares'

const EMPIEZA_A_ESCRIBIR = 900
const POR_LETRA = 55
const HASTA_ENVIAR = 600
const HASTA_CONTESTAR = 700
const PARA_LEER = 2800
const APRETADO = 600

const nombres = new Map(REPARTIDORES_DEMO.map((r) => [r.id, r.nombre]))
const pueblos = PUEBLOS_DEMO

/** El momento de cada paso de una escena con frase escrita. */
function tiempos(frase) {
  const enviada = EMPIEZA_A_ESCRIBIR + frase.length * POR_LETRA + HASTA_ENVIAR
  const contestada = enviada + HASTA_CONTESTAR
  const apretada = contestada + PARA_LEER
  return { enviada, contestada, apretada, hecha: apretada + APRETADO }
}

const contextoDe = (filas, hoy) => ({ filas, pueblos, repartidores: REPARTIDORES_DEMO, hoy })
const asignados = (filas, cambian, idRepartidor) => {
  const ids = new Set(cambian.map((p) => p.id))
  return filas.map((p) => (ids.has(p.id) ? { ...p, id_repartidor: idRepartidor } : p))
}

/**
 * Cada escena recibe cómo quedó la anterior y devuelve `en(ms)` (lo que se ve) y `queda` (con qué
 * sigue la que viene).
 */
const ARMADORES = {
  mostrar(mundo, { frase }) {
    const e = entender(frase, contextoDe(mundo.filas, mundo.hoy))
    const visibles = mundo.filas.filter((p) => pasaFiltro(p, e.filtro, pueblos))
    const filtro = { criterios: e.filtro, texto: textoFiltro(e.filtro, nombres) }
    const t = tiempos(frase)
    return {
      queda: { ...mundo, filtro },
      en: (ms, m) => {
        if (ms < t.contestada) return {}
        m.push({ de: 'asistente', texto: textoMostrar(visibles, e.filtro, cuandoEs(mundo.hoy), nombres) })
        return { filtro }
      },
    }
  },

  sacar(mundo, { frase }) {
    const e = entender(frase, contextoDe(mundo.filas, mundo.hoy))
    const plan = planSacar(mundo.filas.filter((p) => e.pedidos.includes(p.id)))
    const filas = asignados(mundo.filas, plan.van, null)
    const quitados = plan.van.map((p) => ({ id_pedido: p.id, dia: mundo.hoy, motivo: e.motivo, quitado_ts: mundo.hoy }))
    const tarjeta = {
      tipo: 'sacar',
      titulo: 'Sacar del reparto',
      pedidos: vistaSacar(plan.van, { nombres, pueblos }),
      motivo: e.motivo,
      confirmar: 'Sacar',
    }
    const t = tiempos(frase)
    return {
      queda: { ...mundo, filas, quitados },
      en: (ms, m) => {
        if (ms < t.contestada) return {}
        if (ms < t.hecha) return { tarjeta, pulsado: ms >= t.apretada }
        m.push({ de: 'asistente', texto: textoSacado(plan.van, `del ${diaLargo(mundo.hoy)}`) })
        return { filas, quitados, cambiados: plan.van.map((p) => p.id) }
      },
    }
  },

  asignar(mundo, { frase }) {
    const e = entender(frase, contextoDe(mundo.filas, mundo.hoy))
    const elegidas = mundo.filas.filter((p) => pasaFiltro(p, e.filtro, pueblos))
    const plan = planAsignar(elegidas, e.destino, sacadosDelDia(mundo.quitados, mundo.filas, mundo.hoy))
    const nombre = nombres.get(e.destino)
    const tarjeta = { tipo: 'asignar', ...vistaAsignar(plan, { destino: e.destino, nombre, pueblos }) }
    const filas = asignados(mundo.filas, plan.cambian, e.destino)
    const t = tiempos(frase)
    return {
      queda: { ...mundo, filas },
      en: (ms, m) => {
        if (ms < t.contestada) return {}
        if (ms < t.hecha) return { tarjeta, pulsado: ms >= t.apretada }
        m.push({ de: 'asistente', texto: textoAsignado(plan.cambian.length, e.destino, nombre) })
        return { filas, cambiados: plan.cambian.map((p) => p.id) }
      },
    }
  },

  recordar(mundo) {
    const hoy = sumarDias(mundo.hoy, 1)
    const pendientes = pendientesDeRecordar(mundo.quitados, mundo.filas, hoy)
    const base = pendientes.map((x) => x.pedido)
    const elegido = REPARTIDORES_DEMO[0]
    const plan = planAsignar(base, elegido.id)
    const tarjeta = { tipo: 'asignar', ...vistaAsignar(plan, { destino: elegido.id, nombre: elegido.nombre, pueblos }) }
    const aviso = {
      de: 'asistente',
      texto: textoRecordatorio(pendientes, hoy),
      lineas: [...lineasRecordatorio(pendientes, pueblos), '¿A quién se lo asigno?'],
      opciones: [...REPARTIDORES_DEMO.map((r) => ({ etiqueta: r.nombre })), { etiqueta: 'Más tarde' }],
    }
    const avisa = 1200
    const toca = avisa + 3400
    const contesta = toca + APRETADO
    const aprieta = contesta + PARA_LEER
    const hecho = aprieta + APRETADO
    const filas = PEDIDOS_DIA_SIGUIENTE
    return {
      queda: mundo,
      en: (ms, m) => {
        const vista = { dia: hoy, filas, filtro: null, quitados: [] }
        if (ms < avisa) return vista
        m.push(aviso)
        if (ms < toca) return vista
        if (ms < contesta) return { ...vista, destacada: elegido.nombre }
        m.push({ de: 'persona', texto: elegido.nombre })
        if (ms < hecho) return { ...vista, tarjeta, pulsado: ms >= aprieta }
        m.push({ de: 'asistente', texto: textoAsignado(plan.cambian.length, elegido.id, elegido.nombre) })
        return vista
      },
    }
  },
}

/** El cuadro a dibujar: la lista, la conversación, la tarjeta y lo que se está escribiendo. */
export function cuadroDemo(indice, ms, hoy) {
  let mundo = { hoy, filas: PEDIDOS_DEMO, filtro: null, quitados: [] }
  let armada = null
  for (let i = 0; i <= indice; i++) {
    armada = ARMADORES[ESCENAS[i].accion](mundo, ESCENAS[i])
    if (i < indice) mundo = armada.queda
  }
  const { frase } = ESCENAS[indice]
  const mensajes = []
  let escrito = ''
  if (frase) {
    const t = tiempos(frase)
    if (ms >= t.enviada) mensajes.push({ de: 'persona', texto: frase })
    else if (ms >= EMPIEZA_A_ESCRIBIR) escrito = frase.slice(0, Math.floor((ms - EMPIEZA_A_ESCRIBIR) / POR_LETRA))
  }
  const cambios = armada.en(ms, mensajes)
  const cuadro = { dia: hoy, filtro: mundo.filtro, filas: mundo.filas, quitados: mundo.quitados, cambiados: [], ...cambios }
  return {
    dia: cuadro.dia,
    filtro: cuadro.filtro?.texto || null,
    filas: cuadro.filtro ? cuadro.filas.filter((p) => pasaFiltro(p, cuadro.filtro.criterios, pueblos)) : cuadro.filas,
    sacados: sacadosDelDia(cuadro.quitados, cuadro.filas, cuadro.dia),
    cambiados: new Set(cuadro.cambiados),
    nombres,
    mensajes: mensajes.map((m, i) => ({ id: i + 1, ...m })),
    tarjeta: cuadro.tarjeta || null,
    pulsado: !!cuadro.pulsado,
    destacada: cuadro.destacada || null,
    escrito,
  }
}

/** El último cuadro de la escena: es lo que se muestra sin animación. */
export const finalDe = (indice, hoy) => cuadroDemo(indice, DURACION_ESCENA_MS, hoy)
