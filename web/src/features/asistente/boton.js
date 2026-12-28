/**
 * EL BOTÓN DEL ASISTENTE, sin React (plan 59 §14): de qué lado va, cuándo un gesto es arrastre y
 * cuándo un toque, y qué se guarda en el equipo.
 */

/** Más que esto de recorrido es arrastrar. Menos es un toque, aunque la mano tiemble. */
export const UMBRAL_ARRASTRE = 12
export const esArrastre = (dx, dy) => Math.hypot(dx, dy) > UMBRAL_ARRASTRE

export const ladoSegun = (x, ancho) => (x < ancho / 2 ? 'izq' : 'der')

// Dos rincones: el Mapa tiene a la derecha su columna de controles, así que arranca a la izquierda.
const INICIAL = { general: 'der', mapa: 'izq' }
export const ladoDe = (lados, rincon) => (lados?.[rincon] === 'izq' || lados?.[rincon] === 'der' ? lados[rincon] : INICIAL[rincon] || 'der')

const CLAVE = 'lu-asistente-lado'

export function leerLados() {
  try {
    const leido = JSON.parse(localStorage.getItem(CLAVE))
    return leido && typeof leido === 'object' ? leido : {}
  } catch (_) {
    return {}
  }
}

export function guardarLados(lados) {
  try { localStorage.setItem(CLAVE, JSON.stringify(lados)) } catch (_) { /* sin lugar: dura lo que la sesión */ }
}

export const AIRE = 12
export const LADO_BOTON = 56

/**
 * Contra qué borde va y a cuánto. `margenIzq`: lo que ocupa la barra lateral del escritorio.
 * `columnaDerecha`: lo que ocupan los controles del mapa, para no quedar encima.
 */
export function costado({ lado, margenIzq = 0, columnaDerecha = 0 }) {
  return lado === 'izq'
    ? { left: `calc(env(safe-area-inset-left, 0px) + ${AIRE + margenIzq}px)` }
    : { right: `calc(env(safe-area-inset-right, 0px) + ${AIRE + columnaDerecha}px)` }
}

/** Arriba de la barra de menús, del área segura y de lo que esté pegado abajo (ver `barras.js`). */
export const DESDE_ABAJO = `calc(env(safe-area-inset-bottom, 0px) + var(--asistente-abajo, 0px) + ${AIRE}px)`
