import { ThemeProvider } from './context/ThemeContext'
import { AuthProvider, useAuth } from './context/AuthContext'
import { TenantProvider } from './context/TenantContext'
import { CatalogProvider } from './context/CatalogContext'
import { GpsProvider } from './context/GpsContext'
import { DeviceProvider, useDevice } from './context/DeviceContext'
import AppShell from './components/AppShell'
import PhoneFrame from './components/PhoneFrame'
import GpsGate from './components/GpsGate'
import ErrorBoundary from './components/ErrorBoundary'
import UpdatePrompt from './components/UpdatePrompt'
import SplashIntro, { yaSeVioHoy } from './components/SplashIntro'
import AsistenteFlotante from './features/asistente/AsistenteFlotante'
import { useLugarAsistente } from './features/asistente/contexto'
import LoginView from './features/auth/LoginView'
import ParearTablet from './features/vidriera/ParearTablet'
import VidrieraTablet from './features/vidriera/VidrieraTablet'
import PendienteView from './features/auth/PendienteView'
import CambioContrasenaObligatorio from './features/auth/CambioContrasenaObligatorio'
import MfaActivar from './features/auth/MfaActivar'
import MfaVerificar from './features/auth/MfaVerificar'
import AceptarPolitica from './features/auth/AceptarPolitica'
import ContrasenaNueva from './features/auth/ContrasenaNueva'
import EmpresaApagadaView from './features/auth/EmpresaApagadaView'
import { lazy, Suspense, useState, useEffect } from 'react'
import { sx } from './lib/sx'
import { isNative } from './services/platform'
import { initNativeUI } from './services/nativeUI'

// Vistas pesadas (incluyen Leaflet / el panel completo) cargadas bajo demanda para
// que la pantalla de login aparezca sin bajar todo el bundle de una.
const VendedorView = lazy(() => import('./features/vendedor/VendedorView'))
const RepartidorView = lazy(() => import('./features/repartidor/RepartidorView'))
const PanelDireccion = lazy(() => import('./features/direccion/PanelDireccion'))
const SupervisionMovil = lazy(() => import('./features/supervision/SupervisionMovil'))
// Shell de escritorio (PWA/.exe) para los roles de supervisión: sidebar izq + topbar +
// mapa + métricas. Reemplaza al AppShell+AdminView SOLO en web.
const SupervisionDesktop = lazy(() => import('./features/supervision/SupervisionDesktop'))
// Pantalla única del rol `marketing` (db/38): el catálogo y nada más. Va en los tres canales.
const MarketingView = lazy(() => import('./features/marketing/MarketingView'))
// Pantalla única del rol `deposito` (db/128): el enlace al WMS y la cuenta.
const DepositoView = lazy(() => import('./features/deposito/DepositoView'))

// La supervisión móvil (mapa full-screen) es el diseño nuevo SOLO para la APK nativa.
// En web/PWA se mantiene el panel actual hasta el rediseño de escritorio (.exe).
// `?mobile=1` fuerza la vista en el navegador para previsualizarla.
function usarSupervisionMovil() {
  if (isNative()) return true
  try { return new URLSearchParams(window.location.search).get('mobile') === '1' } catch (_) { return false }
}

/**
 * Enrutado por rol real (una sola app que degrada):
 *  - vendedor / repartidor → vista móvil con GPS obligatorio (GpsGate).
 *  - encargado → es preventista Y auditor: alterna entre "Mi jornada" (misma
 *    vista del vendedor, con GPS) y "Panel" (auditoría). El switch vive en AppShell.
 *  - admin / superadmin → no llegan acá: `AuthedApp` los manda a la supervisión (móvil, panel de
 *    dirección o escritorio). Hasta el 30/09/2026 el `return` del final era `<AdminView/>`, una
 *    rama INALCANZABLE que arrastraba 5 pantallas; se borró (copia en `_interno/respaldos/
 *    codigo_muerto_2026-09-30/`).
 *
 * `marketing` y `deposito` no llegan nunca acá: `AuthedApp` los ataja arriba de todo (db/38, db/128).
 *
 * El `return` del final es solo una red por si aparece un rol sin vista: los 7 roles tienen una, así que en la
 * práctica no se ve.
 */
function RoleRouter({ vista }) {
  // 🩸 11/08/2026 — pasa por `rolEfectivo` igual que `AuthedApp`. Sin esto el override
  // `localStorage['lu-dev-rol']` funcionaba A MEDIAS: servía para las decisiones de AuthedApp
  // (supervisión móvil / panel / escritorio) pero acá se volvía a leer el rol REAL, así que forzar
  // `vendedor` desde una sesión de gestión caía igual en `AdminView` — la rama muerta. Costó no
  // poder mirar la pantalla del vendedor para verificar un arreglo que ya estaba publicado.
  // En producción es un no-op: `rolEfectivo` devuelve el rol real fuera de DEV.
  const { rol: rolReal } = useAuth()
  const rol = rolEfectivo(rolReal)

  if (rol === 'vendedor' || rol === 'repartidor') {
    return (
      <PhoneFrame>
        <GpsGate>
          {rol === 'repartidor' ? <RepartidorView /> : <VendedorView />}
        </GpsGate>
      </PhoneFrame>
    )
  }
  if (rol === 'encargado' && vista === 'jornada') {
    return (
      <PhoneFrame>
        <GpsGate>
          <VendedorView />
        </GpsGate>
      </PhoneFrame>
    )
  }
  // Rol sin vista propia (no debería pasar, ver arriba). Antes caía en `AdminView`, que le hubiera
  // mostrado un panel de gestión a un rol desconocido; ahora se le dice y puede cerrar sesión desde
  // el menú del `AppShell` que lo envuelve.
  return (
    <div style={sx('padding:32px 20px;text-align:center;color:var(--muted);font-size:13px;line-height:1.5')}>
      No hay una vista para tu perfil en este momento. Probá cambiar de vista desde el menú o cerrá sesión y avisale al administrador.
    </div>
  )
}

function Cargando() {
  return (
    <div style={sx('min-height:100vh;display:grid;place-items:center;background:var(--bg-app);color:var(--muted);font-family:var(--font-mono);font-size:13px')}>
      Cargando…
    </div>
  )
}

/**
 * Hay sesión pero el perfil todavía no cargó (o falló por red lenta/cortada). Loader
 * acotado con reintento — nunca queda trabado como el "Cargando…" genérico.
 */
function CargandoPerfil({ error, onRetry, mensaje = 'tu perfil' }) {
  return (
    <div style={sx('min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:var(--bg-app);color:var(--text);text-align:center;padding:24px')}>
      <div style={sx('font-family:var(--font-mono);font-size:13px;color:var(--muted)')}>
        {/* Sólo culpa a la red si el teléfono dice que no tiene (25/10/2026, plan 23). */}
        {!error ? `Cargando ${mensaje}…`
          : navigator.onLine === false ? `No pudimos cargar ${mensaje}: el teléfono no tiene internet.`
            : `No pudimos cargar ${mensaje}: el servidor no respondió. Probá de nuevo.`}
      </div>
      {error && (
        <button onClick={onRetry} style={sx('min-height:46px;padding:0 22px;background:var(--primary);color:var(--on-primary);border:none;border-radius:12px;font-weight:600;font-size:14px;cursor:pointer')}>
          Reintentar
        </button>
      )}
    </div>
  )
}

/**
 * Decide si el rol/estado actual debe ir a la supervisión móvil full-screen o al
 * AppShell con tabs. Único lugar que sabe esta regla — así no queda un booleano ad
 * hoc que hay que reinventar/recordar cada vez que se agregue un rol o vista.
 */
function decidirSupervisionMovil({ nativo, rol, esEncargado, vista, esGestor }) {
  if (!nativo) return false
  if (esEncargado && vista === 'panel') return true
  // Admin/superadmin en la APK: SIEMPRE supervisión móvil. La gestión se abre nativa desde
  // el botón "Menú"; ya no existe el panel de escritorio (AdminView/PWA) en el .apk.
  if (esGestor) return true
  return false
}

/**
 * ¿Va al PANEL DE DIRECCIÓN? (`features/direccion/PanelDireccion.jsx` — scroll único que empieza
 * por los números, con el mapa como una tarjeta que se abre.)
 *
 * La condición es WEB + PANTALLA DE CELULAR + rol de gestión, y cada término está por algo:
 *
 *  - `!nativo`  — en la APK los gestores siguen en `SupervisionMovil`, que es la herramienta de
 *    campo y lo que hoy corre en los teléfonos del parque. Esto no la toca.
 *  - `isMobile` — es el término que resuelve el caso real: el DUEÑO abre la PWA desde su iPhone.
 *    Hasta el 08/08/2026 el ruteo solo miraba `isNative()`, nunca el tamaño de pantalla, así que
 *    caía en `SupervisionDesktop` — el sidebar de escritorio colapsado a una columna en 390 px.
 *    Sale de `useDevice()`, que ya combina ancho + puntero + userAgent y admite override manual
 *    (el switch "Celular / PC" de Mi cuenta). No se inventa una detección nueva.
 *  - `esGestor` — el `encargado` NO entra: es el supervisor de campo, no dirección, y su Panel
 *    es la auditoría del equipo. Sigue yendo a `SupervisionDesktop`.
 *
 * 🩸 Esta pantalla era del rol `propietario`, que se borró el 08/08/2026 (`db/31`) sin haber
 * tenido nunca un perfil. El dueño usa `admin`.
 */
function decidirPanelDireccion({ nativo, esGestor, isMobile }) {
  return !nativo && esGestor && isMobile
}

/**
 * Rol efectivo para el ruteo.
 *
 * En DESARROLLO se puede forzar con `localStorage['lu-dev-rol']`, para poder abrir la pantalla de
 * un rol del que no hay usuarios con quien probar (hoy `repartidor`: 1 perfil, inactivo). Es solo
 * de ruteo: la RPC y las policies siguen aplicando el rol REAL del usuario, así que esto no da
 * acceso a ningún dato que la sesión no tuviera igual — y por eso mismo forzar un rol de gestión
 * desde una sesión de vendedor muestra la pantalla vacía, no los datos del equipo.
 *
 * `import.meta.env.DEV` lo deja fuera de cualquier build de producción — Vite lo reemplaza por
 * `false` y el bloque entero desaparece en el tree-shaking.
 */
function rolEfectivo(rolReal) {
  if (!import.meta.env.DEV) return rolReal
  try { return localStorage.getItem('lu-dev-rol') || rolReal } catch (_) { return rolReal }
}

/**
 * App ya autenticada. Mantiene el estado del switch del encargado (Mi jornada /
 * Panel), persistido en localStorage. Para el resto de roles el switch no aplica.
 */
function AuthedApp() {
  const { rol: rolReal } = useAuth()
  const { isMobile } = useDevice()
  const rol = rolEfectivo(rolReal)
  const esEncargado = rol === 'encargado'
  const esGestor = rol === 'admin' || rol === 'superadmin'
  const [vista, setVista] = useState(() => {
    try { return localStorage.getItem('lu-encargado-vista') || 'panel' } catch (_) { return 'panel' }
  })
  const cambiarVista = (v) => {
    try { localStorage.setItem('lu-encargado-vista', v) } catch (_) {}
    setVista(v)
  }
  // En "Mi jornada" el asistente no puede llevar solo: pasa al Panel y ahí termina de llegar.
  useLugarAsistente(esEncargado && vista === 'jornada'
    ? { clave: 'jornada', nombre: 'Mi jornada', deTraspaso: true, ir: () => cambiarVista('panel') }
    : null)

  // MARKETING — una sola pantalla, la misma en la APK, en la PWA de celular y en la de escritorio.
  //
  // Va ANTES de las tres decisiones de abajo y no como un caso más de ellas, porque no comparte
  // NADA con los otros roles: no tiene mapa, ni equipo, ni jornada, ni `GpsGate` (esta persona no
  // sale a la calle, ver db/38). Si cayera en el camino normal, `esGestor` y `esEncargado` darían
  // false en las tres y terminaría en `RoleRouter`, la red del final para roles sin vista (hasta el
  // 30/09/2026 era el `return <AdminView/>` inalcanzable, la rama muerta que arrastraba deuda).
  //
  // ⚠️ Va DESPUÉS de los hooks de arriba (`useState` del switch del encargado): un `return` antes
  // de ellos los saltearía en este rol y rompería el orden de hooks de React.
  if (rol === 'marketing') {
    return (
      <ErrorBoundary>
        <Suspense fallback={<Cargando />}>
          <MarketingView />
        </Suspense>
      </ErrorBoundary>
    )
  }

  // DEPÓSITO (db/128): trabaja en el WMS. Va acá por lo mismo que marketing: no comparte nada con el resto.
  if (rol === 'deposito') {
    return (
      <ErrorBoundary>
        <Suspense fallback={<Cargando />}>
          <DepositoView />
        </Suspense>
      </ErrorBoundary>
    )
  }

  // Supervisión móvil (full-screen, sin el marco del AppShell). Solo en la APK nativa
  // (o ?mobile=1 en web): encargado en "Panel"; admin/superadmin siempre
  // (la gestión se abre nativa desde el botón "Menú", sin el AdminView de escritorio).
  const nativo = usarSupervisionMovil()
  const supMovil = decidirSupervisionMovil({ nativo, rol, esEncargado, vista, esGestor })
  if (supMovil) {
    return (
      <ErrorBoundary>
        <Suspense fallback={<Cargando />}>
          <SupervisionMovil
            role={rol}
            onIrAJornada={esEncargado ? () => cambiarVista('jornada') : null}
          />
        </Suspense>
      </ErrorBoundary>
    )
  }

  // PANEL DE DIRECCIÓN — web/PWA en un CELULAR, para los roles de gestión. Es el caso del dueño
  // abriendo la app desde su iPhone: hasta acá el ruteo solo miraba `isNative()`, así que caía en
  // el sidebar de escritorio colapsado. Ver `decidirPanelDireccion`.
  if (decidirPanelDireccion({ nativo, esGestor, isMobile })) {
    return (
      <ErrorBoundary>
        <Suspense fallback={<Cargando />}>
          <PanelDireccion />
        </Suspense>
      </ErrorBoundary>
    )
  }

  // En WEB/PWA (no nativo) los roles de GESTIÓN usan el shell de ESCRITORIO (sidebar izq + topbar
  // + mapa + métricas) en vez del AppShell+AdminView. Gestor (admin/superadmin) siempre; encargado
  // solo en "Panel" (en "Mi jornada" sigue con el PhoneFrame del vendedor).
  //
  // El `!isMobile` es lo que separa este caso del panel de dirección de arriba: en una pantalla de
  // celular el gestor ya salió por ahí. El encargado NO lleva esa condición a propósito — su Panel
  // es la auditoría del equipo y el layout ya se colapsa a una columna con drawer (`isMobile` de
  // `useDevice` adentro de SupervisionDesktop), así que en un celular sigue viendo lo suyo.
  const usaDesktop = !nativo && ((esGestor && !isMobile) || (esEncargado && vista === 'panel'))
  if (usaDesktop) {
    return (
      <ErrorBoundary>
        <Suspense fallback={<Cargando />}>
          <SupervisionDesktop
            role={rol}
            vista={esEncargado ? vista : null}
            onIrAJornada={esEncargado ? () => cambiarVista('jornada') : null}
          />
        </Suspense>
      </ErrorBoundary>
    )
  }

  return (
    <AppShell
      encargadoVista={esEncargado ? vista : null}
      onCambiarVista={cambiarVista}
    >
      <ErrorBoundary>
        <Suspense fallback={<Cargando />}>
          <RoleRouter vista={vista} />
        </Suspense>
      </ErrorBoundary>
    </AppShell>
  )
}

function Gate() {
  const { loading, session, aprobado, perfil, perfilLoading, perfilError, refetchPerfil, mfaNivel, mfaSiguiente, mfaError, refetchMfa, mfaObligatoria, mfaVoluntario, cerrarMfaVoluntario, sesionDegradada, politicaPendiente, politicaError, refetchPolitica, claveNuevaPendiente, empresaApagada } = useAuth()
  /**
   * MODO VIDRIERA — la tablet del cliente. Va ACÁ, antes de todo lo demás, porque **la tablet no se
   * loguea nunca**: no toca Supabase, no tiene sesión ni perfil ni empresa, y todo lo que muestra se
   * lo da el celular del vendedor por el enlace local. Colgarla del árbol de providers de abajo
   * sería pedirle una sesión que por diseño no va a tener.
   *
   * `null` = ingreso normal · `{}` = escaneando · `{sesion, catalogo}` = vidriera abierta.
   */
  const [vidriera, setVidriera] = useState(null)

  if (loading) return <Cargando />
  if (vidriera?.catalogo) {
    return (
      <VidrieraTablet
        sesion={vidriera.sesion}
        catalogo={vidriera.catalogo}
        onSalir={() => setVidriera(null)}
      />
    )
  }
  if (vidriera) {
    return <ParearTablet onListo={setVidriera} onSalir={() => setVidriera(null)} />
  }
  if (!session) return <LoginView onTablet={() => setVidriera({})} />
  // Recuperar la contraseña (V-04): antes que el perfil y el rol, porque una cuenta pendiente también
  // puede cambiarla. Con segundo factor, primero el código: Auth pide `aal2` para cambiar la contraseña.
  // Con la sesión del espejo (sin red) no se exige: no se puede guardar.
  if (claveNuevaPendiente && !sesionDegradada) {
    if (mfaNivel === null) return <CargandoPerfil error={mfaError} onRetry={refetchMfa} mensaje="el estado de tu verificación" />
    if (mfaSiguiente === 'aal2' && mfaNivel !== 'aal2') return <MfaVerificar paraRecuperar />
    return <ContrasenaNueva />
  }
  // Sesión OK pero el perfil aún no cargó (o falló): loader acotado, no "Cargando…" infinito.
  if (!perfil && (perfilLoading || perfilError)) return <CargandoPerfil error={perfilError} onRetry={refetchPerfil} />
  if (!aprobado) return <PendienteView />
  // Reseteo de un admin (db/78, resetear-contrasena): bloquea TODO hasta que ponga una propia.
  // Va DESPUÉS de "aprobado" — no tiene sentido pedirle esto a una cuenta que ni pasó ese gate.
  if (perfil?.debe_cambiar_contrasena) return <CambioContrasenaObligatorio />
  // 🩸 GATES DE CUMPLIMIENTO (2FA y política): NO SE EXIGEN CON LA SESIÓN ABIERTA POR EL ESPEJO.
  // `sesionDegradada` = la app abrió sin red y con el token vencido (offline-first). Ahí ninguno de
  // los dos se puede ni consultar: `getAuthenticatorAssuranceLevel()` pasa por `getSession()`, que en
  // ese estado tarda ~25–30 s (ver el comentario de `restaurarDesdeEspejo`), y `app_config` no
  // contesta. Sin esta salida el vendedor esperaba medio minuto —o quedaba en "Reintentar"— antes de
  // poder trabajar, cuando antes de estos gates la app abría con el espejo a los 6 s. Cuando vuelve
  // la red, `authEpoch` sube y los dos se reevalúan solos.
  if (!sesionDegradada) {
    // 2FA (db/80, Tarea 2.2 fase 1). Tabla oficial de Supabase (currentLevel/nextLevel):
    // null todavía no se consultó (recién montó la sesión) → no dejar pasar un instante a la app.
    // Con error, loader acotado con reintento — igual que CargandoPerfil, nunca un "Cargando…" fijo.
    if (mfaNivel === null) return <CargandoPerfil error={mfaError} onRetry={refetchMfa} mensaje="el estado de tu verificación" />
    if (mfaNivel === 'aal1' && mfaSiguiente === 'aal1') {
      // Sin ningún factor. 🩸 SOLO SE EXIGE ACTIVAR SI EL INTERRUPTOR ESTÁ PRENDIDO (db/83,
      // `app_config.mfa_obligatoria`, default false). Antes esto mandaba a `MfaActivar` a cualquiera
      // sin factor, sin ninguna configuración de por medio: publicar el front habría frenado a todo
      // el equipo en el primer arranque. `null` = todavía no se consultó → no dejar pasar un instante.
      if (mfaObligatoria === null) return <CargandoPerfil error={politicaError} onRetry={refetchPolitica} mensaje="la configuración de seguridad" />
      if (mfaObligatoria) return <MfaActivar />
    }
    // Quien YA tiene un factor lo verifica en cada sesión nueva, con el interruptor prendido o no:
    // eso es una decisión que la persona ya tomó, no una imposición nueva.
    if (mfaSiguiente === 'aal2' && mfaNivel !== 'aal2') return <MfaVerificar /> // factor sin verificar esta sesión
    // Empresa desactivada (db/125): sin esto la app quedaba vacía y sin explicación. Sin red no se puede
    // saber y no aparece (lib/empresaApagada). El superadmin no se corta nunca.
    if (empresaApagada) return <EmpresaApagadaView />
    // Política de privacidad (db/81, Tarea 2.3). `null` todavía no se consultó — mismo criterio que
    // el gate de MFA: no dejar pasar un instante mientras se resuelve. `false` ya contempla el gate
    // apagado (queda así cuando `app_config.politica_version` es null), no hace falta chequear eso acá.
    if (politicaPendiente === null) return <CargandoPerfil error={politicaError} onRetry={refetchPolitica} mensaje="tu estado de aceptación" />
    if (politicaPendiente) return <AceptarPolitica />
  }

  // 🚨 TenantProvider va ENTRE Auth y Catalog (PLAN_SAAS §3.2), y ese lugar no es casual: tiene
  // que ver el perfil (para saber si es superadmin) y quedar por ENCIMA de todo lo que lee datos
  // de empresa. Lo que NO puede pasar es que el scope llegue a la escritura de GPS: `GpsProvider`
  // sigue leyendo `useAuth()`, no `useTenant()` — regla 11, y el comentario de TenantContext.jsx
  // explica por qué romper eso es irreversible.
  return (
    <>
      <TenantProvider>
        <CatalogProvider>
          <GpsProvider>
            {/* El botón y la ventana del asistente van una sola vez, por encima de las pantallas (plan 59 §14). */}
            <AsistenteFlotante>
              <AuthedApp />
            </AsistenteFlotante>
          </GpsProvider>
        </CatalogProvider>
      </TenantProvider>
      {/* 2FA pedida desde Mi cuenta: va por encima y fuera del árbol, sin desmontar la app (el GPS sigue). */}
      {mfaVoluntario && <MfaActivar voluntario onSalir={cerrarMfaVoluntario} />}
    </>
  )
}

export default function App() {
  // Config nativa de arranque (barra de estado edge-to-edge + ocultar el splash controlado).
  // Al montar: el splash del sistema ya cubrió el warmup del WebView y el parse de JS; acá React
  // ya tiene contenido, así que es seguro ocultarlo. No-op en web. Ver services/nativeUI.js.
  useEffect(() => { initNativeUI() }, [])

  // Animación de arranque: UNA VEZ POR DÍA. Va como capa por encima de todo, no como un paso
  // previo — la app monta y decide su pantalla DETRÁS de esto, así que no demora el ingreso ni
  // un milisegundo. La decisión de si corresponde mostrarla se toma una sola vez, al montar: si
  // se evaluara en cada render, marcar "visto" la haría desaparecer a mitad de la animación.
  const [splash, setSplash] = useState(() => !yaSeVioHoy())

  return (
    <ThemeProvider>
      <DeviceProvider>
        <AuthProvider>
          <ErrorBoundary>
            <Gate />
          </ErrorBoundary>
          <UpdatePrompt />
          {/* 🩸 SIN `DeviceBanner` DESDE EL 01/10/2026 (decisión del dueño). Era el cartel "¿Celular o PC?"
              del primer arranque: preguntaba algo que `useDeviceMode` ya detecta solo por ancho,
              puntero y userAgent, prometía "el botón de dispositivo" de una topbar que ya no existía,
              y llegó a mostrarse dentro de la APK (informe 06 D5). Celular/PC queda UNA sola vez, en
              el menú de cuenta y solo en la web (perfil/MenuCuenta, fila "Vista"); la detección
              automática y el override de `lu-device` siguen igual. */}
          {splash && <SplashIntro onDone={() => setSplash(false)} />}
        </AuthProvider>
      </DeviceProvider>
    </ThemeProvider>
  )
}
