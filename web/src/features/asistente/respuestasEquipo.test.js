/** LAS RESPUESTAS DEL EQUIPO Y DE LAS ZONAS, con datos inventados (el repo es público). */
import { describe, expect, it, vi } from 'vitest'
import * as E from './respuestasEquipo'

vi.mock('../../services/supabase', () => ({ supabase: {}, hasSupabase: false }))

const HOY = '2027-03-17' // miércoles
const hoy = { clave: 'hoy', desde: HOY, hasta: HOY }
const ayer = { clave: 'ayer', desde: '2027-03-16', hasta: '2027-03-16' }
const semana = { clave: 'semana', desde: '2027-03-15', hasta: HOY }
/** La hora local, para que las pruebas no dependan de la zona de la máquina. */
const a = (dia, hora) => new Date(`${dia}T${hora}:00`).toISOString()
const AHORA = new Date(`${HOY}T12:00:00`).getTime()

const PAZ = { id: 'v-paz', nombre: 'Juan Paz', rol: 'vendedor' }
const VERA = { id: 'v-vera', nombre: 'Ciro Vera', rol: 'vendedor' }
const LUNA = { id: 'r-luna', nombre: 'Pedro Luna', rol: 'repartidor' }
const SOSA = { id: 'v-sosa', nombre: 'Bruno Sosa', rol: 'encargado' }
const EQUIPO = [PAZ, VERA, LUNA, SOSA]
const nombres = new Map(EQUIPO.map((p) => [p.id, p.nombre]))

const sinGuiones = (r) => expect([r.texto, ...r.lineas].join(' ')).not.toMatch(/[—–]|\p{Extended_Pictographic}/u)

describe('en la calle', () => {
  const estados = {
    ahora: AHORA,
    ultimos: [
      { id_usuario: 'v-paz', ultimo_ts: a(HOY, '11:50') }, // justo diez minutos: cuenta
      { id_usuario: 'v-vera', ultimo_ts: a(HOY, '11:49') },
      { id_usuario: 'r-luna', ultimo_ts: a(HOY, '11:58') },
    ],
    alertas: [{ id_usuario: 'r-luna', tipo: 'sin_reportar' }, { id_usuario: 'v-paz', tipo: 'quieto' }],
  }

  it('cuenta como la pantalla Equipo: diez minutos y sin el aviso de sin reportar', () => {
    const r = E.enCalle(EQUIPO, { ...estados })
    expect(r.texto).toBe('1 de 4 en la calle. 1 sin reportar.')
    expect(r.lineas.slice(0, 4)).toEqual([
      'Pedro Luna: sin reportar, último punto 11:58',
      'Juan Paz: en la calle, último punto 11:50',
      'Ciro Vera: último punto 11:49',
      'Bruno Sosa: sin datos hoy',
    ])
    expect(r.lineas).toContain('En la calle: último punto hace 10 minutos o menos.')
    expect(r.lineas.some((l) => l.startsWith('Sin reportar: el celular'))).toBe(true)
    expect(r.seguir).toEqual([])
    sinGuiones(r)
  })

  it.each([
    [PAZ, 'Juan Paz está en la calle: último punto 11:50.'],
    [VERA, 'Ciro Vera no está en la calle: último punto 11:49.'],
    [LUNA, 'Pedro Luna está sin reportar, último punto 11:58.'],
    [SOSA, 'Bruno Sosa: sin datos hoy.'],
  ])('de una persona, con el botón del mapa', (persona, texto) => {
    const r = E.enCalle(EQUIPO, { ...estados, persona: { id: persona.id, nombre: persona.nombre }, mapa: true })
    expect(r.texto).toBe(texto)
    expect(r.seguir).toEqual([{ etiqueta: 'Ver el Mapa', ir: 'mapa' }])
    expect(E.enCalle(EQUIPO, { ...estados, persona, mapa: false }).seguir).toEqual([])
  })

  it('sin gente cargada no dice «0 de 0»', () => {
    expect(E.enCalle([], estados)).toMatchObject({ resultado: 'rechazado', texto: expect.stringContaining('No veo gente del equipo') })
  })
})

describe('avisos', () => {
  const aviso = (id_usuario, tipo, dia = HOY, hora = '09:15') => ({ id: `${id_usuario}-${tipo}-${hora}`, id_usuario, tipo, desde: a(dia, hora) })
  const FILAS = [aviso('v-paz', 'sin_reportar', '2027-03-16', '18:05'), aviso('v-vera', 'quieto'), aviso('x-baja', 'quieto')]

  it('los abiertos, con desde cuándo', () => {
    const r = E.avisosAbiertos(FILAS, { nombres, hoy: HOY })
    expect(r.texto).toBe('3 avisos abiertos.')
    expect(r.lineas.slice(0, 3)).toEqual([
      'Juan Paz: sin reportar, desde el 16/03 a las 18:05',
      'Ciro Vera: quieto mucho tiempo, desde las 09:15',
      'Sin nombre: quieto mucho tiempo, desde las 09:15',
    ])
    expect(r.lineas[3]).toContain('apagado, sin señal o sin datos')
  })

  it('uno solo, ninguno, y filtrados por tipo o persona', () => {
    expect(E.avisosAbiertos([FILAS[1]], { nombres, hoy: HOY }).texto).toBe('1 aviso abierto.')
    expect(E.avisosAbiertos([], { nombres, hoy: HOY }).texto).toBe('Sin avisos abiertos.')
    expect(E.avisosAbiertos(FILAS, { nombres, hoy: HOY, aviso: 'transporte_sin_declarar' }).texto).toBe('Sin avisos abiertos de «viaje sin declarar».')
    expect(E.avisosAbiertos(FILAS, { nombres, hoy: HOY, persona: LUNA }).texto).toBe('Pedro Luna no tiene avisos abiertos.')
    expect(E.avisosAbiertos(FILAS, { nombres, hoy: HOY, persona: PAZ, aviso: 'sin_reportar' }).texto).toBe('1 aviso abierto de Juan Paz de «sin reportar».')
  })

  it('con período, contados por persona y sin la gente que ya no está', () => {
    const r = E.avisos([...FILAS, aviso('v-vera', 'sin_reportar', HOY, '10:00'), aviso('v-vera', 'quieto', HOY, '11:00')], { nombres, periodo: semana, hoy: HOY })
    expect(r.texto).toBe('Esta semana (lunes 15/03 a hoy): 4 avisos.')
    expect(r.lineas.slice(0, 2)).toEqual(['Ciro Vera: sin reportar (1), quieto mucho tiempo (2)', 'Juan Paz: sin reportar (1)'])
    expect(E.avisos(FILAS, { nombres, periodo: hoy, hoy: HOY, persona: VERA }).texto).toBe('Ciro Vera, hoy (17/03): 1 aviso.')
    expect(E.avisos([], { nombres, periodo: ayer, hoy: HOY }).texto).toBe('Sin avisos ayer (16/03).')
    expect(E.avisos([], { nombres, periodo: ayer, hoy: HOY, persona: PAZ, aviso: 'quieto' }).texto).toBe('Juan Paz no tuvo avisos de «quieto mucho tiempo» ayer (16/03).')
  })
})

describe('visitas', () => {
  const fila = (dia, id_vendedor, v, con) => ({ dia, id_vendedor, visitas: v, visitas_con_pedido: con, monto: 0, pedidos: 0 })
  const FILAS = [fila(HOY, 'v-paz', '10', '8'), fila(HOY, 'v-vera', 1, 0), fila('2027-03-12', 'v-paz', 5, 1), fila(HOY, 'v-x', 0, 0)]
  const pedir = (extra) => E.visitas(FILAS, { periodo: hoy, hoy: HOY, nombres, ...extra })

  it('total, con pedido, efectividad y por persona', () => {
    const r = pedir({})
    expect(r.texto).toBe('Hoy (17/03): 11 visitas, 8 con pedido (73 % de efectividad).')
    expect(r.lineas).toEqual(['Juan Paz: 10 visitas, 8 con pedido (80 %)', 'Ciro Vera: 1 visita, 0 con pedido (0 %)'])
    expect(pedir({ orden: 'menos' }).lineas[0]).toContain('Ciro Vera')
  })

  it('sin pedido, de una persona y sin visitas', () => {
    expect(pedir({ sinPedido: true }).texto).toBe('Hoy (17/03): 3 visitas sin pedido, de 11.')
    expect(pedir({ sinPedido: true }).lineas).toEqual(['Juan Paz: 2 sin pedido de 10', 'Ciro Vera: 1 sin pedido de 1'])
    expect(pedir({ persona: VERA }).texto).toBe('Ciro Vera, hoy (17/03): 1 visita, 0 con pedido (0 % de efectividad).')
    expect(pedir({ persona: LUNA }).texto).toBe('Pedro Luna: sin visitas hoy (17/03).')
    expect(E.visitas([], { periodo: ayer, hoy: HOY, nombres }).texto).toBe('Sin visitas ayer (16/03).')
  })

  it('en la semana agrega el número del Dashboard', () => {
    const r = pedir({ periodo: semana })
    expect(r.texto).toContain('11 visitas')
    expect(r.lineas).toContain('Últimos 7 días, como en el Dashboard: 16 visitas, 56 % de efectividad.')
  })
})

/* ── Control ──────────────────────────────────────────────────────────────────────────────────── */

const persona = (p, extra) => ({
  id: p.id, nombre: p.nombre, rol: p.rol, pedidos: 20, con_dato: 20, lejos: 5, pct_lejos: 25, punto_clientes: 0, punto_pedidos: 0, punto_dias: 0,
  punto_mediana_m: null, punto_compartido: false, dias_gps: 3, km: '1234.6', horas: '18.5', paradas: 30, visitas: 20, check_in_lejos: 3, ...extra,
})
const CONTROL = (personas, extra) => ({ lejos_m: 150, min_pedidos: 10, punto_min_clientes: 5, pct_equipo: 10, personas, ...extra })

describe('el indicio, en los límites', () => {
  const marca = (f, d) => E.indicio(persona(PAZ, f), CONTROL([], d)).alerta

  it('lejos: al menos 25 % y al menos 1,5 veces la mediana', () => {
    expect(marca({ pct_lejos: 25 }, { pct_equipo: 10 })).toBe(true)
    expect(marca({ pct_lejos: 24 }, { pct_equipo: 10 })).toBe(false)
    expect(marca({ pct_lejos: 30 }, { pct_equipo: 20 })).toBe(true)
    expect(marca({ pct_lejos: 29 }, { pct_equipo: 20 })).toBe(false)
    expect(marca({ pct_lejos: 90 }, { pct_equipo: null })).toBe(false)
  })

  it('con menos del mínimo de pedidos con GPS no se concluye nada', () => {
    expect(E.indicio(persona(PAZ, { con_dato: 9, pct_lejos: 90 }), CONTROL([]))).toMatchObject({ pocos: true, alerta: false, punto: [] })
    expect(E.indicio(persona(PAZ, { con_dato: 10, pct_lejos: 90 }), CONTROL([]))).toMatchObject({ pocos: false, alerta: true })
  })

  it('el lugar propio: 5 comercios o más, a más de 1.000 m y que no use nadie más', () => {
    const punto = { pct_lejos: 0, punto_clientes: 5, punto_pedidos: 7, punto_dias: 1, punto_mediana_m: 1001 }
    expect(marca(punto)).toBe(true)
    expect(marca({ ...punto, punto_clientes: 4 })).toBe(false)
    expect(marca({ ...punto, punto_mediana_m: 1000 })).toBe(false)
    expect(marca({ ...punto, punto_compartido: true })).toBe(false)
    expect(E.indicio(persona(PAZ, punto), CONTROL([])).punto).toEqual([
      '7 pedidos de 5 comercios distintos salieron de un mismo lugar, a unos 1.001 m de los comercios, en 1 día.',
      'Ese lugar no lo usa nadie más del equipo.',
    ])
    expect(E.indicio(persona(PAZ, { ...punto, punto_compartido: true }), CONTROL([])).punto[1]).toContain('posiblemente sea la oficina o el depósito')
  })
})

describe('control', () => {
  const de = (f, extra, d) => E.control(CONTROL([persona(PAZ, f)], d), { periodo: semana, hoy: HOY, persona: PAZ, ...extra })

  it('de una persona: el dato primero y el indicio, nunca como acusación', () => {
    const r = de({ lejos: 6, pct_lejos: 30 })
    expect(r.texto).toBe('Juan Paz, esta semana (lunes 15/03 a hoy): 6 de 20 pedidos (30 %) a más de 150 m del comercio.')
    expect(r.lineas).toContain('Mediana del equipo: 10 %.')
    expect(r.lineas).toContain('Recorrió 1.235 km en 3 días, 18,5 h en la calle y 30 paradas.')
    expect(r.lineas).toContain('20 visitas, 3 con la llegada marcada lejos del comercio.')
    expect(r.lineas).toContain('Es un indicio para revisar, no una prueba: también pueden ser pedidos por teléfono o comercios mal ubicados en el mapa.')
    sinGuiones(r)
  })

  it('sin desvío lo dice, y con pocos datos no concluye', () => {
    expect(de({ lejos: 1, pct_lejos: 5 }).lineas).toContain('Nada fuera de lo común frente al resto del equipo.')
    const pocos = de({ con_dato: 8, lejos: 6, pct_lejos: 75 })
    expect(pocos.texto).toContain('6 de 8 pedidos a más de 150 m')
    expect(pocos.lineas[0]).toBe('Pocos pedidos con GPS confiable (8): no alcanza para sacar conclusiones.')
    expect(pocos.lineas.join(' ')).not.toMatch(/indicio|Nada fuera/)
    expect(de({ con_dato: 0, lejos: 0, pct_lejos: null }).texto).toContain('ningún pedido con GPS confiable')
  })

  it('sin mediana del equipo no compara', () => {
    const r = de({ con_dato: 12, lejos: 9, pct_lejos: 75 }, {}, { pct_equipo: null })
    expect(r.lineas.join(' ')).not.toMatch(/Mediana|frente al resto/)
  })

  it('con otra distancia contesta con la de la base y lo dice', () => {
    expect(de({}, { metros: 300 }).lineas).toContain('El control usa un solo corte: más de 150 m.')
    expect(de({}, { metros: 150 }).lineas.join(' ')).not.toContain('un solo corte')
  })

  it('km y horas contestan primero eso', () => {
    expect(de({}, { foco: 'km' }).texto).toBe('Juan Paz, esta semana (lunes 15/03 a hoy): recorrió 1.235 km en 3 días.')
    expect(de({ dias_gps: 1, paradas: 1 }, { foco: 'horas' }).texto).toBe('Juan Paz, esta semana (lunes 15/03 a hoy): 18,5 h en la calle en 1 día.')
    expect(de({ km: null }, { foco: 'km' }).texto).toContain('sin datos de recorrido')
  })

  it('quien no tomó pedidos no tiene control', () => {
    const r = E.control(CONTROL([]), { periodo: semana, hoy: HOY, persona: PAZ, foco: 'km' })
    expect(r.texto).toBe('Juan Paz no tiene pedidos esta semana (lunes 15/03 a hoy).')
    expect(E.control(CONTROL([]), { periodo: semana, hoy: HOY }).texto).toBe('Sin pedidos tomados esta semana (lunes 15/03 a hoy).')
  })

  it('del equipo: a quién revisar, con botones', () => {
    const d = CONTROL([persona(PAZ, { pct_lejos: 40, lejos: 8 }), persona(VERA, { pct_lejos: 10, km: '900' }), persona(SOSA, { con_dato: 3, pct_lejos: 100 })])
    const r = E.control(d, { periodo: semana, hoy: HOY })
    expect(r.texto).toBe('Esta semana (lunes 15/03 a hoy): para revisar, Juan Paz.')
    expect(r.lineas.slice(0, 4)).toEqual([
      'Pedidos tomados a más de 150 m del comercio:', 'Juan Paz: 40 % lejos, para revisar · 1.235 km', 'Ciro Vera: 10 % lejos · 900 km', 'Bruno Sosa: pocos datos · 1.235 km',
    ])
    expect(r.seguir).toEqual([{ etiqueta: 'Ver a Juan Paz', consulta: { tipo: 'control', periodo: semana, persona: { id: 'v-paz', nombre: 'Juan Paz' }, foco: 'lejos' } }])
    expect(E.control(CONTROL([persona(VERA, { pct_lejos: 10 })]), { periodo: hoy, hoy: HOY }).texto).toBe('Hoy (17/03): nadie se aparta mucho del resto del equipo.')
    expect(E.control(CONTROL([persona(VERA, { con_dato: 2 })], { pct_equipo: null }), { periodo: hoy, hoy: HOY }).texto).toContain('pocos pedidos con GPS')
  })

  it('del equipo por km, de más a menos', () => {
    const d = CONTROL([persona(PAZ, { km: '10' }), persona(VERA, { km: '90' })])
    expect(E.control(d, { periodo: hoy, hoy: HOY, foco: 'km' }).texto).toBe('Hoy (17/03): quien más km hizo fue Ciro Vera, 90 km.')
    expect(E.control(d, { periodo: hoy, hoy: HOY, foco: 'km', orden: 'menos' }).texto).toContain('menos km hizo fue Juan Paz, 10 km')
  })
})

/* ── Rendimiento ──────────────────────────────────────────────────────────────────────────────── */

const rinde = (p, extra) => ({
  id: p.id, nombre: p.nombre, dias: 2, visitas: 20, sin_pedido: 5, pedidos: 10, monto: 200000, clientes: 10, arranque_min: 495,
  dias_base: 20, visitas_base: 200, pedidos_base: 100, monto_base: 2000000, arranque_base: 480, ...extra,
})

describe('rendimiento', () => {
  it('los cortes: baja bajo el 70 %, sube sobre el 130 %, tarde pasados 45 minutos', () => {
    expect(E.comparar(rinde(PAZ, { pedidos: 7 })).ped).toMatchObject({ baja: false })
    expect(E.comparar(rinde(PAZ, { pedidos: 6.9 })).ped).toMatchObject({ baja: true })
    expect(E.comparar(rinde(PAZ, { pedidos: 13 })).ped).toMatchObject({ sube: false })
    expect(E.comparar(rinde(PAZ, { pedidos: 14 })).ped).toMatchObject({ sube: true })
    expect(E.comparar(rinde(PAZ, { arranque_min: 525 })).tarde).toBe(false)
    expect(E.comparar(rinde(PAZ, { arranque_min: 526 })).tarde).toBe(true)
    expect(E.comparar(rinde(PAZ, { dias_base: 0, pedidos_base: 0, visitas_base: 0, monto_base: 0, arranque_base: null })).vende).toBe('igual')
  })

  it('de una persona, parejo, sin mostrar la suma de clientes', () => {
    const r = E.rendimiento([rinde(PAZ)], { periodo: semana, hoy: HOY, persona: PAZ })
    expect(r.texto).toBe('Juan Paz, esta semana (lunes 15/03 a hoy): viene parejo con las 4 semanas anteriores.')
    expect(r.lineas).toEqual([
      '2 días trabajados: $ 200.000 en 10 pedidos.', 'Visitas por día: 10', 'Pedidos por día: 5', 'Venta por día: $ 100.000', '5 visitas sin pedido, de 20.',
      'Arranca a las 08:15 (antes 08:00).', 'El período está en curso: comparo por día trabajado.',
      'Sale de las visitas y los pedidos cargados, comparados por día trabajado con las 4 semanas anteriores.',
    ])
    expect(r.seguir[0].consulta).toMatchObject({ tipo: 'control', persona: PAZ })
    expect(r.lineas.join(' ')).not.toContain('comercios distintos')
  })

  it('si bajó, suma dónde tomó los pedidos', () => {
    const donde = CONTROL([persona(PAZ, { pct_lejos: 60, lejos: 12 })])
    const r = E.rendimiento([rinde(PAZ, { pedidos: 2 })], { periodo: semana, hoy: HOY, persona: PAZ, donde })
    expect(r.texto).toContain('viene más bajo que en las 4 semanas anteriores')
    expect(r.lineas).toContain('Pedidos por día: 1 (antes 5, bajó)')
    expect(r.lineas).toContain('Dónde tomó los pedidos:')
    expect(r.lineas).toContain('12 de 20 pedidos (60 %) se tomaron a más de 150 m del comercio (equipo: 10 %).')
    sinGuiones(r)
  })

  it('sin actividad, con un día y sin semanas anteriores', () => {
    expect(E.rendimiento([], { periodo: hoy, hoy: HOY, persona: PAZ }).texto).toBe('Juan Paz no tiene visitas ni pedidos hoy (17/03).')
    expect(E.rendimiento([rinde(PAZ, { dias: 0, dias_base: 1 })], { periodo: hoy, hoy: HOY, persona: PAZ }).lineas).toEqual(['En las 4 semanas anteriores trabajó 1 día.'])
    const nuevo = E.rendimiento([rinde(PAZ, { dias: 1, pedidos: 1, dias_base: 0, pedidos_base: 0, visitas_base: 0, monto_base: 0, arranque_base: null })], { periodo: ayer, hoy: HOY, persona: PAZ })
    expect(nuevo.texto).toContain('no tiene semanas anteriores con qué comparar')
    expect(nuevo.lineas[0]).toBe('1 día trabajado: $ 200.000 en 1 pedido.')
    expect(nuevo.lineas.join(' ')).not.toContain('en curso')
  })

  it('vender más con menos visitas no es venir más bajo', () => {
    const f = rinde(PAZ, { visitas: 1, monto: 900000 })
    const de = (lista, persona) => E.rendimiento(lista, { periodo: semana, hoy: HOY, persona })
    expect(E.comparar(f)).toMatchObject({ vende: 'mas', vis: { baja: true } })
    expect(E.algoBajo(f)).toBe(true)
    expect(de([f], PAZ).texto).toBe('Juan Paz, esta semana (lunes 15/03 a hoy): viene mejor que en las 4 semanas anteriores, con menos visitas.')
    expect(de([f]).texto).toContain('nadie bajó en pedidos ni ventas')
    expect(de([rinde(PAZ, { arranque_min: 600 })], PAZ).texto).toContain('viene parejo con las 4 semanas anteriores, arrancando más tarde.')
  })

  it('del equipo: quiénes bajaron y quiénes no tuvieron actividad', () => {
    const r = E.rendimiento([rinde(PAZ), rinde(VERA, { pedidos: 2, visitas: 4 }), rinde(SOSA, { dias: 0 })], { periodo: semana, hoy: HOY })
    expect(r.texto).toBe('Esta semana (lunes 15/03 a hoy): bajó en pedidos o ventas Ciro Vera, frente a las 4 semanas anteriores.')
    expect(r.lineas.slice(0, 3)).toEqual([
      'Juan Paz: $ 200.000 · 5 pedidos por día', 'Ciro Vera: $ 200.000 · 1 pedido por día · bajó · menos visitas', 'Sin actividad: Bruno Sosa.',
    ])
    expect(r.seguir).toEqual([{ etiqueta: 'Cómo viene Ciro Vera', consulta: { tipo: 'rendimiento', periodo: semana, persona: { id: 'v-vera', nombre: 'Ciro Vera' } } }])
    expect(E.rendimiento([rinde(PAZ)], { periodo: semana, hoy: HOY }).texto).toContain('nadie bajó')
    expect(E.rendimiento([], { periodo: semana, hoy: HOY }).texto).toBe('Sin actividad esta semana (lunes 15/03 a hoy).')
  })
})

/* ── Zonas ────────────────────────────────────────────────────────────────────────────────────── */

const zona = (id, nombre, numero, vendedor, monto, visitas, km) => ({ id, nombre, numero, vendedor, clientes: 40, visitas, monto, pedidos: 25, km, horas: 30 })
const ZONAS = {
  zonas: [
    zona('z1', 'Las Pircas 1', 1, 'Juan Paz', 900000, 60, 100),
    zona('z2', 'Las Pircas 11', 11, 'Juan Paz', 500000, 30, 40),
    zona('z3', 'El Molle', 3, 'Ciro Vera', 100000, 10, 200),
    zona('z4', 'Loma Sola', 4, null, 50000, 9, 500),
    zona('z5', 'Sin Ventas', 5, null, 0, 20, 80),
  ],
}

describe('zonas', () => {
  const de = (extra) => E.zonas(ZONAS, extra)

  it('todas: las que más vendieron y las de más km por lo que venden, con 10 visitas o más y venta', () => {
    const r = de({})
    expect(r.texto).toBe('Últimos 30 días: la zona que más vendió es Las Pircas 1, $ 900.000.')
    expect(r.lineas).toEqual([
      '1. Las Pircas 1: $ 900.000', '2. Las Pircas 11: $ 500.000', '3. El Molle: $ 100.000', '4. Loma Sola: $ 50.000', '5. Sin Ventas: $ 0',
      'Las que más km recorren por lo que venden (con 10 visitas o más):',
      'El Molle: 200 km para $ 100.000 vendidos', 'Las Pircas 1: 100 km para $ 900.000 vendidos', 'Las Pircas 11: 40 km para $ 500.000 vendidos',
      'Las zonas son siempre de los últimos 30 días.',
    ])
    expect(de({ orden: 'menos' }).texto).toContain('la zona que menos vendió es Sin Ventas')
    expect([r.texto, ...r.lineas].join(' ')).not.toMatch(/costo|ahorr|whatsapp/i)
  })

  it('una por número o por nombre, y el número entero', () => {
    expect(de({ buscado: '1' }).texto).toBe('Zona Las Pircas 1: $ 900.000 vendidos en los últimos 30 días.')
    expect(de({ buscado: '1' }).lineas).toEqual([
      'Vendedor: Juan Paz.', '40 comercios, 25 pedidos y 60 visitas.', '100 km recorridos y 30 h.', 'Las zonas son siempre de los últimos 30 días.',
    ])
    expect(de({ buscado: 'pircas 11' }).texto).toContain('Las Pircas 11')
    expect(de({ buscado: 'molle' }).texto).toContain('El Molle')
    expect(de({ buscado: 'loma sola', foco: 'vendedor' }).texto).toBe('Zona Loma Sola no tiene vendedor asignado.')
    expect(de({ buscado: '3', foco: 'vendedor' }).texto).toBe('Zona El Molle es de Ciro Vera.')
  })

  it('varias con el mismo nombre se preguntan, y el botón trae la elegida', () => {
    const r = de({ buscado: 'pircas' })
    expect(r).toMatchObject({ resultado: 'pregunto', texto: 'Hay 2 zonas con «pircas». ¿Cuál?' })
    expect(r.seguir.map((s) => s.etiqueta)).toEqual(['Zona Las Pircas 1', 'Zona Las Pircas 11'])
    expect(de({ ...r.seguir[1].consulta }).texto).toContain('Las Pircas 11')
  })

  it('las de una persona, salvo que haya una zona con ese nombre', () => {
    const r = de({ persona: PAZ, buscado: 'juan' })
    expect(r.texto).toBe('Juan Paz tiene 2 zonas.')
    expect(r.lineas[0]).toBe('Las Pircas 1: $ 900.000 · 40 comercios · 60 visitas · 100 km')
    expect(de({ persona: VERA, buscado: 'vera' }).texto).toContain('El Molle')
    expect(de({ persona: LUNA, buscado: 'pedro' }).texto).toBe('Pedro Luna no tiene zonas con comercios.')
    expect(E.zonas({ zonas: [zona('z9', 'Juan', 9, null, 1, 0, 0)] }, { persona: PAZ, buscado: 'juan' }).texto).toContain('Zona Juan:')
  })

  it('otro período se avisa, y la que no existe no se cambia por otra', () => {
    expect(de({ periodo: semana }).lineas).toContain('Pediste otro período: las zonas son siempre de los últimos 30 días.')
    expect(de({ periodo: { clave: 'ultimos_30' } }).lineas).toContain('Las zonas son siempre de los últimos 30 días.')
    expect(de({ buscado: 'ramiro' })).toMatchObject({ resultado: 'rechazado', texto: 'No encontré la zona «ramiro».' })
    expect(E.zonas({ zonas: [] }, {}).texto).toBe('No hay zonas con comercios para mirar.')
  })
})

/* ── Entregas e incidentes ────────────────────────────────────────────────────────────────────── */

const reparto = (repartidor, extra) => ({ repartidor, asignados: 10, entregados: 8, no_entregados: 1, pendientes: 1, con_faltante: 2, con_comprobante: 6, sin_comprobante: 2, ...extra })

describe('entregas', () => {
  const de = (filas, extra) => E.entregas({ repartidores: filas }, { periodo: hoy, hoy: HOY, ...extra })

  it('de uno y de todos', () => {
    const r = de([reparto('Pedro Luna')], { persona: LUNA })
    expect(r.texto).toBe('Pedro Luna, hoy (17/03): entregó 8 de 10 pedidos.')
    expect(r.lineas.slice(0, 4)).toEqual(['1 no entregado', '1 pendiente', '2 con faltante', '6 con comprobante, 2 sin foto'])
    const todos = de([reparto('Pedro Luna'), reparto('Ana Ríos', { entregados: 1, asignados: 1, no_entregados: 0, pendientes: 0, con_faltante: 0, con_comprobante: 1, sin_comprobante: 0 })])
    expect(todos.texto).toBe('Hoy (17/03): 9 entregados de 11 pedidos.')
    expect(todos.lineas[1]).toBe('Ana Ríos: 1 de 1 entregado · 1 con comprobante')
    expect(todos.seguir[0].consulta.tipo).toBe('incidentes')
  })

  it.each([
    ['sin_foto', 'Hoy (17/03): 2 entregas sin foto del comprobante, de 8 entregados.'],
    ['sin_entregar', 'Hoy (17/03): 2 pedidos sin entregar, de 10.'],
    ['faltante', 'Hoy (17/03): 2 pedidos con faltante, de 10.'],
  ])('lo que se preguntó va primero: %s', (foco, texto) => {
    expect(de([reparto('Pedro Luna')], { foco }).texto).toBe(texto)
  })

  it('sin pedidos asignados se lee bien', () => {
    expect(de([]).texto).toBe('Sin pedidos asignados a repartidores hoy (17/03).')
    expect(de([], { persona: LUNA }).texto).toBe('Pedro Luna no tiene pedidos para repartir hoy (17/03).')
  })
})

describe('incidentes', () => {
  const novedad = (extra) => ({ fecha: '16/03 10:05', grave: true, tipos: ['rotura', 'pago_mixto'], detalle: 'una caja', fotos: 1, efectivo: 100, transferencia: 200, pedido: '000123', cliente: 'Almacén La Loma', repartidor: 'Pedro Luna', ...extra })
  const de = (d, extra) => E.incidentes(d, { periodo: semana, hoy: HOY, ...extra })

  it('con las etiquetas de la app, el pedido, la plata y las fotos', () => {
    const r = de({ total: 2, graves: 1, lista: [novedad(), novedad({ grave: false, tipos: [], detalle: '', fotos: 0, efectivo: null, transferencia: null, pedido: null, cliente: null })] })
    expect(r.texto).toBe('2 novedades del reparto esta semana (lunes 15/03 a hoy), 1 grave.')
    expect(r.lineas.slice(0, 2)).toEqual([
      'Grave · 16/03 10:05 · Pedro Luna · Almacén La Loma (pedido 000123): Llegó algo roto o en mal estado, Pagó parte en efectivo y parte por transferencia · una caja · efectivo $ 100 y transferencia $ 200 · 1 foto',
      '16/03 10:05 · Pedro Luna · Sin cliente: Observación',
    ])
    expect(r.seguir[0]).toMatchObject({ etiqueta: 'Sólo las graves', consulta: { soloGraves: true } })
    sinGuiones(r)
  })

  it('las que no entran en la lista se cuentan', () => {
    const r = de({ total: 20, graves: 0, lista: Array.from({ length: 15 }, () => novedad({ grave: false })) }, { persona: LUNA })
    expect(r.texto).toBe('20 novedades del reparto de Pedro Luna esta semana (lunes 15/03 a hoy), ninguna grave.')
    expect(r.lineas).toContain('y 12 más: el detalle completo está en Reportes.')
    expect(r.lineas[0]).not.toContain('Pedro Luna ·')
  })

  it('una sola, y ninguna', () => {
    expect(de({ total: 1, graves: 1, lista: [novedad()] }, { soloGraves: true }).texto).toBe('1 incidente grave del reparto esta semana (lunes 15/03 a hoy).')
    expect(de({ total: 0, graves: 0, lista: [] }).texto).toBe('Sin novedades del reparto esta semana (lunes 15/03 a hoy).')
    expect(de({ total: 0 }, { soloGraves: true, persona: LUNA }).texto).toBe('Sin incidentes graves del reparto de Pedro Luna esta semana (lunes 15/03 a hoy).')
  })
})

/* ── El día ───────────────────────────────────────────────────────────────────────────────────── */

describe('el día de una persona', () => {
  const metricas = [{ dia: HOY, id_vendedor: 'v-paz', visitas: 8, visitas_con_pedido: 6, monto: 120000, pedidos: 6 }]
  const sinVisitar = { tocaban: 20, sin_visitar: 2, vendedores: [{ lista: [{ nombre: 'Kiosco Sol', localidad: 'Las Pircas' }, { nombre: 'Almacén La Loma' }] }] }
  const estados = { ahora: AHORA, ultimos: [{ id_usuario: 'v-paz', ultimo_ts: a(HOY, '11:55') }], alertas: [] }
  const de = (extra) => E.miDia({ persona: PAZ, periodo: hoy, hoy: HOY, metricas, sinVisitar, estados, ...extra })

  it('un vendedor: ventas, visitas, lo que falta y cómo está ahora', () => {
    const r = de({})
    expect(r.texto).toBe('Juan Paz, hoy (17/03): 8 visitas, $ 120.000 en 6 pedidos.')
    expect(r.lineas).toEqual(['6 con pedido (75 % de efectividad).', 'Sin visitar: 2 de 20 que tocaban.', 'Ahora: en la calle, último punto 11:55.'])
    expect(r.seguir[0]).toMatchObject({ etiqueta: 'Los que faltan', consulta: { tipo: 'mi_dia', foco: 'falta' } })
    expect(de({ propio: true }).texto).toBe('Tu día, hoy (17/03): 8 visitas, $ 120.000 en 6 pedidos.')
  })

  it('qué le falta, y qué me falta', () => {
    const r = de({ foco: 'falta' })
    expect(r.texto).toBe('A Juan Paz le faltan visitar 2 comercios de 20 que tocaban hoy (17/03).')
    expect(r.lineas.slice(0, 2)).toEqual(['Kiosco Sol · Las Pircas', 'Almacén La Loma'])
    expect(de({ foco: 'falta', propio: true, sinVisitar: { ...sinVisitar, sin_visitar: 1 } }).texto).toContain('Te falta visitar 1 comercio de 20')
    expect(de({ foco: 'falta', sinVisitar: { tocaban: 3, sin_visitar: 0 } }).texto).toBe('A Juan Paz no le falta visitar a nadie: se visitaron los 3 que tocaban hoy (17/03).')
    expect(de({ foco: 'falta', propio: true, sinVisitar: { tocaban: 0 } }).texto).toBe('No te tocaba visitar a nadie hoy (17/03).')
  })

  it('un día pasado va sin el estado de ahora', () => {
    expect(de({ periodo: ayer, estados: null }).lineas.join(' ')).not.toContain('Ahora:')
    expect(de({ periodo: ayer, estados: null }).texto).toBe('Juan Paz, ayer (16/03): 0 visitas, $ 0 en 0 pedidos.')
  })

  it('un repartidor: sus entregas', () => {
    const rep = (extra) => E.miDia({ persona: LUNA, periodo: hoy, hoy: HOY, estados, entregas: { repartidores: [reparto('Pedro Luna', extra)] } })
    expect(rep().texto).toBe('Pedro Luna, hoy (17/03): entregó 8 de 10 pedidos.')
    expect(E.miDia({ persona: LUNA, periodo: hoy, hoy: HOY, foco: 'falta', entregas: { repartidores: [reparto('Pedro Luna')] } }).texto).toBe('A Pedro Luna le queda 1 pedido por entregar hoy (17/03).')
    expect(E.miDia({ persona: LUNA, propio: true, periodo: hoy, hoy: HOY, foco: 'falta', entregas: { repartidores: [reparto('Pedro Luna', { pendientes: 0 })] } }).texto).toBe('No te queda nada por entregar hoy (17/03).')
    expect(E.miDia({ persona: LUNA, periodo: hoy, hoy: HOY, entregas: { repartidores: [] } }).texto).toBe('Pedro Luna, hoy (17/03): sin pedidos para repartir.')
  })

  it('quien no tiene recorrido propio recibe un ejemplo del equipo', () => {
    expect(E.sinPropio([LUNA, VERA], 'el día de', 'un recorrido propio').texto).toBe('No tenés un recorrido propio. Decime de quién: «el día de Ciro Vera».')
    expect(E.sinPropio([], 'la zona de', 'una zona propia').texto).toBe('No tenés una zona propia. Decime de quién: «la zona de …».')
    expect(E.deAUna().resultado).toBe('rechazado')
  })
})
