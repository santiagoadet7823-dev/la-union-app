/**
 * LO QUE ESTÁ PEGADO ABAJO (barra de menús, barra de asignar, cartel de actualización) se anota acá
 * y el botón del asistente sube por encima del más alto. Va por una variable CSS: no redibuja nada.
 */
import { useCallback, useRef } from 'react'

const altos = new Map()

function publicar() {
  if (typeof document === 'undefined') return
  document.documentElement.style.setProperty('--asistente-abajo', `${Math.max(0, ...altos.values())}px`)
}

/**
 * Devuelve el `ref` para el elemento. `ajuste`: cuánto está separado del borde. `sinRelleno`: no
 * cuenta el relleno de abajo (el área segura de la barra de menús, que el botón ya suma).
 */
export function useBarraAbajo({ ajuste = 0, sinRelleno = false } = {}) {
  const clave = useRef(null)
  if (!clave.current) clave.current = {}
  const observador = useRef(null)
  return useCallback((el) => {
    observador.current?.disconnect()
    observador.current = null
    if (!el) { altos.delete(clave.current); publicar(); return }
    const medir = () => {
      const alto = el.offsetHeight || 0
      const relleno = sinRelleno && alto ? parseFloat(getComputedStyle(el).paddingBottom) || 0 : 0
      altos.set(clave.current, alto ? alto - relleno + ajuste : 0)
      publicar()
    }
    medir()
    if (typeof ResizeObserver === 'undefined') return
    observador.current = new ResizeObserver(medir)
    observador.current.observe(el)
  }, [ajuste, sinRelleno])
}
