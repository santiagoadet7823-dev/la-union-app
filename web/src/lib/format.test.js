import process from 'node:process'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { hoyStr } from './format'

// Regla 23: Salta es UTC-3. Con `toISOString()` el día cambiaba a las 21:00 y Supervisión quedaba vacía.
describe('hoyStr', () => {
  let tzAnterior
  beforeAll(() => { tzAnterior = process.env.TZ; process.env.TZ = 'America/Argentina/Salta' })
  afterAll(() => { if (tzAnterior === undefined) delete process.env.TZ; else process.env.TZ = tzAnterior })

  it('a las 22:30 de Salta sigue siendo el mismo día, aunque en UTC ya sea mañana', () => {
    const d = new Date('2026-03-11T01:30:00Z') // 10/03 22:30 en Salta
    expect(d.toISOString().slice(0, 10)).toBe('2026-03-11')
    expect(hoyStr(d)).toBe('2026-03-10')
  })

  it('completa con ceros mes y día', () => {
    expect(hoyStr(new Date('2026-01-05T12:00:00Z'))).toBe('2026-01-05')
  })
})
