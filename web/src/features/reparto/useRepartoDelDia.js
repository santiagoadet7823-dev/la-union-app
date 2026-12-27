import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { supabase } from '../../services/supabase'
import { useAuth } from '../../context/AuthContext'
import { useTenant } from '../../context/TenantContext'
import { cambiosPendientesDe, EVENTO_CUARENTENA } from '../../services/sync/writeQueue'
import { esFalloDeRed } from '../../lib/erroresAuth'
import { codigoVendedorErp } from '../../lib/asciiPedidos'
import { hoyStr } from '../../lib/format'
import { mapComercio } from '../pedidos/usePedidos'
import {
  ELEGIBLES_REPARTO, faltanAsignar, filtroDelDia, filtroEntreDias, mapaDeAsignaciones,
  rangoAtrasados, sumarDias, superponerAsignaciones,
} from './etapas'

/**
 * LOS PEDIDOS DE UN DÍA DE REPARTO (plan 58, paso 2).
 *
 * 🔴 Lo asignado sin señal no puede "volver atrás" cuando la pantalla se relee. Por eso toda lectura
 * pasa por `leerAlDia`, que le pone encima lo que estaba en la cola al empezar, lo que sigue en la
 * cola al terminar y lo hecho en esta pantalla mientras tanto (la cola puede haberlo subido y borrado
 * con la base ya leída).
 */

const PAGINA = 1000
const MAX_PAGINAS = 20
const CADA_MS = 120000
const TOPE_ANOTADOS = 200
const SIN_CERRAR = ['Pendiente', 'En camino', 'No entregado']

const SELECT = `
  id, numero, estado, id_repartidor, id_vendedor, id_cliente, fecha_entrega, created_at, exportado_ts,
  cliente:clientes!pedidos_id_cliente_fkey ( codigo, nombre_comercio, localidad, lat, lng, exportado_ts, zona:zonas ( id, numero, abrev, nombre ) ),
  vendedor:perfiles!pedidos_id_vendedor_fkey ( nombre, codigo_erp, numero ),
  repartidor:perfiles!pedidos_id_repartidor_fkey ( id, nombre )
`

// En memoria: volver a un día ya visto lo muestra al instante, también sin señal. Las claves llevan
// usuario y empresa para que otra sesión en el mismo equipo no vea lo ajeno.
const memoria = new Map() // usuario|empresa|día → { filas, leidoAt, error }
const conteos = new Map() // usuario|empresa|hoy → { manana, atrasados }

const anotarConteo = (clave, campo, valor) => conteos.set(clave, { ...conteos.get(clave), [campo]: valor })

function mapFila(p) {
  const { cliente, vendedor, ...fila } = p
  return {
    ...fila,
    comercio: mapComercio(cliente),
    zona: cliente?.zona || null,
    nombreVendedor: vendedor?.nombre || null,
    codigoVendedor: codigoVendedorErp(vendedor),
  }
}

/** `sel`: `{ dia }`, o el rango `{ desde, hasta }` de los atrasados. */
function consulta(columnas, opciones, idEmpresa, sel) {
  const q = supabase.from('pedidos').select(columnas, opciones).eq('id_empresa', idEmpresa)
  return sel.dia
    ? q.neq('estado', 'Anulado').neq('estado', 'Sin pedido').or(filtroDelDia(sel.dia))
    : q.in('estado', SIN_CERRAR).or(filtroEntreDias(sel.desde, sel.hasta))
}

async function leerPaginas(armar) {
  const filas = []
  for (let v = 0; v < MAX_PAGINAS; v++) {
    const { data, error } = await armar()
      .order('created_at', { ascending: true })
      .order('id', { ascending: true }) // orden total: sin él, dos páginas pueden repetir o saltear
      .range(v * PAGINA, v * PAGINA + PAGINA - 1)
    if (error) throw error
    filas.push(...(data || []))
    if (!data || data.length < PAGINA) break
  }
  return filas
}

async function contar(armar) {
  const { count, error } = await armar('id', { count: 'exact', head: true })
  if (error) throw error
  return count || 0
}

async function contarFaltan(idEmpresa, dia, pendientes) {
  const elegibles = (columnas, opciones) => consulta(columnas, opciones, idEmpresa, { dia }).in('estado', ELEGIBLES_REPARTO)
  const mapa = mapaDeAsignaciones(pendientes)
  if (!mapa.size) return contar((c, o) => elegibles(c, o).is('id_repartidor', null))
  // Hay asignaciones sin subir: la base no las sabe todavía, así que se cuentan ids y se corrige acá.
  const faltan = new Set((await leerPaginas(() => elegibles('id').is('id_repartidor', null))).map((p) => p.id))
  const sacados = [...mapa].filter(([, idRepartidor]) => !idRepartidor).map(([id]) => id)
  for (let i = 0; i < sacados.length; i += 100) {
    const { data, error } = await elegibles('id').in('id', sacados.slice(i, i + 100))
    if (error) throw error
    for (const p of data || []) faltan.add(p.id)
  }
  for (const [id, idRepartidor] of mapa) if (idRepartidor) faltan.delete(id)
  return faltan.size
}

// Si la empresa tiene abierto el asistente, en memoria: sin señal vale lo último leído.
const asistenteDe = new Map()

/**
 * El día de arranque de la empresa (null si no está cargado, undefined si no se pudo leer). De paso
 * anota si tiene el asistente abierto.
 */
async function leerRepartoDesde(idEmpresa) {
  const pedir = (columnas) => supabase.from('empresas').select(columnas).eq('id', idEmpresa).maybeSingle()
  let { data, error } = await pedir('reparto_desde, asistente')
  // Sin la columna `asistente` (db/131) falla la consulta entera: el arranque se pide solo.
  if (error && !esFalloDeRed(error)) ({ data, error } = await pedir('reparto_desde'))
  if (error) return undefined
  asistenteDe.set(idEmpresa, data?.asistente === true)
  return data?.reparto_desde ? String(data.reparto_desde).slice(0, 10) : null
}

/** @param {string} vista  'hoy' | 'manana' | 'atrasados' | 'YYYY-MM-DD' */
export default function useRepartoDelDia(vista) {
  const { user } = useAuth()
  const { idEmpresaActiva, esTodas } = useTenant()
  const idEmpresa = esTodas ? null : idEmpresaActiva
  // Se calcula en cada dibujo: la pantalla puede quedar abierta a medianoche.
  const hoy = hoyStr()
  const manana = sumarDias(hoy, 1)
  const dia = vista === 'hoy' ? hoy : vista === 'manana' ? manana : vista === 'atrasados' ? null : vista
  const prefijo = `${user?.id || ''}|${idEmpresa}|`
  const clave = prefijo + (dia || `atrasados:${hoy}`)

  const [ciclo, setCiclo] = useState(0)
  const [actualizando, setActualizando] = useState(false)
  const [, redibujar] = useReducer((n) => n + 1, 0)
  const aMano = useRef(false)
  const enPantalla = useRef({ n: 0, cambios: [] })
  const desdeDe = useRef(new Map()) // empresa → reparto_desde

  const guardar = (k, entrada) => {
    memoria.set(k, entrada)
    if (!entrada.filas) return
    if (k === prefijo + manana) anotarConteo(prefijo + hoy, 'manana', faltanAsignar(entrada.filas).length)
    if (k === `${prefijo}atrasados:${hoy}`) anotarConteo(prefijo + hoy, 'atrasados', entrada.filas.length)
  }

  const anotar = (cambio) => {
    const r = enPantalla.current
    r.cambios.push({ ...cambio, n: ++r.n })
    if (r.cambios.length > TOPE_ANOTADOS) r.cambios.shift()
  }

  // Un cambio de esta pantalla vale para todos los días que estén en memoria.
  const reescribir = (transformar) => {
    for (const [k, entrada] of memoria) {
      if (!k.startsWith(prefijo) || !entrada.filas) continue
      const filas = transformar(entrada.filas)
      if (filas !== entrada.filas) guardar(k, { ...entrada, filas })
    }
    redibujar()
  }

  /** Aplica el repartidor de estas filas, sin releer (regla 60). */
  const aplicar = (filas) => {
    const porRepartidor = new Map()
    for (const p of filas) {
      const id = p.id_repartidor || null
      if (!porRepartidor.has(id)) porRepartidor.set(id, [])
      porRepartidor.get(id).push(p.id)
    }
    const cambios = [...porRepartidor].map(([id, ids]) => ({ ids, payload: { id_repartidor: id } }))
    cambios.forEach(anotar)
    reescribir((lista) => superponerAsignaciones(lista, cambios))
  }

  /** Saca un pedido anulado o borrado. */
  const quitar = (id) => {
    anotar({ quitar: id })
    reescribir((lista) => (lista.some((p) => p.id === id) ? lista.filter((p) => p.id !== id) : lista))
  }

  const leerAlDia = useCallback(async (leer) => {
    const marca = enPantalla.current.n
    const antes = await cambiosPendientesDe('pedidos')
    const filas = await leer()
    const despues = await cambiosPendientesDe('pedidos')
    const cambios = [...antes, ...despues, ...enPantalla.current.cambios.filter((c) => c.n > marca)]
    const sacados = new Set(cambios.flatMap((c) => (c.quitar ? [c.quitar] : c.payload?.estado === 'Anulado' ? c.ids : [])))
    const puestos = superponerAsignaciones(filas, cambios)
    return sacados.size ? puestos.filter((p) => !sacados.has(p.id)) : puestos
  }, [])

  const recargar = useCallback(() => { aMano.current = true; setCiclo((n) => n + 1) }, [])

  useEffect(() => {
    if (!idEmpresa) return undefined
    let vivo = true // una respuesta de otro día u otra empresa no pisa a la nueva
    setActualizando(aMano.current)
    aMano.current = false
    ;(async () => {
      const pendientes = await cambiosPendientesDe('pedidos')
      if (!vivo) return
      const previa = memoria.get(clave)
      if (previa?.filas) {
        guardar(clave, { ...previa, filas: superponerAsignaciones(previa.filas, pendientes) })
        redibujar()
      }

      // Los conteos de los botones van aparte: si fallan, queda el último y la lista no espera.
      const contado = (campo) => (n) => { if (vivo) { anotarConteo(prefijo + hoy, campo, n); redibujar() } }
      if (dia !== manana) contarFaltan(idEmpresa, manana, pendientes).then(contado('manana')).catch(() => {})

      // Se lee una vez por empresa; si falla se toma como vacío y se vuelve a probar en la próxima.
      const arranque = desdeDe.current.has(idEmpresa)
        ? Promise.resolve(desdeDe.current.get(idEmpresa))
        : leerRepartoDesde(idEmpresa).then((desde) => {
          if (desde !== undefined) desdeDe.current.set(idEmpresa, desde)
          if (vivo) redibujar()
          return desde
        })
      if (dia) {
        arranque.then((desde) => {
          const rango = rangoAtrasados(desde, hoy)
          if (vivo && rango) return contar((c, o) => consulta(c, o, idEmpresa, rango)).then(contado('atrasados'))
          return null
        }).catch(() => {})
      }

      try {
        const sel = dia ? { dia } : rangoAtrasados(await arranque, hoy)
        const filas = sel ? await leerAlDia(async () => (await leerPaginas(() => consulta(SELECT, undefined, idEmpresa, sel))).map(mapFila)) : []
        if (!vivo) return
        guardar(clave, { filas, leidoAt: Date.now(), error: null })
      } catch (error) {
        if (!vivo) return
        // Se conserva lo que había, con la hora de la última lectura buena.
        guardar(clave, { filas: null, leidoAt: null, ...memoria.get(clave), error })
      }
      setActualizando(false)
      redibujar()
    })()
    return () => { vivo = false }
  }, [clave, ciclo])

  useEffect(() => {
    const releer = () => setCiclo((n) => n + 1)
    const siSeVe = () => { if (document.visibilityState === 'visible') releer() }
    const onCuarentena = (ev) => { if (ev?.detail?.table === 'pedidos') releer() }
    const cada = setInterval(siSeVe, CADA_MS)
    document.addEventListener('visibilitychange', siSeVe)
    window.addEventListener(EVENTO_CUARENTENA, onCuarentena)
    return () => {
      clearInterval(cada)
      document.removeEventListener('visibilitychange', siSeVe)
      window.removeEventListener(EVENTO_CUARENTENA, onCuarentena)
    }
  }, [])

  const entrada = idEmpresa ? memoria.get(clave) : null
  const conteo = (idEmpresa && conteos.get(prefijo + hoy)) || {}

  return {
    hoy,
    dia,
    rango: rangoAtrasados(desdeDe.current.get(idEmpresa), hoy),
    repartoDesde: desdeDe.current.get(idEmpresa),
    asistente: asistenteDe.get(idEmpresa) === true,
    filas: entrada?.filas || null,
    error: entrada?.error || null,
    leidoAt: entrada?.leidoAt || null,
    actualizando,
    faltanManana: conteo.manana ?? null,
    atrasados: conteo.atrasados ?? null,
    recargar,
    aplicar,
    quitar,
    leerAlDia,
  }
}
