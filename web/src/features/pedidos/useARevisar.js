import { useEffect, useState } from 'react'
import { supabase } from '../../services/supabase'

/**
 * Pedidos que la vista `pedidos_a_revisar` (db/126) marca: el total no coincide con los renglones, o hay un
 * renglón sin producto.
 *
 * La vista suma los renglones de cada pedido que se puede ver. Sobre una copia de la base (26/12/2026, como
 * admin): todo el historial, 1,7 s; 30 días, 0,8 s. Por eso se lee una vez por empresa cada 10 minutos,
 * acotada a 90 días, y no con cada refresco de la lista. Si no responde, la pantalla sigue igual.
 */
export const DIAS_A_REVISAR = 90
const VIGENCIA_MS = 10 * 60000
const VACIO = new Map()
let guardado = null // { clave, ts, promesa }

function leer(clave, idEmpresa, esTodas) {
  if (guardado?.clave === clave && Date.now() - guardado.ts < VIGENCIA_MS) return guardado.promesa
  let q = supabase.from('pedidos_a_revisar').select('id_pedido, motivo, created_at')
    .gte('created_at', new Date(Date.now() - DIAS_A_REVISAR * 86400000).toISOString())
    .limit(500)
  if (!esTodas) q = q.eq('id_empresa', idEmpresa)
  const promesa = Promise.resolve(q).then(({ data, error }) => {
    if (error) throw error
    const porPedido = new Map()
    for (const f of data || []) {
      const fila = porPedido.get(f.id_pedido) || { motivos: [], created_at: f.created_at }
      fila.motivos.push(f.motivo)
      porPedido.set(f.id_pedido, fila)
    }
    return porPedido
  })
  guardado = { clave, ts: Date.now(), promesa }
  promesa.catch(() => { if (guardado?.promesa === promesa) guardado = null })
  return promesa
}

/** @returns {Map<string, {motivos: string[], created_at: string}>} id de pedido → por qué revisarlo */
export function useARevisar({ idEmpresa, esTodas, userId }) {
  const [porPedido, setPorPedido] = useState(VACIO)
  useEffect(() => {
    if (!idEmpresa) return
    let vivo = true
    setPorPedido(VACIO)
    leer(`${userId}|${idEmpresa}`, idEmpresa, esTodas).then(
      (m) => { if (vivo) setPorPedido(m) },
      (e) => console.warn('[pedidos] no se pudo leer pedidos_a_revisar:', e?.message || e),
    )
    return () => { vivo = false }
  }, [idEmpresa, esTodas, userId])
  return porPedido
}
