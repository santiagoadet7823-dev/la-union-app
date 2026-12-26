import { useEffect, useRef, useState } from 'react'
import { sx } from '../../lib/sx'
import { useAuth } from '../../context/AuthContext'
import { apilarAtras } from '../../services/atras'
import { LARGO_CODIGO, esEmailSinCorreo, segundosParaReenviar } from '../../lib/recuperacion'
import { textoErrorCodigo } from '../../lib/erroresAuth'
import Isotipo from '../../components/Isotipo'

/**
 * Recuperar la contraseña con el código que llega por correo (V-04). Funciona igual en el teléfono y
 * en la web: no depende de que el enlace vuelva a la app. Pasos: email → código → (con sesión) el
 * Gate sigue con `MfaVerificar` si hace falta y después `ContrasenaNueva`.
 *
 * Si hay un pedido sin terminar (la app se reinició mientras la persona leía el correo) arranca
 * directo en el código. Nunca dice si el email tiene cuenta.
 */
export default function RecuperarContrasena({ emailInicial = '', onVolver }) {
  const { recuperacion, pedirCodigoRecuperacion, verificarCodigoRecuperacion, authError } = useAuth()
  const pendiente = recuperacion?.paso === 'codigo' ? recuperacion : null
  const [paso, setPaso] = useState(pendiente ? 'codigo' : 'email')
  const [email, setEmail] = useState(pendiente?.email || emailInicial)
  const [codigo, setCodigo] = useState('')
  const [ocupado, setOcupado] = useState('') // '' | 'pedir' | 'verificar'
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [ahora, setAhora] = useState(() => Date.now())
  // Un error de ingreso que aparece con esta pantalla abierta es del enlace del correo.
  const [errorPrevio] = useState(authError)
  const enlaceFallo = !!authError && authError !== errorPrevio

  const espera = segundosParaReenviar(recuperacion, email, ahora)
  const esperando = espera > 0
  useEffect(() => {
    if (!esperando) return undefined
    const i = setInterval(() => setAhora(Date.now()), 1000)
    return () => clearInterval(i)
  }, [esperando])

  // ATRÁS de Android (regla 26): vuelve al ingreso.
  const volverRef = useRef(onVolver)
  volverRef.current = onVolver
  useEffect(() => apilarAtras(() => volverRef.current()), [])

  const correo = email.trim().toLowerCase()

  function emailSirve() {
    if (!correo.includes('@')) { setError('Escribí tu email completo.'); return false }
    if (esEmailSinCorreo(correo)) { setError('Esa cuenta no recibe correo. Pedile la contraseña a tu administrador.'); return false }
    return true
  }

  async function pedir(e) {
    e?.preventDefault()
    if (ocupado || !emailSirve()) return
    const reenvio = paso === 'codigo'
    // Ya se pidió hace menos de un minuto: Auth lo rechazaría, y ese rechazo hace que supabase-js borre
    // el verificador y deje inservible el enlace del correo que ya salió.
    if (!reenvio && segundosParaReenviar(recuperacion, correo) > 0) { irA('codigo'); return }
    setOcupado('pedir'); setError(''); setAviso('')
    const { error: fallo } = await pedirCodigoRecuperacion(correo)
    setOcupado('')
    if (fallo) { setError(fallo); return }
    setAhora(Date.now())
    setCodigo('')
    setPaso('codigo')
    if (reenvio) setAviso('Pedimos otro. Si llega un correo nuevo, el código anterior ya no sirve.')
  }

  async function verificar(e) {
    e.preventDefault()
    if (ocupado || codigo.length !== LARGO_CODIGO) return
    setOcupado('verificar'); setError(''); setAviso('')
    const { error: fallo } = await verificarCodigoRecuperacion(correo, codigo)
    // Si salió bien ya hay sesión y el Gate cambia de pantalla.
    if (fallo) { setOcupado(''); setError(textoErrorCodigo(fallo)) }
  }

  function irA(destino) { setPaso(destino); setError(''); setAviso(''); setCodigo('') }

  const listo = paso === 'email' ? !!correo : codigo.length === LARGO_CODIGO

  return (
    <div style={sx('min-height:100vh;display:flex;flex-direction:column;background:var(--bg-app);color:var(--text);padding:24px 20px;box-sizing:border-box')}>
      <div style={sx('width:100%;max-width:400px;margin:0 auto;display:flex;flex-direction:column;flex:1')}>
        <div style={{ ...sx('display:flex;flex-direction:column;align-items:center;margin-top:16px'), '--gy': '10px' }}>
          <div style={sx('width:64px;height:64px;border-radius:18px;background:#0C0C0C;display:grid;place-items:center;border:1px solid var(--line)')}>
            <Isotipo size={44} />
          </div>
          <div style={sx('font-family:var(--font-display);font-weight:600;font-size:var(--fs-xl);letter-spacing:.03em;text-align:center')}>
            {paso === 'email' ? 'Recuperar contraseña' : 'Escribí el código'}
          </div>
          <div style={sx('font-size:var(--fs-md);color:var(--muted);text-align:center;line-height:1.5;overflow-wrap:anywhere')}>
            {paso === 'email'
              ? 'Te mandamos un código al email para que pongas una contraseña nueva. Si entrás con Google no hace falta: esa cuenta no tiene contraseña.'
              : <>Si <b style={{ color: 'var(--text)' }}>{correo}</b> tiene una cuenta, le llega un correo con un código de {LARGO_CODIGO} números. Revisá también el correo no deseado.</>}
          </div>
        </div>

        {enlaceFallo && (
          <div role="alert" style={{ ...caja, background: 'var(--danger-tint)', border: '1px solid var(--danger)' }}>
            El enlace del correo no sirvió: puede haber vencido o ya estar usado. Pedí otro código.
          </div>
        )}
        {aviso && (
          <div role="status" style={{ ...caja, background: 'var(--warning-tint)', border: '1px solid var(--warning)' }}>{aviso}</div>
        )}

        <form onSubmit={paso === 'email' ? pedir : verificar} className="lu-rise" style={{ ...sx('display:flex;flex-direction:column;margin-top:22px'), '--gy': '10px' }}>
          {paso === 'email' ? (
            <div>
              <label htmlFor="lu-rec-email" style={rotulo}>Tu email</label>
              <input id="lu-rec-email" type="email" inputMode="email" autoComplete="email" placeholder="tu@email.com" autoFocus
                value={email} onChange={(e) => { setEmail(e.target.value); setError('') }} disabled={!!ocupado}
                className="lu-input" style={campo} />
            </div>
          ) : (
            <div>
              <label htmlFor="lu-rec-codigo" style={rotulo}>Código del correo</label>
              <input id="lu-rec-codigo" type="text" inputMode="numeric" autoComplete="one-time-code" autoFocus
                value={codigo} disabled={!!ocupado}
                onChange={(e) => { setCodigo(e.target.value.replace(/\D/g, '').slice(0, LARGO_CODIGO)); setError('') }}
                className="lu-input" style={{ ...campo, textAlign: 'center', letterSpacing: '0.3em', fontSize: 'var(--fs-xl)' }} />
            </div>
          )}

          {error && <div role="alert" style={sx('font-size:var(--fs-sm);color:var(--danger);line-height:1.5')}>{error}</div>}

          <button type="submit" disabled={!!ocupado || !listo} className="lu-press"
            style={{ ...sx('display:flex;align-items:center;justify-content:center;width:100%;min-height:56px;border-radius:var(--r-md);background:var(--primary);color:var(--on-primary);border:none;font-size:var(--fs-lg);font-weight:700'), '--gx': '10px', cursor: listo && !ocupado ? 'pointer' : 'not-allowed', opacity: listo ? 1 : 0.6 }}>
            {ocupado && <span className="lu-spin" style={{ width: 20, height: 20, borderRadius: 999, border: '2.5px solid rgba(0,0,0,.18)', borderTopColor: 'var(--on-primary)' }} />}
            <span>{paso === 'email' ? (ocupado ? 'Enviando…' : 'Mandarme el código') : (ocupado === 'verificar' ? 'Verificando…' : 'Verificar el código')}</span>
          </button>

          {paso === 'email' ? (
            <button type="button" disabled={!!ocupado} onClick={() => { if (emailSirve()) irA('codigo') }} style={enlace}>
              Ya tengo un código
            </button>
          ) : (
            <>
              <button type="button" disabled={!!ocupado || esperando} onClick={() => pedir()}
                style={{ ...enlace, color: esperando ? 'var(--muted)' : 'var(--deep)', cursor: esperando ? 'default' : 'pointer' }}>
                {ocupado === 'pedir' ? 'Enviando…' : esperando ? `Pedir otro código en ${espera} s` : 'Pedir otro código'}
              </button>
              <button type="button" disabled={!!ocupado} onClick={() => irA('email')} style={enlace}>
                Usar otro email
              </button>
              <div style={sx('font-size:var(--fs-sm);color:var(--muted);line-height:1.5;text-align:center')}>
                ¿El correo trae un enlace y no un código? Abrilo en este mismo equipo.
              </div>
            </>
          )}
        </form>

        <div style={sx('flex:1;min-height:20px')} />

        <button type="button" onClick={onVolver} className="lu-press"
          style={sx('width:100%;min-height:48px;border-radius:var(--r-md);border:1px solid var(--line);background:transparent;font-size:var(--fs-md);font-weight:600;color:var(--muted);cursor:pointer;font-family:inherit')}>
          Volver al ingreso
        </button>
      </div>
    </div>
  )
}

const rotulo = { display: 'block', fontSize: 'var(--fs-xs)', fontWeight: 600, color: 'var(--muted)', lineHeight: 1.35, marginBottom: 6 }

const campo = {
  width: '100%', minHeight: 52, padding: '0 14px', boxSizing: 'border-box',
  background: 'var(--surface2)', color: 'var(--text)',
  border: '1px solid var(--line2)', borderRadius: 'var(--r-md)',
  fontFamily: 'var(--font-body)', fontSize: 'var(--fs-lg)', outline: 'none',
}

const enlace = {
  minHeight: 44, background: 'transparent', border: 'none', fontSize: 'var(--fs-sm)', fontWeight: 600,
  color: 'var(--deep)', cursor: 'pointer', fontFamily: 'inherit',
}

const caja = {
  marginTop: 16, padding: '12px 14px', borderRadius: 'var(--r-lg)',
  fontSize: 'var(--fs-sm)', color: 'var(--text)', lineHeight: 1.5,
}
