import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, hasSupabase } from '../services/supabase'
import { useAuth } from '../context/AuthContext'
import { useTenant, TODAS } from '../context/TenantContext'

/**
 * Incidentes abiertos del equipo (`alertas_equipo`): quién dejó de reportar y quién lleva demasiado
 * tiempo en el mismo lugar. Los abre y los cierra la Edge Function `alertas-equipo` (cron cada
 * 10 min); acá SOLO se leen y se marcan como vistos.
 *
 * Por qué existe esta pantalla si ya hay push: **una PWA de escritorio no recibe FCM.** Haría falta
 * web-push con VAPID y service worker, que es otro canal entero. El admin que trabaja en la PC se
 * enteraría de todo esto solo si alguien le presta un teléfono. Así que el push es el aviso y esto
 * es el registro — y el registro tiene que estar en las dos plataformas.
 *
 * RLS ya recorta por empresa (`alertas_sel`), pero igual va el `.eq('id_empresa')` explícito: para
 * el superadmin la policy NO filtra nada (ve todos los tenants por diseño) y sin el filtro se le
 * mezclarían los incidentes de todas las empresas en la misma campanita.
 *
 * La empresa sale de `useTenant()` (es lectura, regla 32): la campanita sigue al selector igual que el
 * mapa y que los push (db/121). Hasta el 24/12/2026 quedaba fija en la empresa propia del superadmin.
 */
const REFRESH_MS = 60000

export default function useAlertasEquipo() {
  const { user, rol } = useAuth()
  const { idEmpresaActiva } = useTenant()
  // Solo los roles que supervisan tienen policy de lectura. Sin esta guarda, un vendedor dispararía
  // una consulta cada minuto que RLS le devuelve vacía siempre.
  const puedeVer = rol === 'admin' || rol === 'encargado' || rol === 'superadmin'
  const [alertas, setAlertas] = useState([])
  const [error, setError] = useState(null)
  // La empresa elegida AHORA, para descartar una respuesta que salió antes del cambio de empresa.
  const elegida = useRef(idEmpresaActiva)
  elegida.current = idEmpresaActiva

  const recargar = useCallback(async () => {
    // `null` es "todavía no cargó", no "todas": sin esta guarda el superadmin vería un instante los
    // avisos de todas las empresas.
    if (!hasSupabase || !puedeVer || !idEmpresaActiva) return
    let q = supabase
      .from('alertas_equipo')
      .select('id, id_empresa, id_usuario, tipo, desde, minutos, motivo, lat, lng, vista_por')
      .is('resuelta_ts', null)
      .order('desde', { ascending: true })
    if (idEmpresaActiva !== TODAS) q = q.eq('id_empresa', idEmpresaActiva)
    const { data, error: err } = await q
    if (elegida.current !== idEmpresaActiva) return
    if (err) { setError(err); return }
    setError(null)
    setAlertas(data || [])
  }, [idEmpresaActiva, puedeVer])

  // Al cambiar de empresa se vacía antes de pedir: sin señal quedarían a la vista los de la anterior.
  useEffect(() => { setAlertas([]) }, [idEmpresaActiva])
  useEffect(() => { recargar() }, [recargar])
  useEffect(() => {
    if (!puedeVer) return
    const iv = setInterval(recargar, REFRESH_MS)
    // Al volver a primer plano se recarga enseguida: el cron corrió mientras la app estaba dormida
    // y lo primero que hace un supervisor al abrirla es mirar si hay algo rojo.
    const onVis = () => { if (document.visibilityState === 'visible') recargar() }
    document.addEventListener('visibilitychange', onVis)
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', onVis) }
  }, [recargar, puedeVer])

  /**
   * Marcar como vista. NO cierra el incidente —eso lo decide el cron cuando el problema deja de
   * existir— solo baja el badge para quien ya lo miró. Por eso `vista_por` es un array y no un
   * booleano: que un encargado la vea no significa que el admin ya se enteró.
   */
  const marcarVista = useCallback(async (alerta) => {
    if (!user?.id || !alerta) return
    const yaEsta = (alerta.vista_por || []).includes(user.id)
    if (yaEsta) return
    const nueva = [...(alerta.vista_por || []), user.id]
    setAlertas((prev) => prev.map((a) => (a.id === alerta.id ? { ...a, vista_por: nueva } : a)))
    try {
      await supabase.from('alertas_equipo').update({ vista_por: nueva }).eq('id', alerta.id)
    } catch (_) { /* sin red: el optimismo local alcanza, el próximo refresco corrige */ }
  }, [user?.id])

  const sinVer = user?.id
    ? alertas.filter((a) => !(a.vista_por || []).includes(user.id)).length
    : alertas.length

  return { alertas, sinVer, error, recargar, marcarVista, puedeVer }
}
