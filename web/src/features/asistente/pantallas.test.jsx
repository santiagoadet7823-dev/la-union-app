/**
 * DIBUJAR EL BOTÓN Y LA VENTANA (regla 51): quién los ve, qué muestra la ventana al cambiar de menú,
 * al bajarla y al cerrarla, al salir de Reparto del día y con la frase que llega cargada.
 */
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Asistente from '../reparto/asistente/Asistente'
import { montar } from '../reparto/asistente/pantallaDePrueba'
import { Conversacion } from '../reparto/asistente/PanelAsistente'
import AsistenteFlotante from './AsistenteFlotante'
import BotonEnPantalla from './BotonEnPantalla'
import { crearCharla } from './charla'
import { Contexto } from './contexto'
import { crearTienda } from './tienda'
import { anotarEncendido, olvidarEncendidos } from './useAccesoAsistente'

const sesion = vi.hoisted(() => ({ rol: 'superadmin', hoja: null }))

vi.mock('../../services/supabase', () => ({ supabase: {}, hasSupabase: false }))
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1' }, rol: sesion.rol, idEmpresa: 'emp', permisos: [], perfil: { nombre: 'Nora' } }),
  identidadVisible: (x) => x,
}))
vi.mock('../../context/TenantContext', () => ({ useTenant: () => ({ idEmpresaActiva: 'emp', esTodas: false }), TODAS: '*' }))
vi.mock('../../context/DeviceContext', () => ({ useDevice: () => ({ isMobile: false }) }))
vi.mock('../../context/CatalogContext', () => ({ useCatalog: () => ({ clientes: [] }) }))
vi.mock('../../hooks/usePerfilesEquipo', () => ({ default: () => [] }))
// La hoja del teléfono va en un portal y acá no hay documento: se anota lo que recibe y se dibuja.
vi.mock('../../components/Overlay', () => ({
  default: (props) => {
    sesion.hoja = props
    return props.open ? <div role="dialog">{props.title}{props.subtitle}{props.aside}{props.children}{props.footer}</div> : null
  },
}))

const html = (nodo) => renderToStaticMarkup(nodo)

beforeEach(() => {
  Object.assign(sesion, { rol: 'superadmin', hoja: null })
  olvidarEncendidos()
})

describe('quién ve el botón flotante', () => {
  const app = (tienda) => html(<AsistenteFlotante tienda={tienda}><main>la app</main></AsistenteFlotante>)

  it.each([
    ['superadmin', null],
    ['admin', true],
    ['encargado', true],
    ['vendedor', true],
    ['repartidor', true],
  ])('%s: lo ve', (rol, encendido) => {
    sesion.rol = rol
    if (encendido !== null) anotarEncendido('emp', encendido)
    const salida = app()
    expect(salida).toContain('aria-label="Abrir el asistente"')
    expect(salida).toContain('aria-expanded="false"')
    expect(salida).toContain('la app')
  })

  it.each([
    ['admin', false],
    ['encargado', false],
    ['admin', null],
    ['vendedor', false],
    ['repartidor', false],
    ['vendedor', null],
    ['marketing', true],
    ['deposito', true],
  ])('%s con la empresa %s: ningún botón nuevo', (rol, encendido) => {
    sesion.rol = rol
    if (encendido !== null) anotarEncendido('emp', encendido)
    expect(app()).toBe('<main>la app</main>')
  })

  it('con la ventana cerrada no se arma nada de la ventana ni de la charla', () => {
    const salida = app()
    expect(salida).not.toContain('role="dialog"')
    expect(salida).not.toContain('Abriendo el asistente')
  })

  it('de fábrica va abajo a la derecha; en el mapa, a la izquierda', () => {
    const tienda = crearTienda()
    expect(app(tienda)).toMatch(/<button[^>]*style="[^"]*right:calc/)
    tienda.ponerLugar({}, { clave: 'mapa', nombre: 'Mapa', rincon: 'mapa', ir: () => {} })
    expect(app(tienda)).toMatch(/<button[^>]*style="[^"]*left:calc/)
  })

  it('sin transición: al soltarlo cambia de borde sin pasar por fuera de la pantalla', () => {
    expect(app()).toContain('transition:none')
  })

  it('con algo encima se esconde', () => {
    const tienda = crearTienda()
    expect(app(tienda)).toContain('visibility:visible')
    const sacar = tienda.tapar()
    expect(app(tienda)).toContain('visibility:hidden')
    sacar()
    expect(app(tienda)).toContain('visibility:visible')
  })
})

/** La ventana con una charla ya armada sobre la pantalla de mentira de Reparto del día. */
function armar({ lugar = 'clientes', enReparto = false } = {}) {
  const m = montar()
  const tienda = crearTienda()
  const nombres = { clientes: 'Clientes', pedidos: 'Pedidos', reparto: 'Reparto del día', zonas: 'Zonas', dash: 'Dashboard', catalogo: 'Catálogo', informes: 'Informes', mapa: 'Mapa', usuarios: 'Equipo', equipo: 'Equipo', jornada: 'Mi jornada' }
  const id = {}
  const estar = (clave) => tienda.ponerLugar(id, { clave, nombre: nombres[clave], ir: () => {} })
  const datos = { rol: 'superadmin', permisos: [], idEmpresa: 'emp', idUsuario: 'u1', esTodas: false, equipo: [], quien: 'Nora', comercios: [], movil: false }
  const charla = tienda.sesion('emp', () => ({
    motor: m.motor,
    charla: crearCharla({ motor: m.motor, tienda, datos: () => datos, registrar: () => {}, uid: () => 'x' }),
  })).charla
  estar(lugar)
  if (enReparto) tienda.ponerReparto(m.puertos.pantalla())
  tienda.abrir()
  const ver = (movil = false) => html(<Contexto.Provider value={tienda}><Asistente movil={movil} /></Contexto.Provider>)
  return { ...m, tienda, charla, estar, ver }
}

describe('la ventana', () => {
  it('flota sin ser modal, dice dónde estás y tiene la raya, la cruz y el cambio de lado', () => {
    const salida = armar().ver()
    expect(salida).toContain('role="dialog"')
    expect(salida).toContain('aria-modal="false"')
    expect(salida).toContain('Estás en: Clientes')
    for (const nombre of ['Pasar el botón a la izquierda', 'Bajar la ventana y guardar la charla', 'Cerrar y borrar la charla']) {
      expect(salida).toContain(`aria-label="${nombre}"`)
    }
    expect(salida).toContain('z-index:var(--z-asistente)')
  })

  it('en una pantalla sin consultas propias ofrece llevar', () => {
    const salida = armar({ lugar: 'informes' }).ver()
    expect(salida).toContain('Contesto ventas, pedidos, clientes, precios, el equipo y las zonas, y te llevo a las pantallas de tu menú.')
    expect(salida).toContain('placeholder="Escribí tu consulta"')
    expect(salida).toContain('aria-label="Llevame a"')
    expect(salida).toContain('>Reparto del día<')
    expect(salida).toContain('>Clientes<')
    expect(salida).not.toContain('Los de prioridad')
    expect(salida).not.toContain('Ver la demostración')
    expect(salida).toContain('>Lo que pregunté<')
  })

  it.each([
    ['pedidos', ['Buscar un pedido', 'Pedidos de un comercio', 'El primero de hoy']],
    ['clientes', ['Sin comprar hace 30 días', 'Sin visitar esta semana', 'Buscar un comercio']],
    ['dash', ['Ventas de hoy', 'Ventas de la semana', 'Por vendedor', 'Por rubro', 'Lo más vendido']],
    ['catalogo', ['Precio de un artículo']],
    ['mapa', ['En la calle ahora', 'Avisos abiertos', 'Visitas de hoy', 'El día de…']],
    ['usuarios', ['Cómo viene el equipo', 'Pedidos lejos del comercio', 'Avisos de la semana', 'El día de…']],
    ['equipo', ['Cómo viene el equipo', 'El día de…']],
    ['zonas', ['Análisis de zonas', 'Una zona…']],
    ['jornada', ['Mi día', 'Sin visitar hoy']],
  ])('en %s van sus consultas en lugar de «Llevame a»', (lugar, botones) => {
    const salida = armar({ lugar }).ver()
    for (const boton of botones) expect(salida).toContain(`>${boton}<`)
    expect(salida).not.toContain('Llevame a')
    expect(salida).not.toContain('>Reparto del día<')
  })

  it('en Reparto del día es el de siempre', () => {
    const salida = armar({ lugar: 'reparto', enReparto: true }).ver()
    expect(salida).toContain('Antes de cambiar algo te pido confirmar.')
    expect(salida).toContain('Los de prioridad')
    expect(salida).toContain('Ver la demostración')
    expect(salida).toContain('Lo que pregunté')
  })

  it('la charla sigue al cambiar de menú: cambian «Estás en» y los botones', () => {
    const t = armar()
    t.charla.enviar('contame un chiste')
    expect(t.ver()).toContain('No entendí. Puedo llevarte a:')
    t.estar('pedidos')
    const salida = t.ver()
    expect(salida).toContain('contame un chiste')
    expect(salida).toContain('Estás en: Pedidos')
    expect(salida).not.toContain('Estás en: Clientes')
  })

  it('la raya la baja y al volver está la charla', () => {
    const t = armar()
    t.charla.enviar('abrí clientes')
    t.tienda.minimizar()
    expect(t.ver()).not.toContain('role="dialog"')
    t.tienda.abrir()
    expect(t.ver()).toContain('Ya estás en Clientes.')
  })

  it('la cruz la borra: al abrir de nuevo no queda nada', () => {
    const t = armar()
    t.charla.enviar('abrí clientes')
    t.tienda.ponerBorrador('a medio escribir')
    t.tienda.cerrar()
    t.tienda.abrir()
    const salida = t.ver()
    expect(salida).not.toContain('Ya estás en Clientes.')
    expect(salida).not.toContain('a medio escribir')
  })

  it('con una tarjeta abierta, al salir de Reparto la tarjeta se va y se avisa', async () => {
    const t = armar({ lugar: 'reparto', enReparto: true })
    await t.motor.enviar('asigná los de Quebrachal a Daniel')
    expect(t.ver()).toContain('>Cancelar<')
    t.tienda.sacarReparto()
    t.estar('clientes')
    const salida = t.ver()
    expect(salida).not.toContain('>Cancelar<')
    expect(salida).toContain('Saliste de Reparto del día: descarté la tarjeta. No cambié nada.')
  })

  it('el «Deshacer» se ofrece sólo con la lista a la vista', async () => {
    const t = armar({ lugar: 'reparto', enReparto: true })
    await t.motor.enviar('sacá el 677, no entró')
    await t.motor.confirmar()
    expect(t.ver()).toContain('>Deshacer<')
    t.tienda.sacarReparto()
    t.estar('clientes')
    expect(t.ver()).not.toContain('>Deshacer<')
  })

  it('la frase de Reparto llega escrita en el campo', () => {
    const t = armar()
    t.charla.enviar('sacá el 677')
    const oferta = t.ver()
    expect(oferta).toContain('Eso se hace en Reparto del día. ¿Vamos?')
    expect(oferta).toContain('>Vamos<')
    expect(oferta).toContain('>Ahora no<')
    expect(oferta).not.toContain('aria-label="Llevame a"')

    t.charla.enviar('vamos')
    t.estar('reparto')
    t.tienda.ponerReparto(t.puertos.pantalla())
    expect(t.ver()).toContain('value="sacá el 677"')
    expect(t.escrituras).toEqual([])
  })

  it('en el teléfono es la hoja: la raya y el atrás la bajan, y no se cuenta a sí misma', () => {
    const t = armar()
    const salida = t.ver(true)
    expect(salida).toContain('Estás en: Clientes')
    expect(salida).toContain('aria-label="Cerrar y borrar la charla"')
    expect(sesion.hoja).toMatchObject({ open: true, variant: 'sheet', botonCerrar: false, tapaAsistente: false, zIndex: 'var(--z-asistente)' })
    sesion.hoja.onClose()
    expect(t.tienda.leer().ventana).toBe('minimizada')
  })

  it('mientras consulta dice «Buscando…» y no deja mandar otra cosa', () => {
    const t = armar({ lugar: 'dash' })
    expect(t.ver()).not.toContain('Buscando…')
    t.charla.enviar('ventas de hoy')
    const salida = t.ver()
    expect(salida).toMatch(/role="status"[^>]*>Buscando…</)
    expect(salida).toMatch(/<button type="submit"[^>]*disabled=""/)
  })

  it('consultando con la tarjeta abierta, la tarjeta queda trabada pero no dice que guarda', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const t = armar({ lugar: 'reparto', enReparto: true })
    await t.motor.enviar('asigná los de Quebrachal a Daniel')
    t.charla.enviar('ventas de hoy')
    const salida = t.ver()
    expect(salida).toContain('>Buscando…<')
    expect(salida).toMatch(/<button[^>]*disabled=""[^>]*>Asignar 2</)
    expect(salida).not.toContain('Guardando…')
    await new Promise((r) => setTimeout(r, 0))
    vi.restoreAllMocks()
  })

  it('en Reparto el campo dice lo de siempre', () => {
    expect(armar({ lugar: 'reparto', enReparto: true }).ver()).toContain('placeholder="Escribí qué querés hacer"')
  })

  it('con una tarjeta abierta se ven los botones de una consulta y no los de Reparto', () => {
    const botones = (mensaje) => html(<Conversacion conTarjeta mensajes={[{ id: 1, de: 'asistente', texto: '¿Cuál?', opciones: [{ etiqueta: 'Juan Paz', hacer: () => {} }], ...mensaje }]} />)
    expect(botones({ consulta: true })).toContain('>Juan Paz<')
    expect(botones({})).not.toContain('>Juan Paz<')
  })

  it('con otra ventana encima queda atrás', () => {
    const t = armar()
    t.tienda.tapar()
    expect(t.ver()).toContain('z-index:var(--z-chrome)')
  })
})

describe('vendedor y repartidor', () => {
  const entrar = (rol, lugar) => {
    sesion.rol = rol
    anotarEncendido('emp', true)
    return armar({ lugar })
  }

  it.each([
    ['vendedor', 'inicio', 'Preguntame por lo tuyo', ['Mi día', 'Cuánto vendí hoy', 'Me falta visitar', 'Ir a Ruta', 'Ir a Catálogo']],
    ['repartidor', 'entregas', 'Preguntame por tus entregas', ['Mi día', 'Cuántas me quedan', 'Buscar un pedido', 'Ir a Mapa']],
  ])('%s: su bienvenida y sus botones, sin nada de Reparto', (rol, lugar, bienvenida, botones) => {
    const salida = entrar(rol, lugar).ver()
    expect(salida).toContain(bienvenida)
    for (const boton of botones) expect(salida).toContain(`>${boton}<`)
    for (const no of ['Llevame a', 'Reparto del día', 'Los de prioridad', 'Ver la demostración', 'Asignar']) expect(salida).not.toContain(no)
    expect(salida).toContain('>Lo que pregunté<')
  })

  it('con `sinBoton` el flotante se esconde, va el de la pantalla y no se ofrece cambiarlo de lado', () => {
    const t = entrar('repartidor', 'entregas')
    const app = () => html(<AsistenteFlotante tienda={t.tienda}><BotonEnPantalla /></AsistenteFlotante>)
    expect(app()).toContain('visibility:visible')
    expect(t.ver()).toContain('Pasar el botón a la izquierda')
    t.tienda.ponerLugar({}, { clave: 'entregas', nombre: 'Mis entregas', ir: () => {}, sinBoton: true })
    const salida = app()
    expect(salida).toContain('visibility:hidden')
    // El de la pantalla y el flotante escondido.
    expect(salida.match(/aria-haspopup="dialog"/g)).toHaveLength(2)
    expect(t.ver()).not.toContain('Pasar el botón')
  })

  it.each([['repartidor', false], ['marketing', true], ['deposito', true]])('%s con la empresa %s: la pantalla no dibuja ningún botón', (rol, encendido) => {
    sesion.rol = rol
    anotarEncendido('emp', encendido)
    expect(html(<Contexto.Provider value={crearTienda()}><BotonEnPantalla /></Contexto.Provider>)).toBe('')
  })

  it('sin el asistente alrededor tampoco', () => {
    expect(html(<BotonEnPantalla />)).toBe('')
  })
})
