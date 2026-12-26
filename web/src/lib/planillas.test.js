import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import * as estilo from 'xlsx-js-style'
import { filaAImportar, mapearEncabezados } from './planillaProductos'

// Guarda de la librería de planillas: se corre igual antes y después de cambiar su versión.
// Las opciones de lectura son las de los importadores (`codepage` en clientes y organización).
const primeraHoja = (buf, opciones) => {
  const wb = XLSX.read(buf, { type: 'array', ...opciones })
  return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' })
}
const cp1252 = (texto) => Uint8Array.from(texto, (c) => c.charCodeAt(0)).buffer
const CSV = 'codigo;nombre;localidad\r\n0011;Almacén Doña Rosa;Joaquín V. González\r\n'

describe('lectura de planillas', () => {
  it.each([
    ['Windows-1252, como lo guarda Excel y lo manda el ERP', cp1252(CSV)],
    ['UTF-8 con BOM, como lo exporta la app', new TextEncoder().encode('﻿' + CSV).buffer],
  ])('CSV en %s: las tildes llegan enteras', (_, buf) => {
    const [fila] = primeraHoja(buf, { codepage: 1252 })
    expect(fila.nombre).toBe('Almacén Doña Rosa')
    expect(fila.localidad).toBe('Joaquín V. González')
  })

  it('.xlsx: conserva tildes, ceros a la izquierda, decimales, fechas y precios escritos con coma', () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['codigo', 'descripcion', 'precio', 'peso', 'alta'],
      ['0011', 'Jabón "Ñandú" & Cía', '1.234,50', 0.045, 46387],
    ])
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Productos')
    const [fila] = primeraHoja(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), {})
    expect(fila).toEqual({ codigo: '0011', descripcion: 'Jabón "Ñandú" & Cía', precio: '1.234,50', peso: 0.045, alta: 46387 })
    expect(filaAImportar(mapearEncabezados(fila))).toMatchObject({ codigo: '0011', precio_unitario: 1234.5, peso_kg: 0.045 })
  })

  it('lo que la app exporta con estilos se vuelve a leer igual', () => {
    const X = estilo.default || estilo
    const ws = X.utils.json_to_sheet([{ codigo: '0011', nombre: 'Kiosco Añejo', lat: -24.7821 }])
    ws.A1.s = { font: { bold: true } }
    const wb = X.utils.book_new()
    X.utils.book_append_sheet(wb, ws, 'Clientes')
    expect(primeraHoja(X.write(wb, { type: 'array', bookType: 'xlsx' }), { codepage: 1252 }))
      .toEqual([{ codigo: '0011', nombre: 'Kiosco Añejo', lat: -24.7821 }])
    expect(X.utils.sheet_to_csv(ws, { FS: ';' })).toBe('codigo;nombre;lat\n0011;Kiosco Añejo;-24.7821')
  })
})
