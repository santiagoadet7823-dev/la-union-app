import { useEffect, useState } from 'react'

const ANCHO_PARA_DOS_COLUMNAS = 900

/** Cuánto ocupa arriba un encabezado fijo. Si la pantalla tiene su propio scroll, nada. */
function altoFijoArriba(el) {
  for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) return 0
  }
  const cabecera = document.querySelector('header')
  return cabecera && getComputedStyle(cabecera).position === 'sticky' ? cabecera.offsetHeight : 0
}

/**
 * ¿Entra el panel al lado de la lista? Se mide el contenedor y no la ventana: en escritorio hay
 * barras laterales. Devuelve `[ref, cabe, arriba]`.
 */
export default function useCabeAlLado() {
  const [el, ref] = useState(null)
  const [medida, setMedida] = useState({ cabe: false, arriba: 0 })
  useEffect(() => {
    if (!el) return undefined
    const medir = () => {
      const cabe = el.clientWidth >= ANCHO_PARA_DOS_COLUMNAS
      const arriba = cabe ? altoFijoArriba(el) : 0
      setMedida((m) => (m.cabe === cabe && m.arriba === arriba ? m : { cabe, arriba }))
    }
    medir()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', medir)
      return () => window.removeEventListener('resize', medir)
    }
    const observador = new ResizeObserver(medir)
    observador.observe(el)
    return () => observador.disconnect()
  }, [el])
  return [ref, medida.cabe, medida.arriba]
}
