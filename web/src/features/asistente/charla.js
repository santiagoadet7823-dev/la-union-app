/**
 * LA CHARLA EN TODA LA APP (plan 59 §14), sin React: decide quién contesta cada frase. En Reparto del
 * día contesta el motor de siempre; en las demás pantallas, por ahora sólo se lleva a otra.
 *
 * La conversación la guarda el motor (`dicho` y `decir`), así es una sola aunque cambie la pantalla.
 *
 * `datos()`: rol, permisos, idEmpresa (null si no hay una sola elegida), idUsuario, esTodas, equipo,
 * quien, comercios, movil
 */
import { anonimizar } from '../reparto/asistente/registro'
import { destinosDe, entenderPantalla, esDeReparto, siONo, sugeridos } from './navegacion'

export function crearCharla({ motor, tienda, datos, registrar, uid }) {
  let oferta = null // { frase }: un "¿Vamos?" sin contestar

  const lugar = () => tienda.leer().lugar
  const destinos = () => destinosDe(datos().rol, datos().permisos, lugar()?.nombres)

  function anotar(frase, origen, entendio, resultado, eligio = null) {
    const d = datos()
    if (!d.idEmpresa) return
    registrar({
      id: uid(),
      id_empresa: d.idEmpresa,
      id_usuario: d.idUsuario,
      origen,
      frase: anonimizar(frase, {
        comercios: (d.comercios || []).map((c) => c.name).filter(Boolean),
        personas: [...(d.equipo || []), d.quien].filter(Boolean),
      }),
      entendio: { ...entendio, desde: lugar()?.clave || null },
      resultado,
      eligio,
      id_pedidos: [],
    })
  }

  /** En el teléfono la hoja tapa la pantalla a la que se llegó: se baja, salvo que quede algo escrito. */
  function mover(clave, conFrase = false) {
    tienda.ir(clave)
    if (!datos().movil) return
    if (conFrase) tienda.subirCapa()
    else tienda.minimizar()
  }

  function llevar(destino, origen, frase) {
    const aca = lugar()?.clave === destino.clave
    motor.decir(aca ? `Ya estás en ${destino.nombre}.` : `Abrí ${destino.nombre}.`)
    anotar(frase, origen, { accion: 'ir', pantalla: destino.clave }, 'ok')
    if (!aca) mover(destino.clave)
  }

  /** Un botón de "Llevame a". */
  function irA(clave) {
    const destino = destinos().find((d) => d.clave === clave)
    if (!destino) return
    oferta = null
    motor.dicho(destino.nombre)
    llevar(destino, 'boton', destino.nombre)
  }

  function vamos(origen) {
    const { frase } = oferta
    oferta = null
    tienda.ponerBorrador(frase)
    motor.decir('Abrí Reparto del día. Te dejé la frase escrita: mandala cuando quieras.')
    anotar('', origen, { accion: 'ofrece_reparto', pantalla: 'reparto' }, 'ok', 'vamos')
    mover('reparto', true)
  }

  function ahoraNo(origen) {
    oferta = null
    motor.decir('Quedamos acá.')
    anotar('', origen, { accion: 'ofrece_reparto', pantalla: 'reparto' }, 'cancelado', 'ahora_no')
  }

  function ofrecerReparto(frase) {
    oferta = { frase }
    const boton = (etiqueta, hacer) => ({
      etiqueta,
      hacer: () => {
        if (!oferta) return
        motor.dicho(etiqueta)
        hacer('boton')
      },
    })
    motor.decir('Eso se hace en Reparto del día. ¿Vamos?', { opciones: [boton('Vamos', vamos), boton('Ahora no', ahoraNo)] })
    anotar(frase, 'texto', { accion: 'ofrece_reparto', pantalla: 'reparto' }, 'pregunto')
  }

  /** Devuelve false si la frase tiene que quedar escrita para volver a mandarla. */
  function enviar(frase) {
    const texto = String(frase || '').trim()
    if (!texto) return false
    const actual = lugar()?.clave
    const enReparto = !!tienda.leer().reparto

    const respuesta = oferta && !enReparto ? siONo(texto) : null
    if (respuesta) {
      motor.dicho(texto)
      if (respuesta === 'si') vamos('texto')
      else ahoraNo('texto')
      return respuesta === 'no' // con "sí" el campo queda con la frase que se llevó
    }
    oferta = null

    const pantalla = entenderPantalla(texto, destinos(), actual)
    if (pantalla) {
      motor.dicho(texto)
      if (pantalla.sinAcceso) {
        motor.decir('Esa pantalla no está en tu menú.')
        anotar(texto, 'texto', { accion: 'sin_acceso' }, 'rechazado')
      } else llevar(pantalla, 'texto', texto)
      return true
    }

    if (enReparto) {
      motor.enviar(texto)
      return true
    }
    if (actual === 'reparto') {
      motor.dicho(texto)
      if (datos().esTodas) {
        motor.decir('Elegí una empresa para ver su reparto.')
        return true
      }
      motor.decir('Reparto del día todavía se está abriendo. Probá de nuevo.')
      return false
    }

    motor.dicho(texto)
    if (esDeReparto(texto) && destinos().some((d) => d.clave === 'reparto')) {
      ofrecerReparto(texto)
      return true
    }
    // PARTE 2: las consultas de Pedidos, Clientes, Reportes y Catálogo van acá, antes de decir que no.
    motor.decir('No entendí. Puedo llevarte a:', {
      opciones: sugeridos(destinos(), actual, 6).map((d) => ({ etiqueta: d.nombre, hacer: () => irA(d.clave) })),
    })
    anotar(texto, 'texto', { accion: 'no_entendio' }, 'no_entendio')
    return true
  }

  return { enviar, irA }
}
