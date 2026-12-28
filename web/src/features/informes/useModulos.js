import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../services/supabase'
import { useTenant } from '../../context/TenantContext'

/**
 * MÓDULOS PAGOS DE LA EMPRESA (plan 56, db/118): `rpc('mis_modulos')` →
 * `{ informes: bool, reparto: bool, analisis_vendedor: [id_perfil…] }` (`reparto` es de db/132).
 *
 * Copia local por empresa: sin ella, al abrir Informes sin señal (o mientras responde la RPC) se
 * vería el cartel de "no habilitado" medio segundo a alguien que SÍ lo paga, o la lista a alguien
 * que no. La copia solo decide qué se dibuja primero: lo que se puede ver y bajar lo decide la RLS
 * de `informes` y del bucket, no esto.
 *
 * Del superadmin se pide lo de la empresa que está mirando (`p_empresa`), así ve lo mismo que el
 * cliente. Con "Todas las empresas" no hay una respuesta posible: `estado = 'elegir'`.
 */
const CLAVE = (emp) => `lu-modulos:${emp}`

function leerCopia(emp) {
  try {
    const copia = JSON.parse(localStorage.getItem(CLAVE(emp)) || 'null')
    // Una copia anterior a db/132 no trae `reparto`: vale como que no lo tiene.
    return copia && { ...copia, reparto: !!copia.reparto }
  } catch (_) { return null }
}

export function useModulos() {
  const { idEmpresaActiva, esTodas } = useTenant()
  const [estado, setEstado] = useState(() => {
    const copia = idEmpresaActiva && !esTodas ? leerCopia(idEmpresaActiva) : null
    return { modulos: copia, cargando: !copia, error: null }
  })
  const [vuelta, setVuelta] = useState(0)
  const recargar = useCallback(() => setVuelta((v) => v + 1), [])

  useEffect(() => {
    if (!idEmpresaActiva || esTodas) return
    let vivo = true
    const copia = leerCopia(idEmpresaActiva)
    setEstado({ modulos: copia, cargando: !copia, error: null })
    supabase.rpc('mis_modulos', { p_empresa: idEmpresaActiva }).then(({ data, error }) => {
      if (!vivo) return
      if (error) { setEstado({ modulos: copia, cargando: false, error }); return }
      const modulos = { informes: !!data?.informes, reparto: !!data?.reparto, analisis_vendedor: Array.isArray(data?.analisis_vendedor) ? data.analisis_vendedor : [] }
      try { localStorage.setItem(CLAVE(idEmpresaActiva), JSON.stringify(modulos)) } catch (_) { /* modo privado */ }
      setEstado({ modulos, cargando: false, error: null })
    })
    return () => { vivo = false }
  }, [idEmpresaActiva, esTodas, vuelta])

  if (esTodas) return { modulos: null, cargando: false, error: null, elegir: true, recargar }
  return { ...estado, elegir: false, recargar }
}
