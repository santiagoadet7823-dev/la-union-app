/**
 * LAS CONSULTAS DENTRO DE LA CHARLA: qué se lee, qué se contesta, qué se anota, y lo que pasa sin
 * señal, mirando otra empresa o cambiando de charla a mitad de camino. Todo inventado.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { montar } from '../reparto/asistente/pantallaDePrueba'
import { crearCharla } from './charla'
import { ESPERA_CONSULTA_MS } from './consultor'
import { crearTienda } from './tienda'

vi.mock('../../services/supabase', () => ({ supabase: {}, hasSupabase: false }))

const HOY = '2027-03-15'
const PERSONAS = [
  { id: 'r-paz', nombre: 'Juan Paz', rol: 'vendedor' },
  { id: 'r-per', nombre: 'Juan Pérez', rol: 'vendedor' },
  { id: 'v-vera', nombre: 'Martín Vera', rol: 'vendedor' },
]
const COMERCIOS = [{ id: 'c1', codigo: '12', name: 'Almacén La Loma', loc: 'Gaona' }]
const PRODUCTOS = [{ id: 'p', codigo: '41', name: 'Yerba del Norte', price: 4000, oferta: false, precioOferta: null, escalas: [], descontinuado: false }]
const NOMBRES = { clientes: 'Clientes', pedidos: 'Pedidos', reparto: 'Reparto del día', dash: 'Dashboard', catalogo: 'Catálogo' }
const SIN_RED = { message: 'TypeError: Failed to fetch' }

const lecturasDeMentira = (cambios) => ({
  metricas: vi.fn(async () => [{ dia: HOY, id_vendedor: 'v-vera', monto: 5000, pedidos: 2, anulados: 0 }]),
  porCategoria: vi.fn(async () => [{ categoria: 'Bebidas', marca: 'Del Valle', monto: 700 }]),
  masVendido: vi.fn(async () => ({ total: 1, monto_total: 100, productos: [{ codigo: '1', descripcion: 'Yerba', cantidad: 1, monto: 100 }] })),
  sinVisitar: vi.fn(async () => ({ tocaban: 0, sin_visitar: 0, sin_dias: 0, vendedores: [] })),
  dormidos: vi.fn(async () => [{ id_cliente: 'c1', dias_sin_comprar: 40 }]),
  pedido: vi.fn(async () => ({ id: 'p1', numero: '000677', estado: 'Entregado', monto_total: 10, created_at: `${HOY}T13:00:00.000Z` })),
  pedidosDeComercio: vi.fn(async () => [{ numero: '000010', estado: 'Entregado', monto_total: 10, created_at: `${HOY}T13:00:00.000Z` }]),
  pedidosDelDia: vi.fn(async () => []),
  comercios: vi.fn(async () => [{ id: 'z1', codigo: '7', name: 'Kiosco Ajeno', loc: '' }]),
  productos: vi.fn(async () => [{ ...PRODUCTOS[0], name: 'Yerba Ajena', price: 9 }]),
  ...cambios,
})

function armar({ lugar = 'clientes', enReparto = false, lecturas: cambios, datos: otros, quitados = [] } = {}) {
  const m = montar({ quitados })
  const tienda = crearTienda()
  const ir = vi.fn()
  const registrar = vi.fn()
  const lecturas = lecturasDeMentira(cambios)
  const datos = {
    rol: 'superadmin', permisos: [], idEmpresa: 'emp', idUsuario: 'u1', esTodas: false, esOverride: false,
    equipo: PERSONAS.map((p) => p.nombre), personas: PERSONAS, quien: 'Nora Quiroga', comercios: COMERCIOS, productos: PRODUCTOS,
    cargandoCatalogo: false, movil: false, ...otros,
  }
  const sesion = tienda.sesion('emp', () => ({
    motor: m.motor,
    charla: crearCharla({ motor: m.motor, tienda, datos: () => datos, registrar, uid: () => 'x', lecturas, hoy: () => HOY }),
  }))
  tienda.ponerLugar({}, { clave: lugar, nombre: NOMBRES[lugar], ir })
  if (enReparto) tienda.ponerReparto(m.puertos.pantalla())
  tienda.abrir()
  const mensajes = () => m.motor.leer().mensajes
  const ultimo = () => [...mensajes()].reverse().find((x) => x.de === 'asistente')
  const listo = () => new Promise((r) => setTimeout(r, 0))
  const decir = async (frase) => { const seFue = sesion.charla.enviar(frase); await listo(); return seFue }
  const tocar = async (etiqueta) => { ultimo().opciones.find((o) => o.etiqueta === etiqueta).hacer(); await listo() }
  const filas = () => registrar.mock.calls.map(([f]) => f)
  return { ...m, tienda, charla: sesion.charla, datos, ir, registrar, lecturas, mensajes, ultimo, decir, tocar, filas, listo }
}

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe('una consulta', () => {
  it('contesta enseguida que la tomó, busca y después responde', async () => {
    const t = armar()
    expect(t.charla.enviar('ventas de hoy')).toBe(true)
    expect(t.motor.leer()).toMatchObject({ trabajando: true, buscando: true })
    await t.listo()
    expect(t.motor.leer()).toMatchObject({ trabajando: false, buscando: false })
    expect(t.lecturas.metricas).toHaveBeenCalledWith('emp', HOY, HOY)
    expect(t.ultimo().texto).toBe('Hoy (15/03): $ 5.000 en 2 pedidos.')
    expect(t.filas()[0]).toMatchObject({
      frase: 'ventas de hoy', resultado: 'ok', origen: 'texto', id_pedidos: [],
      entendio: { accion: 'consulta', consulta: 'ventas', periodo: 'hoy', desde: 'clientes' },
    })
  })

  it('los botones de abajo corren otra con el mismo período', async () => {
    const t = armar()
    await t.decir('ventas de hoy')
    await t.tocar('Por vendedor')
    expect(t.mensajes().some((x) => x.de === 'persona' && x.texto === 'Por vendedor')).toBe(true)
    expect(t.ultimo().texto).toBe('Hoy (15/03): sólo vendió Martín Vera, $ 5.000 en 2 pedidos.')
    expect(t.filas()[1]).toMatchObject({ origen: 'boton', frase: '', entendio: { consulta: 'vendedores', periodo: 'hoy' } })
  })

  it('un botón del pie muestra su rótulo y se anota como botón', async () => {
    const t = armar({ lugar: 'dash' })
    t.charla.enviar('ventas por rubro', 'boton', 'Por rubro')
    await t.listo()
    expect(t.mensajes()[0].texto).toBe('Por rubro')
    expect(t.filas()[0]).toMatchObject({ origen: 'boton', frase: 'ventas por rubro', entendio: { periodo: 'ultimos_30' } })
  })

  it('a la RPC de lo más vendido le van la persona, el orden y el límite', async () => {
    const t = armar()
    await t.decir('los 20 menos vendidos por martin del mes pasado')
    expect(t.lecturas.masVendido).toHaveBeenCalledWith('emp', { desde: '2027-02-01', hasta: '2027-02-28', persona: 'v-vera', orden: 'menos', limite: 20 })
  })

  it('el pedido se busca con ceros a la izquierda y se anota cuál fue', async () => {
    const t = armar()
    await t.decir('pedido 677')
    expect(t.lecturas.pedido).toHaveBeenCalledWith('emp', '000677')
    expect(t.filas()[0].id_pedidos).toEqual(['p1'])
  })

  it('el comercio se busca en la lista, y su nombre no se guarda', async () => {
    const t = armar()
    await t.decir('pedidos de almacen la loma')
    expect(t.lecturas.pedidosDeComercio).toHaveBeenCalledWith('emp', 'c1')
    expect(t.ultimo().texto).toContain('Almacén La Loma (cód. 12) compró por última vez')
    expect(t.filas()[0].frase).toBe('pedidos de [comercio]')
    expect(JSON.stringify(t.filas())).not.toMatch(/loma/i)
  })

  it('con dos personas pregunta, y el botón completa la misma consulta sin guardar nombres', async () => {
    const t = armar()
    await t.decir('cuánto vendió juan ayer')
    expect(t.ultimo().texto).toBe('¿Cuál de ellos?')
    expect(t.lecturas.metricas).not.toHaveBeenCalled()
    await t.tocar('Juan Pérez')
    expect(t.ultimo().texto).toBe('Juan Pérez: sin ventas ayer (14/03).')
    expect(t.filas().map((f) => f.resultado)).toEqual(['pregunto', 'ok'])
    expect(t.filas()[0]).toMatchObject({ frase: 'cuánto vendió [persona] ayer', entendio: { persona: true } })
    expect(JSON.stringify(t.filas())).not.toMatch(/juan|p[eé]rez/i)
  })

  it('a quien no existe no se le contesta con el total, y el nombre no se guarda', async () => {
    const t = armar()
    await t.decir('ventas de Ramiro')
    expect(t.ultimo().texto).toBe('No encontré «Ramiro» en tu equipo ni entre los rubros y marcas vendidos en ese período.')
    expect(t.filas()[0]).toMatchObject({ frase: 'ventas de [persona]', resultado: 'rechazado' })
    expect(JSON.stringify(t.filas())).not.toMatch(/ramiro/i)
  })

  it('lo que sobra se dice, sin leer nada', async () => {
    const t = armar()
    await t.decir('lo más vendido de bebidas')
    expect(t.ultimo().texto).toBe('No entendí «bebidas».')
    expect(t.lecturas.masVendido).not.toHaveBeenCalled()
  })

  it.each([
    ['ventas del 31/4', 'No existe la fecha 31/4.'],
    ['ventas de hoy y ayer', 'De a un período por vez.'],
    ['ventas por día', 'No separo por día, semana, mes ni hora. Pedime un período.'],
    ['ventas desde el lunes', 'No entendí «desde».'],
    ['sin visitar en los últimos 60 días', 'Sin visitar lo miro de hasta 31 días. Probá con esta semana o este mes.'],
    ['el primer pedido de esta semana pasada', 'El primer pedido lo busco de a un día: hoy, ayer, el viernes o una fecha como 15/12.'],
    ['sin comprar de martin', 'La lista de sin comprar es de toda la empresa: no la separo por vendedor.'],
    ['ventas por rubro de martin', 'Por rubro no separo por vendedor.'],
    ['pedido', 'Decime el número: por ejemplo, «pedido 677».'],
  ])('«%s» → %s', async (frase, texto) => {
    const t = armar({ lugar: 'dash' })
    // "pedido" solo pide la pantalla: la pregunta del número sale cuando no puede serlo.
    await t.decir(frase === 'pedido' ? 'buscar un pedido' : frase)
    expect(t.ultimo().texto).toBe(texto)
  })
})

describe('las frases nuevas', () => {
  it('un número solo busca el pedido', async () => {
    const t = armar()
    await t.decir('10615')
    expect(t.lecturas.pedido).toHaveBeenCalledWith('emp', '010615')
  })

  it('un mes se pide entero y se anota con sus fechas', async () => {
    const t = armar()
    await t.decir('ventas de enero')
    expect(t.lecturas.metricas).toHaveBeenCalledWith('emp', '2027-01-01', '2027-01-31')
    expect(t.ultimo().texto).toBe('Sin ventas en enero (01/01 al 31/01).')
    expect(t.filas()[0].entendio).toMatchObject({ consulta: 'ventas', periodo: '2027-01-01..2027-01-31' })
  })

  it('qué ofertas hay lee los artículos, también de otra empresa', async () => {
    const t = armar()
    await t.decir('qué ofertas hay')
    expect(t.ultimo().texto).toBe('No hay artículos en oferta.')
    const otra = armar({ datos: { esOverride: true, idEmpresa: 'otra' } })
    await otra.decir('qué ofertas hay')
    expect(otra.lecturas.productos).toHaveBeenCalledWith('otra')
  })

  it.each([
    ['stock de coca', 'El stock no está en la app.'],
    ['cuánto nos deben', 'Las cobranzas no están en la app.'],
    ['cuentas corrientes atrasadas', 'Las cobranzas no están en la app.'],
    ['cuánto cobra de sueldo juan', 'Los sueldos y comisiones no están en la app.'],
  ])('«%s» → %s, sin leer nada ni ofrecer botones', async (frase, texto) => {
    const t = armar()
    await t.decir(frase)
    expect(t.ultimo()).toMatchObject({ texto, opciones: [], lineas: [] })
    expect(Object.values(t.lecturas).every((f) => !f.mock.calls.length)).toBe(true)
    expect(t.filas()[0]).toMatchObject({ resultado: 'rechazado', entendio: { accion: 'consulta', consulta: 'sin_dato' } })
  })

  it('en una deuda el nombre no se guarda', async () => {
    const t = armar()
    await t.decir('deuda de Ramiro')
    expect(t.filas()[0].frase).toBe('deuda de [persona]')
  })
})

describe('cuando no se puede', () => {
  const falla = (error) => ({ metricas: vi.fn(async () => { throw error }) })

  it.each([
    ['sin señal', SIN_RED, 'Sin señal: no pude consultar.'],
    ['sin permiso', { code: '42501', message: 'Sin permiso para leer las métricas del equipo.' }, 'Tu usuario no puede ver ese dato.'],
    ['otro error', { code: 'XX000', message: 'algo' }, 'No pude consultar. Probá de nuevo.'],
  ])('%s', async (_, error, texto) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const t = armar({ lecturas: falla(error) })
    await t.decir('ventas de hoy')
    expect(t.ultimo().texto).toBe(texto)
    expect(t.filas()[0].resultado).toBe('rechazado')
    expect(t.motor.leer().trabajando).toBe(false)
  })

  it('si tarda más de quince segundos se corta', async () => {
    vi.useFakeTimers()
    const t = armar({ lecturas: { metricas: vi.fn(() => new Promise(() => {})) } })
    t.charla.enviar('ventas de hoy')
    await vi.advanceTimersByTimeAsync(ESPERA_CONSULTA_MS - 1)
    expect(t.motor.leer().trabajando).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(t.ultimo().texto).toBe('Tardó demasiado. Probá de nuevo.')
    expect(t.motor.leer().trabajando).toBe(false)
  })

  it('el precio anda sin señal con lo que hay en memoria', async () => {
    const t = armar()
    await t.decir('precio de la yerba')
    expect(t.ultimo().texto).toBe('Yerba del Norte: $ 4.000.')
    expect(t.lecturas.productos).not.toHaveBeenCalled()
  })

  it('sin señal el comercio se encuentra igual, sin sus pedidos', async () => {
    const t = armar({ lecturas: { pedidosDeComercio: vi.fn(async () => { throw SIN_RED }) } })
    await t.decir('comercio loma')
    expect(t.ultimo()).toMatchObject({ texto: 'Almacén La Loma (cód. 12) · Gaona.', lineas: ['Sin señal: no pude leer sus pedidos.'] })
  })

  it('con el catálogo todavía cargando no dice «no encontré»', async () => {
    const t = armar({ datos: { productos: [], cargandoCatalogo: true } })
    await t.decir('precio de la yerba')
    expect(t.ultimo().texto).toBe('El catálogo todavía se está cargando. Probá de nuevo.')
  })
})

describe('de qué empresa', () => {
  it('con «Todas las empresas» no lee nada', async () => {
    const t = armar({ datos: { idEmpresa: null, esTodas: true } })
    await t.decir('ventas de hoy')
    expect(t.ultimo().texto).toBe('Elegí una empresa para consultarla.')
    expect(t.lecturas.metricas).not.toHaveBeenCalled()
    expect(t.registrar).not.toHaveBeenCalled()
  })

  it('mirando otra, comercios y artículos salen de la base, una sola vez, y no de la memoria', async () => {
    const t = armar({ datos: { esOverride: true, idEmpresa: 'otra' } })
    await t.decir('precio de la yerba')
    await t.decir('precio de la yerba')
    expect(t.ultimo().texto).toBe('Yerba Ajena: $ 9.')
    expect(t.lecturas.productos.mock.calls).toEqual([['otra']])

    await t.decir('comercio loma')
    expect(t.ultimo().texto).toBe('No encontré ningún comercio con «loma».')
    await t.decir('pedidos de kiosco ajeno')
    expect(t.lecturas.comercios.mock.calls).toEqual([['otra']])
    expect(t.lecturas.pedidosDeComercio).toHaveBeenCalledWith('otra', 'z1')
    // Los nombres de esa empresa tampoco se guardan.
    expect(t.filas().pop().frase).toBe('pedidos de [comercio]')
  })

  it('si la lectura de la otra empresa falla, la próxima vez se vuelve a pedir', async () => {
    const productos = vi.fn().mockRejectedValueOnce(SIN_RED).mockResolvedValue([])
    const t = armar({ datos: { esOverride: true }, lecturas: { productos } })
    await t.decir('precio de la yerba')
    expect(t.ultimo().texto).toBe('Sin señal: no pude consultar.')
    await t.decir('precio de la yerba')
    expect(productos).toHaveBeenCalledTimes(2)
  })
})

describe('mientras está buscando', () => {
  const colgada = () => {
    let soltar
    const metricas = vi.fn(() => new Promise((r) => { soltar = () => r([]) }))
    return { metricas, soltar: () => soltar() }
  }

  it('otra frase queda escrita y no corre nada', async () => {
    const { metricas, soltar } = colgada()
    const t = armar({ lecturas: { metricas } })
    await t.decir('ventas de hoy')
    const antes = t.mensajes().length
    expect(t.charla.enviar('ventas de ayer')).toBe(false)
    expect(t.charla.enviar('abrí pedidos')).toBe(false)
    expect(t.mensajes()).toHaveLength(antes)
    expect(metricas).toHaveBeenCalledTimes(1)
    soltar()
    await t.listo()
    expect(t.ultimo().texto).toBe('Sin ventas hoy (15/03).')
  })

  it.each(['cerrar la ventana', 'cambiar de empresa'])('al %s, la respuesta no aparece en la charla nueva', async (que) => {
    const { metricas, soltar } = colgada()
    const t = armar({ lecturas: { metricas } })
    await t.decir('ventas de hoy')
    if (que === 'cerrar la ventana') t.tienda.cerrar()
    const nueva = t.tienda.sesion(que === 'cerrar la ventana' ? 'emp' : 'otra', () => ({ motor: montar().motor }))
    soltar()
    await t.listo()
    expect(nueva.motor.leer().mensajes).toEqual([])
    expect(nueva.motor.leer().trabajando).toBe(false)
  })
})

describe('lo que pide cambiar algo', () => {
  it.each([
    ['anulá el 677', 'Ir a Pedidos', 'pedidos'],
    ['cambiá el precio de la coca a 500', 'Ir a Catálogo', 'catalogo'],
    ['borrá el pedido 12', 'Ir a Pedidos', 'pedidos'],
  ])('«%s» no se consulta ni se hace: se ofrece «%s»', async (frase, boton, clave) => {
    const t = armar()
    await t.decir(frase)
    expect(t.ultimo().texto).toBe('Desde acá solo consulto.')
    expect(t.ultimo().opciones.map((o) => o.etiqueta)).toEqual([boton])
    expect(Object.values(t.lecturas).every((f) => !f.mock.calls.length)).toBe(true)
    expect(t.escrituras).toEqual([])
    await t.tocar(boton)
    expect(t.ir).toHaveBeenCalledWith(clave)
    expect(t.filas()[0]).toMatchObject({ entendio: { accion: 'solo_consulta' }, resultado: 'rechazado' })
  })

  it('si ya está en esa pantalla no ofrece el botón', async () => {
    const t = armar({ lugar: 'clientes' })
    await t.decir('borrá el cliente Almacén La Loma')
    expect(t.ultimo()).toMatchObject({ texto: 'Desde acá solo consulto.', opciones: [] })
    expect(t.filas()[0].frase).not.toMatch(/Loma/)
  })

  it.each(['asigná el 677 a Juan Paz', '677 mañana', 'los sin repartidor'])('«%s» sigue ofreciendo Reparto', async (frase) => {
    const t = armar()
    await t.decir(frase)
    expect(t.ultimo().texto).toBe('Eso se hace en Reparto del día. ¿Vamos?')
    expect(t.lecturas.pedido).not.toHaveBeenCalled()
  })

  it('el «No entendí» de una pantalla con consultas trae un ejemplo', async () => {
    const t = armar({ lugar: 'catalogo' })
    await t.decir('contame un chiste')
    expect(t.ultimo().lineas).toEqual(['O preguntame, por ejemplo, «precio de la yerba».'])
  })
})

describe('en Reparto del día', () => {
  const armarReparto = () => armar({ lugar: 'reparto', enReparto: true })

  it('una consulta inequívoca la contesta la charla, sin tocar el motor', async () => {
    const t = armarReparto()
    const enviar = vi.spyOn(t.motor, 'enviar')
    await t.decir('ventas de hoy')
    expect(enviar).not.toHaveBeenCalled()
    expect(t.ultimo().texto).toBe('Hoy (15/03): $ 5.000 en 2 pedidos.')
    expect(t.filas()[0].entendio).toMatchObject({ accion: 'consulta', desde: 'reparto' })
  })

  it.each(['pedido 677', 'comercio loma', 'sacá el 677, no entró', 'sin repartidor'])('«%s» es del motor', async (frase) => {
    const t = armarReparto()
    const enviar = vi.spyOn(t.motor, 'enviar')
    t.charla.enviar(frase)
    expect(enviar).toHaveBeenCalledWith(frase, 'texto')
  })

  it.each(['ventas de hoy', 'precio de la yerba'])('con una tarjeta abierta «%s» se contesta, y la tarjeta queda para confirmar', async (frase) => {
    const sinConsultar = armarReparto()
    await sinConsultar.motor.enviar('asigná los de Quebrachal a Daniel')
    await sinConsultar.motor.confirmar()

    const t = armarReparto()
    await t.motor.enviar('asigná los de Quebrachal a Daniel')
    const antes = t.motor.tarjetaVista()
    const enviar = vi.spyOn(t.motor, 'enviar')
    await t.decir(frase)
    expect(enviar).not.toHaveBeenCalled()
    expect(t.ultimo()).toMatchObject({ consulta: true })
    expect(t.ultimo().texto).not.toContain('No conozco')
    expect(t.motor.tarjetaVista()).toEqual(antes)
    expect(t.escrituras).toEqual([])

    await t.motor.confirmar()
    expect(t.escrituras).toEqual(sinConsultar.escrituras)
    expect(t.escrituras).toEqual([['asignar', ['p2', 'p8'], 'r-gab']])
  })

  it('mientras busca no se puede confirmar, ni con el botón ni escribiendo', async () => {
    let soltar
    const metricas = vi.fn(() => new Promise((r) => { soltar = () => r([]) }))
    const t = armar({ lugar: 'reparto', enReparto: true, lecturas: { metricas } })
    await t.motor.enviar('asigná los de Quebrachal a Daniel')
    await t.decir('ventas de hoy')
    await t.motor.confirmar()
    await t.motor.enviar('sí')
    expect(t.charla.enviar('sí')).toBe(false)
    expect(t.escrituras).toEqual([])
    soltar()
    await t.listo()
    await t.motor.enviar('sí')
    expect(t.escrituras).toHaveLength(1)
  })

  it('el recordatorio de lo sacado, que aparece solo, no traba la primera consulta', async () => {
    const quitado = { id: 'q1', id_pedido: 'p2', dia: '2027-03-12', motivo: 'no_entro', quitado_ts: '2027-03-12T15:00:00.000Z', deshecho_ts: null }
    const t = armar({ lugar: 'reparto', enReparto: true, quitados: [quitado] })
    await t.motor.recordar()
    expect(t.ultimo().recordatorio).toBeTruthy()
    expect(t.motor.ocupado()).toBe(false)
    await t.decir('ventas de hoy')
    expect(t.ultimo().texto).toBe('Hoy (15/03): $ 5.000 en 2 pedidos.')
  })

  it('«no hay stock» sigue siendo del motor', () => {
    const t = armarReparto()
    const enviar = vi.spyOn(t.motor, 'enviar')
    t.charla.enviar('no hay stock')
    expect(enviar).toHaveBeenCalledWith('no hay stock', 'texto')
  })

  it('con una pregunta pendiente tampoco', async () => {
    const t = armarReparto()
    await t.motor.enviar('asigná los de Quebrachal')
    expect(t.motor.ocupado()).toBe(true)
    const enviar = vi.spyOn(t.motor, 'enviar')
    t.charla.enviar('ventas de hoy')
    expect(enviar).toHaveBeenCalledWith('ventas de hoy', 'texto')
  })

  it('después de un «No entendí» del motor la consulta entra igual', async () => {
    const t = armarReparto()
    await t.motor.enviar('contame un chiste')
    expect(t.ultimo().texto).toContain('No entendí')
    expect(t.motor.ocupado()).toBe(false)
    await t.decir('ventas de hoy')
    expect(t.lecturas.metricas).toHaveBeenCalled()
  })
})
