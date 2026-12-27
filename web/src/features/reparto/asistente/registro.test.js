import { describe, expect, it } from 'vitest'
import { FILAS, PUEBLOS, REPARTIDORES } from './datosDePrueba'
import { entender } from './entender'
import { anonimizar, filaRegistro, resumenEntendido } from './registro'

const listas = {
  comercios: [...FILAS.map((p) => p.comercio.name), 'Almacén Don Pepe', 'Despensa Saravia'],
  personas: [...REPARTIDORES.map((r) => r.nombre), 'Lucía Ferreyra'],
  pueblos: PUEBLOS,
}
const sin = (frase) => anonimizar(frase, listas)

describe('la frase que se guarda', () => {
  it.each([
    ['sacá el de Almacén Don Pepe', 'sacá el de [comercio]'],
    ['asigná a Gabriel Medina los de Quebrachal', 'asigná a [persona] los de Quebrachal'],
    ['los de gabriell', 'los de [persona]'],
    ['pasale los de Marta a juan paz', 'pasale los de [persona] a [persona]'],
    ['los de gonzalez', 'los de [persona]'],
    ['llamá al 387 555-1234', 'llamá al [numero]'],
    ['llamá al tres ocho siete, cinco cinco cinco uno dos', 'llamá al [numero]'],
    ['sacá el seis, siete, siete', 'sacá el seis, siete, siete'],
    ['el dni es 30.123.456', 'el dni es [numero]'],
    ['sacá el 11677, no entró en el camión', 'sacá el 11677, no entró en el camión'],
    ['sacá el 11.677 y el 680', 'sacá el 11.677 y el 680'],
    ['los de Saravia sin repartidor', 'los de Saravia sin repartidor'],
    ['mostrame los de Los Pirpintos', 'mostrame los de Los Pirpintos'],
  ])('«%s»', (frase, guardada) => {
    expect(sin(frase)).toBe(guardada)
  })

  it('un apellido que también es un lugar se tapa si se entendió como persona o comercio', () => {
    expect(anonimizar('los de Saravia', { ...listas, usados: { persona: ['saravia'] } })).toBe('los de [persona]')
  })

  it('no pasa de 300 caracteres', () => {
    expect(sin('che '.repeat(200))).toHaveLength(300)
  })
})

describe('lo entendido', () => {
  const contexto = { filas: FILAS, pueblos: PUEBLOS, repartidores: REPARTIDORES, hoy: '2027-03-15' }

  it('va en claves e ids, sin nombres de personas', () => {
    const e = entender('asigná los de Quebrachal a Gabriel', contexto)
    expect(resumenEntendido(e, listas)).toEqual({ accion: 'asignar', filtro: { pueblos: ['El Quebrachal'] }, destino: 'r-gab' })
  })

  it('lo no entendido también se tapa', () => {
    expect(resumenEntendido({ ...entender(''), noEntendido: ['Gabriel', 'kinta'] }, listas).noEntendido).toEqual(['[persona]', 'kinta'])
  })

  it('respeta los topes de la base', () => {
    const e = entender('asigná los de Quebrachal a Gabriel', contexto)
    e.filtro.sumados = Array.from({ length: 500 }, (_, i) => `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`)
    const renglon = filaRegistro({
      id: 'r', idEmpresa: 'e', idUsuario: 'u', origen: 'boton', frase: 'x', entendido: e, resultado: 'ok',
      eligio: 'z'.repeat(200), idPedidos: e.filtro.sumados.concat(e.filtro.sumados, e.filtro.sumados), listas,
    })
    expect(renglon.entendio.filtro.sumados).toBe(500)
    expect(renglon.eligio).toHaveLength(80)
    expect(renglon.id_pedidos).toHaveLength(1000)
  })
})
