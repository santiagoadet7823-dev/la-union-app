import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { App as CapApp } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { GoogleAuth } from '@codetrix-studio/capacitor-google-auth'
import { supabase, hasSupabase } from '../services/supabase'
import { APP_VERSION } from '../version'
import { persistence } from '../services/persistence'
import { fetchPerfil, leerCachePerfil, escribirCachePerfil, borrarCachePerfil, actualizarMiPerfil as actualizarMiPerfilSvc } from '../services/data/perfiles'
import { cerrarSesionUploader } from '../services/uploaderNativo'
import { resetTransporte } from '../services/transporte'
import {
  leerCuentaActiva, fijarCuentaActiva, empezarLoginExplicito, terminarLoginExplicito, hayLoginExplicito,
  guardaActiva, alDetectarSesionAjena,
} from '../services/cuentaActiva'
import { esLimiteDeIntentos, TEXTO_LIMITE } from '../lib/limiteIntentos'
import { esFalloDeRed, SIN_CONEXION } from '../lib/erroresAuth'
import { leerRetornoAuth } from '../lib/retornoAuth'
import { leerRecuperacion, anotarPedido, olvidarRecuperacion, faltaClaveNueva } from '../lib/recuperacion'
import { anotarEmpresa, borrarCachesDeSesion } from '../lib/limpiezaSesion'
import { consultarEmpresaApagada } from '../lib/empresaApagada'

// Espejo de la sesión para el auto-login OFFLINE. El access token dura 1 h y, al reabrir la app
// sin internet pasada esa hora, getSession() intenta refrescar contra la red, falla y devuelve
// null → la app expulsaba a Login. Guardamos la última sesión conocida en el puerto durable
// (SQLite nativo / localStorage web) y, si getSession falla offline, la restauramos: la app abre
// igual (modo sin conexión) y se sincroniza sola al volver la red. NO se borra en un SIGNED_OUT
// transitorio; solo la borra el signOut() explícito o un rechazo del servidor (ver abajo).
//
// ⚠️ 12/09/2026 — con auth-js ≥ 2.110 (el instalado) supabase-js YA conserva su propio storage
// cuando el refresh falla por RED (cualquier error que no sea una respuesta HTTP es
// `AuthRetryableFetchError` y no borra nada; el SIGNED_OUT offline era de versiones viejas). Lo que
// el espejo cubre hoy es OTRA cosa: `getSession()` devuelve `null` igual cuando el token está
// vencido y no pudo refrescar, y tarda ~25–30 s en decirlo (reintenta con backoff hasta agotar
// los 30 s del tick). Sin el espejo, en esa ventana no habría con qué abrir la app.
const SESSION_KEY = 'lu-session-cache'
// 🩸 ESTRICTA Y CON REINTENTOS (23/10/2026, plan 22). Con la lectura común, un SQLite lento en el
// arranque en frío (>5 s) devolvía `null` como si no hubiera espejo, y la app mandaba al login SIN
// RED: Gabriel quedó afuera de 12:00 a 14:04 hasta agarrar wifi. "No se pudo leer" no es "no hay".
const leerCacheSesion = async () => {
  for (let i = 0; i < 4; i++) {
    try { return await persistence.getEstricto(SESSION_KEY, null) } catch (_) {
      await new Promise((r) => setTimeout(r, 1500))
    }
  }
  return persistence.get(SESSION_KEY, null)
}
const escribirCacheSesion = (s) => { if (s?.access_token) persistence.set(SESSION_KEY, s) }
const borrarCacheSesion = () => persistence.set(SESSION_KEY, null)

/**
 * Última cuenta que entró en ESTE teléfono: { nombre, email }. Es lo que le permite al login
 * saludar con "Continuar como José" en vez de una pantalla en blanco (diseño v1.4).
 *
 * 🩸 Guarda SOLO nombre y email — nunca la contraseña ni ningún token. El espejo de sesión
 * (SESSION_KEY) es otra cosa y va por el puerto durable; esto es un dato de presentación y va en
 * localStorage a secas para poder leerlo SÍNCRONO en el primer render del login (con la lectura
 * async del puerto, la tarjeta aparecería un instante después y la pantalla saltaría).
 *
 * NO se borra en signOut: cerrar sesión no es "este teléfono no es más mío", y justamente después
 * de cerrar sesión es cuando más sirve que el login sepa quién sos. Se pisa sola con la próxima
 * cuenta que entre.
 */
/**
 * ¿El servidor RECHAZÓ el refresh token, o simplemente no se pudo preguntar?
 *
 * La diferencia decide si se conserva el espejo de sesión o se manda a iniciar sesión, así que
 * equivocarse acá cuesta caro en las dos direcciones: de más, se expulsa a un vendedor que estaba
 * sin señal; de menos, la app queda abierta con un token muerto haciendo consultas que devuelven
 * vacío en silencio.
 *
 * Solo cuentan las respuestas donde el servidor dijo "este token no vale": **400, 401 y 403**. Un
 * 5xx es Supabase con un mal momento y un `status` ausente es que no hubo respuesta (sin red,
 * DNS, avión): los dos son transitorios y conservan el espejo.
 */
function esRechazoDelServidor(error) {
  const s = error?.status
  return s === 400 || s === 401 || s === 403
}

/**
 * 🩸 ¿ESTA SESIÓN PUEDE ENTRAR? (02/10/2026). Incidente: un teléfono volvió SOLO a la sesión del
 * superadmin ~2 min después de que otra cuenta entrara con Google — sin login, sin recargar, solo
 * cambiando de vista. Ver `services/cuentaActiva.js` (la guarda) y `services/persistence/index.js`
 * (el storage partido que la originó). Hasta 1.44.0 `onAuthStateChange`, el arranque y el espejo
 * aplicaban la sesión que llegara, fuera de quien fuera.
 *
 * Devuelve:
 *   - 'ok'       → es la cuenta activa (o se la adopta: primer arranque tras actualizar; en la web,
 *                  siempre — ver el ⚠️ de `services/cuentaActiva.js`).
 *   - 'ignorar'  → hay un login explícito en curso: la sesión que vale es la que devuelva esa
 *                  llamada, y la aplica ella (`conLoginExplicito`). Lo que llegue mientras tanto
 *                  —p. ej. el `_recoverAndRefresh` de supabase-js al volver del selector de cuentas
 *                  de Google, que es una actividad aparte y saca al WebView de primer plano— no.
 *   - 'rechazar' → es de OTRA cuenta y nadie la pidió: se cierra todo y se vuelve a ingresar.
 *
 * ⚠️ El modo sin conexión NO cambia: el espejo y la sesión degradada son de la MISMA cuenta activa,
 * así que pasan por 'ok' como siempre.
 */
function veredictoCuenta(s) {
  const id = s?.user?.id
  if (!id) return 'ok'
  if (hayLoginExplicito()) return 'ignorar'
  const activa = leerCuentaActiva()
  if (activa === id) return 'ok'
  // Web (la sesión sigue a la del storage compartido) o primer arranque con 1.44.1 (se adopta UNA vez).
  if (!guardaActiva() || activa === null) { fijarCuentaActiva(id); return 'ok' }
  return 'rechazar'
}

const AVISO_SESION_AJENA = 'Se cerró la sesión por seguridad. Ingresá de nuevo.'

// El enlace del correo para recuperar la contraseña vuelve al APK por el puente `public/oauth.html`: el
// navegador no sigue un 302 del servidor hacia `com.launion.app://`, pero sí la navegación que hace la página.
const PUENTE_APK = 'https://app.dist-at.com/oauth.html'
const REVISAR_EMPRESA_MS = 10 * 60 * 1000

/**
 * 🩸 POR QUÉ SE CERRÓ LA SESIÓN (25/10/2026, plan 23, db/91). El 24/10 un vendedor entró y salió 26
 * veces en una tarde y el servidor no podía decir si tocó un botón o si la app lo echó: los siete
 * caminos terminan en el mismo `POST /logout`.
 *
 * Se anota PRIMERO en el teléfono y después se manda: en el rechazo de "sesión ajena" el cliente ya
 * filtra la sesión, la RPC sale como anon y la base devuelve `false` (no anotó). Lo que no se
 * confirma queda y sale con el próximo login (`enviarCierresPendientes`). Techo de 2,5 s: anotar
 * nunca puede demorar ni bloquear una salida.
 */
const CIERRES_KEY = 'lu-cierres-pendientes'
const leerCierres = () => { try { return JSON.parse(localStorage.getItem(CIERRES_KEY) || '[]') } catch (_) { return [] } }
const guardarCierres = (l) => { try { localStorage.setItem(CIERRES_KEY, JSON.stringify(l.slice(-20))) } catch (_) { /* sin storage no hay rastro, y la salida sigue */ } }

async function enviarCierresPendientes() {
  const pendientes = leerCierres()
  if (!pendientes.length) return
  const quedan = []
  for (const c of pendientes) {
    const { data, error } = await supabase.rpc('registrar_cierre_sesion', { p_motivo: c.motivo, p_detalle: c.detalle })
      .then((r) => r, () => ({ data: false }))
    if (error || data !== true) quedan.push(c)
  }
  guardarCierres(quedan)
}

function anotarCierre(motivo, detalle = {}) {
  guardarCierres([...leerCierres(), {
    motivo,
    detalle: { ...detalle, ts: new Date().toISOString(), version: APP_VERSION, online: typeof navigator !== 'undefined' ? navigator.onLine : null },
  }])
  return Promise.race([enviarCierresPendientes(), new Promise((r) => setTimeout(r, 2500))]).catch(() => {})
}

const ULTIMO_KEY = 'lu-ultimo-ingreso'
const RECORDAR_KEY = 'lu-recordar-usuario'

// Cuentas sin email real (db/78): crear-usuario arma <usuario>@usuarios.dist-at.invalid — dominio
// reservado (RFC 2606), nadie recibe nada ahí. El login hace el camino inverso acá abajo, y
// cualquier pantalla que mostraría ese email la reemplaza por el nombre de usuario (la parte antes
// de la @, que es exactamente lo que se tipeó al crear la cuenta).
const DOMINIO_USUARIO = 'usuarios.dist-at.invalid'
export const esEmailSintetico = (email) => !!email && email.toLowerCase().endsWith('@' + DOMINIO_USUARIO)
/** Lo que hay que MOSTRAR en pantalla: el usuario si la cuenta es sintética, si no el email tal cual. */
export const identidadVisible = (email) => (esEmailSintetico(email) ? email.split('@')[0] : email) || ''

export function leerUltimoIngreso() {
  try {
    const raw = localStorage.getItem(ULTIMO_KEY)
    const v = raw ? JSON.parse(raw) : null
    return v && v.email ? v : null
  } catch (_) { return null }
}

/** El "Recordar mi usuario" del login. Prendido salvo que se lo apague explícitamente. */
export function quiereRecordar() {
  try { return localStorage.getItem(RECORDAR_KEY) !== '0' } catch (_) { return true }
}

/** Lo llama el login al tocar la casilla. Apagarlo borra además lo que ya estaba guardado. */
export function setRecordarUsuario(valor) {
  try {
    localStorage.setItem(RECORDAR_KEY, valor ? '1' : '0')
    if (!valor) localStorage.removeItem(ULTIMO_KEY)
  } catch (_) { /* modo privado: la preferencia dura lo que dure la sesión */ }
}

function recordarIngreso(s) {
  const u = s?.user
  if (!u?.email) return
  if (!quiereRecordar()) return // la persona pidió que este teléfono no se acuerde de ella
  const m = u.user_metadata || {}
  try {
    localStorage.setItem(ULTIMO_KEY, JSON.stringify({
      email: u.email,
      nombre: m.full_name || m.name || '',
      foto: m.avatar_url || m.picture || '',
      // Con qué entró la última vez (29/09/2026, db/78). La tarjeta "Continuar como…" de
      // LoginView dispara Google directo: sin esto, una cuenta con usuario/contraseña quedaría
      // ofreciendo ese botón, y tocarlo abriría el selector de cuentas de Google para una cuenta
      // que no tiene ninguna identidad Google — un login que no puede funcionar nunca.
      metodo: u.app_metadata?.provider === 'google' ? 'google' : 'password',
    }))
  } catch (_) { /* modo privado: el login arranca sin tarjeta, y no pasa nada */ }
}

/**
 * Sesión + perfil del usuario (multi-tenant). El perfil trae {rol, id_empresa, activo}.
 * El acceso a la app se decide con esto: sin sesión → Login; sesión pendiente
 * (sin rol o inactivo) → Pendiente; ok → app según rol.
 */
const AuthContext = createContext(null)

// Client ID *Web* del proveedor Google de Supabase (público). Se pasa a
// GoogleAuth.initialize para que el idToken nativo tenga ese `aud` y Supabase lo valide.
const GOOGLE_WEB_CLIENT_ID = '253436593980-9em17irlog4t2n78c0g85tuksmbo8nqo.apps.googleusercontent.com'

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [perfil, setPerfil] = useState(null)
  const [loading, setLoading] = useState(true)
  const [perfilLoading, setPerfilLoading] = useState(false)
  const [perfilError, setPerfilError] = useState(false)
  const [authError, setAuthError] = useState(null) // error del login nativo
  const [authStatus, setAuthStatus] = useState(null) // diagnóstico en pantalla del login nativo
  // Aviso para el login cuando se rechazó una sesión de otra cuenta (ver `veredictoCuenta`).
  const [avisoSesion, setAvisoSesion] = useState(null)
  // Recuperar la contraseña (V-04). Se lee del equipo: sobrevive a que Android reinicie la app.
  const [recuperacion, setRecuperacion] = useState(() => leerRecuperacion())
  /**
   * Contador que sube UNA vez: cuando la app arrancó con un token vencido y después consiguió uno
   * bueno. Los hooks de LECTURA lo llevan en sus dependencias para volver a consultar lo que se
   * les cayó con 401 en el arranque. No es un "refrescar cada tanto": sube solo saliendo de un
   * arranque degradado. Ver el comentario largo de `restaurarDesdeEspejo`.
   */
  const [authEpoch, setAuthEpoch] = useState(0)
  // El access_token con el que se abrió en modo degradado, o null si el arranque fue sano.
  const tokenDegradadoRef = useRef(null)
  // El access_token del espejo con el que YA se abrió la app (safety de 6 s o restaurarDesdeEspejo),
  // para no repetir el `setSession` + `cargarPerfil` cuando los dos caminos llegan al mismo espejo.
  const sesionAbiertaConRef = useRef(null)

  // Carga el perfil con timeout + reintentos, sin colgar la app: si la red está
  // lenta/cortada (ahorro de energía), no deja "Cargando…" para siempre.
  //
  // Offline-first: el perfil se cachea localmente. Si hay caché para este usuario,
  // se usa DE INMEDIATO (el Gate deja pasar y el GPS arranca ya) mientras se
  // revalida en segundo plano. Si la red falla y hay caché, NO se marca error —
  // seguir con el perfil viejo es mejor que trabar la app sin GPS al reabrirla
  // sin señal (ver AuthContext/App.jsx: Gate bloquea todo mientras !perfil).
  const cargarPerfil = useCallback(async (userId) => {
    if (!userId) { setPerfil(null); setPerfilError(false); setPerfilLoading(false); return }
    // 🩸 ANTES del await de la caché, no después (12/09/2026). En el APK esa lectura cruza el puente
    // de SQLite (y en frío paga la init), y en ese instante había sesión, perfil null y loading
    // false: el Gate caía en `!aprobado` y mostraba un flash de "Tu cuenta está esperando permiso".
    setPerfilLoading(true)
    const cached = await leerCachePerfil(userId)
    if (cached) { setPerfil(cached); setPerfilError(false); anotarEmpresa(cached.id_empresa) }
    if (!cached) setPerfilError(false)
    try {
      const { data } = await fetchPerfil(userId)
      if (data) { setPerfil(data); escribirCachePerfil(userId, data); anotarEmpresa(data.id_empresa) }
      else if (!cached) setPerfil(null)
      setPerfilError(false)
    } catch (_) {
      if (!cached) setPerfilError(true) // sin caché y sin red → el Gate ofrece "Reintentar"
    } finally {
      setPerfilLoading(false)
    }
  }, [])

  /**
   * 🩸 Apareció una sesión de OTRA cuenta sin login explícito (02/10/2026). No se aplica: se cierra
   * todo —estado de React, espejo, sesión local de supabase-js, uploader nativo— y se va al login
   * con un aviso. La cuenta activa queda en "ninguna" (`''`): lo próximo que entre tiene que ser un
   * login explícito. Es idempotente: el `signOut` de abajo relee el storage, la lectura filtrada
   * vuelve a avisar, y ese segundo aviso cae dentro de la ventana de `rechazandoRef`.
   *
   * El aviso en el login sale solo si había una cuenta adentro (activa con id). Si ya se había
   * cerrado sesión (activa `''`) y aparece una sesión vieja —p. ej. un "Cerrar sesión" sin red, que
   * supabase-js no termina de borrar—, se limpia en silencio: la persona ya estaba en el login.
   */
  const rechazandoRef = useRef(false)
  const rechazarSesionAjena = useCallback((info) => {
    const activa = leerCuentaActiva()
    console.warn('[auth] 🩸 sesión de otra cuenta rechazada', { ...info, activa })
    fijarCuentaActiva('')
    tokenDegradadoRef.current = null
    sesionAbiertaConRef.current = null
    setSession(null)
    setPerfil(null)
    setAuthStatus(null)
    setAuthError(null)
    if (activa) setAvisoSesion(AVISO_SESION_AJENA)
    setLoading(false)
    if (rechazandoRef.current) return
    rechazandoRef.current = true
    // 🩸 Cada paso diferido revalida (02/10/2026, revisión): si en el medio entró una cuenta por login
    // explícito ("Continuar como…" con un toque), la cuenta activa ya no es '' y este signOut le
    // borraría la sesión NUEVA (y las consultas saldrían como anon). Ahí se corta.
    const sigueRechazada = () => leerCuentaActiva() === '' && !hayLoginExplicito()
    setTimeout(async () => {
      try {
        if (!sigueRechazada()) return
        try { await cerrarSesionUploader() } catch (_) { /* nunca bloquear */ }
        if (!sigueRechazada()) return
        try { await borrarCacheSesion() } catch (_) { /* idem */ }
        if (!sigueRechazada()) return
        await anotarCierre('sesion-ajena', { origen: info?.origen || null, recibida: info?.recibida || null, activa: activa || null })
        if (!sigueRechazada()) return
        try { await supabase.auth.signOut({ scope: 'local' }) } catch (_) { /* idem */ }
      } finally {
        setTimeout(() => { rechazandoRef.current = false }, 3000)
      }
    }, 0)
  }, [])

  useEffect(() => alDetectarSesionAjena(rechazarSesionAjena), [rechazarSesionAjena])

  /**
   * Un login EXPLÍCITO (Google nativo, contraseña, registro, deep link): mientras corre, los eventos
   * de sesión se ignoran (`veredictoCuenta` → 'ignorar'); cuando vuelve bien, la sesión que devolvió
   * el SERVIDOR pasa a ser la cuenta activa y se aplica acá — no la que haya en el storage.
   */
  const aplicarLoginExplicito = useCallback((s) => {
    if (!s?.user?.id) return
    fijarCuentaActiva(s.user.id)
    setAvisoSesion(null)
    // Los motivos de salida que no llegaron a anotarse (db/91) salen con la sesión nueva.
    setTimeout(() => { enviarCierresPendientes().catch(() => {}) }, 3000)
    tokenDegradadoRef.current = null
    // Entrar de otra forma abandona la recuperación pendiente. La del código o la del enlace ya quedó
    // anotada como `clave` para esta cuenta (services/supabase.js) y se conserva.
    if (!faltaClaveNueva(leerRecuperacion(), s.user.id)) olvidarRecuperacion()
    setRecuperacion(leerRecuperacion())
    escribirCacheSesion(s); recordarIngreso(s); setSession(s); cargarPerfil(s.user.id)
    setLoading(false)
  }, [cargarPerfil])

  const conLoginExplicito = useCallback(async (llamada) => {
    empezarLoginExplicito()
    try {
      const r = await llamada()
      if (!r?.error && r?.data?.session) aplicarLoginExplicito(r.data.session)
      return r
    } finally {
      terminarLoginExplicito()
    }
  }, [aplicarLoginExplicito])

  // ---- 2FA TOTP (29/09/2026, Tarea 2.2, fase 1: gate solo en el front) ----
  // `mfaNivel`/`mfaSiguiente` son el `currentLevel`/`nextLevel` tal cual los documenta Supabase
  // (auth-mfa#add-a-challenge-step-to-login) — se usan sin traducir a un estado propio para no
  // duplicar la tabla de combinaciones que ellos ya mantienen:
  //   aal1/aal1 → sin ningún factor          aal1/aal2 → tiene factor, falta verificar esta sesión
  //   aal2/aal2 → verificado, pasa            aal2/aal1 → factor dado de baja (JWT viejo)
  // `null` en cualquiera de los dos es "todavía no se consultó", nunca "no tiene". No se recalcula
  // en cada refresh de token (eso pasaría por cada `session` nuevo): solo al cambiar de cuenta o
  // tras un arranque degradado (authEpoch), más lo que las pantallas de MFA pidan a mano con
  // `refetchMfa` apenas activan/verifican/recuperan.
  const [mfaNivel, setMfaNivel] = useState(null)
  const [mfaSiguiente, setMfaSiguiente] = useState(null)
  const [mfaError, setMfaError] = useState(false)
  // Activación VOLUNTARIA (Mi cuenta). El estado vive acá y no en el menú para que girar el teléfono o
  // cambiar de panel no desmonte la pantalla en medio del QR o de los códigos.
  const [mfaVoluntario, setMfaVoluntario] = useState(false)
  const cargarMfa = useCallback(async () => {
    if (!hasSupabase) return
    setMfaError(false)
    try {
      const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
      if (error || !data) { setMfaError(true); return } // deja mfaNivel/mfaSiguiente como estaban: el Gate ofrece "Reintentar", no un loader infinito
      setMfaNivel(data.currentLevel || 'aal1')
      setMfaSiguiente(data.nextLevel || 'aal1')
    } catch (_) {
      setMfaError(true) // getAuthenticatorAssuranceLevel() no debería tirar (lee la sesión cacheada), pero mejor no confiar
    }
  }, [])

  useEffect(() => {
    if (session?.user?.id) cargarMfa()
    else { setMfaNivel(null); setMfaSiguiente(null); setMfaError(false); setMfaVoluntario(false) }
  }, [session?.user?.id, authEpoch, cargarMfa])

  // ---- Aceptación de la política de privacidad (29/09/2026, Tarea 2.3, db/81) ----
  // `politicaPendiente`: null mientras no se consultó, true si hay una versión vigente
  // (`app_config.politica_version`) que esta cuenta todavía no aceptó, false si está al día O si el
  // gate está apagado (versión null — el documento sigue en revisión legal). Va DESPUÉS del gate de
  // MFA en App.jsx: no tiene sentido pedirle esto a una sesión que ni siquiera pasó la verificación.
  //
  // `mfaObligatoria` (db/83) sale de la MISMA consulta a `app_config`: `true` = el Gate exige activar la
  // 2FA a quien no tenga factor; `false` = no se exige (default). `null` = todavía no se consultó.
  const [politicaPendiente, setPoliticaPendiente] = useState(null)
  const [politicaUrl, setPoliticaUrl] = useState(null)
  const [politicaError, setPoliticaError] = useState(false)
  const [mfaObligatoria, setMfaObligatoria] = useState(null)
  const cargarPolitica = useCallback(async () => {
    if (!hasSupabase) return
    setPoliticaError(false)
    // 🩸 SIN RED, LA APP ABRE (29/09/2026). La primera versión de este gate mostraba "Reintentar" si
    // `app_config` no contestaba — pero esta consulta corre en CADA arranque, y esta es una app
    // offline-first: un vendedor que la abre sin cobertura habría quedado afuera, con o sin política
    // vigente. Estas dos cosas son gates de CUMPLIMIENTO, no de seguridad de datos (eso lo hace la
    // RLS del servidor), y ninguna vale una jornada de trabajo perdida. Sin respuesta se deja pasar y
    // se vuelve a preguntar en el próximo arranque con red (o cuando `authEpoch` avisa que volvió).
    const abrir = () => { setMfaObligatoria(false); setPoliticaPendiente(false) }
    try {
      const { data: cfg, error: errCfg } = await supabase.from('app_config').select('politica_version, politica_url, mfa_obligatoria').maybeSingle()
      if (errCfg) { abrir(); return }
      setMfaObligatoria(cfg?.mfa_obligatoria === true)
      const version = cfg?.politica_version
      setPoliticaUrl(cfg?.politica_url || null)
      if (!version) { setPoliticaPendiente(false); return } // gate apagado: sin versión vigente todavía
      const { data: acept, error: errAcept } = await supabase
        .from('aceptaciones_legales').select('id')
        .eq('documento', 'politica_privacidad').eq('version', version).maybeSingle()
      if (errAcept) { setPoliticaPendiente(false); return }
      setPoliticaPendiente(!acept)
    } catch (_) {
      abrir()
    }
  }, [])

  useEffect(() => {
    if (session?.user?.id) cargarPolitica()
    else { setPoliticaPendiente(null); setPoliticaUrl(null); setPoliticaError(false); setMfaObligatoria(null) }
  }, [session?.user?.id, authEpoch, cargarPolitica])

  // ---- Empresa desactivada (db/125) ----
  // Se guarda PARA QUIÉN se determinó: una respuesta que llega tarde no puede afectar a otra cuenta.
  // `null` de la consulta es "no se pudo saber" y no cambia nada (lib/empresaApagada).
  const [empresaApagadaDe, setEmpresaApagadaDe] = useState(null)
  const revisarEmpresa = useCallback(async () => {
    const uid = session?.user?.id
    if (!hasSupabase || !uid) return null
    const apagada = await consultarEmpresaApagada(supabase, uid)
    if (apagada !== null) setEmpresaApagadaDe(apagada ? uid : null)
    return apagada
  }, [session?.user?.id])

  useEffect(() => {
    if (!session?.user?.id) return undefined
    revisarEmpresa()
    let ultima = Date.now()
    const alVolver = () => {
      if (document.visibilityState !== 'visible' || Date.now() - ultima < REVISAR_EMPRESA_MS) return
      ultima = Date.now()
      revisarEmpresa()
    }
    document.addEventListener('visibilitychange', alVolver)
    return () => document.removeEventListener('visibilitychange', alVolver)
  }, [session?.user?.id, authEpoch, revisarEmpresa])

  useEffect(() => {
    if (!hasSupabase) { setLoading(false); return }
    let active = true
    // `true` cuando getSession() ya contestó (con sesión o sin ella). Lo mira el safety de abajo.
    let sesionResuelta = false
    // Red de seguridad: nunca quedarse trabado en "Cargando…".
    //
    // 🩸 Y SI HAY ESPEJO, ABRE CON EL ESPEJO — no suelta a Login (12/09/2026). Al reabrir sin señal
    // con el token vencido, getSession() tarda ~25–30 s en devolver null (supabase-js reintenta el
    // refresh con backoff hasta agotar el tick de 30 s). Hasta hoy este timeout bajaba `loading` a
    // los 6 s con `session` todavía null, así que el Gate mostraba la pantalla de INGRESO durante
    // ~20 s a un vendedor que estaba logueado; si tocaba "Continuar como…" sin red caía al cartel de
    // "Sin conexión", y recién después la app abría sola. Eso era "el modo offline no permanece".
    // Ahora a los 6 s se aplica el espejo (el mismo trío que `restaurarDesdeEspejo`, sin llamar a
    // `supabase.auth.setSession`: el refresh de supabase-js ya está en curso). La cadena de
    // getSession() sigue y refina: sesión fresca → la pisa (y `authEpoch` recarga lo que falló);
    // null → `restaurarDesdeEspejo` decide si el servidor la rechazó. Con red normal getSession()
    // contesta en menos de 6 s y nada de esto corre.
    const safety = setTimeout(async () => {
      if (!active || sesionResuelta) return
      const cached = await leerCacheSesion()
      const veredicto = cached ? veredictoCuenta(cached) : null
      if (active && !sesionResuelta && veredicto === 'rechazar') rechazarSesionAjena({ origen: 'espejo-6s', recibida: cached.user?.id })
      else if (active && !sesionResuelta && cached && veredicto === 'ok') {
        tokenDegradadoRef.current = cached.access_token
        sesionAbiertaConRef.current = cached.access_token
        setSession(cached)
        cargarPerfil(cached.user?.id)
      }
      if (active) setLoading(false)
    }, 6000)

    // Restaura la sesión espejada cuando getSession no la devuelve (offline / refresh fallido).
    // Setea el estado de React para que el Gate pase, y le pasa los tokens a supabase-js para que
    // pueda refrescar solo al volver la red. El token vencido no importa offline (ninguna API
    // responde igual). Devuelve la sesión restaurada, o null si no había espejo.
    const restaurarDesdeEspejo = async () => {
      const cached = await leerCacheSesion()
      if (!cached || !active) return null
      // 🩸 La guarda va ANTES del `supabase.auth.setSession`: ese setSession ESCRIBE los tokens del
      // espejo en el storage de auth-js. Con un espejo de otra cuenta, eso era reinstalarla.
      const veredicto = veredictoCuenta(cached)
      if (veredicto === 'rechazar') { rechazarSesionAjena({ origen: 'espejo', recibida: cached.user?.id }); return null }
      if (veredicto !== 'ok') return null
      // 🩸 EL `await` NO ES COSMÉTICO (18/08/2026). Hasta hoy este `setSession` salía sin esperar y
      // con el error tragado, así que el Gate dejaba pasar a la app con el token VENCIDO del
      // espejo. Todas las pantallas montan y disparan sus consultas en ese instante — perfiles,
      // `ultimas_posiciones`, los recorridos del día— y las tres se iban con ese token muerto:
      // **401, y el mapa vacío**. Treinta segundos después supabase-js refrescaba solo y
      // `onAuthStateChange` actualizaba la sesión… pero ningún hook depende de `session`, así que
      // nada volvía a consultar y el mapa se quedaba vacío hasta cerrar sesión y volver a entrar.
      // Ése era el "después de una actualización o de terminar la jornada no aparecen las
      // ubicaciones": los dos casos son una REAPERTURA con el token ya vencido.
      // Esperarlo hace que la app arranque con el token bueno cuando hay red.
      //
      // 🩸 Y EL VEREDICTO VA ANTES DE ABRIR (18/09/2026). Hasta hoy el `setSession(cached)` de React
      // iba ARRIBA de este await: el Gate abría con el espejo, todas las vistas disparaban sus
      // consultas con el token muerto (ráfaga de 401 y de 200 vacíos, cartel rojo de «no se
      // pudieron cargar las ubicaciones») y recién después llegaba el 400 y la app saltaba al
      // Login. Medido el 18/09 en `localhost` con una sesión revocada desde otro dispositivo. Ahora
      // se le pregunta primero al servidor: sesión nueva → se abre con ella; rechazo → Login directo
      // sin montar nada; sin red → recién ahí se abre con el espejo (modo sin conexión).
      try {
        const { data, error } = await supabase.auth.setSession({
          access_token: cached.access_token, refresh_token: cached.refresh_token,
        })
        if (!error && data?.session?.access_token) {
          if (data.session.access_token !== cached.access_token) {
            tokenDegradadoRef.current = null
            if (active) escribirCacheSesion(data.session)
          }
          if (active) { setSession(data.session); cargarPerfil(data.session.user?.id) }
          return data.session
        }
        if (error && esRechazoDelServidor(error)) {
          // 🩸 Y ACÁ ESTÁ LA PARTE QUE HACÍA EL BUG INVISIBLE. Si el servidor CONTESTA que el
          // refresh token ya no vale (400/401/403), la sesión está muerta y no hay nada que
          // esperar: sin esto, la app seguía abierta con un token vencido y **las consultas salían
          // como `anon`** — o sea que RLS devolvía CERO FILAS *sin un solo error*. El mapa quedaba
          // vacío, sin cartel, sin nada en consola, indistinguible de un día sin recorridos.
          // Reproducido el 18/08/2026 con el token vencido hacía 9,1 h: 0 marcadores, 0 trazos y
          // `[recorridos] carga completa VACÍA`.
          // El espejo se borra SOLO en este caso. Un fallo de red (o un 5xx de Supabase) sigue
          // conservándolo: ése es todo el motivo por el que el espejo existe (auto-login offline).
          await borrarCacheSesion()
          tokenDegradadoRef.current = null
          if (active) { setSession(null); setPerfil(null) }
          return null
        }
      } catch (_) { /* offline: se abre igual, en modo sin conexión (es el motivo del espejo) */ }
      // Sin veredicto (sin red, 5xx, timeout): modo sin conexión con el espejo. Si el safety de los
      // 6 s ya abrió con este mismo espejo, no repetir el trío (otra lectura de SQLite y otros tres
      // intentos de fetchPerfil sin red); el `session` de React ya es este.
      tokenDegradadoRef.current = cached.access_token
      if (active && sesionAbiertaConRef.current !== cached.access_token) {
        sesionAbiertaConRef.current = cached.access_token
        setSession(cached)
        cargarPerfil(cached.user?.id)
      }
      return cached
    }

    supabase.auth.getSession().then(async ({ data }) => {
      sesionResuelta = true
      if (!active) return
      setRecuperacion(leerRecuperacion()) // en la web, el enlace del correo ya se canjeó a esta altura
      const veredicto = data.session ? veredictoCuenta(data.session) : null
      if (veredicto === 'rechazar') {
        rechazarSesionAjena({ origen: 'getSession', recibida: data.session.user?.id })
      } else if (veredicto === 'ignorar') {
        // Un login explícito en curso aplica su propia sesión al volver.
      } else if (data.session) {
        // Si el safety ya abrió con el espejo y este es el MISMO token (llegó lento pero vivo), el
        // arranque no fue degradado: sin esto, el próximo refresco rutinario subiría authEpoch al
        // vicio y recargaría la jornada entera.
        if (tokenDegradadoRef.current === data.session.access_token) tokenDegradadoRef.current = null
        escribirCacheSesion(data.session)
        setSession(data.session)
        cargarPerfil(data.session.user?.id) // en background
      } else {
        // Sin sesión viva: puede ser primer arranque (no hay espejo → Login) o reapertura offline
        // con el token vencido (hay espejo → abrir igual, modo sin conexión).
        await restaurarDesdeEspejo()
      }
      setLoading(false) // NO esperamos el perfil (offline-first)
      clearTimeout(safety)
    }).catch(async () => {
      sesionResuelta = true
      if (!active) return
      await restaurarDesdeEspejo()
      setLoading(false)
    })

    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      // Solo ESCRIBIR el espejo cuando hay sesión. NO borrarlo ante un `s` null: un refresh
      // fallido offline emite SIGNED_OUT y perderíamos el auto-login. El borrado va en signOut().
      if (s) {
        // 🩸 Primero, DE QUIÉN es (02/10/2026). INITIAL_SESSION / SIGNED_IN / TOKEN_REFRESHED /
        // USER_UPDATED / MFA_CHALLENGE_VERIFIED de la cuenta activa pasan como siempre; una sesión de
        // otra cuenta que llega sola (p. ej. el SIGNED_IN que emite `_recoverAndRefresh` con lo que
        // encontró en el storage) se rechaza.
        const veredicto = veredictoCuenta(s)
        if (veredicto === 'ignorar') return
        if (veredicto === 'rechazar') { rechazarSesionAjena({ origen: event, recibida: s.user?.id }); return }
        escribirCacheSesion(s); recordarIngreso(s); setSession(s); cargarPerfil(s.user?.id)
        if (event === 'PASSWORD_RECOVERY') setRecuperacion(leerRecuperacion())
        // La OTRA mitad del arreglo. Si la app arrancó con el token vencido y SIN red (el `await`
        // de arriba no pudo renovarlo), las consultas del arranque ya fallaron con 401. Cuando la
        // red vuelve, supabase-js refresca solo y cae acá: ese es el único momento en que se sabe
        // que lo que falló ahora puede funcionar. `authEpoch` avisa a los hooks de lectura para
        // que vuelvan a consultar.
        //
        // ⚠️ Se compara el TOKEN, no se cuenta el evento: `onAuthStateChange` dispara también al
        // suscribirse y en cada refresco normal (~cada hora). Bumpear en todos recargaría la
        // jornada entera —~200 KB por datos móviles— sin que nada estuviera roto.
        if (tokenDegradadoRef.current && s.access_token !== tokenDegradadoRef.current) {
          tokenDegradadoRef.current = null
          setAuthEpoch((n) => n + 1)
        }
      }
      setLoading(false)
    })

    return () => { active = false; clearTimeout(safety); sub.subscription.unsubscribe() }
  }, [cargarPerfil, rechazarSesionAjena])

  // Captura el retorno al APK por deep link (com.launion.app://auth): el login de Google de los APK
  // viejos y el enlace del correo para recuperar la contraseña. Los dos llegan con ?code=... (PKCE).
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    const sub = CapApp.addListener('appUrlOpen', async ({ url }) => {
      if (!url || !url.includes('auth')) return
      try { await Browser.close() } catch (_) {}
      try {
        const { error: err, code } = leerRetornoAuth(url)
        // 1) Error explícito devuelto por el proveedor / Supabase.
        if (err) { setAuthError(decodeURIComponent(err)); return }

        // 2) PKCE: ?code=... → intercambio por sesión. Es el ÚNICO camino que crea una sesión desde un
        // enlace: los tokens sueltos ya no se aceptan (V-08, ver lib/retornoAuth).
        if (code) {
          const { error } = await conLoginExplicito(() => supabase.auth.exchangeCodeForSession(code))
          if (error) setAuthError(error.message)
          else setAuthError(null)
          return
        }

        setAuthError('No se recibió el código de acceso. Revisá que com.launion.app://auth esté en las Redirect URLs de Supabase.')
      } catch (e) {
        setAuthError(e?.message || 'Error procesando el retorno del login.')
      }
    })
    return () => { sub.then((s) => s.remove()) }
  }, [conLoginExplicito])

  const signInWithGoogle = async () => {
    setAuthError(null)
    setAvisoSesion(null)

    // NATIVO (APK): login con el selector de cuentas de Android (sin navegador ni
    // deep link, que no funcionaban en estos equipos). El idToken se canjea por
    // sesión de Supabase con signInWithIdToken.
    if (Capacitor.isNativePlatform()) {
      try {
        // El plugin NO auto-inicializa el cliente en Android (load() vacío): hay que
        // llamar initialize() antes de signIn(), o signIn() crashea (cliente null).
        setAuthStatus('0/3 · Inicializando Google…')
        await GoogleAuth.initialize({
          clientId: GOOGLE_WEB_CLIENT_ID,
          scopes: ['profile', 'email'],
          grantOfflineAccess: false,
        })
        setAuthStatus('1/3 · Abriendo Google…')
        const res = await GoogleAuth.signIn()
        const idToken = res?.authentication?.idToken || res?.idToken || null
        setAuthStatus(`2/3 · Cuenta: ${res?.email || '¿?'} · idToken ${idToken ? 'OK (' + idToken.length + ')' : 'FALTA'}`)
        if (!idToken) {
          setAuthError('Google no devolvió idToken. res=' + JSON.stringify(res).slice(0, 260))
          return { error: true }
        }
        const { data, error } = await conLoginExplicito(() => supabase.auth.signInWithIdToken({ provider: 'google', token: idToken }))
        if (error) {
          setAuthError(`Supabase rechazó el token: ${error.message} (status ${error.status ?? '?'})`)
          setAuthStatus(null)
          return { error }
        }
        setAuthStatus(`3/3 · Sesión ${data?.session ? 'creada' : 'NO'} · ${data?.user?.email || '¿?'}`)
        return { error: null }
      } catch (e) {
        // 🩸 EL CÓDIGO VA EN EL MENSAJE (17/09/2026). El plugin de Google rechaza con un texto fijo
        // ("Something went wrong") y pone el GoogleSignInStatusCode en `e.code`: 7 = sin red,
        // 10 = SHA-1/client id mal registrados, 12500 = Play Services o cuenta del teléfono. Hasta
        // hoy se mostraba sólo `e.message` y el soporte adivinaba entre "es su internet" y "es el
        // APK" con la misma captura. `clasificar()` en LoginView lee ese número para elegir cartel.
        const msg = (e?.message || JSON.stringify(e) || String(e)).slice(0, 260)
        const code = e?.code != null && e.code !== '' ? ` (código ${e.code})` : ''
        setAuthError('Excepción en el login: ' + msg + code)
        setAuthStatus(null)
        return { error: e }
      }
    }

    // WEB / PWA: flujo OAuth por redirección del navegador (funciona en la web).
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin + (import.meta.env.BASE_URL || '/') },
    })
    if (error) setAuthError(error.message)
    return { data, error }
  }

  // Ingreso con usuario/email + contraseña, para las cuentas que da de alta el admin
  // (ver Edge Function crear-usuario). Convive con Google: el onAuthStateChange de
  // arriba levanta la sesión y dispara la carga del perfil igual que en el OAuth.
  //
  // Acepta las DOS puertas de crear-usuario (db/78): con `@` es un email real y se manda tal
  // cual; sin `@` es un nombre de usuario y se completa con el dominio sintético — el mismo que
  // arma la Edge Function al crear la cuenta, así que el resultado siempre es el email real de
  // auth.users, tenga o no destinatario de verdad.
  const signInWithPassword = async ({ entrada, password }) => {
    setAuthError(null)
    setAvisoSesion(null)
    const texto = (entrada || '').trim().toLowerCase()
    if (!texto || !password) {
      const msg = 'Ingresá tu usuario o email y tu contraseña.'
      setAuthError(msg)
      return { error: { message: msg } }
    }
    const correo = texto.includes('@') ? texto : `${texto}@${DOMINIO_USUARIO}`
    const { data, error } = await conLoginExplicito(() => supabase.auth.signInWithPassword({ email: correo, password }))
    // Mensaje humano para el error más común; el resto se muestra tal cual.
    if (error) setAuthError(/invalid login/i.test(error.message) ? 'Usuario/email o contraseña incorrectos.' : error.message)
    return { data, error }
  }

  /**
   * Alta propia, sin admin de por medio (29/09/2026, db/78 — segunda tanda). `crear-usuario`
   * necesita que YA exista un admin logueado; acá no hay nadie todavía. La persona elige su propio
   * usuario y contraseña, la Edge Function `registrar-usuario` crea la cuenta SIN rol ni empresa
   * (pendiente, igual que quien entra con Google por primera vez) y recién ahí se hace login con
   * lo que acaba de elegir — el Gate la manda sola a la pantalla de espera.
   *
   * `codigo` es el código de invitación de un solo uso (db/79, `generar_codigo_registro`): un
   * admin lo genera para esta persona puntual y se invalida apenas se usa una vez, así que
   * compartirlo de más no sirve para crear cuentas en cadena.
   */
  const registrarUsuario = async ({ usuario, password, nombre, telefono, codigo }) => {
    const { data, error: errFn } = await supabase.functions.invoke('registrar-usuario', {
      body: { usuario, password, nombre, telefono, codigo },
    })
    if (errFn || !data?.ok) {
      // functions.invoke: ante un !2xx `data` viene null y el cuerpo {error} queda en err.context.
      let code = data?.error || null
      if (errFn && !code) {
        try { code = (await errFn.context.json())?.error } catch (_) { code = errFn.message }
      }
      return { error: { code: code || 'error-inesperado' } }
    }
    return signInWithPassword({ entrada: usuario, password })
  }

  /**
   * Recuperar la contraseña, paso 1: pide el correo con el código (V-04). Antes mandaba solo un enlace,
   * que desde el teléfono se abría en un navegador sin el verificador PKCE, y nadie mostraba dónde poner
   * la contraseña nueva.
   *
   * No revela si el email existe: solo se muestran los errores que no dependen de la cuenta. El tope de
   * correos por cuenta o un fallo de envío aparecen únicamente si la cuenta existe.
   */
  const pedirCodigoRecuperacion = async (email) => {
    const correo = (email || '').trim().toLowerCase()
    const redirectTo = Capacitor.isNativePlatform() ? PUENTE_APK : `${window.location.origin}${import.meta.env.BASE_URL}`
    let error = null
    try {
      ({ error } = await supabase.auth.resetPasswordForEmail(correo, { redirectTo }))
    } catch (e) {
      error = e
    }
    if (esLimiteDeIntentos(error)) return { error: TEXTO_LIMITE }
    if (esFalloDeRed(error)) return { error: SIN_CONEXION }
    setRecuperacion(anotarPedido(correo))
    return { error: null }
  }

  /** Paso 2: el código de 8 números abre una sesión de recuperación. */
  const verificarCodigoRecuperacion = async (email, codigo) => {
    try {
      const { error } = await conLoginExplicito(() => supabase.auth.verifyOtp({
        email: (email || '').trim().toLowerCase(), token: codigo, type: 'recovery',
      }))
      return { error }
    } catch (error) {
      return { error }
    }
  }

  /** La persona volvió al ingreso sin escribir el código. */
  const olvidarPedidoRecuperacion = () => { olvidarRecuperacion(); setRecuperacion(null) }

  /** Paso 3 hecho: la contraseña nueva ya está puesta. */
  const terminarRecuperacion = async () => {
    // Si además un admin se la había reseteado, ya no hay que pedirle otra. Sin bloquear: si esto falla,
    // la pide `CambioContrasenaObligatorio`.
    await supabase.rpc('marcar_contrasena_cambiada').then(() => {}, () => {})
    await cargarPerfil(session?.user?.id)
    olvidarPedidoRecuperacion()
    return null
  }

  // Auto-edición del propio perfil (nombre + teléfono) vía RPC. En éxito, mergea
  // el resultado en el estado y refresca la caché (offline-first, igual que el resto).
  const actualizarMiPerfil = async ({ nombre, telefono, fotoUrl, setFoto }) => {
    const { data, error } = await actualizarMiPerfilSvc({ nombre, telefono, fotoUrl, setFoto })
    if (error) return { error }
    if (data) {
      setPerfil((prev) => ({ ...(prev || {}), ...data }))
      escribirCachePerfil(session?.user?.id, { ...(perfil || {}), ...data })
    }
    return { data, error: null }
  }

  // `motivo`: desde qué botón se salió (db/91). Usado como `onClick={signOut}` llega el evento, que
  // no trae `motivo` → queda 'boton'.
  const signOut = async (opciones) => {
    const motivo = typeof opciones?.motivo === 'string' ? opciones.motivo : 'boton'
    await anotarCierre(motivo)
    // 🩸 PRIMERO: soltar el uploader NATIVO (02/08/2026). Va antes que nada porque necesita la
    // sesión viva, y porque si algo de lo de abajo falla el teléfono no puede quedar rastreando a
    // nombre de esta cuenta. Hasta 1.7.0 el signOut no lo tocaba: el token quedaba en las prefs y
    // AlarmReceiver volvía a levantar el servicio cada 30 min, así que el teléfono seguía subiendo
    // posiciones de esta persona mientras había OTRA logueada. Ver services/uploaderNativo.js.
    try { await cerrarSesionUploader() } catch (_) { /* nunca bloquear el logout */ }
    // Y olvidar el tramo de transporte LOCAL (17/09/2026): la clave es del dispositivo, y la próxima
    // cuenta no tiene por qué heredar "en transporte desde las 10:30" de la anterior. La fila de la
    // base no se toca desde acá (ya no hay sesión para la RLS): la cierra el cron de alertas-equipo.
    try { await resetTransporte() } catch (_) { /* idem */ }
    // En nativo, cerrar también la sesión de Google borra la cuenta cacheada (así
    // el próximo ingreso deja elegir otra cuenta). OJO: el plugin no inicializa el
    // cliente solo; si no se llamó signIn en esta sesión, signOut() crashea (cliente
    // null). Por eso initialize() primero.
    if (Capacitor.isNativePlatform()) {
      try {
        await GoogleAuth.initialize({ clientId: GOOGLE_WEB_CLIENT_ID, scopes: ['profile', 'email'], grantOfflineAccess: false })
        await GoogleAuth.signOut()
      } catch (_) {}
    }
    const idEmpresa = perfil?.id_empresa || null
    // Borra el perfil cacheado de este usuario para que no quede filtrado a otra
    // cuenta que inicie sesión después en el mismo dispositivo.
    borrarCachePerfil(session?.user?.id)
    // Sign-out EXPLÍCITO: borra el espejo de sesión y limpia el estado a mano. El listener
    // onAuthStateChange ya no procesa `s` null (para sobrevivir a los SIGNED_OUT offline), así
    // que la baja de sesión visible se hace acá.
    borrarCacheSesion()
    setSession(null)
    setPerfil(null)
    setAuthStatus(null)
    setAuthError(null)
    olvidarPedidoRecuperacion()
    // Cierre A PROPÓSITO (V-07): se borran las copias de datos de la empresa; las colas no se tocan
    // (lib/limpiezaSesion). La espera deja que las pantallas se desmonten antes (alguna guarda su caché
    // al salir), y va antes del aviso al servidor, que con mala señal puede tardar.
    const limpiar = () => borrarCachesDeSesion({ persistence, idEmpresa }).catch(() => {})
    await new Promise((r) => setTimeout(r, 100))
    await limpiar()
    // 🩸 `scope: 'local'` (18/09/2026). El default de supabase-js es `'global'`: revoca TODAS las
    // sesiones de la cuenta, en todos los dispositivos. Con una misma cuenta abierta en la PC de la
    // oficina, en esta PC y en teléfonos, un «Cerrar sesión» en cualquiera mataba al resto sin
    // aviso: PostgREST seguía aceptando el JWT hasta su vencimiento (8 h) y recién ahí el refresh
    // caía con 400 y la app abría con una ráfaga de 401/vacíos antes de ir al Login. Medido el 18/09:
    // `/auth/v1/user` → 403 `session_not_found` con un JWT todavía vigente.
    //
    // 🩸 La cuenta activa pasa a "ninguna" DESPUÉS del signOut de supabase-js, no antes (02/10/2026):
    // ese signOut relee la sesión del storage para avisarle al servidor, y con la cuenta ya en '' la
    // lectura la filtraría como ajena (ver `services/supabase.js`). Con '' lo que aparezca de acá en
    // más sin un login explícito se rechaza — una sesión vieja que resucite del storage incluida.
    //
    // ⚠️ Y si el servidor no contestó (sin red, 5xx), supabase-js devuelve el error SIN borrar la
    // sesión local: quedaba en el storage y la próxima vuelta a primer plano la re-emitía como
    // SIGNED_IN. Con la cuenta ya en '', el segundo signOut la lee filtrada (sin sesión) y la borra
    // sin pasar por la red.
    let errorSalida = null
    try {
      errorSalida = (await supabase.auth.signOut({ scope: 'local' }))?.error || null
    } catch (e) {
      errorSalida = e
    } finally {
      fijarCuentaActiva('')
    }
    if (errorSalida) {
      try { await supabase.auth.signOut({ scope: 'local' }) } catch (_) { /* nunca bloquear el logout */ }
    }
    // Segunda pasada por una carga que seguía en vuelo al salir. Si ya entró alguien, no se toca.
    setTimeout(() => { if (leerCuentaActiva() === '') limpiar() }, 20000)
  }

  const value = {
    session,
    user: session?.user || null,
    perfil,
    rol: perfil?.rol || null,
    // Permisos EXTRA, además del rol (`perfiles.permisos`). El `?? []` no es decorativo: el perfil
    // se cachea local (SQLite/localStorage) y una caché escrita antes de que existiera la columna
    // llega sin ella. Sin el default, todo consumidor reventaría hasta la próxima revalidación
    // online — justo en el arranque offline, que es cuando la caché se usa.
    permisos: perfil?.permisos ?? [],
    idEmpresa: perfil?.id_empresa || null,
    activo: !!perfil?.activo,
    aprobado: !!perfil?.activo && !!perfil?.rol,
    mfaNivel,
    mfaSiguiente,
    mfaError,
    refetchMfa: cargarMfa,
    mfaVoluntario,
    abrirMfaVoluntario: () => setMfaVoluntario(true),
    cerrarMfaVoluntario: () => setMfaVoluntario(false),
    politicaPendiente,
    politicaUrl,
    politicaError,
    refetchPolitica: cargarPolitica,
    mfaObligatoria,
    // `true` = la app abrió con el ESPEJO de sesión (sin red, token vencido). Se lee de la ref en
    // cada render: es correcto porque cada vez que la ref cambia va seguida de un setState
    // (`setSession` / `setAuthEpoch`), que vuelve a renderizar. El Gate lo usa para no exigir
    // gates de cumplimiento (2FA, política) a alguien que ni siquiera puede consultarlos.
    sesionDegradada: tokenDegradadoRef.current !== null,
    loading,
    perfilLoading,
    perfilError,
    hasSupabase,
    authError,
    authStatus,
    avisoSesion,
    authEpoch,
    signInWithGoogle,
    signInWithPassword,
    registrarUsuario,
    recuperacion,
    claveNuevaPendiente: faltaClaveNueva(recuperacion, session?.user?.id),
    pedirCodigoRecuperacion,
    verificarCodigoRecuperacion,
    olvidarPedidoRecuperacion,
    terminarRecuperacion,
    empresaApagada: !!session?.user?.id && empresaApagadaDe === session.user.id,
    revisarEmpresa,
    signOut,
    actualizarMiPerfil,
    refetchPerfil: () => cargarPerfil(session?.user?.id),
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth debe usarse dentro de <AuthProvider>')
  return ctx
}
