import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { sx } from '../../lib/sx'
import { esLimiteDeIntentos, TEXTO_LIMITE } from '../../lib/limiteIntentos'
import { supabase } from '../../services/supabase'
import { apilarAtras } from '../../services/atras'
import { useAuth } from '../../context/AuthContext'
import Isotipo from '../../components/Isotipo'
import { decidirActivacion } from '../../lib/mfaActivacion'
import CodigosRecuperacion from './CodigosRecuperacion'

/**
 * ACTIVAR 2FA (TOTP). 29/09/2026 (db/80, Tarea 2.2, fase 1); modo voluntario el 25/12/2026 (plan 57).
 *
 * Dos modos:
 *   - OBLIGATORIO (sin props): bloquea el Gate entero. La ve quien está en `aal1` sin ningún factor
 *     (`nextLevel === 'aal1'`, tabla oficial de Supabase:
 *     https://supabase.com/docs/guides/auth/auth-mfa#add-a-challenge-step-to-login) con
 *     `app_config.mfa_obligatoria` prendido. No tiene forma de "más tarde".
 *   - VOLUNTARIO (`voluntario`): se abre desde Mi cuenta (admin y superadmin), por encima de la app y con
 *     "Ahora no". Existe porque el servidor exige el factor para el superadmin (db/124) y sin esto la única
 *     forma de activarlo era prender el interruptor, que se lo exige a todo el equipo.
 *
 * Flujo: enroll → challenge+verify (pasa a aal2 sola) → generar y mostrar los 10 códigos de
 * recuperación UNA vez (mfa-codigos) → confirmar que se anotaron → listo.
 *
 * 🩸 EN LA APK, el autenticador está en el MISMO teléfono (brief original: "veo un problema cuando
 * a los samsung se le cierra la sesión le va a pedir la verificación"). Por eso, además del QR para
 * quien lo escanee con otro teléfono, hay un botón que abre `uri` directo (`otpauth://…`): si hay
 * una app autenticadora instalada, Android la ofrece sin tener que fotografiar la propia pantalla.
 *
 * 🩸 UN INTENTO CORTADO A MITAD DEL QR (recargar, "Ahora no", la app cerrada) deja un factor SIN
 * VERIFICAR en el servidor. Auth rechaza el siguiente `enroll` por nombre repetido
 * (`mfa_factor_name_conflict`) hasta que ese vence, y cada uno cuenta para el tope de 10. Por eso, antes
 * de pedir uno nuevo, se borran los sin verificar (en `aal1` se puede: todavía no protegen nada).
 *
 * 🩸 SALVO QUE SEA RECIENTE (26/12/2026). En la APK, salir a la app autenticadora reinicia DisT-At; al
 * volver, borrar ese factor y generar otro QR dejaba inservible el código que la persona acababa de
 * cargar ("El código no es válido o ya venció", sin salida). Ahora un factor sin verificar creado hace
 * poco se RETOMA: se pide el código, sin QR (`lib/mfaActivacion.js`). No se guarda nada en el equipo:
 * ni la clave ni la `uri`; alcanza con el id que devuelve `listFactors`.
 *
 * "Ahora no" borra el factor solo si su QR está en pantalla. Uno retomado no se toca: la persona ya
 * lo tiene en su app autenticadora, sin verificar no protege ni bloquea nada, y si vuelve a tiempo lo
 * termina. Si no vuelve, se borra solo al empezar la próxima activación.
 */
export default function MfaActivar({ voluntario = false, onSalir }) {
  const { refetchMfa, signOut, rol } = useAuth()
  const [paso, setPaso] = useState('cargando') // 'cargando' | 'enroll' | 'retomar' | 'codigos' | 'error'
  const [aviso, setAviso] = useState('') // sobre el QR nuevo, cuando reemplaza a uno anterior
  const [factorId, setFactorId] = useState('')
  const [qr, setQr] = useState('')
  const [secret, setSecret] = useState('')
  const [uri, setUri] = useState('')
  const [codigo, setCodigo] = useState('')
  const [verificando, setVerificando] = useState(false)
  const [error, setError] = useState('')
  const [codigosRecuperacion, setCodigosRecuperacion] = useState([])
  const [generando, setGenerando] = useState(false)
  const [fallos, setFallos] = useState(0) // intentos fallidos de generar los códigos
  const empezado = useRef(false)
  const panelRef = useRef(null)

  function fallar(mensaje) {
    setError(enCastellano(mensaje))
    setPaso('error')
  }

  /** `empezarDeNuevo` salta el retomar: borra los sin verificar y genera otro QR. */
  async function abrir({ empezarDeNuevo = false, aviso: nuevoAviso = '' } = {}) {
    setPaso('cargando'); setError(''); setCodigo(''); setAviso(nuevoAviso)
    const { data: lista, error: errLista } = await supabase.auth.mfa.listFactors()
    if (errLista) { fallar(errLista.message); return }
    const decision = decidirActivacion(lista.all)
    if (decision.accion === 'verificado') {
      // Ya hay uno verificado (activado desde otro dispositivo): con la sesión refrescada, el Gate pide el código.
      await supabase.auth.refreshSession()
      await refetchMfa()
      onSalir?.()
      return
    }
    if (decision.accion === 'retomar' && !empezarDeNuevo) {
      setFactorId(decision.factorId)
      setPaso('retomar')
      return
    }
    for (const f of lista.all) {
      if (f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id })
    }
    const { data, error: errEnroll } = await supabase.auth.mfa.enroll({ factorType: 'totp', issuer: 'DisT-At' })
    if (errEnroll || !data) { fallar(errEnroll?.message || 'No se pudo empezar la activación.'); return }
    setFactorId(data.id)
    setQr(data.totp.qr_code)
    setSecret(data.totp.secret)
    setUri(data.totp.uri)
    setPaso('enroll')
  }

  // La guarda es por StrictMode, que corre el efecto dos veces: dos `enroll` a la vez chocan entre sí.
  useEffect(() => {
    if (empezado.current) return
    empezado.current = true
    abrir()
  }, [])

  async function generarCodigos() {
    setGenerando(true)
    const { data, error: errCod } = await supabase.functions.invoke('mfa-codigos')
    const lista = !errCod && data?.ok ? data.codigos : []
    setCodigosRecuperacion(lista)
    if (!lista.length) setFallos((n) => n + 1)
    setGenerando(false)
    setPaso('codigos')
  }

  async function verificar(e) {
    e.preventDefault()
    if (verificando || codigo.trim().length < 6) return
    setVerificando(true); setError('')
    const { data: challenge, error: errChallenge } = await supabase.auth.mfa.challenge({ factorId })
    if (errChallenge) {
      setVerificando(false)
      // El factor ya no está (venció, o se empezó otra activación en otro dispositivo).
      if (!/not found/i.test(errChallenge.message)) setError(enCastellano(errChallenge.message))
      else if (paso === 'retomar') abrir({ empezarDeNuevo: true, aviso: 'El intento anterior venció, así que este es un QR nuevo.' })
      else fallar('Ese código QR venció. Tocá Reintentar para generar uno nuevo.')
      return
    }
    const { error: errVerify } = await supabase.auth.mfa.verify({ factorId, challengeId: challenge.id, code: codigo.trim() })
    if (errVerify) {
      setVerificando(false)
      setError(/invalid|expired/i.test(errVerify.message) ? 'El código no es válido o ya venció. Probá con el siguiente que muestre la app.' : enCastellano(errVerify.message))
      return
    }
    // 🩸 NO se llama a `refetchMfa()` acá todavía (bug encontrado en revisión, 29/09/2026): el
    // verify ya deja la sesión en aal2 por dentro, así que refrescar el estado del contexto ACÁ
    // haría que el Gate deje de mostrar esta pantalla de inmediato — mientras todavía falta pedir
    // y mostrar los códigos de recuperación (un round-trip de red bastante más lento que este
    // refetch, que solo lee la sesión ya cacheada). El resultado real era que el paso 'codigos'
    // quedaba inalcanzable: el usuario pasaba derecho a la app y perdía sus códigos para siempre.
    // Por eso `refetchMfa` se llama recién en el botón "Continuar" de la pantalla de códigos.
    // Si los códigos fallan, la 2FA igual quedó activa: el paso 'codigos' lo dice y deja reintentar.
    await generarCodigos()
    setVerificando(false)
  }

  async function continuar() {
    await refetchMfa()
    onSalir?.()
  }

  // "Ahora no" no existe con la 2FA ya activada (se perderían los códigos) ni mientras se verifica
  // (borraría el factor que se está activando).
  const puedeSalir = voluntario && paso !== 'codigos' && !verificando
  function salir() {
    if (paso === 'enroll' && factorId) supabase.auth.mfa.unenroll({ factorId }).catch(() => {})
    onSalir?.()
  }

  // Modo voluntario: la app sigue montada abajo, así que se la deja `inert` (ni foco ni clics), y el
  // Escape y el ATRÁS de Android (regla 26) hacen lo mismo que "Ahora no". Con los códigos a la vista
  // no hacen nada.
  const salirRef = useRef(null)
  salirRef.current = puedeSalir ? salir : null
  useEffect(() => {
    if (!voluntario) return undefined
    const onKey = (e) => { if (e.key === 'Escape') salirRef.current?.() }
    window.addEventListener('keydown', onKey)
    const desapilar = apilarAtras(() => salirRef.current?.())
    const raiz = document.getElementById('root')
    raiz?.setAttribute('inert', '')
    panelRef.current?.focus()
    return () => {
      window.removeEventListener('keydown', onKey)
      desapilar()
      raiz?.removeAttribute('inert')
    }
  }, [voluntario])

  const ahoraNo = puedeSalir && (
    <button type="button" onClick={salir}
      style={sx('min-height:44px;margin-top:6px;background:transparent;border:none;font-size:var(--fs-sm);color:var(--muted);cursor:pointer;font-family:inherit')}>
      Ahora no
    </button>
  )
  const conCodigos = codigosRecuperacion.length > 0

  const formCodigo = (
    <form onSubmit={verificar} className="lu-rise" style={{ ...sx('display:flex;flex-direction:column;margin-top:20px'), '--gy': '10px' }}>
      <input
        type="text" inputMode="numeric" autoComplete="one-time-code" placeholder="Código de 6 dígitos"
        aria-label="Código de 6 dígitos" autoFocus maxLength={6}
        value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ''))} disabled={verificando}
        className="lu-input" style={{ ...campo, textAlign: 'center', letterSpacing: '0.3em', fontSize: 'var(--fs-xl)' }}
      />
      {error && <div role="alert" style={sx('font-size:var(--fs-sm);color:var(--danger);line-height:1.5')}>{error}</div>}
      <button type="submit" disabled={verificando || codigo.trim().length < 6} className="lu-press"
        style={{ ...principal, '--gx': '10px', cursor: verificando ? 'wait' : 'pointer', opacity: codigo.trim().length < 6 ? 0.6 : 1 }}>
        {verificando && <span className="lu-spin" style={{ width: 20, height: 20, borderRadius: 999, border: '2.5px solid rgba(0,0,0,.18)', borderTopColor: 'var(--on-primary)' }} />}
        <span>{verificando ? 'Verificando…' : 'Verificar y activar'}</span>
      </button>
      {ahoraNo}
    </form>
  )

  const pantalla = (
    <div style={{ ...sx('display:flex;flex-direction:column;background:var(--bg-app);color:var(--text);padding:24px 20px;box-sizing:border-box'), minHeight: voluntario ? '100%' : '100vh' }}>
      <div style={sx('width:100%;max-width:420px;margin:0 auto;display:flex;flex-direction:column;flex:1')}>
        <div style={{ ...sx('display:flex;flex-direction:column;align-items:center;margin-top:16px'), '--gy': '10px' }}>
          <div style={sx('width:64px;height:64px;border-radius:18px;background:#0C0C0C;display:grid;place-items:center;border:1px solid var(--line)')}>
            <Isotipo size={44} />
          </div>
          <div style={sx('font-family:var(--font-display);font-weight:600;font-size:var(--fs-xl);letter-spacing:.03em;text-align:center')}>
            {paso === 'codigos' ? 'Verificación activada' : paso === 'retomar' ? 'Terminá de activar la verificación' : 'Activá la verificación en dos pasos'}
          </div>
          {paso === 'retomar' && (
            <div style={sx('font-size:var(--fs-md);color:var(--muted);text-align:center;line-height:1.5')}>
              Si ya agregaste DisT-At a tu app autenticadora, escribí el código que muestra ahora.
              {voluntario ? ' Activarla cierra tus sesiones en otros dispositivos.' : ''}
            </div>
          )}
          {paso === 'enroll' && (
            <div style={sx('font-size:var(--fs-md);color:var(--muted);text-align:center;line-height:1.5')}>
              {voluntario
                ? 'Al entrar vas a necesitar, además de la contraseña, un código de tu app autenticadora (Google Authenticator, Authy u otra). Escaneá el QR, o abrila directo si está en este teléfono. Activarla cierra tus sesiones en otros dispositivos.'
                : 'Es obligatoria para todas las cuentas. Escaneá el código con tu app autenticadora (Google Authenticator, Authy, etc.) o abrila directo si está en este mismo teléfono.'}
            </div>
          )}
        </div>

        {paso === 'cargando' && (
          <div role="status" aria-label="Preparando el código" style={sx('display:flex;flex-direction:column;align-items:center;margin-top:40px')}>
            <span className="lu-spin" style={{ width: 32, height: 32, borderRadius: 999, border: '3px solid var(--line)', borderTopColor: 'var(--primary)' }} />
            {ahoraNo}
          </div>
        )}

        {paso === 'error' && (
          <div style={sx('margin-top:24px;display:flex;flex-direction:column')}>
            <div role="alert" style={sx('padding:14px;border-radius:var(--r-lg);background:var(--danger-tint);border:1px solid var(--danger);font-size:var(--fs-sm);color:var(--text);line-height:1.5')}>
              {error}
            </div>
            {/* Sin esto, un fallo transitorio (red, rate-limit) dejaba a la persona completamente
                varada: no había ningún botón en esta pantalla, ni siquiera para cerrar sesión. */}
            <button onClick={() => abrir()} className="lu-press" style={{ ...principal, minHeight: 52, marginTop: 14, fontSize: 'var(--fs-md)' }}>
              Reintentar
            </button>
            {voluntario ? ahoraNo : (
              <button onClick={() => signOut({ motivo: 'mfa-activar' })}
                style={sx('min-height:44px;margin-top:6px;background:transparent;border:none;font-size:var(--fs-sm);color:var(--muted);cursor:pointer')}>
                Cerrar sesión
              </button>
            )}
          </div>
        )}

        {paso === 'retomar' && (
          <>
            {formCodigo}
            <div style={sx('margin-top:22px;padding-top:16px;border-top:1px solid var(--line);display:flex;flex-direction:column')}>
              <div style={sx('font-size:var(--fs-sm);color:var(--muted);line-height:1.5')}>
                ¿No la agregaste, o el código no entra? Empezá de nuevo con otro QR. Antes, borrá de tu app
                autenticadora la entrada anterior de DisT-At.
              </div>
              <button type="button" disabled={verificando} className="lu-press"
                onClick={() => abrir({ empezarDeNuevo: true, aviso: 'Este es un QR nuevo. La entrada anterior de DisT-At ya no sirve: borrala de tu app autenticadora.' })}
                style={{ ...sx('min-height:48px;margin-top:10px;border-radius:var(--r-md);background:var(--surface);border:1px solid var(--line2);color:var(--text);font-size:var(--fs-md);font-weight:600;cursor:pointer;font-family:inherit') }}>
                Empezar de nuevo
              </button>
            </div>
          </>
        )}

        {paso === 'enroll' && (
          <>
            {aviso && (
              <div role="status" style={sx('margin-top:18px;padding:12px 14px;border-radius:var(--r-lg);background:var(--warning-tint);border:1px solid var(--warning);font-size:var(--fs-sm);color:var(--text);line-height:1.5')}>
                {aviso}
              </div>
            )}
            <div style={sx('display:flex;justify-content:center;margin-top:20px')}>
              <img src={qr} alt="Código QR de activación" width={200} height={200}
                style={{ borderRadius: 12, background: '#fff', padding: 10 }} />
            </div>

            <a href={uri} className="lu-press"
              style={{ ...sx('display:flex;align-items:center;justify-content:center;width:100%;box-sizing:border-box;min-height:52px;margin-top:16px;border-radius:var(--r-md);background:var(--surface);border:1px solid var(--line2);color:var(--text);font-size:var(--fs-md);font-weight:600;text-decoration:none'), '--gx': '8px' }}>
              Abrir en la app autenticadora
            </a>

            <details style={sx('margin-top:12px')}>
              <summary style={sx('font-size:var(--fs-sm);color:var(--muted);cursor:pointer')}>
                ¿No podés escanear? Ingresá la clave a mano
              </summary>
              <div style={sx('margin-top:8px;padding:10px 12px;border-radius:var(--r-md);background:var(--surface2);font-family:var(--font-mono);font-size:var(--fs-sm);word-break:break-all;user-select:all')}>
                {secret}
              </div>
            </details>

            {formCodigo}
          </>
        )}

        {paso === 'codigos' && conCodigos && (
          <div style={sx('margin-top:20px')}>
            <CodigosRecuperacion codigos={codigosRecuperacion} onContinuar={continuar} />
          </div>
        )}

        {paso === 'codigos' && !conCodigos && (
          <div className="lu-rise" style={sx('margin-top:20px;display:flex;flex-direction:column')}>
            <div role="alert" style={sx('padding:14px;border-radius:var(--r-lg);background:var(--danger-tint);border:1px solid var(--danger);font-size:var(--fs-sm);color:var(--text);line-height:1.5')}>
              <div style={sx('font-size:var(--fs-md);font-weight:700;margin-bottom:4px')}>No se generaron los códigos de recuperación</div>
              La verificación ya está activa. Sin códigos, si perdés el teléfono no podés entrar por tu cuenta:{' '}
              {rol === 'superadmin'
                ? 'solo otro superadmin, o alguien con acceso al servidor, puede resetear la verificación.'
                : 'un administrador tiene que resetear la verificación desde Usuarios.'}
              {fallos > 1 && <div style={sx('margin-top:8px;font-weight:600')}>Volvió a fallar. Revisá la conexión antes de probar otra vez.</div>}
            </div>
            <button onClick={generarCodigos} disabled={generando} className="lu-press"
              style={{ ...principal, marginTop: 14, cursor: generando ? 'wait' : 'pointer' }}>
              {generando ? 'Generando…' : 'Generar los códigos'}
            </button>
            <button type="button" onClick={continuar} disabled={generando}
              style={sx('min-height:44px;margin-top:6px;background:transparent;border:none;font-size:var(--fs-sm);color:var(--muted);cursor:pointer;font-family:inherit')}>
              Continuar sin códigos
            </button>
          </div>
        )}

        <div style={sx('flex:1;min-height:20px')} />
      </div>
    </div>
  )

  if (!voluntario) return pantalla
  return createPortal(
    <div ref={panelRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Activar la verificación en dos pasos"
      style={{ position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 'var(--z-modal)', overflowY: 'auto', overscrollBehavior: 'contain', background: 'var(--bg-app)', boxSizing: 'border-box', paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)', outline: 'none' }}>
      {pantalla}
    </div>,
    document.body,
  )
}

/** Los errores de Auth llegan en inglés; el de red es el que se ve de verdad. */
function enCastellano(mensaje) {
  if (esLimiteDeIntentos(mensaje)) return TEXTO_LIMITE
  return /fetch|network/i.test(mensaje || '') ? 'No hay conexión. Probá de nuevo cuando vuelva.' : mensaje
}

const principal = {
  display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', minHeight: 56,
  borderRadius: 'var(--r-md)', background: 'var(--primary)', color: 'var(--on-primary)', border: 'none',
  fontSize: 'var(--fs-lg)', fontWeight: 700, cursor: 'pointer',
}

const campo = {
  width: '100%', minHeight: 52, padding: '0 14px', boxSizing: 'border-box',
  background: 'var(--surface2)', color: 'var(--text)',
  border: '1px solid var(--line2)', borderRadius: 'var(--r-md)',
  fontFamily: 'var(--font-body)', fontSize: 'var(--fs-lg)', outline: 'none',
}
