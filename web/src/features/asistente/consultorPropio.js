/**
 * LAS CONSULTAS DE VENDEDOR Y REPARTIDOR (plan 59 §14, parte 4), sin React: lee lo propio y arma la
 * respuesta. La usa consultor.js; acá no llega nada que lea de otra persona ni de la empresa.
 */
import { aFecha } from '../../lib/comparar'
import * as P from './respuestasPropias'
import * as R from './respuestas'
import { puede } from './roles'

const DIAS_SIN_VISITAR = 31 // los topes de db/136
const DIAS_ENTREGAS = 62

/** Las que buscan por nombre o número: en las demás, lo que sobra puede ser otra persona. */
const ADMITEN_BUSCADO = new Set(['cliente', 'precio', 'pedido'])

const diasEntre = ({ desde, hasta }) => (aFecha(hasta) - aFecha(desde)) / 86400000

const CONSULTAS = {
  async ventas(c, d, { lecturas }) {
    return P.ventas(await lecturas.misVentas(c.periodo.desde, c.periodo.hasta), c)
  },
  async visitas(c, d, { lecturas }) {
    return P.visitas(await lecturas.misVentas(c.periodo.desde, c.periodo.hasta), c)
  },
  async mas_vendido(c, d, { lecturas }) {
    const datos = await lecturas.misProductos({
      desde: c.periodo.desde,
      hasta: c.periodo.hasta,
      orden: c.orden === 'menos' ? 'menos' : 'mas',
      limite: Math.min(c.limite || R.TOPE_LINEAS, 50),
    })
    return P.masVendido(datos, c)
  },
  async sin_visitar(c, d, { lecturas }) {
    if (diasEntre(c.periodo) >= DIAS_SIN_VISITAR) {
      return R.rechazo(`Sin visitar lo miro de hasta ${DIAS_SIN_VISITAR} días. Probá con esta semana o este mes.`)
    }
    return P.sinVisitar(await lecturas.miSinVisitar(c.periodo.desde, c.periodo.hasta), c)
  },
  async sin_comprar(c, d, { lecturas, comercios }) {
    const [filas, lista] = await Promise.all([lecturas.misDormidos(c.dias), comercios(d)])
    return P.sinComprar(filas || [], lista, c)
  },
  async primero(c, d, { lecturas }) {
    const unDia = c.periodo.desde === c.periodo.hasta
    return P.primero(unDia ? await lecturas.misPedidosDelDia(d.idEmpresa, d.idUsuario, c.periodo.desde) : [], c)
  },
  async precio(c, d, { productos }) {
    return R.precios(c.buscado || c.oferta ? await productos(d) : [], c)
  },
  async pedido(c, d, { lecturas }) {
    if (!c.numero) return R.faltaNumero()
    const fila = await lecturas.miPedido(d.idEmpresa, c.numero, d.rol, d.idUsuario)
    return { ...P.pedido(fila, c.numero, c, d.rol), idPedidos: fila ? [fila.id] : [] }
  },
  async cliente(c, d, { lecturas, comercios, sinSenal }) {
    let { comercio } = c
    if (!comercio) {
      if (!c.buscado) return R.sinComercio('', [], c)
      const hallados = R.buscarComercios(await comercios(d), c.buscado)
      if (!hallados.length) return R.sinComercio(c.buscado, [], c)
      if (hallados.length > 1) return R.cualComercio(hallados, c.buscado)
      ;[comercio] = hallados
    }
    try {
      return P.pedidosDeComercio(comercio, await lecturas.misPedidosDeComercio(d.idEmpresa, comercio.id, d.rol, d.idUsuario), { ...c, rol: d.rol })
    } catch (err) {
      if (!sinSenal(err)) throw err
      return R.comercioSinSenal(comercio)
    }
  },
  async entregas(c, d, { lecturas }) {
    if (diasEntre(c.periodo) >= DIAS_ENTREGAS) return R.rechazo(`Eso lo miro de hasta ${DIAS_ENTREGAS} días. Probá con esta semana o el mes pasado.`)
    return P.entregas(await lecturas.misEntregas(c.periodo.desde, c.periodo.hasta), c)
  },
  async mi_dia(c, d, { lecturas }) {
    const { desde, hasta } = c.periodo
    if (desde !== hasta) return R.rechazo('Tu día lo miro de a uno: hoy, ayer o una fecha como 15/12.')
    const reparte = d.rol === 'repartidor'
    const [entregas, metricas, sinVisitar] = await Promise.all([
      reparte ? lecturas.misEntregas(desde, hasta) : null,
      reparte ? [] : lecturas.misVentas(desde, hasta),
      reparte ? null : lecturas.miSinVisitar(desde, hasta),
    ])
    const persona = { id: d.idUsuario, nombre: d.quien, rol: d.rol }
    return P.miDia({ ...c, persona, propio: true, estados: null, entregas, metricas, sinVisitar })
  },
}

/** `ayudas`: `{ lecturas, comercios(d), productos(d), sinSenal(err) }`, las de consultor.js. */
export function resolverPropio(c, d, ayudas) {
  // Un botón viejo, de antes de cambiar de cuenta o de rol, puede traer a otra persona.
  if (c.ajena && !(c.buscado && c.tipo === 'rubros' && !c.deOtros)) return P.ajena(d.rol, c.hoy)
  if (c.personas || (c.persona && c.persona.id !== d.idUsuario)) return P.ajena(d.rol, c.hoy)
  if (c.fechaMala) return R.rechazo(`No existe la fecha ${c.fechaMala}.`)
  if (c.desglose) return R.rechazo('No separo por día, semana, mes ni hora. Pedime un período.')
  if (c.varios) return R.rechazo('De a un período por vez.')
  if (c.compara) return R.rechazo('Todavía no comparo períodos. Pedime uno y después el otro.')
  if (c.buscado && !ADMITEN_BUSCADO.has(c.tipo)) return P.sobra(c.buscado, d.rol, c.hoy)
  if (c.tipo === 'pedido' && c.buscado) return R.noEntendido(c)
  if (!puede(d.rol, c.tipo) || !Object.hasOwn(CONSULTAS, c.tipo)) return P.ajena(d.rol, c.hoy)
  return CONSULTAS[c.tipo](c, d, ayudas)
}
