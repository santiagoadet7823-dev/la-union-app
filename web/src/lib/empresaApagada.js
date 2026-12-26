/**
 * Empresa desactivada (db/125): las cuentas dejan de ver todo y, sin avisar, la app queda vacía.
 *
 * Cómo se distingue sin adivinar, con lo que la base deja leer: el propio perfil se lee siempre
 * (`id = auth.uid()`), y la propia empresa solo si `mi_empresa()` la devuelve, que es null para una
 * empresa apagada. O sea: perfil leído, activo, con rol y empresa, que no es superadmin, y consulta de
 * su empresa que contesta BIEN y vacía.
 *
 * Devuelve `true` (apagada), `false` (no) o `null` (no se pudo saber: sin red, sin sesión, error). Con
 * `null` no se cambia nada: nunca aparece por falta de señal. Que haya vuelto el perfil propio prueba
 * además que la consulta no salió como anónima.
 */
export function veredictoEmpresa({ perfil, errorPerfil, empresa, errorEmpresa }) {
  if (errorPerfil || !perfil) return null
  if (perfil.rol === 'superadmin' || !perfil.rol || !perfil.activo || !perfil.id_empresa) return false
  if (errorEmpresa) return null
  return !empresa
}

export async function consultarEmpresaApagada(supabase, userId) {
  try {
    const { data: perfil, error: errorPerfil } = await supabase
      .from('perfiles').select('activo, rol, id_empresa').eq('id', userId).maybeSingle()
    if (errorPerfil || !perfil?.id_empresa) return veredictoEmpresa({ perfil, errorPerfil })
    const { data: empresa, error: errorEmpresa } = await supabase
      .from('empresas').select('id').eq('id', perfil.id_empresa).maybeSingle()
    return veredictoEmpresa({ perfil, errorPerfil, empresa, errorEmpresa })
  } catch (_) {
    return null
  }
}
