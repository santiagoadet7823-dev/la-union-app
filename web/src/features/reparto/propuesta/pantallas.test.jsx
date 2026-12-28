/** Dibujar la tarjeta, los carteles de los módulos y Reparto del día (regla 51). */
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PaywallInformes from '../../informes/PaywallInformes'
import { FilaEmpresa, recorridosValidos } from '../../informes/PanelModulos'
import RepartoDelDia from '../RepartoDelDia'
import { DETALLE, filasDePrueba, NOMBRES, PROPUESTA, REPARTIDORES, SILUETA } from './datosDePrueba'
import { crearAlmacen } from './hooksDePrueba'
import { Resumen } from './Organizada'
import { guardarPlegada, guardarUsado, pedidosDeParadas, planDeUso, estadoDeRecorridos } from './propuesta'
import { Paradas } from './Recorrido'
import TarjetaPropuesta from './TarjetaPropuesta'

const sesion = vi.hoisted(() => ({ propuesta: null, pedida: null }))

vi.mock('../../../services/supabase', () => ({ supabase: {}, hasSupabase: false }))
vi.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1' }, rol: 'encargado', idEmpresa: 'e1', permisos: ['reparto_organizado'], perfil: { nombre: 'Nora' } }),
  identidadVisible: (x) => x,
}))
vi.mock('../../../context/TenantContext', () => ({
  useTenant: () => ({ idEmpresaActiva: 'e1', esTodas: false, nombreActiva: 'Distribuidora de Prueba' }),
  TODAS: '*',
}))
vi.mock('../../../hooks/usePerfilesEquipo', () => ({ default: () => [] }))
vi.mock('../../../hooks/useCodigoClienteMin', () => ({ useEnvioClientesErp: () => ({ activo: false }) }))
vi.mock('../../pedidos/DetallePedido', () => ({ default: () => null }))
vi.mock('../useRepartoDelDia', () => ({
  default: () => ({
    hoy: '2027-03-15', dia: '2027-03-15', rango: null, repartoDesde: null, asistente: false, filas: [],
    error: null, leidoAt: null, actualizando: false, faltanManana: 0, atrasados: 0,
  }),
}))
vi.mock('./usePropuesta', () => ({
  default: (args) => {
    sesion.pedida = args
    return { datos: sesion.propuesta, clave: sesion.propuesta && 'u1|e1|2027-03-15', recargar: () => {} }
  },
}))

const CLAVE = 'u1|e1|2027-03-15'
const html = (nodo) => renderToStaticMarkup(nodo)
const texto = (salida) => salida.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
const tarjeta = ({ propuesta = PROPUESTA, clave = CLAVE, filas = filasDePrueba(), repartidores = REPARTIDORES } = {}) => html(
  <TarjetaPropuesta propuesta={propuesta} clave={clave} idUsuario="u1" filas={filas} repartidores={repartidores} nombres={NOMBRES} aplicar={() => {}} />,
)
const comercios = DETALLE.recorridos.flatMap((r) => r.paradas.map((p) => p.comercio))
const conRepartidor = (ids, idRepartidor) => filasDePrueba().map((p) => (ids.includes(p.id) ? { ...p, id_repartidor: idRepartidor } : p))

beforeEach(() => {
  vi.stubGlobal('localStorage', crearAlmacen())
  Object.assign(sesion, { propuesta: null, pedida: null })
})

describe('en Reparto del día', () => {
  it('sin propuesta, la pantalla queda como siempre', () => {
    const salida = html(<RepartoDelDia />)
    expect(salida).not.toContain('Reparto organizado')
    expect(salida).not.toContain('ya está organizado')
    expect(sesion.pedida).toEqual({ vista: 'hoy', dia: '2027-03-15', leidoAt: null })
  })

  it('con propuesta, la tarjeta va antes de la lista', () => {
    sesion.propuesta = PROPUESTA
    const salida = html(<RepartoDelDia />)
    expect(salida.indexOf('Reparto organizado')).toBeGreaterThan(-1)
    expect(salida.indexOf('Reparto organizado')).toBeLessThan(salida.indexOf('No hay pedidos para entregar'))
  })
})

describe('sin el módulo', () => {
  // Aunque llegara un detalle, con `modulo: false` no se dibuja.
  const propuesta = { ...PROPUESTA, modulo: false }

  it('ofrece el servicio y no muestra ningún dato del detalle', () => {
    const salida = tarjeta({ propuesta })
    const visto = texto(salida)
    expect(visto).toContain('Tu reparto de hoy ya está organizado')
    expect(visto).toContain(`3 recorridos, ${SILUETA.comercios} comercios.`)
    expect(visto).toContain('Con el servicio ves cada recorrido con sus paradas en orden y lo asignás a quien lo reparte.')
    for (const dato of [...comercios, 'Villa Norte', 'Villa Sur', 'km', 'Sin asignar', 'Usar esta organización', '<select']) {
      expect(salida).not.toContain(dato)
    }
  })

  it('el dibujo es decorativo, va entero y en su propio lugar, después del texto', () => {
    const salida = tarjeta({ propuesta: { ...propuesta, detalle: undefined } })
    const [, caja] = salida.match(/<div aria-hidden="true" style="([^"]*)"><svg focusable="false" viewBox="-5 -5 110 110"/)
    expect(caja).toContain('pointer-events:none')
    expect(caja).toContain('min-height:9rem')
    expect(salida).toContain('blur(5px)')
    // Con `wrap-reverse`, lo que va segundo queda a la derecha y, si no entra, arriba.
    expect(salida).toContain('flex-wrap:wrap-reverse')
    expect(salida.indexOf('Con el servicio')).toBeLessThan(salida.indexOf('viewBox="-5 -5 110 110"'))
    expect(salida).not.toContain('margin:9rem')
  })

  it('plegada, ni dibujo ni cuerpo, y se acuerda por persona', () => {
    guardarPlegada('u1', true)
    const salida = tarjeta({ propuesta })
    expect(salida).toContain('aria-expanded="false"')
    expect(salida).not.toContain('viewBox="-5 -5 110 110"')
    expect(texto(salida)).not.toContain('Con el servicio')
    expect(texto(salida)).toContain('Tu reparto de hoy ya está organizado')
  })

  it('un solo recorrido y un solo comercio, en singular y con un punto suelto', () => {
    const salida = tarjeta({ propuesta: { modulo: false, silueta: { recorridos: 1, comercios: 1, rutas: [[[50, 50]]] } } })
    expect(texto(salida)).toContain('1 recorrido, 1 comercio.')
    expect(salida).toContain('M50 50h0.01')
  })
})

describe('con el módulo', () => {
  it('cada recorrido con sus números, sus dos tiempos y "Sin asignar" por defecto', () => {
    const salida = tarjeta()
    const visto = texto(salida)
    expect(visto).toMatch(/Armado a las \d\d:\d\d\. 3 recorridos, \d+ comercios\./)
    expect(salida.match(/si vuelve en el día, \d/g)).toHaveLength(3)
    expect(salida.match(/hasta la última entrega/g)).toHaveLength(3)
    expect(salida.match(/estimados/g)).toHaveLength(1)
    expect(salida.match(/<option value="" selected="">Sin asignar<\/option>/g)).toHaveLength(3)
    for (const n of [1, 2, 3]) expect(visto).toContain(`Repartidor del recorrido ${n}`)
    expect(visto).toContain('Villa Norte')
    expect(visto).toContain('1 pedido quedó afuera porque al comercio le falta la ubicación o la zona.')
    expect(visto).toContain('Para usarla, elegí el repartidor de al menos un recorrido.')
    expect(salida).toMatch(/<button[^>]*disabled=""[^>]*>Usar esta organización</)
  })

  it('al superadmin le avisa que el cliente no tiene el módulo, y a nadie más', () => {
    const aviso = 'La empresa no tiene el módulo: su gente la ve borrosa.'
    const sinContratar = tarjeta({ propuesta: { ...PROPUESTA, contratado: false } })
    expect(texto(sinContratar)).toContain(aviso)
    expect(sinContratar).toContain('Usar esta organización')
    expect(texto(tarjeta({ propuesta: { ...PROPUESTA, contratado: true } }))).not.toContain(aviso)
    expect(texto(tarjeta())).not.toContain(aviso) // lo que devolvía la base antes de db/135
  })

  it('pedidos que entraron después', () => {
    const express = { id: 'express', estado: 'Pendiente', id_repartidor: null }
    const salida = texto(tarjeta({ filas: [...filasDePrueba(), express] }))
    expect(salida).toContain('1 pedido sin repartidor no está en esta organización porque entró o cambió después de armarla. Queda en la lista para asignar a mano.')
  })

  it('sin repartidores activos lo dice', () => {
    expect(tarjeta({ repartidores: [] })).toContain('No hay repartidores activos para elegir.')
  })

  it('si no queda nada para asignar, lo dice y no ofrece usarla', () => {
    const salida = tarjeta({ filas: conRepartidor(filasDePrueba().map((p) => p.id), 'r1') })
    expect(salida).toContain('Ya no queda ningún pedido de esta organización para asignar.')
    expect(salida).not.toContain('Usar esta organización')
    expect(salida).not.toContain('<select')
    expect(texto(salida)).toContain('ya tienen repartidor: Chofer Uno.')
  })

  it('después de usarla ofrece deshacer, sólo a la misma persona, empresa y día', () => {
    const ids = pedidosDeParadas(DETALLE.recorridos[0].paradas).map((p) => p.id)
    guardarUsado(CLAVE, [{ idRepartidor: 'r1', ids }])
    const filas = conRepartidor(ids, 'r1')
    const salida = texto(tarjeta({ filas }))
    expect(salida).toContain(`Asignaste ${ids.length} pedidos con esta organización.`)
    expect(salida).toContain(`Deshacer ${ids.length} asignaciones`)
    for (const clave of ['u1|e1|2027-03-16', 'u1|e2|2027-03-15', 'u2|e1|2027-03-15']) {
      expect(tarjeta({ clave, filas })).not.toContain('Deshacer')
    }
  })

  it('sin la lista de pedidos no ofrece asignar', () => {
    const salida = tarjeta({ filas: null })
    expect(salida).toContain('Para asignar hace falta la lista de pedidos del día.')
    expect(salida).not.toContain('<select')
  })

  it('el resumen antes de confirmar', () => {
    const plan = planDeUso(estadoDeRecorridos(DETALLE.recorridos, filasDePrueba()), { 1: 'r1', 3: 'r1' })
    const n = plan[0].pedidos.length
    const salida = texto(html(<Resumen plan={plan} total={n} quedan={4} nombreDe={(id) => NOMBRES.get(id)} />))
    expect(salida).toContain(`Se van a asignar ${n} pedidos`)
    expect(salida.replace(/ +/g, ' ')).toContain(`Chofer Uno: ${n} pedidos (recorridos 1 y 3)`)
    expect(salida).toContain('Quedan 4 pedidos sin repartidor.')
    expect(salida).toContain('Confirmar')
    expect(salida).toContain('Volver')
  })

  it('si mientras tanto se quedó sin nada que asignar, no deja confirmar', () => {
    const salida = html(<Resumen plan={[]} total={0} quedan={2} nombreDe={(id) => id} />)
    expect(salida).toContain('La lista cambió: ya no queda ninguno de los elegidos.')
    expect(salida).not.toContain('Confirmar')
    expect(salida).toContain('Volver')
  })

  it('las paradas en orden, con lo que cambió', () => {
    const [primera] = DETALLE.recorridos[0].paradas
    const filas = conRepartidor(primera.pedidos.map((p) => p.id), 'r2')
    const salida = texto(html(<Paradas paradas={DETALLE.recorridos[0].paradas} porId={new Map(filas.map((p) => [p.id, p]))} nombreDe={(id) => NOMBRES.get(id)} />))
    expect(salida).toContain(primera.comercio)
    expect(salida).toContain(`#${primera.pedidos[0].numero}`)
    expect(salida).toContain('lo lleva Chofer Dos')
  })
})

describe('los carteles de los módulos', () => {
  it('Informes dice lo mismo que antes', () => {
    const salida = texto(html(<PaywallInformes />))
    expect(salida).toContain('El servicio de informes no está habilitado para Distribuidora de Prueba')
    expect(salida).toContain('Con el servicio, el informe de ventas, visitas y reparto se arma solo y lo bajás desde acá.')
    expect(salida).toContain('Informe de cada quincena, listo el día 16 y el día 1')
  })

  const INFORMES = { k: 'informes', nombre: 'Informes' }
  const fila = (props) => html(<FilaEmpresa emp={{ id: 'e1', nombre: 'Distribuidora de Prueba' }} modulos={[INFORMES]} subs={[]} {...props} />)

  it('sin db/132 el panel de cada empresa queda con Informes solo', () => {
    const salida = fila({})
    expect(texto(salida)).toContain('Informes · Sin servicio')
    expect(salida).not.toContain('Reparto')
    expect(salida).not.toContain('<input')
  })

  it('un campo vacío o fuera de 1 a 12 no es un número', () => {
    expect(['', ' ', '0', '13', '2.5', '-1', 'x', null, undefined].map(recorridosValidos)).toEqual(Array(9).fill(null))
    expect(['1', '5', ' 12 '].map(recorridosValidos)).toEqual([1, 5, 12])
  })
})
