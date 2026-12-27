import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../services/supabase'
import { useTenant } from '../../context/TenantContext'
import { SELECT_COMPROBANTE, SELECT_NOVEDAD } from '../repartidor/novedades'
import { diaDeReparto, sumarDias } from '../reparto/etapas'

/**
 * LO QUE HIZO EL REPARTO EN UN RANGO DE DÍAS (plan 55, 06/12/2026).
 *
 * 🩸 Hasta el plan 55 Reportes no leía NADA del repartidor: el informe es GPS más pedidos TOMADOS por
 * vendedor, filtrados por `created_at`. Medido el 06/12: repartidor3 con 37 entregas en 30 días y ni
 * una en pantalla. Acá se lee lo que el repartidor guarda: `pedidos` (estado, `ts_entregado`),
 * `pedido_items` (faltantes), `entrega_comprobantes` y `entrega_novedades`.
 *
 * El DÍA de un pedido del reparto es el de la entrega si se entregó; si no, el de `diaDeReparto`
 * (la fecha de entrega pedida o, sin ella, el día siguiente al de toma; plan 58). La base usa la misma
 * en `dia_de_reparto` (db/130), con la que cuenta `wa_entregas_reparto`.
 *
 * 🔴 `.eq('id_empresa')` explícito por lo mismo que `usePedidosDelDia`: RLS no filtra al superadmin.
 */
const TZ_OFFSET_MS = 3 * 3600 * 1000 // Salta, UTC−3 sin horario de verano
const diaLocal = (ts) => (ts ? new Date(new Date(ts).getTime() - TZ_OFFSET_MS).toISOString().slice(0, 10) : null)
export const diaDelPedido = (p) => diaLocal(p.ts_entregado) || diaDeReparto(p)

const inicioDia = (s) => { const [a, m, d] = s.split('-').map(Number); return new Date(a, m - 1, d).toISOString() }
const finDia = (s) => { const [a, m, d] = s.split('-').map(Number); return new Date(a, m - 1, d + 1).toISOString() }

async function enLotes(ids, fn, tam = 150) {
  const out = []
  for (let i = 0; i < ids.length; i += tam) {
    const { data, error } = await fn(ids.slice(i, i + tam))
    if (error) throw error
    out.push(...(data || []))
  }
  return out
}

export function useReparto(desde, hasta) {
  const { idEmpresaActiva, esTodas } = useTenant()
  const [estado, setEstado] = useState({ pedidos: [], cargando: true, error: null, sinTablas: false })
  const [vuelta, setVuelta] = useState(0)
  const recargar = useCallback(() => setVuelta((v) => v + 1), [])

  useEffect(() => {
    if (!desde || !hasta || !idEmpresaActiva) return
    let vivo = true
    setEstado((e) => ({ ...e, cargando: true, error: null }))
    ;(async () => {
      try {
        const t0 = inicioDia(desde)
        const t1 = finDia(hasta)
        const tomaDesde = inicioDia(sumarDias(desde, -1)) // lo sin fecha es del día siguiente al de toma
        // Traer de más (por cualquiera de las tres fechas) y decidir el día acá, con la regla de arriba.
        const filas = []
        for (let pag = 0; pag < 20; pag++) {
          let q = supabase.from('pedidos')
            .select('id, numero, estado, monto_total, fecha_entrega, ts_en_camino, ts_entregado, created_at, id_repartidor, erp_total, cliente:clientes!pedidos_id_cliente_fkey ( codigo, nombre_comercio ), repartidor:perfiles!pedidos_id_repartidor_fkey ( nombre )')
            .not('id_repartidor', 'is', null)
            .neq('estado', 'Anulado')
            .or(`and(ts_entregado.gte.${t0},ts_entregado.lt.${t1}),and(fecha_entrega.gte.${desde},fecha_entrega.lte.${hasta}),and(created_at.gte.${tomaDesde},created_at.lt.${t1})`)
            .order('id')
            .range(pag * 1000, pag * 1000 + 999)
          if (!esTodas) q = q.eq('id_empresa', idEmpresaActiva)
          const { data, error } = await q
          if (error) throw error
          filas.push(...(data || []))
          if (!data || data.length < 1000) break
        }
        const pedidos = filas.filter((p) => { const d = diaDelPedido(p); return d >= desde && d <= hasta })
        const ids = pedidos.map((p) => p.id)

        let sinTablas = false
        const [items, comps, novs] = await Promise.all([
          enLotes(ids, (l) => supabase.from('pedido_items').select('id_pedido, descripcion, cantidad, cantidad_entregada, motivo_faltante').in('id_pedido', l).not('cantidad_entregada', 'is', null)),
          enLotes(ids, (l) => supabase.from('entrega_comprobantes').select(SELECT_COMPROBANTE).in('id_pedido', l)).catch(() => { sinTablas = true; return [] }),
          enLotes(ids, (l) => supabase.from('entrega_novedades').select(SELECT_NOVEDAD).in('id_pedido', l)).catch(() => { sinTablas = true; return [] }),
        ])
        const agrupar = (lista) => lista.reduce((m, x) => { (m[x.id_pedido] ||= []).push(x); return m }, {})
        const faltPor = agrupar(items.filter((i) => Number(i.cantidad_entregada) < Number(i.cantidad)))
        const compPor = agrupar(comps)
        const novPor = agrupar(novs)
        const enriquecidos = pedidos.map((p) => ({
          ...p,
          dia: diaDelPedido(p),
          faltantes: faltPor[p.id] || [],
          comprobantes: compPor[p.id] || [],
          novedades: (novPor[p.id] || []).sort((a, b) => a.created_at.localeCompare(b.created_at)),
        }))
        if (vivo) setEstado({ pedidos: enriquecidos, cargando: false, error: null, sinTablas })
      } catch (e) {
        if (vivo) setEstado({ pedidos: [], cargando: false, error: e?.message || String(e), sinTablas: false })
      }
    })()
    return () => { vivo = false }
  }, [desde, hasta, idEmpresaActiva, esTodas, vuelta])

  return { ...estado, recargar }
}

/** Resumen por repartidor, con los mismos conteos que `wa_entregas_reparto`. */
export function resumirPorRepartidor(pedidos) {
  const m = new Map()
  for (const p of pedidos) {
    const k = p.id_repartidor
    if (!m.has(k)) m.set(k, { id: k, nombre: p.repartidor?.nombre || '—', asignados: 0, entregados: 0, noEntregados: 0, pendientes: 0, conFaltante: 0, conComprobante: 0, sinComprobante: 0, novedades: 0, graves: 0 })
    const r = m.get(k)
    r.asignados++
    if (p.estado === 'Entregado') {
      r.entregados++
      if (p.comprobantes.some((c) => c.foto)) r.conComprobante++
      else r.sinComprobante++
    } else if (p.estado === 'No entregado') r.noEntregados++
    else r.pendientes++
    if (p.faltantes.length) r.conFaltante++
    r.novedades += p.novedades.length
    r.graves += p.novedades.filter((n) => n.grave).length
  }
  return [...m.values()].sort((a, b) => b.entregados - a.entregados || a.nombre.localeCompare(b.nombre))
}
