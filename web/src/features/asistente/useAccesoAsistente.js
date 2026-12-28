/**
 * QUIÉN TIENE EL ASISTENTE, leído una sola vez. `empresas.asistente` (db/131) se pide una vez por
 * empresa para los que dependen de eso (acceso.js), y lo usan el botón flotante, Reparto del día y Mi cuenta.
 */
import { useEffect, useSyncExternalStore } from 'react'
import { useAuth } from '../../context/AuthContext'
import { supabase } from '../../services/supabase'
import { accesoAsistente, CON_ENCENDIDO } from '../reparto/asistente/acceso'

const leido = new Map() // empresa → boolean
const sinLeer = new Set() // falló: cuenta como cerrado hasta que se pueda leer
const pidiendo = new Set()
const oyentes = new Set()

const avisar = () => oyentes.forEach((f) => f())
const suscribir = (f) => { oyentes.add(f); return () => oyentes.delete(f) }

export function anotarEncendido(idEmpresa, valor) {
  leido.set(idEmpresa, valor === true)
  sinLeer.delete(idEmpresa)
  avisar()
}

/** Sólo para las pruebas. */
export function olvidarEncendidos() {
  leido.clear()
  sinLeer.clear()
  pidiendo.clear()
}

function leerEncendido(idEmpresa) {
  if (leido.has(idEmpresa) || pidiendo.has(idEmpresa)) return
  pidiendo.add(idEmpresa)
  Promise.resolve()
    .then(() => supabase.from('empresas').select('asistente').eq('id', idEmpresa).maybeSingle())
    .then(({ data, error }) => {
      if (error) throw error
      anotarEncendido(idEmpresa, data?.asistente === true)
    })
    .catch(() => { sinLeer.add(idEmpresa); avisar() })
    .finally(() => pidiendo.delete(idEmpresa))
}

/** 'real', 'demo', o null mientras todavía no se sabe. */
export function useAccesoAsistente() {
  const { rol, idEmpresa } = useAuth()
  const depende = CON_ENCENDIDO.has(rol)
  const leer = () => (leido.has(idEmpresa) ? leido.get(idEmpresa) : sinLeer.has(idEmpresa) ? false : null)
  const encendido = useSyncExternalStore(suscribir, leer, leer)
  useEffect(() => {
    if (!depende || !idEmpresa) return undefined
    leerEncendido(idEmpresa)
    // Si no se pudo (sin señal), se vuelve a probar cuando la app vuelve a la vista.
    const alVolver = () => { if (document.visibilityState === 'visible') leerEncendido(idEmpresa) }
    document.addEventListener('visibilitychange', alVolver)
    window.addEventListener('online', alVolver)
    return () => {
      document.removeEventListener('visibilitychange', alVolver)
      window.removeEventListener('online', alVolver)
    }
  }, [depende, idEmpresa])
  if (depende && encendido === null) return null
  return accesoAsistente({ rol, encendido })
}
