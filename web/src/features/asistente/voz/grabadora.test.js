/** LA GRABACIÓN: qué se manda, qué no, y que el micrófono nunca quede abierto. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { crearGrabadora, formatoDe } from './grabadora'
import { navegadorFalso, ocultar } from './navegadorDePrueba'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

const pasar = (ms = 0) => vi.advanceTimersByTimeAsync(ms)

function armar({ nav = navegadorFalso(), responde = { ok: true, texto: ' cuánto vendí hoy ' }, ...opciones } = {}) {
  const transcribir = vi.fn(async () => responde)
  const onTexto = vi.fn()
  const g = crearGrabadora({ ...nav, transcribir, onTexto, ...opciones })
  const dejar = g.vigilar()
  const fases = []
  g.suscribir(() => { if (fases.at(-1) !== g.estado().fase) fases.push(g.estado().fase) })
  /** Toca, habla `ms` y deja todo quieto. */
  const grabar = async (ms = 2000) => {
    g.tocar()
    await pasar(ms)
  }
  return { g, nav, transcribir, onTexto, fases, grabar, dejar }
}

describe('tocar, hablar, tocar', () => {
  it('pide permiso, graba, y al segundo toque manda y entrega el texto', async () => {
    const { g, nav, transcribir, onTexto, fases, grabar } = armar()
    expect(nav.pedidas()).toBe(0) // nada sin que la persona toque
    await grabar(3200)
    expect(g.estado()).toEqual({ fase: 'grabando', segundos: 3, error: null })
    expect(nav.abiertas()).toBe(1)
    g.tocar()
    expect(g.estado().fase).toBe('pasando')
    expect(nav.abiertas()).toBe(0) // se suelta sin esperar al servidor
    await pasar()
    expect(fases).toEqual(['pidiendo', 'grabando', 'pasando', 'quieta'])
    expect(onTexto).toHaveBeenCalledExactlyOnceWith('cuánto vendí hoy')
    const [audio, { signal }] = transcribir.mock.calls[0]
    expect([audio.type, audio.size > 0, signal.aborted]).toEqual(['audio/webm', true, false])
    expect(nav.grabadores[0].opciones.mimeType).toBe('audio/webm;codecs=opus')
  })

  it('a los 30 segundos corta solo y manda lo grabado', async () => {
    const { g, nav, transcribir, onTexto, grabar } = armar()
    await grabar(29_900)
    expect([g.estado().fase, g.estado().segundos, transcribir.mock.calls.length]).toEqual(['grabando', 29, 0])
    await pasar(200)
    expect(nav.abiertas()).toBe(0)
    expect(transcribir).toHaveBeenCalledTimes(1)
    expect(onTexto).toHaveBeenCalledTimes(1)
  })

  it('dos toques mientras pide permiso o pasa a texto no abren otra grabación', async () => {
    const { g, nav, grabar } = armar()
    g.tocar()
    await grabar()
    expect(nav.pedidas()).toBe(1)
    g.tocar()
    g.tocar()
    await pasar()
    expect(nav.pedidas()).toBe(1)
  })

  it('un toque doble no manda nada', async () => {
    const { g, nav, transcribir, grabar } = armar()
    await grabar(300)
    g.tocar()
    await pasar()
    expect([g.estado().error, nav.abiertas(), transcribir.mock.calls.length]).toEqual(['no-se-escucho', 0, 0])
  })

  it('en el iPhone graba en MP4', async () => {
    const { nav, transcribir, g, grabar } = armar({ nav: navegadorFalso({ tipos: ['audio/mp4'] }) })
    await grabar()
    g.tocar()
    await pasar()
    expect(transcribir.mock.calls[0][0].type).toBe('audio/mp4')
    expect(nav.grabadores[0].opciones.mimeType).toBe('audio/mp4')
    expect(formatoDe({ isTypeSupported: () => false })).toBeNull()
    expect(formatoDe(undefined)).toBeNull()
  })
})

describe('el micrófono nunca queda abierto', () => {
  it('cancelar mientras graba: no se manda', async () => {
    const { g, nav, transcribir, grabar } = armar()
    await grabar()
    g.cancelar()
    await pasar(40_000)
    expect([g.estado().fase, g.estado().error, nav.abiertas(), transcribir.mock.calls.length]).toEqual(['quieta', null, 0, 0])
  })

  it('cancelar antes de que den el permiso: cuando llega, se suelta', async () => {
    let dar
    const { g, nav } = armar({ nav: navegadorFalso({ demora: new Promise((ok) => { dar = ok }) }) })
    g.tocar()
    g.cancelar()
    dar()
    await pasar()
    expect([g.estado().fase, nav.pedidas(), nav.abiertas(), nav.grabadores.length]).toEqual(['quieta', 1, 0, 0])
  })

  it('cancelar mientras pasa a texto: se aborta el envío y lo que llegue tarde se descarta', async () => {
    let contestar
    const transcribir = vi.fn(() => new Promise((ok) => { contestar = ok }))
    const nav = navegadorFalso()
    const onTexto = vi.fn()
    const g = crearGrabadora({ ...nav, transcribir, onTexto })
    g.tocar()
    await pasar(2000)
    g.tocar()
    await pasar()
    g.cancelar()
    expect(transcribir.mock.calls[0][1].signal.aborted).toBe(true)
    contestar({ ok: true, texto: 'tarde' })
    await pasar()
    expect(onTexto).not.toHaveBeenCalled()
    expect(g.estado().fase).toBe('quieta')
  })

  it.each([
    ['pasa a segundo plano', (nav) => ocultar(nav)],
    ['se va de la página', (nav) => nav.ventana.dispatchEvent(new Event('pagehide'))],
  ])('si la app %s mientras graba, corta sin mandar', async (_, hacer) => {
    const { g, nav, transcribir, grabar } = armar()
    await grabar()
    hacer(nav)
    await pasar(40_000)
    expect([g.estado().error, nav.abiertas(), transcribir.mock.calls.length]).toEqual(['interrumpido', 0, 0])
  })

  it('si ya estaba oculta cuando llega el permiso, no graba', async () => {
    let dar
    const { g, nav } = armar({ nav: navegadorFalso({ demora: new Promise((ok) => { dar = ok }) }) })
    g.tocar()
    ocultar(nav)
    dar()
    await pasar()
    expect([g.estado().error, nav.abiertas(), nav.grabadores.length]).toEqual(['interrumpido', 0, 0])
  })

  it('volver a verse no corta, y lo que ya se mandó llega igual', async () => {
    const { g, nav, onTexto, grabar } = armar()
    await grabar()
    ocultar(nav, false)
    expect(g.estado().fase).toBe('grabando')
    g.tocar()
    ocultar(nav)
    await pasar()
    expect(onTexto).toHaveBeenCalledTimes(1)
  })

  it('al dejar de vigilar (se cerró la ventana) corta y deja de escuchar los avisos', async () => {
    const { g, nav, transcribir, grabar, dejar } = armar()
    await grabar()
    dejar()
    await pasar(40_000)
    expect([g.estado().fase, nav.abiertas(), transcribir.mock.calls.length]).toEqual(['quieta', 0, 0])
    await grabar()
    ocultar(nav)
    expect(g.estado().fase).toBe('grabando') // ya nadie mira: el aviso lo vuelve a poner `vigilar`
    g.cancelar()
  })

  it('si el grabador se detiene solo, no se manda', async () => {
    const { g, nav, transcribir, grabar } = armar()
    await grabar()
    nav.grabadores[0].stop()
    await pasar()
    expect([g.estado().error, nav.abiertas(), transcribir.mock.calls.length]).toEqual(['interrumpido', 0, 0])
  })
})

describe('lo que puede salir mal', () => {
  it.each([
    ['NotAllowedError', false, 'permiso'],
    ['SecurityError', false, 'permiso'],
    ['NotFoundError', false, 'sin-microfono'],
    ['NotReadableError', false, 'microfono'],
    ['NotAllowedError', true, 'permiso-app'],
    ['NotReadableError', true, 'permiso-app'],
  ])('%s (en la app instalada: %s) → %s', async (falla, enLaApp, error) => {
    const { g } = armar({ nav: navegadorFalso({ falla }), esNativo: () => enLaApp })
    g.tocar()
    await pasar()
    expect(g.estado()).toEqual({ fase: 'quieta', segundos: 0, error })
  })

  it('sin grabador en el navegador no está disponible', async () => {
    const nav = { ...navegadorFalso(), MediaRecorder: undefined }
    const { g } = armar({ nav })
    expect(g.disponible).toBe(false)
    g.tocar()
    await pasar()
    expect([g.estado().error, nav.pedidas()]).toEqual(['sin-formato', 0])
  })

  it.each([
    [{ ok: true, texto: '  ' }, 'no-se-escucho'],
    [{ ok: false, codigo: 'ocupado' }, 'ocupado'],
    [{ ok: false, codigo: 'demasiados' }, 'demasiados'],
  ])('el servidor contesta %o', async (responde, error) => {
    const { g, onTexto, grabar } = armar({ responde })
    await grabar()
    g.tocar()
    await pasar()
    expect([g.estado().fase, g.estado().error, onTexto.mock.calls.length]).toEqual(['quieta', error, 0])
  })

  it('si el envío revienta, avisa que no hay señal; el toque siguiente empieza de nuevo', async () => {
    const nav = navegadorFalso()
    const g = crearGrabadora({ ...nav, transcribir: async () => { throw new TypeError('Failed to fetch') }, onTexto: vi.fn() })
    g.tocar()
    await pasar(2000)
    g.tocar()
    await pasar()
    expect(g.estado().error).toBe('sin-senal')
    g.tocar()
    expect(g.estado()).toMatchObject({ fase: 'pidiendo', error: null })
    g.cancelar()
  })
})
