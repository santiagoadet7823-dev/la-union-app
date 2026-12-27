import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { cuadroDemo, finalDe } from './demo'
import { entender } from './entender'
import { DURACION_ESCENA_MS, ESCENAS, PEDIDOS_DEMO, PUEBLOS_DEMO, REPARTIDORES_DEMO } from './guionDemo'
import { montar } from './pantallaDePrueba'

const HOY = '2027-03-15'
const textos = (cuadro) => cuadro.mensajes.map((m) => m.texto)
const quien = (cuadro) => Object.fromEntries(cuadro.filas.map((p) => [p.numero, p.id_repartidor]))

describe('el guion', () => {
  const contexto = { filas: PEDIDOS_DEMO, pueblos: PUEBLOS_DEMO, repartidores: REPARTIDORES_DEMO, hoy: HOY }

  it.each(ESCENAS.filter((x) => x.frase))('«$frase» se entiende como «$accion», sin dudas', ({ frase, accion }) => {
    const e = entender(frase, contexto)
    expect(e).toMatchObject({ accion, dudas: [], noEntendido: [], bloquea: false, excepcion: null })
  })

  it('dura entre 45 y 60 segundos', () => {
    const total = (ESCENAS.length * DURACION_ESCENA_MS) / 1000
    expect(total).toBeGreaterThanOrEqual(45)
    expect(total).toBeLessThanOrEqual(60)
  })

  it('cada escena alcanza a mostrar su final', () => {
    ESCENAS.forEach((_, i) => {
      expect(cuadroDemo(i, DURACION_ESCENA_MS - 500, HOY)).toEqual(finalDe(i, HOY))
    })
  })
})

describe('lo que se ve', () => {
  it('escribe solo y filtra la lista', () => {
    expect(cuadroDemo(0, 0, HOY)).toMatchObject({ escrito: '', filtro: null, mensajes: [] })
    const escribiendo = cuadroDemo(0, 1500, HOY)
    expect('Mostrame los de Quebrachal'.startsWith(escribiendo.escrito)).toBe(true)
    expect(escribiendo.escrito.length).toBeGreaterThan(3)
    const final = finalDe(0, HOY)
    expect(final.filtro).toBe('El Quebrachal')
    expect(final.filas.map((p) => p.numero)).toEqual([11677, 11680, 11684])
    expect(textos(final)).toEqual(['Mostrame los de Quebrachal', 'El Quebrachal, lunes 15/03: 3 pedidos, 2 sin repartidor.'])
  })

  it('no marca nada antes de tocar Sacar', () => {
    const antes = cuadroDemo(1, 6000, HOY)
    expect(antes.tarjeta).toMatchObject({ titulo: 'Sacar del reparto', motivo: 'no_entro' })
    expect(antes.sacados.size).toBe(0)
    expect(quien(antes)[11677]).toBe('d-marcos')
    const final = finalDe(1, HOY)
    expect(final.tarjeta).toBeNull()
    expect([...final.sacados.keys()]).toEqual(['d1'])
    expect(quien(final)[11677]).toBeNull()
  })

  it('al asignar, el sacado queda afuera', () => {
    const antes = cuadroDemo(2, 6000, HOY)
    expect(antes.tarjeta.lineas).toEqual(['2 pedidos: El Quebrachal.', 'Quedan afuera: 1 sacado de ese día (no entró en el camión).'])
    expect(quien(finalDe(2, HOY))).toEqual({ 11677: null, 11680: 'd-tomas', 11684: 'd-tomas' })
  })

  it('al otro día lo recuerda', () => {
    const final = finalDe(3, HOY)
    expect(final.dia).toBe('2027-03-16')
    expect(textos(final)).toEqual(['Quedó 1 de ayer que no entró en el camión.', 'Tomás', 'Listo. 1 pedido asignado a Tomás.'])
  })
})

describe('la demostración no promete algo que lo real no haga', () => {
  it('el motor de verdad, con los mismos datos, contesta lo mismo', async () => {
    const filas = PEDIDOS_DEMO.map((p) => ({ ...p, created_at: `${HOY}T12:00:00.000Z` }))
    const t = montar({ filas, pueblos: PUEBLOS_DEMO, repartidores: REPARTIDORES_DEMO, hoy: HOY })
    const [mostrar, sacar, asignar] = ESCENAS

    await t.motor.enviar(mostrar.frase)
    expect(t.ultimo().texto).toBe(textos(finalDe(0, HOY))[1])
    expect(t.estado.filtro.texto).toBe(finalDe(0, HOY).filtro)

    await t.motor.enviar(sacar.frase)
    expect(t.motor.tarjetaVista()).toMatchObject(cuadroDemo(1, 6000, HOY).tarjeta)
    await t.motor.confirmar()
    expect(t.ultimo().texto).toBe(textos(finalDe(1, HOY))[1])

    await t.motor.enviar(asignar.frase)
    expect(t.motor.tarjetaVista()).toMatchObject(cuadroDemo(2, 6000, HOY).tarjeta)
    await t.motor.confirmar()
    expect(t.ultimo().texto).toBe(textos(finalDe(2, HOY))[1])

    // Al día siguiente.
    Object.assign(t.estado, { hoy: '2027-03-16', dia: '2027-03-16' })
    await t.motor.recordar()
    const [aviso, , hecho] = finalDe(3, HOY).mensajes
    expect(t.ultimo()).toMatchObject({ texto: aviso.texto, lineas: aviso.lineas })
    expect(t.ultimo().opciones.map((o) => o.etiqueta)).toEqual(aviso.opciones.map((o) => o.etiqueta))
    await t.tocar('Tomás')
    await t.motor.confirmar()
    expect(t.ultimo().texto).toBe(hecho.texto)
  })
})

describe('cero red y cero escrituras', () => {
  const origen = dirname(fileURLToPath(import.meta.url))

  /** Todos los módulos propios a los que llega la demostración siguiendo sus importaciones. */
  function alcanzados(archivo, vistos = new Set(), externos = new Set()) {
    if (vistos.has(archivo)) return { vistos, externos }
    vistos.add(archivo)
    const texto = readFileSync(archivo, 'utf8')
    for (const [, ruta] of texto.matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)) {
      if (!ruta.startsWith('.')) { externos.add(ruta); continue }
      const base = resolve(dirname(archivo), ruta)
      const hallado = [base, `${base}.js`, `${base}.jsx`, `${base}/index.js`].find((x) => existsSync(x) && statSync(x).isFile())
      if (!hallado) throw new Error(`no se encontró ${ruta} desde ${archivo}`)
      if (/\.(js|jsx)$/.test(hallado)) alcanzados(hallado, vistos, externos)
    }
    return { vistos, externos }
  }

  it('no importa la base ni la cola, ni directa ni indirectamente', () => {
    const { vistos, externos } = alcanzados(resolve(origen, 'DemoAsistente.jsx'))
    const rutas = [...vistos].map((x) => x.replaceAll('\\', '/'))
    expect(rutas.some((x) => x.endsWith('asistente/demo.js'))).toBe(true)
    expect(rutas.filter((x) => /services\/(supabase|sync|persistence|data)/.test(x))).toEqual([])
    expect([...externos].filter((x) => x.includes('supabase'))).toEqual([])
  })

  it('el control sirve: el asistente de verdad sí llega a la base', () => {
    const { vistos } = alcanzados(resolve(origen, 'Asistente.jsx'))
    expect([...vistos].some((x) => x.replaceAll('\\', '/').includes('services/supabase'))).toBe(true)
  })
})
