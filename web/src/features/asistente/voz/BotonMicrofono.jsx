/**
 * EL MICRÓFONO DEL ASISTENTE (plan 59, etapa 2): tocar, hablar, tocar. Lo dicho sale por `onTexto` y quien lo recibe lo
 * manda solo (un cambio igual pide confirmar en su tarjeta).
 *
 * Va adentro de un renglón flexible que pueda partirse (`flex-wrap:wrap`), al lado del campo: el aviso de lo que está
 * pasando ocupa un renglón entero arriba.
 */
import { useEffect } from 'react'
import { sx } from '../../../lib/sx'
import { TOPE_SEGUNDOS } from './grabadora'
import useMicrofono from './useMicrofono'

export const MENSAJES = {
  permiso: 'No tengo permiso para usar el micrófono. Habilitalo en los permisos de este sitio y volvé a tocar.',
  'permiso-app': 'No pude grabar. Revisá en los ajustes del teléfono que la app tenga permiso de micrófono. Si ahí no figura, tocá el micrófono del teclado y hablá: lo que digas aparece en el campo.',
  'sin-microfono': 'No encuentro un micrófono en este equipo.',
  microfono: 'No pude usar el micrófono. Cerrá lo que lo esté usando y volvé a probar.',
  'sin-formato': 'Este navegador no puede grabar audio. Escribí el pedido.',
  interrumpido: 'Se cortó la grabación y no mandé nada. Tocá el micrófono para grabar de nuevo.',
  'no-se-escucho': 'No se escuchó nada. Tocá, hablá y volvé a tocar.',
  vacio: 'No se escuchó nada. Tocá, hablá y volvé a tocar.',
  'sin-senal': 'Sin señal: no pude mandar el audio. Probá de nuevo o escribilo.',
  ocupado: 'El servidor está ocupado. Probá de nuevo en unos segundos.',
  demasiados: 'Mandaste muchos audios seguidos. Esperá un minuto.',
  largo: `El audio es muy largo. Decilo en menos de ${TOPE_SEGUNDOS} segundos.`,
  'sin-sesion': 'Se venció la sesión. Volvé a entrar.',
  'sin-permiso': 'Tu cuenta no tiene habilitado hablarle al asistente.',
  fallo: 'No pude pasar el audio a texto. Probá de nuevo o escribilo.',
}
const AVISOS = {
  pidiendo: 'Pidiendo permiso para usar el micrófono.',
  grabando: 'Grabando. Tocá de nuevo para mandar.',
  pasando: 'Pasando a texto.',
}

/**
 * props:
 *   onTexto(texto)     lo que se dijo
 *   idEmpresa          la empresa a la vista (sólo cambia algo para el superadmin)
 *   activo             false cuando la ventana deja de verse: corta y suelta el micrófono
 *   deshabilitado      no deja empezar (el asistente está trabajando)
 *   onSinMicrofono()   en la app instalada, cuando no se puede grabar: para poner el cursor en el campo
 *   navegador, transcribir, esNativo   sólo para las pruebas
 */
export default function BotonMicrofono({ deshabilitado = false, onSinMicrofono, ...opciones }) {
  const microfono = useMicrofono(opciones)
  useEffect(() => { if (microfono.error === 'permiso-app') onSinMicrofono?.() }, [microfono.error])
  return <VistaMicrofono {...microfono} deshabilitado={deshabilitado} />
}

/** Sólo dibuja. */
export function VistaMicrofono({ fase, segundos = 0, error = null, disponible = true, deshabilitado = false, tocar, cancelar }) {
  if (!disponible) return null
  const grabando = fase === 'grabando'
  // Sin `disabled`: un botón apagado pierde el foco del teclado.
  const quieto = fase === 'pidiendo' || fase === 'pasando' || (deshabilitado && fase === 'quieta')
  const aviso = fase === 'quieta' ? (error ? MENSAJES[error] || MENSAJES.fallo : '') : AVISOS[fase]
  const rotulo = grabando ? 'Terminar y mandar' : 'Hablarle al asistente'

  return (
    <>
      <button
        type="button"
        className="lu-press"
        onClick={() => { if (!quieto) tocar?.() }}
        aria-label={rotulo}
        aria-disabled={quieto || undefined}
        title={rotulo}
        style={{ ...boton, ...(grabando ? botonGrabando : null), ...(quieto ? { opacity: 0.55, cursor: 'default' } : null) }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {grabando
            ? <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />
            : <path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM5 11a7 7 0 0 0 14 0M12 18v3" />}
        </svg>
      </button>
      {/* La región que anuncia está siempre: si aparece junto con su texto, el lector no lo lee. */}
      <span className="lu-ui-oculto" role="status">{aviso}</span>
      {aviso && (
        <div style={sx('flex:1 0 100%;order:-1;display:flex;align-items:center;gap:var(--sp-2);min-width:0;padding:var(--sp-1) var(--sp-1) var(--sp-1) var(--sp-3);border:1px solid var(--line2);border-radius:var(--r-md);font-size:var(--fs-sm);line-height:1.45;color:var(--text)')}>
          {grabando && <span aria-hidden="true" style={sx('flex:none;width:10px;height:10px;border-radius:var(--r-pill);background:var(--danger)')} />}
          {fase === 'pasando' && <span aria-hidden="true" className="lu-spin" style={sx('flex:none;width:12px;height:12px;border-radius:var(--r-pill);border:2px solid var(--line2);border-top-color:var(--primary)')} />}
          <span style={sx('flex:1;min-width:0;overflow-wrap:anywhere')}>
            {grabando && <><strong style={sx('font-variant-numeric:tabular-nums')}>Grabando: {segundos} s de {TOPE_SEGUNDOS}.</strong> Tocá de nuevo para mandar.</>}
            {fase === 'pidiendo' && 'Pidiendo permiso para el micrófono…'}
            {fase === 'pasando' && 'Pasando a texto…'}
            {fase === 'quieta' && aviso}
          </span>
          <button type="button" className="lu-press" onClick={cancelar} style={salida}>
            {fase === 'quieta' ? 'Cerrar' : 'Cancelar'}
          </button>
        </div>
      )}
    </>
  )
}

const boton = sx('flex:none;display:grid;place-items:center;width:2.75rem;min-height:2.75rem;padding:0;border:1px solid var(--line2);border-radius:var(--r-md);background:var(--surface);color:var(--text);cursor:pointer')
const botonGrabando = sx('background:var(--danger);border:1px solid var(--danger);color:var(--on-danger)')
const salida = sx('flex:none;min-height:2.75rem;min-width:2.75rem;padding:0 var(--sp-2);border:0;border-radius:var(--r-sm);background:transparent;color:var(--muted);font-family:inherit;font-size:var(--fs-sm);font-weight:600;cursor:pointer')
