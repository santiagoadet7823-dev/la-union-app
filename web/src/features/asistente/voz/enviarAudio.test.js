/** Cómo se manda el audio y qué se entiende de cada respuesta. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enviarAudio, ESPERA_MS } from './enviarAudio'

const getSession = vi.hoisted(() => vi.fn())
vi.mock('../../../services/supabase', () => ({ supabase: { auth: { getSession } }, hasSupabase: false }))

const audio = new Blob(['audio'], { type: 'audio/webm' })
const conSesion = { data: { session: { access_token: 'token-de-prueba' } } }
const responde = (status, cuerpo) => vi.fn(async () => new Response(typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo), { status }))

beforeEach(() => getSession.mockResolvedValue(conSesion))
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe('enviarAudio', () => {
  it('manda el audio con la sesión y el tipo, y la empresa en la dirección', async () => {
    const fetch = responde(200, { texto: 'avisos' })
    vi.stubGlobal('fetch', fetch)
    expect(await enviarAudio(audio, { idEmpresa: 'e1' })).toEqual({ ok: true, texto: 'avisos' })
    const [direccion, opciones] = fetch.mock.calls[0]
    expect(direccion).toMatch(/\/functions\/v1\/asistente-voz\?empresa=e1$/)
    expect(opciones.headers).toMatchObject({ Authorization: 'Bearer token-de-prueba', 'Content-Type': 'audio/webm' })
    expect(opciones.body).toBe(audio)
  })

  it.each([
    [403, { error: 'sin-permiso' }, 'sin-permiso'],
    [429, { error: 'demasiados' }, 'demasiados'],
    [401, { code: 'UNAUTHORIZED_LEGACY_JWT', msg: 'Invalid JWT' }, 'sin-sesion'], // la puerta, sin `error`
    [503, '<html>', 'ocupado'],
    [500, { error: 'fallo' }, 'fallo'],
    [200, 'no es json', 'fallo'],
  ])('%s %o → %s', async (status, cuerpo, codigo) => {
    vi.stubGlobal('fetch', responde(status, cuerpo))
    expect(await enviarAudio(audio)).toEqual({ ok: false, codigo })
  })

  it('sin sesión no se manda nada; si es por falta de señal, se dice eso', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    getSession.mockResolvedValue({ data: { session: null } })
    expect(await enviarAudio(audio)).toEqual({ ok: false, codigo: 'sin-sesion' })
    getSession.mockResolvedValue({ data: { session: null }, error: { name: 'AuthRetryableFetchError' } })
    expect(await enviarAudio(audio)).toEqual({ ok: false, codigo: 'sin-senal' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('sin conexión, y si el servidor no contesta a tiempo', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    expect(await enviarAudio(audio)).toEqual({ ok: false, codigo: 'sin-senal' })
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn((_, { signal }) => new Promise((_ok, no) => signal.addEventListener('abort', () => no(new Error('abort'))))))
    const pedido = enviarAudio(audio)
    await vi.advanceTimersByTimeAsync(ESPERA_MS)
    expect(await pedido).toEqual({ ok: false, codigo: 'ocupado' })
  })
})
