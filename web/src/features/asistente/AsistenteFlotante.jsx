/**
 * EL ASISTENTE ARRIBA DE TODAS LAS PANTALLAS (plan 59 §14). Envuelve la app: les da a las pantallas
 * dónde avisar y dibuja el botón y la ventana para quien tiene el asistente de verdad.
 *
 * La ventana, la charla y el motor se bajan recién la primera vez que se abre.
 */
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { sx } from '../../lib/sx'
import { useDevice } from '../../context/DeviceContext'
import { useTenant } from '../../context/TenantContext'
import ErrorBoundary from '../../components/ErrorBoundary'
import { X } from '../../components/icons'
import { DESDE_ABAJO, LADO_BOTON } from './boton'
import BotonFlotante from './BotonFlotante'
import { Contexto, useDeTienda, useTienda } from './contexto'
import { crearTienda } from './tienda'
import { useAccesoAsistente } from './useAccesoAsistente'

const Asistente = lazy(() => import('../reparto/asistente/Asistente'))

/** props: children, tienda (sólo para las pruebas) */
export default function AsistenteFlotante({ children, tienda: dada = null }) {
  const [tienda] = useState(() => dada || crearTienda())
  return (
    <Contexto.Provider value={tienda}>
      {children}
      {/* Aparte: si el asistente falla, la app sigue andando. */}
      <ErrorBoundary fallback={(otraVez) => <Cartel onCerrar={() => { tienda.cerrar(); otraVez() }}>No se pudo abrir el asistente. Revisá la conexión y recargá la app.</Cartel>}>
        <Flotante />
      </ErrorBoundary>
    </Contexto.Provider>
  )
}

function Flotante() {
  return useAccesoAsistente() === 'real' ? <Encendido /> : null
}

function Encendido() {
  const tienda = useTienda()
  const { isMobile } = useDevice()
  const { idEmpresaActiva } = useTenant()
  const cerrada = useDeTienda(tienda, (e) => e.ventana === 'cerrada')
  const boton = useRef(null)

  // Con esta marca las listas dejan lugar abajo para que el botón no tape nada (index.css).
  useEffect(() => {
    document.documentElement.setAttribute('data-asistente', '')
    return () => document.documentElement.removeAttribute('data-asistente')
  }, [])

  return (
    <>
      <BotonFlotante refBoton={boton} />
      {!cerrada && (
        <Suspense fallback={<Cartel>Abriendo el asistente…</Cartel>}>
          <Asistente key={idEmpresaActiva} movil={isMobile} refBoton={boton} />
        </Suspense>
      )}
    </>
  )
}

function Cartel({ children, onCerrar }) {
  return (
    <div
      role="status"
      style={{
        ...sx('position:fixed;left:12px;right:12px;display:flex;align-items:center;justify-content:center;pointer-events:none;z-index:var(--z-asistente)'),
        bottom: `calc(${DESDE_ABAJO} + ${LADO_BOTON + 8}px)`,
      }}
    >
      <div style={sx('display:flex;align-items:center;max-width:26rem;padding:var(--sp-2) var(--sp-3);background:var(--surface);color:var(--text);border:1px solid var(--line2);border-radius:var(--r-md);box-shadow:var(--shadow-lg);font-size:var(--fs-sm);line-height:1.45;pointer-events:auto')}>
        <span style={sx('min-width:0')}>{children}</span>
        {onCerrar && (
          <button type="button" onClick={onCerrar} aria-label="Cerrar el aviso" style={sx('flex:none;display:grid;place-items:center;width:2.75rem;height:2.75rem;margin-left:var(--sp-2);border:0;background:transparent;color:var(--muted);cursor:pointer')}>
            <X />
          </button>
        )}
      </div>
    </div>
  )
}
