/**
 * Sólo para las pruebas: lo mínimo de React para correr un hook sin navegador (no hay DOM en las pruebas). Se
 * enchufa con `vi.mock('react', ...)`; `dibujar(fn)` hace de un render con sus efectos.
 */
export function crearMiniReact() {
  let celdas = []
  let i = 0
  let efectos = []
  const celda = (crear) => {
    const k = i++
    if (!(k in celdas)) celdas[k] = crear()
    return celdas[k]
  }
  const cambiante = (inicial, proximo) => {
    const c = { valor: inicial }
    c.cambiar = (x) => { c.valor = proximo(c.valor, x) }
    return c
  }
  return {
    useState(inicial) {
      const c = celda(() => cambiante(typeof inicial === 'function' ? inicial() : inicial, (v, x) => (typeof x === 'function' ? x(v) : x)))
      return [c.valor, c.cambiar]
    },
    useReducer(reductor, inicial) {
      const c = celda(() => cambiante(inicial, reductor))
      return [c.valor, c.cambiar]
    },
    useRef: (inicial) => celda(() => ({ current: inicial })),
    useCallback(fn, deps) {
      const c = celda(() => ({ deps: null }))
      if (!c.deps || deps.some((d, k) => !Object.is(d, c.deps[k]))) Object.assign(c, { deps, fn })
      return c.fn
    },
    useEffect(efecto, deps) {
      const c = celda(() => ({ deps: null }))
      if (!c.deps || !deps || deps.some((d, k) => !Object.is(d, c.deps[k]))) {
        c.deps = deps
        efectos.push(efecto)
      }
    },
    dibujar(fn) {
      i = 0
      efectos = []
      const salida = fn()
      efectos.forEach((f) => f())
      return salida
    },
    desmontar() { celdas = [] },
  }
}

/** Un localStorage en memoria. */
export function crearAlmacen() {
  const datos = new Map()
  return {
    getItem: (k) => (datos.has(k) ? datos.get(k) : null),
    setItem: (k, v) => { datos.set(k, String(v)) },
    removeItem: (k) => { datos.delete(k) },
    clear: () => datos.clear(),
    key: (n) => [...datos.keys()][n] ?? null,
    get length() { return datos.size },
  }
}
