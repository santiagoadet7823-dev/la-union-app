/**
 * LA CHARLA EN TODA LA APP, sin dibujar: quién contesta, a dónde lleva y qué pasa con lo que estaba
 * sin confirmar al salir de Reparto del día.
 */
import { describe, expect, it, vi } from 'vitest'
import { montar } from '../reparto/asistente/pantallaDePrueba'
import { AVISO_SALIO } from '../reparto/asistente/motor'
import { crearCharla } from './charla'
import { crearTienda } from './tienda'

vi.mock('../../services/supabase', () => ({ supabase: {}, hasSupabase: false }))

const NOMBRES = { reparto: 'Reparto del día', clientes: 'Clientes', pedidos: 'Pedidos', jornada: 'Mi jornada' }

function armar({ rol = 'superadmin', movil = false, lugar = 'clientes', enReparto = false, quitados = [] } = {}) {
  const m = montar({ quitados })
  const tienda = crearTienda()
  const ir = vi.fn()
  const registrar = vi.fn()
  const datos = {
    rol, permisos: [], idEmpresa: 'emp', idUsuario: 'u1', esTodas: false,
    equipo: ['Daniel Medina'], quien: 'Nora Quiroga', comercios: [{ name: 'Kiosco La Esquina' }], movil,
  }
  const sesion = tienda.sesion('emp', () => ({
    motor: m.motor,
    charla: crearCharla({ motor: m.motor, tienda, datos: () => datos, registrar, uid: () => 'x' }),
  }))
  const id = {}
  const estar = (clave) => tienda.ponerLugar(id, { clave, nombre: NOMBRES[clave] || clave, ir })
  estar(lugar)
  if (enReparto) tienda.ponerReparto(m.puertos.pantalla())
  tienda.abrir()
  const mensajes = () => m.motor.leer().mensajes
  const ultimo = () => [...mensajes()].reverse().find((x) => x.de === 'asistente')
  const tocar = (etiqueta) => ultimo().opciones.find((o) => o.etiqueta === etiqueta).hacer()
  return { ...m, tienda, charla: sesion.charla, datos, ir, registrar, estar, mensajes, ultimo, tocar, sesion }
}

describe('en otra pantalla, lleva', () => {
  it('va a la pantalla pedida y lo dice', () => {
    const t = armar()
    t.charla.enviar('llevame a pedidos')
    expect(t.ir).toHaveBeenCalledWith('pedidos')
    expect(t.ultimo().texto).toBe('Abrí Pedidos.')
  })

  it('si ya está ahí no se mueve', () => {
    const t = armar()
    t.charla.enviar('abrí clientes')
    expect(t.ir).not.toHaveBeenCalled()
    expect(t.ultimo().texto).toBe('Ya estás en Clientes.')
  })

  it('a una pantalla que no está en su menú no lleva', () => {
    const t = armar({ rol: 'encargado' })
    t.charla.enviar('empresas')
    expect(t.ir).not.toHaveBeenCalled()
    expect(t.ultimo().texto).toBe('Esa pantalla no está en tu menú.')
  })

  it('en el teléfono, al llevar, la hoja se baja', () => {
    const t = armar({ movil: true })
    t.charla.enviar('mapa')
    expect(t.ir).toHaveBeenCalledWith('mapa')
    expect(t.tienda.leer().ventana).toBe('minimizada')
  })

  it('lo que no entiende lo dice corto y ofrece a dónde ir', () => {
    const t = armar()
    t.charla.enviar('contame un chiste')
    expect(t.ultimo().texto).toBe('No entendí. Puedo llevarte a:')
    expect(t.ultimo().opciones.map((o) => o.etiqueta)).toContain('Reparto del día')
    t.tocar('Pedidos')
    expect(t.ir).toHaveBeenCalledWith('pedidos')
  })

  it('en Mi jornada, la pantalla que sigue termina de llevar', () => {
    const t = armar({ rol: 'encargado' })
    const pasarAlPanel = vi.fn()
    const jornada = {}
    t.tienda.ponerLugar(jornada, { clave: 'jornada', nombre: 'Mi jornada', deTraspaso: true, ir: pasarAlPanel })
    t.charla.enviar('llevame a pedidos')
    expect(pasarAlPanel).toHaveBeenCalledWith('pedidos')
    const irDelPanel = vi.fn()
    t.tienda.ponerLugar({}, { clave: 'mapa', nombre: 'Mapa', ir: irDelPanel })
    t.tienda.sacarLugar(jornada)
    expect(irDelPanel).toHaveBeenCalledWith('pedidos')
    expect(t.tienda.leer().lugar.clave).toBe('mapa')
  })
})

describe('antes de que termine de cargar la primera pantalla', () => {
  it('el pedido no se pierde: lleva apenas aparece, una sola vez', () => {
    const tienda = crearTienda()
    tienda.ir('reparto')
    const ir = vi.fn()
    const mapa = {}
    tienda.ponerLugar(mapa, { clave: 'mapa', nombre: 'Mapa', ir })
    tienda.ponerLugar(mapa, { clave: 'mapa', nombre: 'Mapa', ir })
    expect(ir.mock.calls).toEqual([['reparto']])
  })
})

describe('una frase de Reparto dicha en otra pantalla', () => {
  const frase = 'asigná los de Quebrachal a Daniel'

  it('ofrece ir, y sin contestar no hace nada', () => {
    const t = armar()
    t.charla.enviar(frase)
    expect(t.ultimo().texto).toBe('Eso se hace en Reparto del día. ¿Vamos?')
    expect(t.ultimo().opciones.map((o) => o.etiqueta)).toEqual(['Vamos', 'Ahora no'])
    expect(t.ir).not.toHaveBeenCalled()
    expect(t.motor.leer().tarjeta).toBeNull()
  })

  it('con «Vamos» lleva la frase al campo, sin mandarla', () => {
    const t = armar()
    t.charla.enviar(frase)
    t.tocar('Vamos')
    expect(t.ir).toHaveBeenCalledWith('reparto')
    expect(t.tienda.leer().borrador).toBe(frase)
    t.estar('reparto')
    t.tienda.ponerReparto(t.puertos.pantalla())
    expect(t.tienda.leer().borrador).toBe(frase)
    expect(t.motor.leer().tarjeta).toBeNull()
    expect(t.escrituras).toEqual([])
  })

  it('en el teléfono la hoja queda abierta, para ver la frase, y se vuelve a poner arriba', () => {
    const t = armar({ movil: true })
    t.charla.enviar(frase)
    t.tocar('Vamos')
    expect(t.tienda.leer().ventana).toBe('abierta')
    expect(t.tienda.leer().capa).toBe(1)
  })

  it('contestando «sí» o «no» por escrito', () => {
    const si = armar()
    si.charla.enviar(frase)
    expect(si.charla.enviar('dale')).toBe(false)
    expect(si.ir).toHaveBeenCalledWith('reparto')
    expect(si.tienda.leer().borrador).toBe(frase)

    const no = armar()
    no.charla.enviar(frase)
    expect(no.charla.enviar('ahora no')).toBe(true)
    expect(no.ir).not.toHaveBeenCalled()
    expect(no.ultimo().texto).toBe('Quedamos acá.')
  })

  it('mientras Reparto se está abriendo, la frase queda escrita', () => {
    const t = armar({ lugar: 'reparto' })
    expect(t.charla.enviar(frase)).toBe(false)
    expect(t.escrituras).toEqual([])
  })
})

describe('la charla sigue al cambiar de menú', () => {
  it('los mensajes quedan y el renglón de dónde está cambia', () => {
    const t = armar()
    t.charla.enviar('llevame a pedidos')
    const antes = t.mensajes().length
    t.estar('pedidos')
    expect(t.tienda.leer().lugar.nombre).toBe('Pedidos')
    expect(t.mensajes()).toHaveLength(antes)
  })

  it('la raya la guarda y la cruz la borra', () => {
    const t = armar()
    t.charla.enviar('llevame a pedidos')
    t.tienda.minimizar()
    expect(t.tienda.leer().ventana).toBe('minimizada')
    expect(t.tienda.sesion('emp', () => { throw new Error('no tiene que armar otra') })).toBe(t.sesion)
    t.tienda.cerrar()
    expect(t.tienda.leer().ventana).toBe('cerrada')
    const nueva = { motor: montar().motor }
    expect(t.tienda.sesion('emp', () => nueva)).toBe(nueva)
    expect(nueva.motor.leer().mensajes).toEqual([])
  })

  it('al cambiar de empresa empieza otra', () => {
    const t = armar()
    const otra = { motor: montar().motor }
    expect(t.tienda.sesion('otra', () => otra)).toBe(otra)
  })

  it('cerrada la ventana, minimizar no la revive', () => {
    const t = armar()
    t.tienda.cerrar()
    t.tienda.minimizar()
    expect(t.tienda.leer().ventana).toBe('cerrada')
  })
})

describe('salir de Reparto del día con algo sin confirmar', () => {
  it('la tarjeta se descarta, se avisa y ya no se puede confirmar', async () => {
    const t = armar({ lugar: 'reparto', enReparto: true })
    await t.motor.enviar('asigná los de Quebrachal a Daniel')
    expect(t.motor.leer().tarjeta).not.toBeNull()

    t.tienda.sacarReparto()
    expect(t.motor.leer().tarjeta).toBeNull()
    expect(t.ultimo().texto).toBe(AVISO_SALIO)

    await t.motor.confirmar()
    expect(t.puertos.asignar).not.toHaveBeenCalled()
    expect(t.escrituras).toEqual([])
  })

  it('pedir otra pantalla con la tarjeta abierta también la descarta al irse', async () => {
    const t = armar({ lugar: 'reparto', enReparto: true })
    await t.motor.enviar('sacá el 677, no entró')
    t.charla.enviar('abrí clientes')
    expect(t.ir).toHaveBeenCalledWith('clientes')
    t.tienda.sacarReparto()
    expect(t.motor.leer().tarjeta).toBeNull()
    expect(t.escrituras).toEqual([])
  })

  it('los botones de una pregunta de Reparto dejan de estar', async () => {
    const t = armar({ lugar: 'reparto', enReparto: true })
    await t.motor.enviar('asigná los de Quebrachal')
    expect(t.ultimo().opciones.length).toBeGreaterThan(0)
    t.tienda.sacarReparto()
    expect(t.mensajes().every((x) => !x.opciones?.length)).toBe(true)
  })

  it('una frase que todavía se estaba leyendo no arma la tarjeta afuera', async () => {
    const t = armar({ lugar: 'reparto', enReparto: true })
    const leyendo = t.motor.enviar('asigná los de Quebrachal a Daniel')
    t.tienda.sacarReparto()
    await leyendo
    expect(t.motor.leer().tarjeta).toBeNull()
    expect(t.escrituras).toEqual([])
  })

  it('lo que ya se había confirmado termina de guardarse', async () => {
    const t = armar({ lugar: 'reparto', enReparto: true })
    await t.motor.enviar('sacá el 677, no entró')
    const guardando = t.motor.confirmar()
    t.tienda.sacarReparto()
    await guardando
    expect(t.escrituras.map((e) => e[0])).toEqual(['quitar', 'asignar'])
    expect(t.motor.leer().tarjeta).toBeNull()
    expect(t.mensajes().some((x) => x.texto === AVISO_SALIO)).toBe(false)
  })

  it('al volver, el asistente vuelve a contestar y a armar tarjetas', async () => {
    const t = armar({ lugar: 'reparto', enReparto: true })
    t.tienda.sacarReparto()
    t.tienda.ponerReparto(t.puertos.pantalla())
    await t.motor.enviar('asigná los de Quebrachal a Daniel')
    expect(t.motor.leer().tarjeta).not.toBeNull()
  })

  it('en Reparto, lo que no es pedir otra pantalla lo contesta el de siempre', async () => {
    const t = armar({ lugar: 'reparto', enReparto: true })
    const enviar = vi.spyOn(t.motor, 'enviar')
    expect(t.charla.enviar('mostrame los pedidos')).toBe(true)
    expect(enviar).toHaveBeenCalledWith('mostrame los pedidos', 'texto')
    expect(t.ir).not.toHaveBeenCalled()
  })
})

describe('el recordatorio de lo que se sacó', () => {
  const quitado = { id: 'q1', id_pedido: 'p2', dia: '2027-03-12', motivo: 'no_entro', quitado_ts: '2027-03-12T15:00:00.000Z', deshecho_ts: null }

  it('al volver a Reparto del día aparece de nuevo, una sola vez y con sus botones', async () => {
    const t = armar({ lugar: 'reparto', enReparto: true, quitados: [quitado] })
    await t.motor.recordar()
    const recordatorios = () => t.mensajes().filter((x) => x.recordatorio)
    expect(recordatorios()).toHaveLength(1)
    const botones = recordatorios()[0].opciones.length
    expect(botones).toBeGreaterThan(0)

    t.tienda.sacarReparto()
    expect(recordatorios()[0].opciones).toEqual([])
    t.tienda.ponerReparto(t.puertos.pantalla())
    await t.motor.recordar()
    await t.motor.recordar()
    expect(recordatorios()).toHaveLength(1)
    expect(recordatorios()[0].opciones).toHaveLength(botones)
  })
})

describe('el registro de las otras pantallas', () => {
  it('anota qué se pidió, desde dónde y sin nombres, con valores que la tabla acepta', () => {
    const t = armar()
    t.charla.enviar('asignale a Daniel el de Kiosco La Esquina')
    const [fila] = t.registrar.mock.calls[0]
    expect(fila.entendio).toEqual({ accion: 'ofrece_reparto', pantalla: 'reparto', desde: 'clientes' })
    expect(fila.resultado).toBe('pregunto')
    expect(fila.origen).toBe('texto')
    expect(fila.frase).not.toMatch(/Daniel|Esquina/)
    t.tocar('Ahora no')
    expect(t.registrar.mock.calls[1][0]).toMatchObject({ resultado: 'cancelado', eligio: 'ahora_no', origen: 'boton' })
  })

  it('sin una empresa elegida no se anota', () => {
    const t = armar()
    Object.assign(t.datos, { idEmpresa: null, esTodas: true })
    t.charla.enviar('mapa')
    expect(t.registrar).not.toHaveBeenCalled()
  })
})

describe('lo dicho por voz', () => {
  const anotados = (t) => t.registrar.mock.calls.map(([fila]) => fila.origen)

  it.each([
    ['Contame un chiste.', 'no_entendio'],
    ['Asigná los de Quebrachal a Daniel.', 'ofrece_reparto'],
    ['Llevame a Pedidos.', 'ir'],
    ['Creá la zona 99.', 'solo_consulta'],
  ])('«%s» se trata como escrita y queda anotada como voz', (frase, accion) => {
    const t = armar()
    expect(t.charla.enviar(frase, 'voz')).toBe(true)
    expect(t.registrar.mock.calls.at(-1)[0]).toMatchObject({ origen: 'voz', entendio: { accion } })
  })

  it('un «sí» dicho lleva la frase a Reparto', () => {
    const t = armar()
    t.charla.enviar('asigná los de Quebrachal a Daniel', 'voz')
    expect(t.charla.enviar('Sí.', 'voz')).toBe(false)
    expect(t.tienda.leer().borrador).toBe('asigná los de Quebrachal a Daniel')
    expect(anotados(t)).toEqual(['voz', 'voz'])
  })
})
