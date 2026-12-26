import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { neutralizarFormula, quitarNeutralizacion } from './csv'

const PELIGROSOS = ['=1+1', '=HYPERLINK("http://x","ver")', "+cmd|' /C calc'!A0", '-2+3+cmd|x', '@SUM(A1)', '\t=1', '\r=1', '- entregar atrás']
const INTACTOS = ['+54 9 387 412-3456', '+5493874123456', '(0387) 421-0000', '-24.7821', '-5', '- 3,5', 'Kiosco =) Ñandú', "'El Trébol'", '', 'a@b.com']

describe('CSV que abre Excel', () => {
  it('neutraliza lo que Excel leería como fórmula', () => {
    for (const v of PELIGROSOS) expect(neutralizarFormula(v)).toBe("'" + v)
  })

  it('no toca teléfonos, números ni texto común, y deja los tipos como vienen', () => {
    for (const v of INTACTOS) expect(neutralizarFormula(v)).toBe(v)
    expect(neutralizarFormula(-12.5)).toBe(-12.5)
    expect(neutralizarFormula(null)).toBeNull()
  })

  it('ida y vuelta: exportar, leer el CSV como el importador y recuperar el texto original', () => {
    const nombres = ['=1+1', '@kiosco', '-Sin nombre', 'Almacén "La Ñ"; anexo', "'El Trébol'"]
    const ws = XLSX.utils.json_to_sheet(nombres.map((n, i) => ({ codigo: String(i + 1), nombre: neutralizarFormula(n) })))
    const csv = '﻿' + XLSX.utils.sheet_to_csv(ws, { FS: ';' })
    const wb = XLSX.read(new TextEncoder().encode(csv).buffer, { type: 'array', codepage: 1252 })
    const filas = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' })
    expect(filas.map((f) => quitarNeutralizacion(f.nombre))).toEqual(nombres)
  })
})
