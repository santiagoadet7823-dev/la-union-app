import { describe, expect, it } from 'vitest'
import { filaAImportar, mapearEncabezados, parsearTexto, resolverEscalasDelArchivo } from './planillaProductos'

const importar = (fila) => filaAImportar(mapearEncabezados(fila))

describe('planilla del ERP', () => {
  // Regla 54: el ERP manda ceros en los descuentos sin dato y con eso se borraban las escalas cargadas a mano.
  it('si ninguna fila del archivo trae un descuento de verdad, no borra ninguna escala', () => {
    const filas = [
      importar({ codigo: '1', desde_1: '0', precio_1: '0.00' }),
      importar({ codigo: '2', desde_1: '0', precio_1: '0' }),
    ]
    const r = resolverEscalasDelArchivo(filas)
    expect(r.usaEscalas).toBe(false)
    expect(r.neutralizadas).toBe(2)
    expect(r.filas.every((f) => f.escalas === null)).toBe(true)
  })

  it('si alguna fila sí trae descuentos, un cero significa "este producto no tiene"', () => {
    const r = resolverEscalasDelArchivo([
      importar({ codigo: '1', desde_1: '6', precio_1: '900', desde_2: '0', precio_2: '0' }),
      importar({ codigo: '2', desde_1: '0', precio_1: '0' }),
    ])
    expect(r.usaEscalas).toBe(true)
    expect(r.filas[0].escalas).toEqual([{ desde: 6, precio: 900 }])
    expect(r.filas[1].escalas).toEqual([])
    expect(r.aBorrar).toBe(1)
  })

  // Regla 59: el primer envío automático mandó el código de rubro y pisó 541 categorías.
  it('una categoría que es solo un número se trata como "no vino"', () => {
    expect(importar({ codigo: '1', categoria: '06' })).toMatchObject({ categoria: '', categoriaEsCodigo: true })
    expect(importar({ codigo: '1', categoria: 'Bebidas 2' })).toMatchObject({ categoria: 'Bebidas 2', categoriaEsCodigo: false })
  })

  it('reconoce el separador y los encabezados, también con BOM y saltos de Windows', () => {
    const r = parsearTexto('﻿codigo;descripcion;precio\r\n10;Yerba Ñandú;1234,50\r\n')
    expect(r.separador).toBe(';')
    expect(importar(r.filas[0])).toMatchObject({ codigo: '10', descripcion: 'Yerba Ñandú', precio_unitario: 1234.5 })
  })
})
