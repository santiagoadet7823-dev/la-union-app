/**
 * Excel abre como fórmula una celda que empieza con `=`, `+`, `-`, `@`, tabulación o retorno: un nombre de
 * comercio cargado por un vendedor puede terminar ejecutando algo en la PC de quien baja el CSV. Se le
 * antepone un apóstrofo.
 *
 * Los `+`/`-` seguidos solo de números y signos quedan como están (teléfonos, coordenadas, negativos): sin
 * letras no hay función, referencia ni comando posible, y así se reimportan igual. El importador de clientes
 * saca el apóstrofo con `quitarNeutralizacion`.
 *
 * Solo para CSV que abre una persona. Los archivos del ERP (`ascii*.js`, `.txt`) no pasan por acá.
 */
const ARRANCA_FORMULA = /^[=+\-@\t\r]/
const SOLO_NUMEROS = /^[+-][\d\s.,()+\-/]*$/

export function neutralizarFormula(v) {
  if (typeof v !== 'string' || !ARRANCA_FORMULA.test(v) || SOLO_NUMEROS.test(v)) return v
  return "'" + v
}

export function quitarNeutralizacion(v) {
  if (typeof v !== 'string' || v[0] !== "'") return v
  const resto = v.slice(1)
  return neutralizarFormula(resto) === resto ? v : resto
}
