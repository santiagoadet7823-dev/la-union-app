import { useEffect, useReducer, useRef, useState } from 'react'
import { hoyStr } from '../../../lib/format'
import { DIAS_ATRASADOS, sumarDias } from '../etapas'
import { superponerQuitados } from './cambios'
import { anotarQuitados, leerQuitados, marcarDeshechos, quitadosEnCola } from './datos'

// En memoria: al volver a la pantalla sin señal se sigue viendo lo que estaba sacado.
const memoria = new Map() // empresa → renglones

/**
 * LOS PEDIDOS SACADOS DEL REPARTO. Como `leerAlDia`: a lo leído se le pone encima lo que está en la
 * cola y lo hecho en esta pantalla mientras se leía.
 *
 * Con `activo` en false no lee nada. `marca` cambia cuando la lista de pedidos se relee, y ahí se
 * releen también.
 */
export default function useQuitados(idEmpresa, activo, dia, marca) {
  const [, redibujar] = useReducer((n) => n + 1, 0)
  const [leida, setLeida] = useState(null) // de qué empresa ya hubo una lectura
  const hechos = useRef([]) // { n, altas, cambios }
  const n = useRef(0)

  const tope = sumarDias(hoyStr(), -DIAS_ATRASADOS)
  const desde = dia && dia < tope ? dia : tope

  useEffect(() => {
    if (!idEmpresa || !activo) return undefined
    let vivo = true
    ;(async () => {
      const marcaLocal = n.current
      const antes = await quitadosEnCola(idEmpresa)
      let leidos = null
      try {
        leidos = await leerQuitados(idEmpresa, desde)
      } catch (_) { /* sin señal: queda lo que había, más lo de la cola */ }
      const despues = await quitadosEnCola(idEmpresa)
      const tandas = [antes, despues, ...hechos.current.filter((h) => h.n > marcaLocal)]
      memoria.set(idEmpresa, superponerQuitados(
        leidos || memoria.get(idEmpresa) || [],
        tandas.flatMap((t) => t.altas),
        tandas.flatMap((t) => t.cambios),
      ))
      if (!vivo) return
      setLeida(idEmpresa)
      redibujar()
    })()
    return () => { vivo = false }
  }, [idEmpresa, activo, desde, marca])

  function aplicar(altas, cambios) {
    hechos.current.push({ n: ++n.current, altas, cambios })
    memoria.set(idEmpresa, superponerQuitados(memoria.get(idEmpresa) || [], altas, cambios))
    redibujar()
  }

  return {
    filas: (activo && memoria.get(idEmpresa)) || [],
    cargado: !!activo && leida === idEmpresa,
    async agregar(filas) {
      await anotarQuitados(filas)
      aplicar(filas, [])
    },
    async deshacer(ids) {
      const ts = new Date().toISOString()
      await marcarDeshechos(ids, ts)
      aplicar([], [{ ids, payload: { deshecho_ts: ts } }])
    },
  }
}
