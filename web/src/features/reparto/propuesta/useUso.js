import { useRef, useState } from 'react'
import { conTimeout } from '../../../lib/conTimeout'
import { ESPERA_RELECTURA_MS } from '../asistente/tiempos'
import { faltanAsignar } from '../etapas'
import {
  aplicarPlan, cuantos, estadoDeRecorridos, fueraDeLaPropuesta, guardarUsado, leerUsado, planDeDeshacer, planDeUso,
  rehacerDeshacer, rehacerPlan, sumarHechos,
} from './propuesta'

/**
 * ELEGIR, CONFIRMAR Y DESHACER. `asignar` y `aplicar` son los mismos que usa la barra de Reparto del día, así que
 * sin señal queda en cola como cualquier asignación.
 *
 * Antes de escribir se releen los pedidos que se van a tocar (`leerPedidos` es la lectura del asistente y `leerAlDia`,
 * la de Reparto del día): la pantalla puede tener 2 minutos y no hay que pisar lo que asignaron desde otro equipo.
 */
export default function useUso({ clave, detalle, filas, nombres, asignar, aplicar, leerAlDia, leerPedidos, onToast }) {
  const [elegidos, setElegidos] = useState({})
  const [confirmando, setConfirmando] = useState(false)
  const [trabajando, setTrabajando] = useState(false)
  const [problema, setProblema] = useState('')
  const [aviso, setAviso] = useState('') // lo que pasó con el último Confirmar o Deshacer
  const [hechos, setHechos] = useState(() => leerUsado(clave))
  const enPantalla = useRef(filas)
  enPantalla.current = filas

  const estado = estadoDeRecorridos(detalle.recorridos, filas)
  const plan = planDeUso(estado, elegidos)
  const enElPlan = plan.reduce((s, t) => s + t.pedidos.length, 0)
  const nombreDe = (id) => nombres.get(id) || 'un repartidor'
  const listaDeNombres = (tandas) => tandas.map((t) => nombreDe(t.idRepartidor)).join(', ')

  const anotar = (lista) => {
    setHechos(lista)
    guardarUsado(clave, lista)
  }

  /** Los pedidos como están ahora en la base; si no contesta a tiempo, como están en la pantalla. */
  async function alDia(pedidos) {
    try {
      const leidos = await conTimeout(
        leerAlDia(() => leerPedidos(pedidos.map((p) => p.id))), ESPERA_RELECTURA_MS, `${ESPERA_RELECTURA_MS}ms al releer`,
      )
      const porId = new Map(leidos.map((x) => [x.id, x]))
      const frescos = pedidos.filter((p) => porId.has(p.id))
        .map((p) => ({ ...p, estado: porId.get(p.id).estado, id_repartidor: porId.get(p.id).id_repartidor || null }))
      // Lo que otro haya cambiado se ve ya, sin esperar la próxima relectura.
      const lista = new Map(enPantalla.current.map((x) => [x.id, x]))
      const cambiados = frescos.filter((p) => lista.has(p.id) && (lista.get(p.id).id_repartidor || null) !== p.id_repartidor)
      if (cambiados.length) aplicar(cambiados)
      return frescos
    } catch (_) {
      const lista = new Map(enPantalla.current.map((x) => [x.id, x]))
      return pedidos.map((p) => lista.get(p.id) || p)
    }
  }

  async function confirmar() {
    if (!plan.length || trabajando) return
    setTrabajando(true)
    setProblema('')
    setAviso('')
    const pensados = plan.flatMap((t) => t.pedidos)
    const frescos = await alDia(pensados)
    const { plan: vigente, conRepartidor, noEstan } = rehacerPlan(plan, frescos)
    const afuera = textoAfuera([
      [conRepartidor, 'ya tenía repartidor', 'ya tenían repartidor'],
      [noEstan, 'ya no está para asignar', 'ya no están para asignar'],
    ])
    if (!vigente.length) {
      setAviso(`No se asignó nada. ${afuera}`)
      setElegidos({})
      setConfirmando(false)
      setTrabajando(false)
      return
    }
    setAviso(afuera)
    const r = await aplicarPlan(vigente, { asignar, aplicar })
    const asignados = r.hechos.reduce((s, h) => s + h.ids.length, 0)
    if (asignados) anotar(sumarHechos(hechos, r.hechos))
    if (r.error) {
      const faltaron = r.pendientes.reduce((s, t) => s + t.pedidos.length, 0)
      setProblema([
        asignados ? `Se asignaron ${cuantos(asignados, 'pedido', 'pedidos')} a ${listaDeNombres(r.hechos)}.` : '',
        `No se asignaron ${cuantos(faltaron, 'pedido', 'pedidos')} de ${listaDeNombres(r.pendientes)}: ${r.error.message || 'no se pudo guardar'}.`,
      ].filter(Boolean).join(' '))
    } else {
      setElegidos({})
      onToast?.(cuantos(asignados, 'pedido asignado', 'pedidos asignados'))
    }
    setConfirmando(false)
    setTrabajando(false)
  }

  async function deshacer() {
    const { pedidos } = planDeDeshacer(hechos, filas)
    if (!pedidos.length || trabajando) return
    setTrabajando(true)
    setProblema('')
    setAviso('')
    const vigente = rehacerDeshacer(pedidos, await alDia(pedidos))
    const afuera = textoAfuera([
      [vigente.cambiaron, 'cambió de repartidor', 'cambiaron de repartidor'],
      [vigente.yaSalieron, 'ya salió', 'ya salieron'],
      [vigente.noEstan, 'ya no está', 'ya no están'],
    ])
    try {
      if (vigente.pedidos.length) {
        aplicar(await asignar(vigente.pedidos, null))
        const hecho = `${cuantos(vigente.pedidos.length, 'pedido quedó', 'pedidos quedaron')} sin repartidor`
        setAviso([`Deshecho: ${hecho}.`, afuera].filter(Boolean).join(' '))
        onToast?.(hecho)
      } else setAviso(`No se deshizo nada. ${afuera}`)
      anotar([])
    } catch (e) {
      setProblema(`No se pudo deshacer: ${e?.message || 'no se pudo guardar'}.`)
    }
    setTrabajando(false)
  }

  return {
    estado,
    plan,
    enElPlan,
    quedan: faltanAsignar(filas).length - enElPlan,
    hayLibres: estado.some((r) => r.libres.length),
    fuera: fueraDeLaPropuesta(detalle, filas),
    deshacible: planDeDeshacer(hechos, filas),
    elegidos,
    elegir: (numero, idRepartidor) => setElegidos((e) => ({ ...e, [numero]: idRepartidor })),
    confirmando,
    pedirConfirmacion: () => { setProblema(''); setConfirmando(true) },
    volver: () => setConfirmando(false),
    confirmar,
    deshacer,
    trabajando,
    problema,
    aviso,
    nombreDe,
  }
}

/** '2 pedidos ya tenían repartidor y no se tocaron.' por cada motivo que dejó alguno afuera. */
function textoAfuera(motivos) {
  return motivos.filter(([n]) => n > 0)
    .map(([n, uno, varios]) => `${cuantos(n, `pedido ${uno} y no se tocó`, `pedidos ${varios} y no se tocaron`)}.`)
    .join(' ')
}
