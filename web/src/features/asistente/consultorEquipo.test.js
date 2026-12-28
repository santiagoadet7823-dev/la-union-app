/**
 * LAS CONSULTAS DEL EQUIPO DENTRO DE LA CHARLA: qué se lee, con qué empresa, qué se anota, los botones,
 * sin señal, y lo que sigue siendo de Reparto del día. Todo inventado.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { montar } from '../reparto/asistente/pantallaDePrueba'
import { crearCharla } from './charla'
import { crearTienda } from './tienda'

vi.mock('../../services/supabase', () => ({ supabase: {}, hasSupabase: false }))

const HOY = '2027-03-17' // miércoles
const AHORA = new Date(`${HOY}T12:00:00`).getTime()
const PERSONAS = [
  { id: 'r-paz', nombre: 'Juan Paz', rol: 'vendedor' },
  { id: 'r-per', nombre: 'Juan Pérez', rol: 'vendedor' },
  { id: 'v-vera', nombre: 'Ciro Vera', rol: 'vendedor' },
  { id: 'v-sosa', nombre: 'Bruno Sosa', rol: 'encargado' },
  { id: 'r-luna', nombre: 'Pedro Luna', rol: 'repartidor' },
]
const NOMBRES = { clientes: 'Clientes', reparto: 'Reparto del día', mapa: 'Mapa', zonas: 'Zonas', usuarios: 'Equipo' }
const SIN_RED = { message: 'TypeError: Failed to fetch' }
const ZONAS = { zonas: [{ id: 'z1', nombre: 'Las Pircas', numero: 3, vendedor: 'Ciro Vera', clientes: 8, visitas: 12, monto: 5000, pedidos: 4, km: 30, horas: 6 }] }

const lecturasDeMentira = (cambios) => ({
  metricas: vi.fn(async () => [{ dia: HOY, id_vendedor: 'v-vera', monto: 5000, pedidos: 2, anulados: 0, visitas: 4, visitas_con_pedido: 2 }]),
  sinVisitar: vi.fn(async () => ({ tocaban: 5, sin_visitar: 1, vendedores: [{ lista: [{ nombre: 'Kiosco Sol' }] }] })),
  ultimoPunto: vi.fn(async () => [{ id_usuario: 'v-vera', ultimo_ts: new Date(AHORA - 60000).toISOString() }]),
  alertasAbiertas: vi.fn(async () => [{ id: 'a1', id_usuario: 'r-paz', tipo: 'sin_reportar', desde: new Date(AHORA - 3600000).toISOString() }]),
  alertasEntre: vi.fn(async () => []),
  rendimiento: vi.fn(async () => [{ id: 'v-vera', nombre: 'Ciro Vera', dias: 2, visitas: 20, sin_pedido: 2, pedidos: 10, monto: 1000, dias_base: 4, visitas_base: 40, pedidos_base: 20, monto_base: 2000 }]),
  controlVisitas: vi.fn(async () => ({ lejos_m: 150, min_pedidos: 10, punto_min_clientes: 5, pct_equipo: null, personas: [] })),
  zonas: vi.fn(async () => ZONAS),
  entregas: vi.fn(async () => ({ repartidores: [] })),
  incidentes: vi.fn(async () => ({ total: 0, graves: 0, lista: [] })),
  comercios: vi.fn(async () => []),
  ...cambios,
})

function armar({ lugar = 'clientes', enReparto = false, lecturas: cambios, datos: otros } = {}) {
  const m = montar()
  const tienda = crearTienda()
  const ir = vi.fn()
  const registrar = vi.fn()
  const lecturas = lecturasDeMentira(cambios)
  const datos = {
    rol: 'admin', permisos: [], idEmpresa: 'emp', idUsuario: 'u1', esTodas: false, esOverride: false,
    equipo: PERSONAS.map((p) => p.nombre), personas: PERSONAS, quien: 'Nora Quiroga', comercios: [], productos: [],
    cargandoCatalogo: false, movil: false, ...otros,
  }
  const sesion = tienda.sesion('emp', () => ({
    motor: m.motor,
    charla: crearCharla({ motor: m.motor, tienda, datos: () => datos, registrar, uid: () => 'x', lecturas, hoy: () => HOY, ahora: () => AHORA }),
  }))
  tienda.ponerLugar({}, { clave: lugar, nombre: NOMBRES[lugar], ir })
  if (enReparto) tienda.ponerReparto(m.puertos.pantalla())
  tienda.abrir()
  const ultimo = () => [...m.motor.leer().mensajes].reverse().find((x) => x.de === 'asistente')
  const listo = () => new Promise((r) => setTimeout(r, 0))
  const decir = async (frase) => { const seFue = sesion.charla.enviar(frase); await listo(); return seFue }
  const tocar = async (etiqueta) => { ultimo().opciones.find((o) => o.etiqueta === etiqueta).hacer(); await listo() }
  const filas = () => registrar.mock.calls.map(([f]) => f)
  const leidas = () => Object.entries(lecturas).filter(([, f]) => f.mock.calls.length).map(([nombre]) => nombre).sort()
  return { ...m, tienda, charla: sesion.charla, datos, ir, registrar, lecturas, ultimo, decir, tocar, filas, listo, leidas }
}

afterEach(() => { vi.restoreAllMocks() })

describe('qué lee cada una', () => {
  it.each([
    ['quién está en la calle', ['alertasAbiertas', 'ultimoPunto']],
    ['avisos', ['alertasAbiertas']],
    ['avisos de la semana', ['alertasEntre']],
    ['visitas de hoy', ['metricas']],
    ['cómo viene el equipo', ['rendimiento']],
    ['quién toma pedidos lejos del comercio', ['controlVisitas']],
    ['análisis de zonas', ['zonas']],
    ['cómo viene el reparto', ['entregas']],
    ['hubo incidentes esta semana', ['incidentes']],
    ['el día de Ciro', ['alertasAbiertas', 'metricas', 'sinVisitar', 'ultimoPunto']],
    ['el día de Pedro', ['alertasAbiertas', 'entregas', 'ultimoPunto']],
    ['el día de Ciro ayer', ['metricas', 'sinVisitar']],
  ])('«%s»', async (frase, lecturas) => {
    const t = armar()
    await t.decir(frase)
    expect(t.leidas()).toEqual(lecturas)
    expect(t.filas()[0]).toMatchObject({ resultado: 'ok', entendio: { accion: 'consulta' } })
  })

  it('las fechas, la persona y lo de las graves llegan a la función', async () => {
    const t = armar()
    await t.decir('incidentes graves de Pedro del mes pasado')
    expect(t.lecturas.incidentes).toHaveBeenCalledWith('emp', { desde: '2027-02-01', hasta: '2027-02-28', persona: 'r-luna', soloGraves: true })
    await t.decir('cómo viene el equipo')
    expect(t.lecturas.rendimiento).toHaveBeenCalledWith('emp', { desde: '2027-03-15', hasta: HOY, persona: null, soloGraves: undefined })
    await t.decir('visitas de la semana')
    expect(t.lecturas.metricas).toHaveBeenCalledWith('emp', '2027-03-11', HOY)
    await t.decir('avisos de ayer')
    expect(t.lecturas.alertasEntre).toHaveBeenCalledWith('emp', '2027-03-16', '2027-03-16')
  })

  it('mirando otra empresa, todo va con la que se mira', async () => {
    const t = armar({ datos: { idEmpresa: 'otra', esOverride: true, rol: 'superadmin' } })
    for (const frase of ['quién está en la calle', 'análisis de zonas', 'hubo incidentes esta semana', 'el día de Ciro']) await t.decir(frase)
    for (const f of Object.values(t.lecturas)) for (const [empresa] of f.mock.calls) expect(empresa).toBe('otra')
    expect(t.filas().every((f) => f.id_empresa === 'otra')).toBe(true)
  })

  it('con «Todas las empresas» no lee nada', async () => {
    const t = armar({ datos: { idEmpresa: null, esTodas: true } })
    await t.decir('quién está en la calle')
    expect(t.ultimo().texto).toBe('Elegí una empresa para consultarla.')
    expect(t.leidas()).toEqual([])
  })
})

describe('en la calle', () => {
  it('el encargado no se cuenta a sí mismo, como en Equipo', async () => {
    const t = armar({ datos: { rol: 'encargado', idUsuario: 'v-sosa' } })
    await t.decir('quién está en la calle')
    expect(t.ultimo().texto).toBe('1 de 4 en la calle. 1 sin reportar.')
    const admin = armar()
    await admin.decir('quién está en la calle')
    expect(admin.ultimo().texto).toBe('1 de 5 en la calle. 1 sin reportar.')
  })

  it('de otro día no contesta lo de ahora', async () => {
    const t = armar()
    await t.decir('quién estaba trabajando ayer en la calle')
    expect(t.ultimo().texto).not.toContain('en la calle.')
    await t.decir('quién está en la calle ayer')
    expect(t.ultimo().texto).toBe('Sólo sé quién está en la calle ahora.')
    expect(t.leidas()).toEqual([])
  })

  it('de una persona ofrece ir al mapa', async () => {
    const t = armar()
    await t.decir('dónde está Ciro')
    expect(t.ultimo().texto).toBe('Ciro Vera está en la calle: último punto 11:59.')
    await t.tocar('Ver el Mapa')
    expect(t.ir).toHaveBeenCalledWith('mapa')
    expect(t.ultimo().texto).toBe('Abrí Mapa.')
  })

  it('en el Mapa, o con una tarjeta sin confirmar, no lo ofrece', async () => {
    const t = armar({ lugar: 'mapa' })
    await t.decir('dónde está Ciro')
    expect(t.ultimo().opciones).toEqual([])

    const reparto = armar({ lugar: 'reparto', enReparto: true })
    await reparto.motor.enviar('asigná los de Quebrachal a Daniel')
    await reparto.decir('Ciro está en la calle')
    expect(reparto.ultimo().texto).toContain('Ciro Vera está en la calle')
    expect(reparto.ultimo().opciones).toEqual([])
    expect(reparto.motor.tarjetaVista()).not.toBeNull()
  })

  it('con el equipo sin cargar no dice que no hay nadie', async () => {
    const t = armar({ datos: { personas: [] } })
    await t.decir('quién está en la calle')
    expect(t.ultimo().texto).toContain('No veo gente del equipo')
    expect(t.leidas()).toEqual([])
  })
})

describe('personas', () => {
  it('quien no está no se contesta con el total, y el nombre no se guarda', async () => {
    const t = armar()
    for (const frase of ['cómo viene Ramiro', 'visitas de Ramiro', 'entregas de Ramiro', 'dónde está Ramiro', 'el día de Ramiro']) {
      await t.decir(frase)
      expect(t.ultimo().texto).toBe('No entendí «Ramiro».')
    }
    expect(t.leidas()).toEqual([])
    expect(t.filas()[0]).toMatchObject({ frase: 'cómo viene [persona]', resultado: 'rechazado' })
    expect(JSON.stringify(t.filas())).not.toMatch(/ramiro/i)
  })

  it('con dos pregunta cuál, y el botón completa la consulta', async () => {
    const t = armar()
    await t.decir('cómo viene Juan')
    expect(t.ultimo().texto).toBe('¿Cuál de ellos?')
    expect(t.leidas()).toEqual([])
    await t.tocar('Juan Pérez')
    expect(t.lecturas.rendimiento).toHaveBeenCalledWith('emp', expect.objectContaining({ persona: 'r-per' }))
    expect(t.ultimo().texto).toBe('Juan Pérez no tiene visitas ni pedidos esta semana (lunes 15/03 a hoy).')
    expect(t.filas().map((f) => f.resultado)).toEqual(['pregunto', 'ok'])
    expect(JSON.stringify(t.filas())).not.toMatch(/juan|p[eé]rez/i)
  })

  it('dos distintas no', async () => {
    const t = armar()
    await t.decir('visitas de Ciro y Pedro')
    expect(t.ultimo().texto).toBe('De a una persona por vez.')
  })

  it('el control se lee además sólo si algo bajó, y si falla va el resto', async () => {
    const parejo = armar()
    await parejo.decir('cómo viene Ciro')
    expect(parejo.lecturas.controlVisitas).not.toHaveBeenCalled()

    const bajo = { rendimiento: vi.fn(async () => [{ id: 'v-vera', nombre: 'Ciro Vera', dias: 2, pedidos: 1, visitas: 2, monto: 10, dias_base: 4, pedidos_base: 40, visitas_base: 40, monto_base: 900 }]) }
    const t = armar({ lecturas: { ...bajo, controlVisitas: vi.fn(async () => { throw SIN_RED }) } })
    await t.decir('cómo viene Ciro')
    expect(t.lecturas.controlVisitas).toHaveBeenCalledWith('emp', expect.objectContaining({ persona: 'v-vera' }))
    expect(t.ultimo().texto).toContain('viene más bajo')
    await t.tocar('Desde dónde toma los pedidos')
    expect(t.ultimo().texto).toBe('Sin señal: no pude consultar.')
  })

  it('el día: quien pregunta, si sale a la calle; si no, un ejemplo', async () => {
    const t = armar({ datos: { idUsuario: 'v-sosa' } })
    await t.decir('mi día')
    expect(t.ultimo().texto).toContain('Tu día, hoy (17/03):')
    expect(t.lecturas.sinVisitar).toHaveBeenCalledWith('emp', { desde: HOY, hasta: HOY, persona: 'v-sosa' })

    const admin = armar()
    await admin.decir('qué me falta')
    expect(admin.ultimo().texto).toBe('No tenés un recorrido propio. Decime de quién: «el día de Juan Paz».')
    expect(admin.filas()[0].resultado).toBe('rechazado')
  })

  it('«los que faltan» corre la misma del día, y varios días no', async () => {
    const t = armar()
    await t.decir('el día de Ciro')
    await t.tocar('Los que faltan')
    expect(t.ultimo().texto).toBe('A Ciro Vera le falta visitar 1 comercio de 5 que tocaban hoy (17/03).')
    await t.decir('qué le falta a Ciro esta semana')
    expect(t.ultimo().texto).toBe('El día de alguien lo miro de a un día: hoy, ayer o una fecha como 15/12.')
    await t.decir('el día de los vendedores')
    expect(t.ultimo().texto).toBe('El día lo miro de a una persona: «el día de», y el nombre.')
  })
})

describe('zonas', () => {
  it('el nombre de la zona se puede guardar; el de la persona, no', async () => {
    const t = armar()
    await t.decir('zona Las Pircas')
    expect(t.ultimo().texto).toBe('Zona Las Pircas: $ 5.000 vendidos en los últimos 30 días.')
    expect(t.filas()[0].frase).toBe('zona Las Pircas')
    await t.decir('la zona de Ciro')
    expect(t.ultimo().texto).toBe('Zona Las Pircas: $ 5.000 vendidos en los últimos 30 días.')
    expect(t.filas()[1].frase).toBe('la zona de [persona]')
    await t.decir('la zona de Ramiro')
    expect(t.ultimo().texto).toBe('No encontré la zona «Ramiro».')
    expect(t.filas()[2].frase).toBe('la zona de [persona]')
  })

  it('«mi zona» de quien no tiene', async () => {
    const t = armar()
    await t.decir('mi zona')
    expect(t.ultimo().texto).toBe('No tenés una zona propia. Decime de quién: «la zona de Juan Paz».')
    expect(t.leidas()).toEqual([])
  })
})

describe('cuando no se puede', () => {
  it.each(['cómo viene el equipo', 'quién toma pedidos lejos', 'entregas', 'incidentes'])('«%s» de más de 62 días se rechaza sin leer', async (frase) => {
    const t = armar()
    await t.decir(`${frase} de los últimos 63 días`)
    expect(t.ultimo().texto).toBe('Eso lo miro de hasta 62 días. Probá con esta semana o el mes pasado.')
    expect(t.leidas()).toEqual([])
  })

  it('62 días justos sí', async () => {
    const t = armar()
    await t.decir('incidentes de los últimos 62 días')
    expect(t.lecturas.incidentes).toHaveBeenCalled()
  })

  it.each([
    ['quién está en la calle', 'ultimoPunto'],
    ['avisos', 'alertasAbiertas'],
    ['análisis de zonas', 'zonas'],
    ['el día de Pedro', 'entregas'],
  ])('«%s» sin señal', async (frase, lectura) => {
    const t = armar({ lecturas: { [lectura]: vi.fn(async () => { throw SIN_RED }) } })
    await t.decir(frase)
    expect(t.ultimo().texto).toBe('Sin señal: no pude consultar.')
    expect(t.motor.leer().trabajando).toBe(false)
  })

  it('sin permiso en la base', async () => {
    const t = armar({ lecturas: { controlVisitas: vi.fn(async () => { throw { code: '42501' } }) } })
    await t.decir('quién toma pedidos lejos')
    expect(t.ultimo().texto).toBe('Tu usuario no puede ver ese dato.')
  })
})

describe('con Reparto del día', () => {
  it('lo inequívoco se contesta ahí y lo demás es del motor', async () => {
    const t = armar({ lugar: 'reparto', enReparto: true })
    const enviar = vi.spyOn(t.motor, 'enviar')
    await t.decir('avisos')
    expect(t.lecturas.alertasAbiertas).toHaveBeenCalled()
    expect(enviar).not.toHaveBeenCalled()
    for (const frase of ['zona 5', 'qué quedó sin entregar esta semana', 'cómo viene el reparto']) {
      t.charla.enviar(frase)
      expect(enviar).toHaveBeenLastCalledWith(frase, 'texto')
      await t.listo()
    }
    expect(t.lecturas.entregas).not.toHaveBeenCalled()
  })

  it('en otra pantalla, «qué quedó sin entregar» se contesta y «lo que quedó sin entregar» ofrece ir', async () => {
    const t = armar()
    await t.decir('qué quedó sin entregar esta semana')
    expect(t.lecturas.entregas).toHaveBeenCalled()
    expect(t.ultimo().texto).toContain('Sin pedidos asignados a repartidores')
    await t.decir('lo que quedó sin entregar')
    expect(t.ultimo().texto).toBe('Eso se hace en Reparto del día. ¿Vamos?')
  })

  it('«asignale la zona 3 a Juan» no es una consulta', async () => {
    const t = armar()
    await t.decir('asignale la zona 3 a Juan')
    expect(t.ultimo().texto).toBe('Eso se hace en Reparto del día. ¿Vamos?')
    expect(t.leidas()).toEqual([])
  })
})
