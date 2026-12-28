/**
 * VENDEDOR Y REPARTIDOR (plan 59 §14, parte 4): qué se les entiende, qué se les contesta, qué se lee y qué
 * no, y a dónde los lleva. Personas y comercios inventados (el repo es público).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { montar } from '../reparto/asistente/pantallaDePrueba'
import { crearCharla } from './charla'
import { desconocidas, entenderPropia } from './consultasPropias'
import * as lecturasPropias from './datosPropios'
import { destinosDe, entenderPantalla, pideMoverPedidos, sugeridos } from './navegacion'
import * as P from './respuestasPropias'
import { CONSULTAS_POR_ROL, esPropio, PIE_DE_ROL, puede } from './roles'
import { crearTienda } from './tienda'

const base = vi.hoisted(() => ({ pedidas: [] }))

vi.mock('../../services/supabase', () => {
  const consulta = (pedida) => {
    base.pedidas.push(pedida)
    const q = new Proxy({}, {
      get: (_, metodo) => (metodo === 'then'
        ? (bien, mal) => Promise.resolve({ data: [], error: null }).then(bien, mal)
        : (...args) => { pedida.pasos.push([metodo, ...args]); return q }),
    })
    return q
  }
  return { supabase: { from: (tabla) => consulta({ tabla, pasos: [] }), rpc: (funcion, args) => consulta({ funcion, args, pasos: [] }) }, hasSupabase: false }
})

const HOY = '2027-03-17' // miércoles
const YO = 'Nora Quiroga'
const de = (rol, frase) => entenderPropia(frase, { rol, hoy: HOY })

describe('una sola lista dice qué consulta cada rol', () => {
  it('vendedor y repartidor, sólo lo suyo', () => {
    expect([...CONSULTAS_POR_ROL.vendedor].sort()).toEqual(['cliente', 'mas_vendido', 'mi_dia', 'pedido', 'precio', 'primero', 'sin_comprar', 'sin_visitar', 'ventas', 'visitas'])
    expect([...CONSULTAS_POR_ROL.repartidor].sort()).toEqual(['cliente', 'entregas', 'mi_dia', 'pedido'])
  })

  it.each(['en_calle', 'avisos', 'rendimiento', 'control', 'zonas', 'vendedores', 'rubros', 'incidentes'])('%s no la lee ninguno de los dos', (tipo) => {
    expect(puede('vendedor', tipo)).toBe(false)
    expect(puede('repartidor', tipo)).toBe(false)
    expect(puede('admin', tipo)).toBe(true)
  })

  it('los demás roles consultan como antes', () => {
    for (const rol of ['superadmin', 'admin', 'encargado']) expect(esPropio(rol)).toBe(false)
  })
})

describe('las frases del vendedor', () => {
  it.each([
    ['cuánto vendí hoy', 'ventas', 'hoy'],
    ['cuanto vendi', 'ventas', 'hoy'],
    ['mis ventas de ayer', 'ventas', 'ayer'],
    ['cuánto hice hoy', 'ventas', 'hoy'],
    ['cómo vengo', 'ventas', 'semana'],
    ['como voy este mes', 'ventas', 'mes'],
    ['cómo vengo hoy', 'ventas', 'hoy'],
    ['cuántos pedidos tomé hoy', 'ventas', 'hoy'],
    ['cuántas visitas hice hoy', 'visitas', 'hoy'],
    ['lo que más vendo', 'mas_vendido', 'ultimos_30'],
    ['qué me falta visitar', 'sin_visitar', 'hoy'],
    ['qué me queda por visitar', 'mi_dia', 'hoy'],
    ['sin visitar esta semana', 'sin_visitar', 'semana'],
    ['mi primer pedido de hoy', 'primero', 'hoy'],
    ['qué me falta', 'mi_dia', 'hoy'],
    ['mi día', 'mi_dia', 'hoy'],
    ['mi día de ayer', 'mi_dia', 'ayer'],
  ])('«%s» → %s (%s)', (frase, tipo, clave) => {
    const c = de('vendedor', frase)
    expect(c).toMatchObject({ tipo, periodo: { clave }, buscado: '' })
    expect(c.ajena).toBeFalsy()
  })

  it.each([
    ['sin comprar hace 45 días', 45],
    ['a quién no le vendo hace 45 días', 45],
    ['quién no me compra hace 60 días', 60],
  ])('«%s» → sin comprar, %s días', (frase, dias) => {
    expect(de('vendedor', frase)).toMatchObject({ tipo: 'sin_comprar', dias })
  })

  it('pedido, comercio y precio', () => {
    expect(de('vendedor', 'pedido 677')).toMatchObject({ tipo: 'pedido', numero: '000677' })
    expect(de('vendedor', 'precio de la yerba')).toMatchObject({ tipo: 'precio', buscado: 'yerba' })
    expect(de('vendedor', 'comercio la loma')).toMatchObject({ tipo: 'cliente', buscado: 'loma' })
  })

  it('«qué me falta» pide lo que falta, no el resumen', () => {
    expect(de('vendedor', 'qué me falta')).toMatchObject({ tipo: 'mi_dia', foco: 'falta', propio: true })
  })
})

describe('las frases del repartidor', () => {
  it.each(['cuántas entregas me quedan', 'cuantas me quedan', 'qué me falta', 'cuántos pedidos me faltan entregar', 'cuántas me quedan todavía'])(
    '«%s» → lo que le queda hoy', (frase) => {
      const c = de('repartidor', frase)
      expect(c).toMatchObject({ tipo: 'entregas', foco: 'quedan', periodo: { clave: 'hoy' } })
      expect(c.ajena).toBeFalsy()
    },
  )

  it.each([
    ['mi día', 'mi_dia'],
    ['cómo vengo', 'mi_dia'],
    ['entregas de ayer', 'entregas'],
    ['pedido 677', 'pedido'],
  ])('«%s» → %s', (frase, tipo) => {
    const c = de('repartidor', frase)
    expect(c.tipo).toBe(tipo)
    expect(c.ajena).toBeFalsy()
  })
})

describe('lo que no es suyo', () => {
  it.each([
    'quién está en la calle', 'avisos', 'cómo viene el equipo', 'quién toma pedidos lejos del comercio', 'análisis de zonas',
    'ranking de vendedores', 'ventas por rubro', 'incidentes de la semana', 'ventas de la empresa', 'cuánto se vendió en el equipo',
    'cuánto vendió cada uno',
  ])('«%s»: ninguno de los dos lo lee', (frase) => {
    expect(de('vendedor', frase)?.ajena).toBe(true)
    expect(de('repartidor', frase)?.ajena).toBe(true)
  })

  it.each(['cuánto vendí hoy', 'precio de la yerba', 'sin visitar esta semana', 'sin comprar hace 30 días'])('«%s» no es del repartidor', (frase) => {
    expect(de('repartidor', frase).ajena).toBe(true)
  })

  it('las entregas del reparto no son del vendedor', () => {
    expect(de('vendedor', 'entregas de hoy').ajena).toBe(true)
  })

  it.each(['cuánto vendió Juan Paz hoy', 'ventas de Daniel', 'el día de Martín Vera', 'cómo va Juan', 'visitas de Ricardo hoy'])(
    '«%s» nombra a otra persona: el nombre queda en lo no entendido', (frase) => {
      const c = de('vendedor', frase)
      expect(c.buscado).not.toBe('')
      expect(c.persona).toBeNull()
    },
  )

  it('las palabras que no son de ninguna consulta se guardan tapadas', () => {
    expect(desconocidas('qué hizo Daniel Medina ayer')).toEqual(['daniel', 'medina'])
    expect(desconocidas('cuánto vendí hoy')).toEqual([])
  })
})

describe('las pantallas de cada uno', () => {
  const claves = (rol) => destinosDe(rol, []).map((d) => d.clave)
  const ir = (rol, frase) => entenderPantalla(frase, destinosDe(rol, []), 'x')

  it('el vendedor tiene sus tres pestañas y el repartidor su hoja y su mapa', () => {
    expect(claves('vendedor')).toEqual(['inicio', 'ruta', 'catalogo'])
    expect(claves('repartidor')).toEqual(['entregas', 'mapa'])
    expect(sugeridos(destinosDe('vendedor', []), 'inicio').map((d) => d.nombre)).toEqual(['Ruta', 'Catálogo'])
    expect(sugeridos(destinosDe('repartidor', []), 'entregas').map((d) => d.nombre)).toEqual(['Mapa'])
  })

  it.each([
    ['vendedor', 'llevame a inicio', 'inicio'],
    ['vendedor', 'clientes', 'inicio'],
    ['vendedor', 'abrí la ruta', 'ruta'],
    ['vendedor', 'mapa', 'ruta'],
    ['vendedor', 'llevame al catálogo', 'catalogo'],
    ['repartidor', 'mis entregas', 'entregas'],
    ['repartidor', 'abrí el mapa', 'mapa'],
    ['repartidor', 'mapa de entregas', 'mapa'],
  ])('%s: «%s» → %s', (rol, frase, clave) => {
    expect(ir(rol, frase)).toMatchObject({ clave })
  })

  it.each(['reparto del dia', 'dashboard', 'empresas', 'reportes'])('«%s» no está en su menú', (frase) => {
    expect(ir('vendedor', frase)).toEqual({ sinAcceso: true })
    expect(ir('repartidor', frase)).toEqual({ sinAcceso: true })
  })

  it.each(['sacá el pedido 677', 'asigná el 677 a Daniel', 'cambiale el repartidor', 'el 677 no va', 'bajá el 677'])('«%s» pide mover un pedido', (frase) => {
    expect(pideMoverPedidos(frase)).toBe(true)
  })

  it.each(['cuánto vendí hoy', 'pedido 677', 'cuántas entregas me quedan', 'llevame a ruta', 'qué me falta'])('«%s» no lo pide', (frase) => {
    expect(pideMoverPedidos(frase)).toBe(false)
  })
})

describe('lo que se lee', () => {
  beforeEach(() => { base.pedidas.length = 0 })
  const pasos = (metodo) => base.pedidas[0].pasos.filter(([m]) => m === metodo).map(([, ...args]) => args)

  it.each([
    ['asistente_mis_ventas', () => lecturasPropias.misVentas(HOY, HOY), ['p_desde', 'p_hasta']],
    ['asistente_mis_productos', () => lecturasPropias.misProductos({ desde: HOY, hasta: HOY, orden: 'mas', limite: 8 }), ['p_desde', 'p_hasta', 'p_limite', 'p_orden']],
    ['asistente_mis_sin_visitar', () => lecturasPropias.miSinVisitar(HOY, HOY), ['p_desde', 'p_hasta']],
    ['asistente_mis_dormidos', () => lecturasPropias.misDormidos(30), ['p_dias']],
    ['asistente_mis_entregas', () => lecturasPropias.misEntregas(HOY, HOY), ['p_desde', 'p_hasta']],
  ])('%s: sin persona ni empresa', async (funcion, leer, args) => {
    await leer()
    expect(base.pedidas[0].funcion).toBe(funcion)
    expect(Object.keys(base.pedidas[0].args).sort()).toEqual(args)
  })

  it.each([
    ['vendedor', 'id_vendedor'],
    ['repartidor', 'id_repartidor'],
  ])('un pedido y los de un comercio, para %s, filtran por %s', async (rol, columna) => {
    await lecturasPropias.miPedido('emp', '000677', rol, 'yo')
    expect(pasos('eq')).toContainEqual([columna, 'yo'])
    expect(pasos('eq')).toContainEqual(['id_empresa', 'emp'])
    base.pedidas.length = 0
    await lecturasPropias.misPedidosDeComercio('emp', 'c1', rol, 'yo')
    expect(pasos('eq')).toContainEqual([columna, 'yo'])
  })

  it('el primero del día, sólo los que tomó', async () => {
    await lecturasPropias.misPedidosDelDia('emp', 'yo', HOY)
    expect(pasos('eq')).toContainEqual(['id_vendedor', 'yo'])
  })
})

/* ── La charla entera ─────────────────────────────────────────────────────────────────────────── */

const FILAS = [{ dia: HOY, id_vendedor: 'yo', monto: 5000, pedidos: 2, anulados: 1, visitas: 4, visitas_con_pedido: 2 }]
const HOJA = { hoja: true, repartidores: [{ repartidor: YO, asignados: 6, entregados: 2, no_entregados: 1, pendientes: 3, con_faltante: 0, con_comprobante: 2, sin_comprobante: 0, de_otro_dia: 1 }] }
const SIN_VISITAR = { tocaban: 3, sin_visitar: 2, sin_dias: 0, vendedores: [{ id: 'yo', nombre: YO, lista: [{ nombre: 'Kiosco La Esquina', localidad: 'Gaona' }] }] }
const COMERCIOS = [{ id: 'c1', codigo: '12', name: 'Almacén La Loma', loc: 'Gaona' }]

// Lo de quien supervisa: si una de éstas se llama, se leyó lo que no correspondía.
const DE_SUPERVISION = ['metricas', 'porCategoria', 'masVendido', 'sinVisitar', 'dormidos', 'pedido', 'pedidosDeComercio', 'pedidosDelDia',
  'ultimoPunto', 'alertasAbiertas', 'alertasEntre', 'rendimiento', 'controlVisitas', 'zonas', 'entregas', 'incidentes']

function armar(rol, { lecturas: cambios, lugar = rol === 'vendedor' ? 'inicio' : 'entregas' } = {}) {
  const m = montar()
  const tienda = crearTienda()
  const ir = vi.fn()
  const registrar = vi.fn()
  const lecturas = {
    misVentas: vi.fn(async () => FILAS),
    misProductos: vi.fn(async () => ({ total: 1, monto_total: 100, productos: [{ descripcion: 'Yerba', cantidad: 2, monto: 100 }] })),
    miSinVisitar: vi.fn(async () => SIN_VISITAR),
    misDormidos: vi.fn(async () => [{ id_cliente: 'c1', dias_sin_comprar: 40 }]),
    misEntregas: vi.fn(async () => HOJA),
    miPedido: vi.fn(async () => null),
    misPedidosDeComercio: vi.fn(async () => [{ numero: '000010', estado: 'Entregado', monto_total: 10, created_at: `${HOY}T13:00:00.000Z` }]),
    misPedidosDelDia: vi.fn(async () => []),
    ...Object.fromEntries(DE_SUPERVISION.map((n) => [n, vi.fn(async () => [])])),
    ...cambios,
  }
  const datos = {
    rol, permisos: [], idEmpresa: 'emp', idUsuario: 'yo', esTodas: false, esOverride: false, equipo: [YO],
    personas: [{ id: 'yo', nombre: YO, rol }], quien: YO, comercios: COMERCIOS, productos: [], cargandoCatalogo: false, movil: false,
  }
  const sesion = tienda.sesion('emp', () => ({
    motor: m.motor,
    charla: crearCharla({ motor: m.motor, tienda, datos: () => datos, registrar, uid: () => 'x', lecturas, hoy: () => HOY }),
  }))
  tienda.ponerLugar({}, { clave: lugar, nombre: lugar, ir })
  tienda.abrir()
  const ultimo = () => [...m.motor.leer().mensajes].reverse().find((x) => x.de === 'asistente')
  const listo = () => new Promise((r) => setTimeout(r, 0))
  const decir = async (frase) => { sesion.charla.enviar(frase); await listo(); return ultimo() }
  const tocar = async (etiqueta) => { ultimo().opciones.find((o) => o.etiqueta === etiqueta).hacer(); await listo(); return ultimo() }
  const supervision = () => DE_SUPERVISION.filter((n) => lecturas[n].mock.calls.length)
  const fila = () => registrar.mock.calls.at(-1)[0]
  return { decir, tocar, ir, lecturas, supervision, fila, ultimo }
}

const todo = (m) => [m.texto, ...(m.lineas || [])].join('\n')

afterEach(() => vi.restoreAllMocks())

describe('el vendedor en la ventana', () => {
  it('sus ventas, dichas a él', async () => {
    const t = armar('vendedor')
    const r = await t.decir('cuánto vendí hoy')
    expect(r.texto.replace(/\u00a0/g, ' ')).toBe('Hoy (17/03) vendiste $ 5.000 en 2 pedidos.')
    expect(r.lineas).toEqual(['1 anulado, no suma.'])
    expect(t.lecturas.misVentas).toHaveBeenCalledWith(HOY, HOY)
    expect(t.supervision()).toEqual([])
    expect(t.fila()).toMatchObject({ frase: 'cuánto vendí hoy', resultado: 'ok', entendio: { consulta: 'ventas', periodo: 'hoy' } })
  })

  it('lo que le falta visitar, su día y sus botones', async () => {
    const t = armar('vendedor')
    expect((await t.decir('qué me falta visitar')).texto).toBe('Hoy (17/03): te faltan visitar 2 comercios de 3 que te tocaban.')
    const dia = await t.decir('mi día')
    expect(dia.texto).toContain('Tu día, hoy (17/03): 4 visitas')
    expect(dia.lineas).toContain('Sin visitar: 2 de 3 que tocaban.')
    const faltan = await t.tocar('Los que faltan')
    expect(faltan.texto).toBe('Te faltan visitar 2 comercios de 3 que tocaban hoy (17/03).')
    expect(faltan.lineas.join(' ')).toContain('Hiciste 4 visitas')
    expect(t.supervision()).toEqual([])
  })

  it('nunca habla de «vendimos»', async () => {
    const t = armar('vendedor')
    for (const frase of ['cuánto vendimos hoy', 'como vengo', 'lo más vendido', 'sin comprar hace 30 días', 'mi primer pedido de hoy', 'cuántas visitas hice hoy']) {
      expect(todo(await t.decir(frase))).not.toMatch(/vendimos|visitamos|la empresa|el equipo/i)
    }
    expect(t.supervision()).toEqual([])
  })

  it.each(['quién está en la calle', 'avisos', 'cómo viene el equipo', 'análisis de zonas', 'ventas por rubro', 'ranking de vendedores'])(
    '«%s»: dice que lo ve quien supervisa y no lee nada', async (frase) => {
      const t = armar('vendedor')
      const r = await t.decir(frase)
      expect(r.texto).toBe('Eso lo ve quien supervisa. Yo te muestro lo tuyo.')
      expect(r.opciones.map((o) => o.etiqueta)).toEqual(['Mi día', 'Cuánto vendí hoy', 'Me falta visitar'])
      expect(Object.values(t.lecturas).every((f) => f.mock.calls.length === 0)).toBe(true)
      expect(t.fila()).toMatchObject({ resultado: 'rechazado' })
    },
  )

  it.each(['cuánto vendió Juan Paz hoy', 'visitas de Juan', 'el día de Daniel'])('«%s»: no da lo propio como si fuera del otro', async (frase) => {
    const t = armar('vendedor')
    const r = await t.decir(frase)
    expect(r.texto).toContain('De otra persona no contesto: sólo te muestro lo tuyo.')
    expect(Object.values(t.lecturas).every((f) => f.mock.calls.length === 0)).toBe(true)
    expect(t.fila().frase).not.toMatch(/juan|paz|daniel/i)
    expect(t.fila().frase).toContain('[persona]')
  })

  it('«qué hizo Juan ayer» no se entiende, y el nombre no se guarda', async () => {
    const t = armar('vendedor')
    expect((await t.decir('qué hizo Juan ayer')).texto).toBe('No entendí. Puedo llevarte a:')
    expect(t.ultimo().lineas).toEqual(['O preguntame, por ejemplo, «cuánto vendí hoy».'])
    expect(t.ultimo().opciones.map((o) => o.etiqueta)).toEqual(['Ruta', 'Catálogo'])
    expect(t.fila().frase).toBe('qué hizo [persona] ayer')
  })

  it.each(['sacá el pedido 677', 'asigná el 677', 'cambiale el repartidor al 677'])('«%s»: desde acá sólo consulta, sin leer ni ofrecer ir', async (frase) => {
    const t = armar('vendedor')
    const r = await t.decir(frase)
    expect(r.texto).toBe('Desde acá solo consulto.')
    expect(r.opciones || []).toEqual([])
    expect(Object.values(t.lecturas).every((f) => f.mock.calls.length === 0)).toBe(true)
    expect(t.ir).not.toHaveBeenCalled()
  })

  it('el pedido que no es suyo no aparece', async () => {
    const t = armar('vendedor')
    expect((await t.decir('pedido 677')).texto).toBe('No encontré el pedido 000677 entre los tuyos.')
    expect(t.lecturas.miPedido).toHaveBeenCalledWith('emp', '000677', 'vendedor', 'yo')
  })

  it('de un comercio, sólo sus pedidos', async () => {
    const t = armar('vendedor')
    expect((await t.decir('comercio la loma')).texto).toContain('el último pedido que tomaste es del 17/03')
    expect(t.lecturas.misPedidosDeComercio).toHaveBeenCalledWith('emp', 'c1', 'vendedor', 'yo')
    expect(t.supervision()).toEqual([])
  })

  it('lo lleva a sus pestañas y no a las de gestión', async () => {
    const t = armar('vendedor')
    await t.decir('llevame a ruta')
    expect(t.ir).toHaveBeenCalledWith('ruta')
    expect((await t.decir('llevame a reparto del dia')).texto).toBe('Esa pantalla no está en tu menú.')
  })
})

describe('el repartidor en la ventana', () => {
  it('cuántas le quedan, con las de días anteriores', async () => {
    const t = armar('repartidor')
    const r = await t.decir('cuántas entregas me quedan')
    expect(r.texto).toBe('Hoy (17/03): te quedan 3 entregas, de 6.')
    expect(r.lineas).toContain('1 de las que quedan es de un día anterior.')
    expect(r.lineas).toContain('Es tu hoja de hoy, con lo que quedó de días anteriores.')
    expect(t.lecturas.misEntregas).toHaveBeenCalledWith(HOY, HOY)
    expect(t.supervision()).toEqual([])
  })

  it('su día', async () => {
    const t = armar('repartidor')
    const r = await t.decir('mi día')
    expect(r.texto).toBe('Tu día, hoy (17/03): entregaste 2 de 6 pedidos.')
    expect(r.lineas).toContain('1 de las que quedan es de un día anterior.')
    expect(t.lecturas.misVentas).not.toHaveBeenCalled()
  })

  it.each(['cuánto vendí hoy', 'incidentes', 'quién está en la calle', 'precio de la yerba'])('«%s»: no lo lee', async (frase) => {
    const t = armar('repartidor')
    const r = await t.decir(frase)
    expect(r.texto).toBe('Eso lo ve quien supervisa. Yo te muestro lo tuyo.')
    expect(r.opciones.map((o) => o.etiqueta)).toEqual(['Mi día', 'Cuántas me quedan'])
    expect(Object.values(t.lecturas).every((f) => f.mock.calls.length === 0)).toBe(true)
  })

  it('pedido y mapa', async () => {
    const t = armar('repartidor')
    expect((await t.decir('pedido 677')).texto).toBe('No encontré el pedido 000677 entre los que te asignaron.')
    expect(t.lecturas.miPedido).toHaveBeenCalledWith('emp', '000677', 'repartidor', 'yo')
    await t.decir('abrí el mapa')
    expect(t.ir).toHaveBeenCalledWith('mapa')
  })
})

describe('los textos propios', () => {
  const periodo = { clave: 'hoy', desde: HOY, hasta: HOY }

  it('sin nada todavía', () => {
    expect(P.ventas([], { periodo, hoy: HOY }).texto).toBe('Todavía no vendiste nada hoy (17/03).')
    expect(P.visitas([], { periodo, hoy: HOY }).texto).toBe('Todavía no registraste visitas hoy (17/03).')
    expect(P.primero([], { periodo, hoy: HOY }).texto).toBe('Todavía no tomaste pedidos hoy (17/03).')
    expect(P.entregas({ hoja: true, repartidores: [] }, { periodo, hoy: HOY }).texto).toBe('No tenés entregas en tu hoja de hoy.')
  })

  it('sin comprar: con el tope dice «o más»', () => {
    const comercios = Array.from({ length: 50 }, (_, i) => ({ id: `c${i}`, name: `Comercio ${i}`, loc: '' }))
    const filas = comercios.map((c) => ({ id_cliente: c.id, dias_sin_comprar: 40 }))
    expect(P.sinComprar(filas, comercios, { dias: 30 }).texto).toBe('50 o más comercios no te compran hace 30 días o más.')
    expect(P.sinComprar(filas.slice(0, 1), comercios, { dias: 30 }).texto).toBe('1 comercio no te compra hace 30 días o más.')
  })

  it('los botones del pie de cada rol son frases que se entienden y son suyas', () => {
    for (const [rol, botones] of Object.entries(PIE_DE_ROL)) {
      for (const b of botones.filter((x) => x.manda)) {
        const c = de(rol, b.manda)
        expect(c, `${rol}: ${b.manda}`).toBeTruthy()
        expect(c.ajena).toBeFalsy()
      }
    }
  })
})
