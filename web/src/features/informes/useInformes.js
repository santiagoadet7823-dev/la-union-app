import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../services/supabase'
import { useTenant } from '../../context/TenantContext'
import { descargarArchivo } from '../../services/download'
import { mensajeError } from './periodos'

/**
 * LA COLA DE INFORMES DE LA EMPRESA (plan 56, db/118).
 *
 * - Lee `informes` (RLS: admin/encargado de la empresa con el módulo, o superadmin). El
 *   `.eq('id_empresa')` es explícito porque la RLS NO filtra al superadmin (igual que useReparto).
 * - Pide con `rpc('solicitar_informe')`: la app no inserta (no tiene permiso); si ya había uno igual
 *   en curso, la base devuelve ese mismo id.
 * - Mientras haya alguno `pendiente`/`generando` refresca cada 30 s: el worker corre en la PC
 *   servidor cada 10 min (o al toque con `--ya`), y el estado cambia sin que nadie toque nada.
 * - Bajar: URL firmada de 5 min del bucket privado `informes` → blob → `descargarArchivo` (en la APK
 *   lo escribe en caché y abre la hoja de compartir, que es lo único que funciona en el WebView).
 */
const COLUMNAS = 'id, tipo, periodo, desde, hasta, estado, origen, programado_para, ruta_pdf, bytes, error, intentos, iniciado_en, terminado_en, created_at'
const REFRESCO_MS = 30000

export function useInformes({ habilitado }) {
  const { idEmpresaActiva, esTodas } = useTenant()
  const [estado, setEstado] = useState({ lista: [], cargando: true, error: null })
  const [vuelta, setVuelta] = useState(0)
  const recargar = useCallback(() => setVuelta((v) => v + 1), [])

  useEffect(() => {
    if (!habilitado || !idEmpresaActiva || esTodas) return
    let vivo = true
    setEstado((e) => ({ ...e, cargando: e.lista.length === 0, error: null }))
    supabase.from('informes').select(COLUMNAS)
      .eq('id_empresa', idEmpresaActiva)
      .is('id_perfil', null)
      .order('created_at', { ascending: false })
      .limit(60)
      .then(({ data, error }) => {
        if (!vivo) return
        if (error) setEstado((e) => ({ ...e, cargando: false, error }))
        else setEstado({ lista: data || [], cargando: false, error: null })
      })
    return () => { vivo = false }
  }, [habilitado, idEmpresaActiva, esTodas, vuelta])

  const enCurso = estado.lista.some((i) => i.estado === 'pendiente' || i.estado === 'generando')
  useEffect(() => {
    if (!enCurso) return
    const t = setInterval(recargar, REFRESCO_MS)
    return () => clearInterval(t)
  }, [enCurso, recargar])

  const solicitar = useCallback(async (tipo, desde, hasta) => {
    const { data, error } = await supabase.rpc('solicitar_informe', { p_tipo: tipo, p_desde: desde, p_hasta: hasta, p_empresa: idEmpresaActiva })
    if (error) return { ok: false, mensaje: mensajeError(error) }
    recargar()
    return { ok: true, id: data }
  }, [idEmpresaActiva, recargar])

  const descargar = useCallback(async (inf) => {
    if (!inf?.ruta_pdf) return { ok: false, mensaje: 'Ese informe todavía no tiene el PDF.' }
    try {
      const { data, error } = await supabase.storage.from('informes').createSignedUrl(inf.ruta_pdf, 300)
      if (error || !data?.signedUrl) throw error || new Error('sin url')
      const resp = await fetch(data.signedUrl)
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
      const blob = await resp.blob()
      const nombre = inf.ruta_pdf.split('/').pop() || `informe-${inf.periodo}.pdf`
      await descargarArchivo({ filename: nombre, blob, mime: 'application/pdf' })
      return { ok: true }
    } catch (e) {
      return { ok: false, mensaje: /fetch|network/i.test(String(e?.message)) ? 'No hay conexión para bajar el PDF.' : 'No se pudo bajar el PDF. Probá de nuevo.' }
    }
  }, [])

  return { ...estado, enCurso, recargar, solicitar, descargar }
}
