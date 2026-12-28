/**
 * EL CONTEXTO DONDE CADA PANTALLA AVISA CUÁL ES Y QUÉ OFRECE (plan 59 §14). Sin el asistente
 * alrededor (ingreso, pruebas, otros roles) los avisos no hacen nada.
 */
import { createContext, useContext, useEffect, useRef, useSyncExternalStore } from 'react'

export const Contexto = createContext(null)

export const useTienda = () => useContext(Contexto)

/** Se redibuja sólo cuando cambia lo que devuelve `elegir`. */
export function useDeTienda(tienda, elegir) {
  const leer = () => elegir(tienda.leer())
  return useSyncExternalStore(tienda.suscribir, leer, leer)
}

/**
 * La pantalla dice dónde está: `{ clave, nombre, ir(clave), rincon, margenIzq, columnaDerecha,
 * nombres, deTraspaso, sinBoton }`. Con null no avisa nada. `sinBoton`: dibuja el suyo (BotonEnPantalla),
 * así que no va el flotante.
 */
export function useLugarAsistente(lugar) {
  const tienda = useTienda()
  const id = useRef(null)
  if (!id.current) id.current = {}
  useEffect(() => {
    if (lugar) tienda?.ponerLugar(id.current, lugar)
    else tienda?.sacarLugar(id.current)
  })
  useEffect(() => () => tienda?.sacarLugar(id.current), [tienda])
}

/** Reparto del día le presta al asistente lo que tiene a la vista. Con null no presta nada. */
export function useRepartoAsistente(pantalla) {
  const tienda = useTienda()
  useEffect(() => { tienda?.ponerReparto(pantalla) })
  // Aparte y sólo al salir: sacarlo en cada dibujo descartaría la tarjeta.
  useEffect(() => () => tienda?.sacarReparto(), [tienda])
}

/** Mientras `activo`, hay algo encima (una ventana, un menú, el mapa entero) y el botón no se muestra. */
export function useTapaAsistente(activo) {
  const tienda = useTienda()
  useEffect(() => (tienda && activo ? tienda.tapar() : undefined), [tienda, activo])
}

/** Mientras `activo`, lo que se ve es un mapa: el botón usa el rincón del mapa. */
export function useMapaAsistente(activo) {
  const tienda = useTienda()
  useEffect(() => (tienda && activo ? tienda.enMapa() : undefined), [tienda, activo])
}
