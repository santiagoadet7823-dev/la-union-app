import { supabase } from '../../services/supabase'
import { useAuth, identidadVisible } from '../../context/AuthContext'
import PantallaContrasenaNueva from './PantallaContrasenaNueva'

/**
 * CAMBIO DE CONTRASEÑA OBLIGATORIO — bloquea el Gate entero (db/78, 29/09/2026).
 *
 * La ve quien tiene `perfil.debe_cambiar_contrasena = true`: un admin le reseteó la contraseña
 * (Edge Function `resetear-contrasena`, la respuesta a "¿cómo recupera la contraseña alguien sin
 * email?", pero también sirve para cualquier cuenta). La contraseña que dictó el admin por
 * teléfono es de un solo uso — entra, pero no se puede seguir usando la app hasta poner una propia.
 *
 * A diferencia de `CambiarContrasenaModal` (Mi cuenta, voluntario): esto NO se puede cerrar, no
 * pide la contraseña "actual" (la que se acaba de tipear para entrar ya cumplió ese papel) y es
 * pantalla completa — no un overlay flotando sobre nada, porque el Gate todavía no montó la app.
 */
export default function CambioContrasenaObligatorio() {
  const { user, refetchPerfil } = useAuth()

  async function destrabar() {
    // Si esto falla, la contraseña YA se cambió (lo que importa) y el Gate seguiría bloqueando
    // en el próximo ingreso — reintentable, no se pierde nada.
    const { error } = await supabase.rpc('marcar_contrasena_cambiada')
    if (error) return 'La contraseña se cambió, pero no se pudo destrabar la app. Reintentá.'
    await refetchPerfil() // el Gate lee perfil.debe_cambiar_contrasena: sin esto seguiría acá
    return null
  }

  return (
    <PantallaContrasenaNueva
      titulo="Poné una contraseña propia"
      detalle={<>
        Un administrador reseteó la contraseña de <b style={{ color: 'var(--text)' }}>{identidadVisible(user?.email)}</b>.
        Antes de seguir, poné una que solo sepas vos.
      </>}
      textoBoton="Cambiar y continuar"
      onGuardada={destrabar}
    />
  )
}
