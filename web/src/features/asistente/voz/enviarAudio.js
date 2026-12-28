/**
 * Manda lo grabado a `asistente-voz` y devuelve `{ ok: true, texto }` o `{ ok: false, codigo }`.
 *
 * Con `fetch` y no con `functions.invoke`: el cliente de Supabase corta a los 10 s (`services/supabase.js`), y subir un
 * audio con poca señal más pasarlo a texto puede tardar bastante más.
 */
import { supabase } from '../../../services/supabase'

export const ESPERA_MS = 45000
// Para cuando la respuesta no trae el código (la puerta, o Cloudflare).
const POR_ESTADO = { 401: 'sin-sesion', 403: 'sin-permiso', 413: 'largo', 429: 'demasiados', 503: 'ocupado' }

export async function enviarAudio(audio, { idEmpresa = null, signal } = {}) {
  const { data, error } = await supabase.auth.getSession()
  const token = data?.session?.access_token
  // Sin señal tampoco se puede renovar la sesión, y eso no es que se haya vencido.
  if (!token) return { ok: false, codigo: error?.name === 'AuthRetryableFetchError' ? 'sin-senal' : 'sin-sesion' }

  const control = new AbortController()
  const abortar = () => control.abort()
  signal?.addEventListener('abort', abortar)
  const reloj = setTimeout(abortar, ESPERA_MS)
  try {
    const consulta = idEmpresa ? `?empresa=${encodeURIComponent(idEmpresa)}` : ''
    const r = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/asistente-voz${consulta}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY, 'Content-Type': audio.type },
      body: audio,
      signal: control.signal,
    })
    const cuerpo = await r.json().catch(() => null)
    if (r.ok && cuerpo) return { ok: true, texto: cuerpo.texto || '' }
    return { ok: false, codigo: cuerpo?.error || POR_ESTADO[r.status] || 'fallo' }
  } catch (_) {
    // Si el corte fue por el reloj, el servidor tardó demasiado; si no, no hubo conexión.
    return { ok: false, codigo: control.signal.aborted ? 'ocupado' : 'sin-senal' }
  } finally {
    clearTimeout(reloj)
    signal?.removeEventListener('abort', abortar)
  }
}
