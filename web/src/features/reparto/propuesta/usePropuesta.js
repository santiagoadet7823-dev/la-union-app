import { useEffect, useReducer, useRef, useState } from 'react'
import { supabase } from '../../../services/supabase'
import { useAuth } from '../../../context/AuthContext'
import { useTenant } from '../../../context/TenantContext'
import { claveDePropuesta } from './propuesta'

/**
 * LA PROPUESTA DE HOY (plan 63, `propuesta_de_reparto`, db/132).
 *
 * El detalle pesa unos 110 KB y el servidor lo arma una vez por día, así que no acompaña a las relecturas de los
 * pedidos: se pide al cambiar el día o la empresa y al tocar Actualizar. Solo mientras no haya ninguna se vuelve a
 * preguntar en cada relectura. La copia en memoria la deja a la vista sin señal.
 */

// usuario|empresa|día → propuesta. Sólo entran las que existen.
const memoria = new Map()
const enVuelo = new Map() // clave → promesa

// Con estas respuestas la copia deja de valer. Cualquier otro error (sin señal, servidor caído) la deja como está.
const esRechazo = (error) => error?.code === 'PGRST202' || /sin-permiso|sin-empresa/.test(error?.message || '')

function pedir(clave, { dia, idEmpresa, rol }) {
  const pedido = (async () => {
    try {
      // La empresa la manda solo el superadmin: los demás reciben la suya.
      const { data, error } = await supabase.rpc('propuesta_de_reparto', {
        p_dia: dia,
        ...(rol === 'superadmin' ? { p_empresa: idEmpresa } : null),
      })
      if (error) {
        if (esRechazo(error)) memoria.delete(clave)
      } else if (data?.silueta) memoria.set(clave, data)
      else memoria.delete(clave)
    } catch (_) {
      // Sin respuesta: queda la copia.
    } finally {
      enVuelo.delete(clave)
    }
  })()
  enVuelo.set(clave, pedido)
  return pedido
}

/** `leidoAt` es la marca de la última lectura de los pedidos. Devuelve `{ datos, clave, recargar }`. */
export default function usePropuesta({ vista, dia, leidoAt }) {
  const { user, rol, permisos } = useAuth()
  const { idEmpresaActiva, esTodas } = useTenant()
  const idEmpresa = esTodas ? null : idEmpresaActiva
  const clave = claveDePropuesta({ rol, permisos, vista, idUsuario: user?.id, idEmpresa, dia })
  const [vuelta, setVuelta] = useState(0)
  const [, redibujar] = useReducer((n) => n + 1, 0)
  const ultima = useRef({ clave: null, vuelta: 0 })

  useEffect(() => {
    if (!clave) return
    const antes = ultima.current
    ultima.current = { clave, vuelta }
    const aPedido = antes.vuelta !== vuelta
    const otra = antes.clave !== null && antes.clave !== clave
    if (!aPedido && !otra && memoria.has(clave)) return
    const yaPedida = !aPedido && enVuelo.get(clave)
    ;(yaPedida || pedir(clave, { dia, idEmpresa, rol })).then(redibujar)
  }, [clave, vuelta, leidoAt])

  return {
    clave,
    datos: (clave && memoria.get(clave)) || null,
    recargar: () => setVuelta((v) => v + 1),
  }
}
