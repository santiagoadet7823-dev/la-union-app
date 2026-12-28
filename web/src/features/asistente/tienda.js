/**
 * LO QUE COMPARTEN LAS PANTALLAS, EL BOTÓN Y LA VENTANA (plan 59 §14), sin React: dónde está la
 * persona, qué maneja Reparto del día, si la ventana está abierta y la charla en curso.
 *
 * ventana: 'cerrada' (no hay charla) · 'abierta' · 'minimizada' (la charla queda)
 */
import { guardarLados, ladoDe, leerLados } from './boton'

const VISIBLES_DEL_LUGAR = ['clave', 'nombre', 'rincon', 'margenIzq', 'columnaDerecha', 'sinBoton']

export const rinconDe = (e) => (e.enMapa > 0 || e.lugar?.rincon === 'mapa' ? 'mapa' : 'general')
export const ladoActual = (e) => ladoDe(e.lados, rinconDe(e))

export function crearTienda() {
  let estado = { ventana: 'cerrada', lugar: null, reparto: null, tapado: 0, enMapa: 0, lados: leerLados(), borrador: '', capa: 0 }
  const oyentes = new Set()
  const poner = (cambio) => {
    estado = { ...estado, ...cambio }
    oyentes.forEach((f) => f())
  }

  let idLugar = null
  let irActual = null
  let pendiente = null // a dónde ir cuando aparezca una pantalla que sepa llevar
  let ultimoReparto = null
  let sesion = null // { idEmpresa, motor, charla, pantalla, datos }

  /* ── La pantalla a la vista ─────────────────────────────────────────────────────────────────── */

  function sacarLugar(id) {
    if (idLugar !== id) return
    idLugar = null
    irActual = null
    poner({ lugar: null })
  }

  /** Se llama en cada dibujo de la pantalla: avisa sólo si cambió algo que se ve. */
  function ponerLugar(id, lugar) {
    idLugar = id
    irActual = lugar.ir
    if (!estado.lugar || VISIBLES_DEL_LUGAR.some((k) => estado.lugar[k] !== lugar[k])) poner({ lugar })
    if (pendiente && !lugar.deTraspaso) {
      const destino = pendiente
      pendiente = null
      lugar.ir(destino)
    }
  }

  /**
   * `deTraspaso`: esa pantalla no lleva sola (Mi jornada), cambia de vista y la siguiente termina. Lo
   * mismo si todavía no cargó ninguna: con mala señal el botón aparece antes que la pantalla.
   */
  function ir(clave) {
    if (!irActual || estado.lugar?.deTraspaso) pendiente = clave
    irActual?.(clave)
  }

  /* ── Reparto del día ────────────────────────────────────────────────────────────────────────── */

  function sacarReparto() {
    if (!estado.reparto) return
    poner({ reparto: null })
    sesion?.motor.salir() // lo que estaba sin confirmar no se puede confirmar sin la pantalla
  }

  function ponerReparto(reparto) {
    if (!reparto) { sacarReparto(); return }
    const vuelve = !estado.reparto
    ultimoReparto = reparto
    if (vuelve) sesion?.motor.volver()
    poner({ reparto })
  }

  /* ── La ventana y la charla ─────────────────────────────────────────────────────────────────── */

  const abrir = () => poner({ ventana: 'abierta' })
  const minimizar = () => { if (estado.ventana === 'abierta') poner({ ventana: 'minimizada' }) }

  function cerrar() {
    sesion = null
    poner({ ventana: 'cerrada', borrador: '' })
  }

  /** La charla de esta empresa; se arma la primera vez. No avisa: se llama mientras se dibuja. */
  function tomarSesion(idEmpresa, crear) {
    if (!sesion || sesion.idEmpresa !== idEmpresa) {
      if (sesion) estado = { ...estado, borrador: '' }
      sesion = crear()
      sesion.idEmpresa = idEmpresa
      if (!estado.reparto) sesion.motor.salir()
    }
    return sesion
  }

  /** Cuenta las cosas que están encima: con una, el botón se esconde. Devuelve cómo sacarla. */
  const contar = (campo) => () => {
    poner({ [campo]: estado[campo] + 1 })
    let puesta = true
    return () => {
      if (!puesta) return
      puesta = false
      poner({ [campo]: estado[campo] - 1 })
    }
  }

  function ponerLado(lado) {
    const lados = { ...estado.lados, [rinconDe(estado)]: lado }
    guardarLados(lados)
    poner({ lados })
  }

  return {
    leer: () => estado,
    suscribir: (f) => { oyentes.add(f); return () => oyentes.delete(f) },
    ponerLugar,
    sacarLugar,
    ir,
    ponerReparto,
    sacarReparto,
    ultimoReparto: () => ultimoReparto,
    abrir,
    minimizar,
    cerrar,
    sesion: tomarSesion,
    tapar: contar('tapado'),
    enMapa: contar('enMapa'),
    ponerLado,
    ponerBorrador: (borrador) => poner({ borrador }),
    subirCapa: () => poner({ capa: estado.capa + 1 }),
  }
}
