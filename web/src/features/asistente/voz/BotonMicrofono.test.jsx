/** DIBUJAR EL MICRÓFONO: cada estado se dice con palabras, se anuncia, y los botones hacen lo que dicen. */
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import BotonMicrofono, { MENSAJES, VistaMicrofono } from './BotonMicrofono'
import { navegadorFalso } from './navegadorDePrueba'

vi.mock('../../../services/supabase', () => ({ supabase: {}, hasSupabase: false }))

const html = (props) => renderToStaticMarkup(<VistaMicrofono {...props} />)
/** Los `<button>` de lo que dibuja, para tocarlos (no hay DOM). */
function botones(props) {
  const salida = []
  const recorrer = (nodo) => {
    if (Array.isArray(nodo)) return nodo.forEach(recorrer)
    if (!nodo?.props) return
    if (nodo.type === 'button') salida.push(nodo.props)
    recorrer(nodo.props.children)
  }
  recorrer(VistaMicrofono(props))
  return salida
}
const anunciado = (salida) => salida.match(/role="status">([^<]*)</)?.[1]

describe('el micrófono', () => {
  it('quieto: un botón de 44 px y la región que anuncia, vacía', () => {
    const salida = renderToStaticMarkup(<BotonMicrofono navegador={navegadorFalso()} />)
    expect(salida).toContain('aria-label="Hablarle al asistente"')
    expect(salida).toContain('width:2.75rem;min-height:2.75rem')
    expect(salida).toContain('type="button"') // adentro del formulario no manda el campo
    expect(anunciado(salida)).toBe('')
    expect(salida).not.toContain('Cancelar')
  })

  it('sin con qué grabar no hay nada', () => {
    expect(renderToStaticMarkup(<BotonMicrofono navegador={{}} />)).toBe('')
  })

  it('grabando: lo dice con texto y segundos, y se puede terminar o cancelar', () => {
    const tocar = vi.fn()
    const cancelar = vi.fn()
    const props = { fase: 'grabando', segundos: 7, tocar, cancelar }
    const salida = html(props)
    expect(salida).toContain('Grabando: 7 s de 30.')
    expect(salida).toContain('Tocá de nuevo para mandar.')
    expect(salida).toContain('aria-label="Terminar y mandar"')
    // Se anuncia una vez: los segundos no están en la región viva.
    expect(anunciado(salida)).toBe('Grabando. Tocá de nuevo para mandar.')
    const [microfono, salir] = botones(props)
    microfono.onClick()
    salir.onClick()
    expect([tocar.mock.calls.length, cancelar.mock.calls.length, salir.children]).toEqual([1, 1, 'Cancelar'])
  })

  it.each([
    ['pidiendo', 'Pidiendo permiso para el micrófono…'],
    ['pasando', 'Pasando a texto…'],
  ])('%s: el botón no hace nada (sin perder el foco) y se puede cancelar', (fase, texto) => {
    const tocar = vi.fn()
    const salida = html({ fase, tocar })
    expect(salida).toContain(texto)
    expect(salida).toContain('aria-disabled="true"')
    expect(salida).not.toContain('disabled=""')
    expect(salida).toContain('Cancelar')
    botones({ fase, tocar })[0].onClick()
    expect(tocar).not.toHaveBeenCalled()
  })

  it('con el asistente trabajando no deja empezar, pero sí terminar lo que se está grabando', () => {
    const tocar = vi.fn()
    botones({ fase: 'quieta', deshabilitado: true, tocar })[0].onClick()
    expect(tocar).not.toHaveBeenCalled()
    botones({ fase: 'grabando', deshabilitado: true, tocar })[0].onClick()
    expect(tocar).toHaveBeenCalledTimes(1)
  })

  it.each(Object.keys(MENSAJES))('el problema «%s» se explica y se puede cerrar', (error) => {
    const salida = html({ fase: 'quieta', error })
    expect(anunciado(salida)).toBe(MENSAJES[error])
    expect(salida).toContain('Cerrar')
  })

  it('en la app instalada manda al micrófono del teclado; un código que no conoce no queda mudo', () => {
    expect(html({ fase: 'quieta', error: 'permiso-app' })).toContain('micrófono del teclado')
    expect(anunciado(html({ fase: 'quieta', error: 'otro' }))).toBe(MENSAJES.fallo)
  })
})
