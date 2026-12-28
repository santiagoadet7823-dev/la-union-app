/** "LO QUE PREGUNTÉ": la lista que se arma, lo que queda escrito al tocar y lo que se ve sin datos. */
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { armarHistorial, cargarHistorial, conPuntos, paraEscribir, TOPE_HISTORIAL } from './historialDatos'
import { VistaHistorial } from './Historial'

vi.mock('../../services/supabase', () => ({ supabase: {}, hasSupabase: false }))

const HOY = '2027-03-17'
const fila = (dia, hora, frase) => ({ frase, creado_ts: new Date(`${dia}T${hora}:00`).toISOString() })

describe('la lista', () => {
  it('por día, de lo más nuevo a lo más viejo, sin repetidos', () => {
    const dias = armarHistorial([
      fila(HOY, '11:00', 'ventas de hoy'),
      fila(HOY, '10:00', 'Ventas de hoy'),
      fila(HOY, '09:00', 'avisos'),
      fila(HOY, '08:00', 'ventas de hoy'),
      fila('2027-03-16', '18:00', 'ventas de hoy'),
      fila('2027-03-16', '17:00', 'cómo viene [persona]'),
      fila('2027-03-16', '16:00', ''),
      fila('2027-03-16', '15:00', 'entregas'),
      fila('2027-03-12', '09:00', 'cómo viene [persona]'),
    ], HOY)
    expect(dias.map((d) => [d.titulo, d.frases.map((f) => f.texto)])).toEqual([
      ['Hoy', ['ventas de hoy', 'avisos']],
      ['Ayer', ['ventas de hoy', 'cómo viene …', 'entregas']],
      ['Viernes 12/03', ['cómo viene …']],
    ])
  })

  it('el mismo seguido de un día al otro tampoco se repite', () => {
    const dias = armarHistorial([fila(HOY, '08:00', 'avisos'), fila('2027-03-16', '20:00', 'avisos'), fila('2027-03-16', '10:00', 'entregas')], HOY)
    expect(dias.map((d) => d.frases.map((f) => f.texto))).toEqual([['avisos'], ['entregas']])
  })

  it('hasta treinta renglones', () => {
    const filas = Array.from({ length: 80 }, (_, i) => fila(HOY, '10:00', `pedido ${1000 + i}`))
    expect(armarHistorial(filas, HOY)[0].frases).toHaveLength(TOPE_HISTORIAL)
  })

  it.each([
    ['cuánto vendió [persona] ayer', 'cuánto vendió … ayer', 'cuánto vendió ayer'],
    ['pedidos de [comercio]', 'pedidos de …', 'pedidos de '],
    ['llamar al [numero]', 'llamar al …', 'llamar al '],
    ['[persona]', '…', ''],
    ['ventas de hoy', 'ventas de hoy', 'ventas de hoy'],
  ])('«%s» se ve «%s» y al tocar deja «%s»', (frase, visto, escrito) => {
    expect(conPuntos(frase)).toBe(visto)
    expect(paraEscribir(frase)).toBe(escrito)
  })
})

describe('la lectura', () => {
  const ahora = new Date(`${HOY}T12:00:00`).getTime()

  it('pide los últimos 30 días de esa persona en esa empresa', async () => {
    const leer = vi.fn(async () => [fila(HOY, '10:00', 'avisos')])
    const r = await cargarHistorial({ idEmpresa: 'emp', idUsuario: 'u1', ahora, leer })
    expect(leer).toHaveBeenCalledWith('emp', 'u1', new Date(ahora - 30 * 86400000).toISOString())
    expect(r).toMatchObject({ estado: 'ok', dias: [{ titulo: 'Hoy' }] })
  })

  it('sin señal y con otro error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const falla = (error) => cargarHistorial({ idEmpresa: 'emp', idUsuario: 'u1', leer: async () => { throw error } })
    expect(await falla({ message: 'TypeError: Failed to fetch' })).toEqual({ estado: 'sin_senal' })
    expect(await falla({ code: 'XX000', message: 'algo' })).toEqual({ estado: 'error' })
    vi.restoreAllMocks()
  })
})

describe('lo que se ve', () => {
  const html = (props) => renderToStaticMarkup(<VistaHistorial onElegir={() => {}} onVolver={() => {}} {...props} />)

  it.each([
    ['cargando', 'Cargando…'],
    ['sin_senal', 'Sin señal: no pude leer lo que preguntaste.'],
    ['error', 'No pude leer lo que preguntaste. Probá de nuevo.'],
    ['ok', 'Todavía no escribiste nada en los últimos 30 días.'],
  ])('%s', (estado, texto) => {
    const salida = html({ estado })
    expect(salida).toContain(texto)
    expect(salida).toContain('>Volver<')
    expect(salida).toContain('Se guarda 30 días, sin nombres de personas ni de comercios.')
  })

  it('cada frase es un botón que la deja escrita', () => {
    const dias = armarHistorial([fila(HOY, '10:00', 'cómo viene [persona]')], HOY)
    expect(html({ estado: 'ok', dias })).toContain('>cómo viene …</button>')
    const onElegir = vi.fn()
    const botones = []
    const buscar = (nodo) => {
      if (Array.isArray(nodo)) return nodo.forEach(buscar)
      if (nodo?.props?.onClick) botones.push(nodo)
      if (nodo?.props?.children) buscar(nodo.props.children)
    }
    buscar(VistaHistorial({ estado: 'ok', dias, onElegir, onVolver: () => {} }))
    botones.at(-1).props.onClick()
    expect(onElegir).toHaveBeenCalledWith('cómo viene ')
  })
})
