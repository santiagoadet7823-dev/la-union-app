/**
 * DIBUJAR LAS PANTALLAS (regla 51: un build verde no prueba que no revienten al dibujarse) y que con la
 * demostración no haya nada del asistente de verdad. El de verdad es la ventana flotante
 * (`features/asistente`): Reparto del día sólo le presta lo que tiene a la vista.
 */
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { anotarEncendido, olvidarEncendidos } from '../../asistente/useAccesoAsistente'
import ZonaReparto from '../components/ZonaReparto'
import RepartoDelDia from '../RepartoDelDia'
import { Controles, Cuerpo, Escena } from './DemoAsistente'
import { finalDe, cuadroDemo } from './demo'
import { FILAS, HOY, Z } from './datosDePrueba'
import { ESCENAS } from './guionDemo'
import { Conversacion, Entrada, PildoraFiltro } from './PanelAsistente'
import Tarjeta from './Tarjetas'

const sesion = vi.hoisted(() => ({ rol: 'superadmin', prestado: [], lecturas: [] }))

vi.mock('../../../services/supabase', () => ({ supabase: {}, hasSupabase: false }))
vi.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1' }, rol: sesion.rol, idEmpresa: 'emp', perfil: { nombre: 'Nora' } }),
  identidadVisible: (x) => x,
}))
vi.mock('../../../context/TenantContext', () => ({ useTenant: () => ({ idEmpresaActiva: 'emp', esTodas: false }), TODAS: '*' }))
vi.mock('../../../hooks/usePerfilesEquipo', () => ({ default: () => [] }))
vi.mock('../../../hooks/useCodigoClienteMin', () => ({ useEnvioClientesErp: () => ({ activo: false }) }))
vi.mock('../../pedidos/DetallePedido', () => ({ default: () => null }))
vi.mock('../../asistente/contexto', async (original) => ({
  ...(await original()),
  useRepartoAsistente: (pantalla) => { sesion.prestado.push(pantalla) },
}))
vi.mock('./useQuitados', () => ({ default: (idEmpresa, activo) => { sesion.lecturas.push(activo); return { filas: [], cargado: false } } }))
vi.mock('../useRepartoDelDia', () => ({
  default: () => ({
    hoy: '2027-03-15', dia: '2027-03-15', rango: null, repartoDesde: null, filas: FILAS,
    error: null, leidoAt: null, actualizando: false, faltanManana: 0, atrasados: 0,
  }),
}))

const html = (nodo) => renderToStaticMarkup(nodo)

describe('quién recibe el asistente en Reparto del día', () => {
  beforeEach(() => {
    Object.assign(sesion, { rol: 'superadmin', prestado: [], lecturas: [] })
    olvidarEncendidos()
  })

  it.each([
    ['superadmin', false],
    ['admin', true],
    ['encargado', true],
  ])('%s con la empresa %s: el de verdad, sin botón propio y con la lista prestada', (rol, encendido) => {
    sesion.rol = rol
    anotarEncendido('emp', encendido)
    const salida = html(<RepartoDelDia />)
    expect(salida).not.toContain('Próximamente')
    expect(salida).not.toContain('>Asistente<')
    expect(sesion.prestado.at(-1)).toMatchObject({ idEmpresa: 'emp', filas: FILAS })
    expect(sesion.lecturas).toContain(true)
  })

  it.each(['admin', 'encargado'])('%s con la empresa cerrada: sólo la demostración, sin prestar ni leer nada', (rol) => {
    sesion.rol = rol
    anotarEncendido('emp', false)
    const salida = html(<RepartoDelDia />)
    expect(salida).toContain('Próximamente')
    expect(sesion.prestado.at(-1)).toBeNull()
    expect(sesion.lecturas).not.toContain(true)
  })

  it('mientras no se sabe si la empresa lo tiene, no se ofrece ni la demostración ni el de verdad', () => {
    sesion.rol = 'admin'
    const salida = html(<RepartoDelDia />)
    expect(salida).not.toContain('Próximamente')
    expect(sesion.prestado.at(-1)).toBeNull()
  })
})

describe('las piezas se dibujan', () => {
  it('las tarjetas', () => {
    const sacar = html(<Tarjeta vista={cuadroDemo(1, 6000, HOY).tarjeta} />)
    expect(sacar).toContain('Sacar del reparto')
    expect(sacar).toContain('Almacén La Esquina')
    expect(sacar).toContain('type="radio"')
    const asignar = html(<Tarjeta vista={{ ...cuadroDemo(2, 6000, HOY).tarjeta, dudosos: '1 más', noEntendido: ['kinta'] }} />)
    expect(asignar).toContain('Sumarlos')
    expect(asignar).toContain('No entendí «kinta».')
  })

  it('sin motivo la tarjeta de sacar no deja confirmar', () => {
    const vista = { ...cuadroDemo(1, 6000, HOY).tarjeta, motivo: null }
    expect(html(<Tarjeta vista={vista} />)).toMatch(/disabled=""[^>]*>Sacar</)
  })

  it('la conversación, la entrada y la píldora', () => {
    const conversacion = html(<Conversacion mensajes={finalDe(3, HOY).mensajes} />)
    expect(conversacion).toContain('role="log"')
    expect(html(<Entrada texto="" />)).toContain('Los de prioridad')
    expect(html(<PildoraFiltro texto="Gaona" />)).toContain('aria-label="Sacar el filtro"')
  })

  it('la demostración entera, sin nada que se pueda enfocar en la pantalla de mentira', () => {
    const cuerpo = (disponible) => html(<Cuerpo escena={0} cuadro={finalDe(0, HOY)} disponible={disponible} />)
    expect(cuerpo(false)).toContain('Demostración con datos inventados.')
    expect(cuerpo(false)).toContain('Todavía no está disponible para tu cuenta.')
    expect(cuerpo(true)).not.toContain('Todavía no está disponible')
    for (const angosta of [false, true]) {
      ESCENAS.forEach((_, i) => {
        for (const ms of [2000, 6000, 13000]) {
          const escena = html(<Escena cuadro={cuadroDemo(i, ms, HOY)} angosta={angosta} />)
          for (const [etiqueta] of escena.matchAll(/<(button|input)[^>]*>/g)) expect(etiqueta).toContain('tabindex="-1"')
        }
      })
    }
  })

  it('los controles de la demostración', () => {
    const salida = html(<Controles escena={1} ms={6500} andando ir={() => {}} alternar={() => {}} deNuevo={() => {}} />)
    for (const texto of ['Anterior', 'Pausar', 'Siguiente', 'Ver de nuevo', 'width:50%']) expect(salida).toContain(texto)
    expect(html(<Controles escena={0} ms={0} quieto />)).not.toMatch(/Pausar|Seguir/)
  })

  it('en el celular el campo se dibuja sólo mientras se escribe', () => {
    const escribiendo = html(<Escena cuadro={cuadroDemo(1, 1500, HOY)} angosta />)
    expect(escribiendo).toContain('<input type="text"')
    const conTarjeta = html(<Escena cuadro={cuadroDemo(1, 6000, HOY)} angosta />)
    expect(conTarjeta).not.toContain('<input type="text"')
    expect(html(<Escena cuadro={cuadroDemo(1, 6000, HOY)} />)).toContain('<input type="text"')
  })

  it('la tarjeta de la demostración va sin los motivos que no se eligieron, a cualquier ancho', () => {
    for (const angosta of [false, true]) {
      const escena = html(<Escena cuadro={cuadroDemo(1, 6000, HOY)} angosta={angosta} />)
      expect(escena).toContain('No entró en el camión')
      expect(escena).not.toContain('type="radio"')
      expect(escena).not.toContain('Lo pidió el cliente')
    }
    // La tarjeta de verdad sigue ofreciendo los cuatro.
    expect(html(<Tarjeta vista={cuadroDemo(1, 6000, HOY).tarjeta} />).match(/type="radio"/g)).toHaveLength(4)
  })

  it('el pedido sacado se ve en la lista', () => {
    const grupo = { id: Z.q2.id, zona: Z.q2, pedidos: [FILAS[1]] }
    const salida = html(
      <ZonaReparto grupo={grupo} abierta seleccion={new Set()} nombres={new Map()} sacados={new Map([['p2', 'no entró en el camión']])} />,
    )
    expect(salida).toContain('Sacado: no entró en el camión')
  })
})
