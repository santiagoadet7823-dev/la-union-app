import { useAuth, identidadVisible } from '../../context/AuthContext'
import PantallaContrasenaNueva from './PantallaContrasenaNueva'

/**
 * Último paso de recuperar la contraseña (V-04): ya hay sesión por el código o el enlace del correo.
 * El Gate la muestra DESPUÉS de `MfaVerificar`: con segundo factor, Auth pide `aal2` para cambiarla.
 */
export default function ContrasenaNueva() {
  const { user, terminarRecuperacion, signOut } = useAuth()

  return (
    <PantallaContrasenaNueva
      titulo="Poné tu contraseña nueva"
      detalle={<>Para la cuenta <b style={{ color: 'var(--text)' }}>{identidadVisible(user?.email)}</b>.</>}
      textoBoton="Guardar contraseña"
      onGuardada={terminarRecuperacion}
      pie={(
        <button type="button" onClick={() => signOut({ motivo: 'recuperar' })}
          style={{ minHeight: 44, background: 'transparent', border: 'none', fontSize: 'var(--fs-sm)', color: 'var(--muted)', cursor: 'pointer', fontFamily: 'inherit' }}>
          Cerrar sesión
        </button>
      )}
    />
  )
}
