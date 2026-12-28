/** La grabadora enchufada a React: al salir de la pantalla o bajar la ventana, el micrófono se suelta. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { navegadorFalso, ocultar } from './navegadorDePrueba'
import useMicrofono from './useMicrofono'

const mini = await vi.hoisted(async () => (await import('../../reparto/propuesta/hooksDePrueba')).crearMiniReact())
const limpiezas = vi.hoisted(() => [])

vi.mock('react', async (original) => ({
  ...(await original()),
  useState: mini.useState,
  useRef: mini.useRef,
  // El de `hooksDePrueba` no guarda las limpiezas, que acá son lo que se prueba.
  useEffect: (efecto, deps) => mini.useEffect(() => { const limpiar = efecto(); if (limpiar) limpiezas.push(limpiar) }, deps),
  useSyncExternalStore: (suscribir, leer) => leer(),
}))
vi.mock('../../../services/supabase', () => ({ supabase: {}, hasSupabase: false }))

beforeEach(() => { vi.useFakeTimers(); mini.desmontar(); limpiezas.length = 0 })
afterEach(() => vi.useRealTimers())

const pasar = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
const desmontar = () => limpiezas.splice(0).forEach((f) => f())

function armar(props = {}) {
  const nav = navegadorFalso()
  const transcribir = vi.fn(async () => ({ ok: true, texto: 'avisos' }))
  let actuales = { navegador: nav, transcribir, onTexto: vi.fn(), idEmpresa: 'e1', ...props }
  const dibujar = (cambio) => {
    actuales = { ...actuales, ...cambio }
    return mini.dibujar(() => useMicrofono(actuales))
  }
  return { nav, transcribir, dibujar }
}

describe('useMicrofono', () => {
  it('entrega el texto al `onTexto` de ahora, con la empresa de ahora', async () => {
    const viejo = vi.fn()
    const nuevo = vi.fn()
    const { dibujar, transcribir } = armar({ onTexto: viejo })
    expect(dibujar()).toMatchObject({ fase: 'quieta', disponible: true })
    dibujar({ onTexto: nuevo, idEmpresa: 'e2' }).tocar()
    await pasar(2000)
    expect(dibujar()).toMatchObject({ fase: 'grabando', segundos: 2 })
    dibujar().tocar()
    await pasar()
    expect(viejo).not.toHaveBeenCalled()
    expect(nuevo).toHaveBeenCalledExactlyOnceWith('avisos')
    expect(transcribir.mock.calls[0][1]).toMatchObject({ idEmpresa: 'e2' })
  })

  it.each([
    ['se sale de la pantalla', () => desmontar()],
    ['la ventana deja de verse (`activo`)', (dibujar) => dibujar({ activo: false })],
    ['la app pasa a segundo plano', (dibujar, nav) => ocultar(nav)],
  ])('si %s mientras graba, suelta el micrófono y no manda', async (_, hacer) => {
    const { nav, dibujar, transcribir } = armar()
    dibujar().tocar()
    await pasar(2000)
    expect(nav.abiertas()).toBe(1)
    hacer(dibujar, nav)
    await pasar(40_000)
    expect([nav.abiertas(), transcribir.mock.calls.length, dibujar().fase]).toEqual([0, 0, 'quieta'])
  })

  it('sin grabador no se muestra, salvo en la app instalada, donde explica qué hacer', async () => {
    const sin = { mediaDevices: undefined, MediaRecorder: undefined }
    expect(armar({ navegador: sin }).dibujar().disponible).toBe(false)
    mini.desmontar()
    const { dibujar } = armar({ navegador: sin, esNativo: () => true })
    expect(dibujar().disponible).toBe(true)
    dibujar().tocar()
    await pasar()
    expect(dibujar().error).toBe('permiso-app')
  })
})
