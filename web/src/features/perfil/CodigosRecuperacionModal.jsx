import { useEffect, useState } from 'react'
import { sx } from '../../lib/sx'
import { supabase } from '../../services/supabase'
import { apilarAtras } from '../../services/atras'
import { esFalloDeRed, SIN_CONEXION } from '../../lib/erroresAuth'
import Overlay from '../../components/Overlay'
import { btnPrimario, btnSecundario, apagado } from '../../lib/botones'
import CodigosRecuperacion from '../auth/CodigosRecuperacion'

/**
 * Generar 10 códigos de recuperación nuevos con el segundo factor ya activado (Mi cuenta).
 *
 * `mfa-codigos` reemplaza los anteriores y exige `aal2`, por eso se avisa antes. Con los códigos a la
 * vista no se cierra tocando afuera ni con ATRÁS: se muestran una sola vez.
 *
 * props: { onClose }
 */
export default function CodigosRecuperacionModal({ onClose }) {
  const [abierto, setAbierto] = useState(true)
  const [paso, setPaso] = useState('confirmar') // 'confirmar' | 'generando' | 'listo'
  const [codigos, setCodigos] = useState([])
  const [error, setError] = useState('')

  useEffect(() => (paso === 'confirmar' ? undefined : apilarAtras(() => {})), [paso])

  async function generar() {
    setPaso('generando'); setError('')
    const { data, error: fallo } = await supabase.functions.invoke('mfa-codigos')
    if (!fallo && data?.ok && data.codigos?.length) {
      setCodigos(data.codigos)
      setPaso('listo')
      return
    }
    let code = data?.error || null
    if (fallo && !code) {
      try { code = (await fallo.context.json())?.error } catch (_) { /* sin cuerpo: fue la red */ }
    }
    setError(
      code === 'requiere-aal2' ? 'Para generar códigos nuevos, cerrá sesión y volvé a entrar con el código de tu app.'
        : esFalloDeRed(fallo) || fallo?.name === 'FunctionsFetchError' ? `${SIN_CONEXION} Si el pedido llegó, los anteriores ya no sirven.`
          : 'No se pudieron generar. Puede que los anteriores ya no sirvan: probá de nuevo y guardá los que aparezcan.',
    )
    setPaso('confirmar')
  }

  const generando = paso === 'generando'

  return (
    <Overlay open={abierto} onClose={onClose} title="Códigos de recuperación" maxWidth={420}
      dismissible={paso === 'confirmar'} botonCerrar={paso === 'confirmar'}
      footer={paso === 'listo' ? null : (
        <>
          <button type="button" onClick={() => setAbierto(false)} disabled={generando} className="lu-press"
            style={{ ...btnSecundario, flex: 'none', padding: '0 16px', ...(generando ? apagado : null) }}>Cancelar</button>
          <button type="button" onClick={generar} disabled={generando} className="lu-press"
            style={{ ...btnPrimario, flex: 1, ...(generando ? apagado : null) }}>{generando ? 'Generando…' : 'Generar 10 códigos'}</button>
        </>
      )}>
      {paso === 'listo' ? (
        <CodigosRecuperacion codigos={codigos} onContinuar={() => setAbierto(false)} />
      ) : (
        <>
          <div style={sx('font-size:var(--fs-sm);color:var(--muted);line-height:1.55')}>
            Los códigos que tengas guardados dejan de servir apenas generes los nuevos. Se muestran una
            sola vez: tené a mano dónde anotarlos.
          </div>
          {error && <div role="alert" style={sx('font-size:var(--fs-sm);color:var(--danger);line-height:1.5;margin-top:12px')}>{error}</div>}
        </>
      )}
    </Overlay>
  )
}
