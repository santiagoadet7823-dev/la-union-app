/**
 * LAS LECTURAS: toda tabla filtra por empresa, a las funciones les va `p_empresa`, y lo que PostgREST
 * corta en 1.000 se pide por páginas.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as lecturas from './datosConsultas'

const base = vi.hoisted(() => ({ pedidas: [], responder: () => ({ data: [], error: null }) }))

vi.mock('../../services/supabase', () => {
  // Anota cada eslabón de la consulta y contesta cuando se la espera.
  const consulta = (pedida) => {
    base.pedidas.push(pedida)
    const q = new Proxy({}, {
      get: (_, metodo) => (metodo === 'then'
        ? (bien, mal) => Promise.resolve(base.responder(pedida)).then(bien, mal)
        : (...args) => { pedida.pasos.push([metodo, ...args]); return q }),
    })
    return q
  }
  return {
    supabase: {
      from: (tabla) => consulta({ tabla, pasos: [] }),
      rpc: (funcion, args) => consulta({ funcion, args, pasos: [] }),
    },
  }
})

const paso = (pedida, metodo) => pedida.pasos.filter(([m]) => m === metodo).map(([, ...args]) => args)

beforeEach(() => {
  base.pedidas.length = 0
  base.responder = () => ({ data: [], error: null })
})

describe('toda lectura es de la empresa que se mira', () => {
  it.each([
    ['pedido', () => lecturas.pedido('emp', '000677')],
    ['pedidosDeComercio', () => lecturas.pedidosDeComercio('emp', 'c1')],
    ['pedidosDelDia', () => lecturas.pedidosDelDia('emp', '2027-03-15')],
    ['comercios', () => lecturas.comercios('emp')],
    ['productos', () => lecturas.productos('emp')],
  ])('%s filtra la tabla por empresa', async (_, leer) => {
    await leer()
    expect(base.pedidas).toHaveLength(1)
    expect(paso(base.pedidas[0], 'eq')).toContainEqual(['id_empresa', 'emp'])
  })

  it.each([
    ['metricas_venta_equipo', () => lecturas.metricas('emp', 'd', 'h')],
    ['ventas_por_categoria', () => lecturas.porCategoria('emp', 'd', 'h')],
    ['asistente_mas_vendido', () => lecturas.masVendido('emp', { desde: 'd', hasta: 'h', persona: null, orden: 'mas', limite: 8 })],
    ['asistente_sin_visitar', () => lecturas.sinVisitar('emp', { desde: 'd', hasta: 'h', persona: 'u' })],
    ['clientes_dormidos_empresa', () => lecturas.dormidos('emp', 30, 500)],
  ])('%s recibe p_empresa', async (funcion, leer) => {
    await leer()
    expect(base.pedidas[0]).toMatchObject({ funcion, args: { p_empresa: 'emp' } })
  })

  it('el día del primer pedido va de medianoche a medianoche de Salta, sin anulados y por hora', async () => {
    await lecturas.pedidosDelDia('emp', '2027-03-15')
    const [p] = base.pedidas
    expect(paso(p, 'gte')).toEqual([['created_at', '2027-03-15T03:00:00.000Z']])
    expect(paso(p, 'lt')).toEqual([['created_at', '2027-03-16T03:00:00.000Z']])
    expect(paso(p, 'neq')).toEqual([['estado', 'Anulado']])
    expect(paso(p, 'order')).toEqual([['created_at'], ['id']])
  })
})

describe('las páginas y la forma', () => {
  it('pide hasta que una página viene incompleta', async () => {
    const llena = Array.from({ length: 1000 }, () => ({ monto: 1 }))
    let n = 0
    base.responder = () => ({ data: n++ ? [{ monto: 1 }] : llena, error: null })
    expect(await lecturas.metricas('emp', 'd', 'h')).toHaveLength(1001)
    expect(base.pedidas.map((p) => paso(p, 'range')[0])).toEqual([[0, 999], [1000, 1999]])
  })

  it('un error de la base sale como error', async () => {
    base.responder = () => ({ data: null, error: { code: '42501', message: 'no' } })
    await expect(lecturas.metricas('emp', 'd', 'h')).rejects.toMatchObject({ code: '42501' })
  })

  it('los comercios archivados no cuentan', async () => {
    base.responder = () => ({
      data: [{ id: 'a', codigo: '1', nombre_comercio: 'Uno', localidad: null }, { id: 'b', nombre_comercio: 'Dos', archivado_ts: 'x' }],
      error: null,
    })
    expect(await lecturas.comercios('emp')).toEqual([{ id: 'a', codigo: '1', name: 'Uno', loc: '' }])
  })

  it('un artículo queda con lo que mira `precioPara`', async () => {
    base.responder = () => ({
      data: [{
        id: 'p', codigo: '41', descripcion: 'Yerba', precio_unitario: '4000.00', oferta: true, precio_oferta: '3600', marca: 'Norte',
        escalas: [{ desde: '6', precio: '3500' }], descontinuado_ts: null,
      }],
      error: null,
    })
    expect(await lecturas.productos('emp')).toEqual([{
      id: 'p', codigo: '41', name: 'Yerba', marca: 'Norte', price: 4000, oferta: true, precioOferta: 3600,
      escalas: [{ desde: 6, precio: 3500 }], descontinuado: false,
    }])
  })
})
