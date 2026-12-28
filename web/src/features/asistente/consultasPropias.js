/**
 * DE UNA FRASE A UNA CONSULTA PROPIA (vendedor y repartidor), sin React. Pasa la frase en primera persona
 * a la que ya entiende consultas.js y marca (`ajena`) lo que no es de quien pregunta.
 *
 * A consultas.js no se le pasan los nombres del equipo: el de otra persona queda en `buscado`, y con eso
 * se contesta que no, en vez de dar lo propio como si fuera lo suyo.
 */
import { palabrasDe, sinAcentos, VOCABULARIO } from '../reparto/asistente/vocabulario'
import { CONOCIDAS, entenderConsulta } from './consultas'
import { puede } from './roles'

// Dichas en primera persona. «Mis» y «yo» no cambian la pregunta.
const EN_PRIMERA = { vendo: 'vendi', hice: 'hizo', tome: 'tomo', llevo: 'lleva', arranque: 'arranco', empece: 'empezo', mis: '', yo: '' }
const COMO_VOY = /c[oó]mo\s+(vengo|voy|ando)(?!\p{L})/iu
const NO_ME_COMPRAN = /(?<!\p{L})no\s+(me\s+(compra|compran|compro|compraron)|le\s+vendo)(?!\p{L})/iu
const ME_QUEDA = /(?<!\p{L})me\s+(queda|quedan|falta|faltan)(?!\p{L})/iu
// Lo que acompaña a «me quedan» y no cambia la pregunta del repartidor.
const DE_LO_QUE_QUEDA = /(?<!\p{L})(me|falta|faltan|queda|quedan|por|entregar|repartir|entrega|entregas|pedido|pedidos|parada|paradas|hoja|todavía|todavia|ahora|aún|aun)(?!\p{L})/giu
// Preguntar por el equipo o por la empresa no se contesta con lo propio.
const DE_OTROS = new Set('equipo empresa distribuidora vendedores repartidores encargado encargados gente companero companeros otros otras demas'.split(' '))

const porPalabra = (texto, cambiar) => texto.replace(/\p{L}+/gu, (w) => cambiar(sinAcentos(w).toLowerCase(), w))

/** Como `entenderConsulta`, para `rol`. Con `ajena`, la consulta se entendió pero no es de esa persona. */
export function entenderPropia(texto, { rol, hoy }) {
  let frase = String(texto || '')
  const deFabrica = {}
  if (COMO_VOY.test(frase)) {
    frase = frase.replace(COMO_VOY, rol === 'vendedor' ? 'ventas' : 'mi día')
    deFabrica.ventas = 'semana'
  }
  if (ME_QUEDA.test(frase)) {
    if (rol === 'repartidor') {
      const c = entenderConsulta(`entregas ${frase.replace(DE_LO_QUE_QUEDA, ' ')}`, { hoy })
      if (c?.tipo === 'entregas' && !c.buscado) return { ...c, foco: 'quedan' }
    } else {
      frase = frase.replace(/(?<!\p{L})me\s+quedan?(?!\p{L})/iu, 'me faltan')
      deFabrica.sin_visitar = 'hoy'
    }
  }
  frase = porPalabra(frase.replace(NO_ME_COMPRAN, 'sin comprar'), (n, w) => (Object.hasOwn(EN_PRIMERA, n) ? EN_PRIMERA[n] : w))
  const c = entenderConsulta(frase, { hoy, deFabrica })
  if (!c) return null
  const dichas = palabrasDe(texto)
  const deOtros = dichas.some((w) => DE_OTROS.has(w)) || ` ${dichas.join(' ')} `.includes(' cada uno ')
  return c.tipo !== 'sin_dato' && (deOtros || !puede(rol, c.tipo)) ? { ...c, ajena: true, deOtros } : c
}

/**
 * Las palabras que no son de ninguna consulta. Vendedor y repartidor no leen los perfiles de los demás,
 * así que en lo que no se entendió pueden ser un nombre: el registro las guarda tapadas.
 */
export const desconocidas = (frase) => palabrasDe(frase)
  .filter((w) => !/^\d+$/.test(w) && !VOCABULARIO.has(w) && !CONOCIDAS.has(w) && !Object.hasOwn(EN_PRIMERA, w))
