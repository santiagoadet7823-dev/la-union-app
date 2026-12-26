import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { coord, LECTURA_CSV } from './planillaClientes'

const leer = (buf) => {
  const wb = XLSX.read(buf, { type: 'array', ...LECTURA_CSV })
  return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' })
}
const cp1252 = (t) => Uint8Array.from(t, (c) => c.charCodeAt(0)).buffer

describe('planilla de clientes', () => {
  it('CSV con coma decimal: la ubicación y el teléfono llegan como están escritos', () => {
    const [f] = leer(cp1252('codigo;nombre;telefono;lat;lng\r\n0012;Almacén Ñandú;+5493874123456;-24,7821123;-65,4231\r\n'))
    expect(f).toMatchObject({ codigo: '0012', nombre: 'Almacén Ñandú', telefono: '+5493874123456' })
    expect([coord(f.lat, 90), coord(f.lng, 180)]).toEqual([-24.7821123, -65.4231])
  })

  it('CSV con punto decimal y .xlsx con números dan lo mismo', () => {
    const [f] = leer(cp1252('codigo,lat,lng\r\n13,-24.78,-65.42\r\n'))
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{ codigo: '13', lat: -24.78, lng: -65.42 }]), 'Clientes')
    const [x] = leer(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }))
    for (const r of [f, x]) expect([coord(r.lat, 90), coord(r.lng, 180)]).toEqual([-24.78, -65.42])
  })

  it('vacía, con letras o imposible: sin ubicación', () => {
    expect(['', null, 'x', '-247821123', '91'].map((v) => coord(v, 90))).toEqual([null, null, null, null, null])
  })
})
