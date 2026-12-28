/**
 * LA CHARLA EN TODA LA APP (plan 59 §14), sin React: decide quién contesta cada frase. En Reparto del
 * día contesta el motor de siempre, salvo una consulta que no puede ser para él; en las demás
 * pantallas se contesta la consulta (consultor.js) o se lleva a otra. Fuera de Reparto no cambia nada.
 *
 * La conversación la guarda el motor (`dicho` y `decir`), así es una sola aunque cambie la pantalla.
 *
 * `datos()`: rol, permisos, idEmpresa (null si no hay una sola elegida), idUsuario, esTodas, equipo,
 * quien, comercios, movil, y lo que además pide consultor.js
 */
import { anonimizar } from '../reparto/asistente/registro'
import { pideCambio } from './consultas'
import { desconocidas } from './consultasPropias'
import { crearConsultor } from './consultor'
import { TIPOS_EQUIPO } from './consultasEquipo'
import { destinosDe, EJEMPLO_DE, entenderPantalla, esDeReparto, hayNumero, pideMoverPedidos, siONo, sugeridos } from './navegacion'
import { EJEMPLO_DE_ROL, esPropio } from './roles'

export function crearCharla({ motor, tienda, datos, registrar, uid, lecturas, hoy, ahora }) {
  let oferta = null // { frase }: un "¿Vamos?" sin contestar

  const lugar = () => tienda.leer().lugar
  const destinos = () => destinosDe(datos().rol, datos().permisos, lugar()?.nombres)

  function anotar(frase, origen, entendio, resultado, eligio = null, { idPedidos = [], usados } = {}) {
    const d = datos()
    if (!d.idEmpresa) return
    // Mirando otra empresa, los comercios del catálogo en memoria son los de la propia.
    const comercios = d.esOverride ? consultor.comerciosLeidos(d.idEmpresa) : d.comercios || []
    const tapar = esPropio(d.rol) && resultado !== 'ok' ? desconocidas(frase).filter((w) => !usados?.comercio?.includes(w)) : []
    registrar({
      id: uid(),
      id_empresa: d.idEmpresa,
      id_usuario: d.idUsuario,
      origen,
      frase: anonimizar(frase, {
        comercios: comercios.map((c) => c.name).filter(Boolean),
        personas: [...(d.equipo || []), d.quien].filter(Boolean),
        usados: tapar.length ? { ...usados, persona: [...(usados?.persona || []), ...tapar] } : usados,
      }),
      entendio: { ...entendio, desde: lugar()?.clave || null },
      resultado,
      eligio,
      id_pedidos: idPedidos,
    })
  }

  // Con una tarjeta sin confirmar no se ofrece ir: salir de Reparto del día la descartaría.
  const puedeIr = (clave) => lugar()?.clave !== clave && !motor.leer().tarjeta && destinos().some((d) => d.clave === clave)
  const consultor = crearConsultor({ motor, datos, anotar, lecturas, hoy, ahora, irA, puedeIr })
  const hayReparto = () => destinos().some((d) => d.clave === 'reparto')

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

  function ofrecerReparto(frase, origen) {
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
    anotar(frase, origen, { accion: 'ofrece_reparto', pantalla: 'reparto' }, 'pregunto')
  }

  function soloConsulto(frase, origen, { pantalla, mover }) {
    const destino = destinos().find((d) => d.clave === pantalla && d.clave !== lugar()?.clave)
    motor.decir('Desde acá solo consulto.', {
      lineas: mover ? ['Asignar, sacar o cambiar pedidos lo hace quien supervisa.'] : [],
      opciones: destino ? [{ etiqueta: `Ir a ${destino.nombre}`, hacer: () => irA(destino.clave) }] : [],
    })
    anotar(frase, origen, { accion: 'solo_consulta' }, 'rechazado')
  }

  function noEntendi(frase, origen, actual) {
    const ejemplo = EJEMPLO_DE_ROL[datos().rol] || EJEMPLO_DE[actual]
    motor.decir('No entendí. Puedo llevarte a:', {
      lineas: ejemplo ? [`O preguntame, por ejemplo, «${ejemplo}».`] : [],
      opciones: sugeridos(destinos(), actual, 6).map((d) => ({ etiqueta: d.nombre, hacer: () => irA(d.clave) })),
    })
    anotar(frase, origen, { accion: 'no_entendio' }, 'no_entendio')
  }

  /**
   * Devuelve false si la frase tiene que quedar escrita para volver a mandarla. `rotulo`: lo que se
   * muestra cuando la frase la manda un botón. Con 'voz' es lo mismo que escrito, y así queda anotado.
   */
  function enviar(frase, origen = 'texto', rotulo = null) {
    const texto = String(frase || '').trim()
    if (!texto || motor.leer().trabajando) return false
    const dicho = origen === 'voz' ? 'voz' : 'texto'
    const actual = lugar()?.clave
    const enReparto = !!tienda.leer().reparto

    const respuesta = oferta && !enReparto ? siONo(texto) : null
    if (respuesta) {
      motor.dicho(texto)
      if (respuesta === 'si') vamos(dicho)
      else ahoraNo(dicho)
      return respuesta === 'no' // con "sí" el campo queda con la frase que se llevó
    }
    oferta = null

    const pantalla = entenderPantalla(texto, destinos(), actual)
    if (pantalla) {
      motor.dicho(texto)
      if (pantalla.sinAcceso) {
        motor.decir('Esa pantalla no está en tu menú.')
        anotar(texto, dicho, { accion: 'sin_acceso' }, 'rechazado')
      } else llevar(pantalla, dicho, texto)
      return true
    }

    if (enReparto) {
      // Con una pregunta a medio contestar, o si puede ser un pueblo, un repartidor o un pedido, es del
      // motor. Una tarjeta sin confirmar no lo impide: consultar no la toca.
      const consulta = !motor.ocupado() && !esDeReparto(texto) && consultor.entender(texto, { enReparto: true })
      if (!consulta) {
        motor.enviar(texto, dicho)
        return true
      }
      motor.dicho(rotulo || texto)
      consultor.correr(consulta, { frase: texto, origen })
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

    motor.dicho(rotulo || texto)
    // Sin Reparto del día en su menú, pedir que se mueva un pedido no lleva a ningún lado: se dice.
    const cambio = esPropio(datos().rol) && pideMoverPedidos(texto) ? { pantalla: null, mover: true } : pideCambio(texto)
    const consulta = !cambio && consultor.entender(texto)
    if (cambio) soloConsulto(texto, dicho, cambio)
    // "Cuentas corrientes atrasadas" habla de cobranzas, no de los atrasados del reparto. Las del equipo
    // ya descartan lo de Reparto, salvo "qué quedó sin entregar ayer", que acá es una pregunta.
    else if (consulta?.tipo !== 'sin_dato' && !TIPOS_EQUIPO.has(consulta?.tipo) && esDeReparto(texto) && hayReparto()) ofrecerReparto(texto, dicho)
    else if (consulta) consultor.correr(consulta, { frase: texto, origen })
    // Un número que no es de ninguna consulta es un pedido del que se quiere hacer algo.
    else if (hayNumero(texto) && hayReparto()) ofrecerReparto(texto, dicho)
    else noEntendi(texto, dicho, actual)
    return true
  }

  return { enviar, irA }
}
