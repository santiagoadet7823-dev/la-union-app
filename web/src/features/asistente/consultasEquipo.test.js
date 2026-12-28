/**
 * LAS FRASES DEL EQUIPO Y DE LAS ZONAS (parte 3): las que se contestan, las que tienen que seguir como
 * estaban y las que son de Reparto del día. Personas, zonas y comercios inventados (el repo es público).
 */
import { describe, expect, it } from 'vitest'
import { entenderConsulta } from './consultas'
import { corregirEquipo, leerMetros } from './consultasEquipo'

const HOY = '2027-03-17' // miércoles
const PERSONAS = [
  { id: 'v-paz', nombre: 'Juan Paz', rol: 'vendedor' },
  { id: 'v-per', nombre: 'Juan Pérez', rol: 'vendedor' },
  { id: 'v-agu', nombre: 'Ciro Vera', rol: 'vendedor' },
  { id: 'v-orl', nombre: 'Bruno Sosa', rol: 'vendedor' },
  { id: 'v-mar', nombre: 'Marta Ríos', rol: 'encargado' },
  { id: 'r-ped', nombre: 'Pedro Luna', rol: 'repartidor' },
  { id: 'v-mer', nombre: 'Dante Mercadito', rol: 'vendedor' },
]
const de = (frase, extra) => entenderConsulta(frase, { hoy: HOY, personas: PERSONAS, ...extra })
const enReparto = (frase) => de(frase, { enReparto: true })

describe('quién está en la calle', () => {
  it.each([
    'quién está en la calle',
    'quién está trabajando ahora',
    'dónde andan los vendedores',
    'quién está reportando',
    'estado del equipo',
    'los repartidores estan reportando?',
    'quien esta activo',
    'cuántos están en la calle',
    'quien esta trabajndo ahora',
  ])('«%s»', (frase) => {
    expect(de(frase)).toMatchObject({ tipo: 'en_calle', buscado: '', persona: null, periodo: null })
  })

  it.each(['dónde está Bruno', 'donde anda bruno sosa', 'bruno esta en la calle?'])('«%s» → de una persona', (frase) => {
    expect(de(frase)).toMatchObject({ tipo: 'en_calle', buscado: '', persona: { id: 'v-orl' } })
  })

  it('con dos que se llaman igual quedan las dos, y a quien no está se lo deja como no entendido', () => {
    expect(de('dónde está Juan').personas.map((p) => p.id)).toEqual(['v-paz', 'v-per'])
    expect(de('dónde está Ramiro')).toMatchObject({ tipo: 'en_calle', buscado: 'Ramiro', persona: null })
  })

  it.each(['donde esta', 'donde esta el kiosco sol', 'donde esta el pedido 10615', 'pedidos en la calle'])('«%s» no pregunta por la gente', (frase) => {
    expect(de(frase)?.tipo).not.toBe('en_calle')
  })
})

describe('avisos', () => {
  it.each([
    ['avisos de hoy', 'hoy', null],
    ['alertas de la semana', 'semana', null],
    ['quién no reportó hoy', 'hoy', 'sin_reportar'],
    ['quién estuvo quieto ayer', 'ayer', 'quieto'],
    ['hay avisos', null, null],
    ['quien apago el celular esta semana', 'semana', 'sin_reportar'],
    ['alguien estuvo quieto mucho tiempo ayer', 'ayer', 'quieto'],
    ['alertas del equipo del mes', 'mes', null],
    ['quien no reporto ubicacion hoy', 'hoy', 'sin_reportar'],
    ['hubo avisos hoy', 'hoy', null],
    ['quien dejo de reportar', null, 'sin_reportar'],
    ['viajes sin declarar', null, 'transporte_sin_declarar'],
    ['quien no mando ubicacion', null, 'sin_reportar'],
    ['avizos de hoy', 'hoy', null],
  ])('«%s» → %s, %s', (frase, clave, aviso) => {
    const c = de(frase)
    expect(c).toMatchObject({ tipo: 'avisos', buscado: '', aviso })
    expect(c.periodo?.clave || null).toBe(clave)
  })
})

describe('visitas', () => {
  it.each([
    ['cuántas visitas hoy', 'hoy'],
    ['visitas por vendedor', 'hoy'],
    ['efectividad', 'hoy'],
    ['quien hizo mas visitas', 'hoy'],
    ['cuántas visitas hicimos esta semana', 'semana'],
    ['efectibidad de ayer', 'ayer'],
    ['bisitas de hoy', 'hoy'],
  ])('«%s» → visitas, %s', (frase, clave) => {
    expect(de(frase)).toMatchObject({ tipo: 'visitas', buscado: '', periodo: { clave }, sinPedido: false })
  })

  it('de una persona, y las que terminaron sin pedido', () => {
    expect(de('visitas de Bruno ayer')).toMatchObject({ tipo: 'visitas', persona: { id: 'v-orl' }, periodo: { clave: 'ayer' } })
    expect(de('visitas sin pedido')).toMatchObject({ tipo: 'visitas', sinPedido: true, buscado: '' })
  })

  it('las que quedan no son mercadería', () => {
    expect(de('cuantas visitas quedan')).toMatchObject({ tipo: 'visitas', buscado: 'quedan' })
    expect(de('cuanta coca queda')).toMatchObject({ tipo: 'sin_dato', dato: 'stock' })
  })

  it('las de un comercio no se contestan con las del equipo', () => {
    expect(de('visitas al kiosco sol')).toBeNull()
  })
})

describe('rendimiento', () => {
  it.each([
    ['cómo viene Bruno', 'v-orl', 'semana'],
    ['Bruno está flojo?', 'v-orl', 'semana'],
    ['rendimiento de Bruno', 'v-orl', 'semana'],
    ['cómo le fue a Bruno la semana pasada', 'v-orl', 'semana_pasada'],
    ['como viene bruno este mes', 'v-orl', 'mes'],
    ['bruno anda flojo?', 'v-orl', 'semana'],
    ['ciro esta rindiendo menos?', 'v-agu', 'semana'],
    ['marta esta trabajando menos que antes?', 'v-mar', 'semana'],
    ['el rendimiento de ciro', 'v-agu', 'semana'],
    ['como va bruno este mes', 'v-orl', 'mes'],
    ['como viene ciro este mes', 'v-agu', 'mes'],
  ])('«%s» → de %s, %s', (frase, id, clave) => {
    expect(de(frase)).toMatchObject({ tipo: 'rendimiento', buscado: '', persona: { id }, periodo: { clave }, compara: false })
  })

  it.each([
    ['quién está flojo', 'semana'],
    ['cómo viene el equipo esta semana', 'semana'],
    ['quién bajó este mes', 'mes'],
    ['quien bajo las ventas este mes', 'mes'],
    ['como va el equipo', 'semana'],
    ['rendimineto del equipo', 'semana'],
    ['quien esta flojoo', 'semana'],
  ])('«%s» → del equipo, %s', (frase, clave) => {
    expect(de(frase)).toMatchObject({ tipo: 'rendimiento', buscado: '', persona: null, periodo: { clave } })
  })

  it('alguien que no está no se contesta con el equipo', () => {
    expect(de('como viene Ramiro')).toMatchObject({ tipo: 'rendimiento', buscado: 'Ramiro' })
    expect(de('como viene Juan').personas).toHaveLength(2)
  })

  it.each(['como viene', 'como va el mes', 'como va', 'como viene el pedido 677'])('«%s» no dice de quién', (frase) => {
    expect(de(frase)?.tipo).not.toBe('rendimiento')
  })
})

describe('control de dónde se toman los pedidos', () => {
  it.each([
    'desde dónde toma los pedidos Bruno',
    'Bruno va de verdad a los comercios?',
    'controlame las visitas de Bruno',
    'sospecho que bruno no visita a los clientes',
    'Bruno sosa cuantos pedidos lejos del comercio tomo esta semana',
  ])('«%s»', (frase) => {
    expect(de(frase)).toMatchObject({ tipo: 'control', buscado: '', persona: { id: 'v-orl' }, foco: 'lejos', periodo: { clave: 'semana' } })
  })

  it.each([
    'quién toma pedidos lejos del comercio',
    'quien toma pedidos lejos del cliente',
    'algun vendedor esta cargando pedidos sin ir',
  ])('«%s» → de todo el equipo', (frase) => {
    expect(de(frase)).toMatchObject({ tipo: 'control', buscado: '', persona: null, foco: 'lejos' })
  })

  it('la distancia dicha se guarda y no sobra', () => {
    expect(de('cuántos pedidos a más de 150 metros tomó Bruno esta semana')).toMatchObject({ tipo: 'control', metros: 150, buscado: '', persona: { id: 'v-orl' } })
    expect(de('cuántos pedidos a más de 150 mt tomó Bruno')).toMatchObject({ tipo: 'control', metros: 150, buscado: '' })
    expect(de('Dante mercadito cuántos pedidos a más de 150mt')).toMatchObject({ tipo: 'control', metros: 150, buscado: '', persona: { id: 'v-mer' } })
    expect(de('Cuántos pedidos a más de 150 mt tomo Dante mercadito está semana')).toMatchObject({ tipo: 'control', persona: { id: 'v-mer' }, periodo: { clave: 'semana' } })
    expect(de('pedidos a mas de 1 km')).toMatchObject({ tipo: 'control', metros: 1000, foco: 'lejos' })
  })

  it('km y horas', () => {
    expect(de('cuántos km hizo Bruno')).toMatchObject({ tipo: 'control', foco: 'km', buscado: '', persona: { id: 'v-orl' } })
    expect(de('cuántas horas estuvo en la calle Bruno')).toMatchObject({ tipo: 'control', foco: 'horas', buscado: '' })
    expect(de('recorrido de bruno ayer')).toMatchObject({ tipo: 'control', foco: 'km', periodo: { clave: 'ayer' } })
  })

  it('lee la distancia pegada, separada o en kilómetros', () => {
    expect(leerMetros(['150mt'])).toEqual({ n: 150, indices: [0] })
    expect(leerMetros(['200', 'metros'])).toEqual({ n: 200, indices: [0, 1] })
    expect(leerMetros(['2', 'km'])).toEqual({ n: 2000, indices: [0, 1] })
    expect(leerMetros(['mas', 'de', '150'])).toEqual({ n: 150, indices: [2] })
    expect(leerMetros(['pedido', '677'])).toEqual({ n: null, indices: [] })
  })
})

describe('zonas', () => {
  it.each(['análisis de zonas', 'analicis de zonas', 'qué zona vende menos', 'resumen de zonas', 'que zona vende mas', 'como vienen las zonas'])(
    '«%s» → todas', (frase) => {
      expect(de(frase)).toMatchObject({ tipo: 'zonas', buscado: '', persona: null, periodo: null })
    },
  )

  it.each([
    ['zona 26', '26'],
    ['zona Los Álamos', 'Álamos'],
    ['analisis de la zona 26', '26'],
    ['ventas de la zona 3', '3'],
    ['zona Las Pircas 2', 'Pircas 2'],
    ['zona Don Tito', 'Don Tito'],
    ['cuantos comercios tiene la zona 4', '4'],
  ])('«%s» → la zona «%s»', (frase, buscado) => {
    expect(de(frase)).toMatchObject({ tipo: 'zonas', buscado })
  })

  it('«este mes» es un período y «zona Este», un nombre', () => {
    expect(de('análisis de zonas este mes')).toMatchObject({ tipo: 'zonas', buscado: '', periodo: { clave: 'mes' } })
    expect(de('zona este')).toMatchObject({ tipo: 'zonas', buscado: 'este' })
  })

  it('de quién es, la de alguien, la propia y el período dicho', () => {
    expect(de('de quién es la zona 3')).toMatchObject({ tipo: 'zonas', foco: 'vendedor', buscado: '3' })
    expect(de('la zona de Bruno')).toMatchObject({ tipo: 'zonas', persona: { id: 'v-orl' }, buscado: 'Bruno', palabrasPersona: ['bruno'] })
    expect(de('zonas de juan').personas).toHaveLength(2)
    expect(de('mi zona')).toMatchObject({ tipo: 'zonas', propio: true, buscado: '' })
    expect(de('análisis de zonas del mes').periodo).toMatchObject({ clave: 'mes' })
    expect(de('que zona vende menos').orden).toBe('menos')
    expect(de('las peores zonas')).toMatchObject({ tipo: 'zonas', orden: 'menos', buscado: '' })
    expect(de('las mejores zonas')).toMatchObject({ tipo: 'zonas', orden: 'mas', buscado: '' })
    // Lo que no sabe ordenar lo dice: no contesta al revés.
    expect(de('la zona mas floja')).toMatchObject({ buscado: 'floja' })
  })

  it.each([
    'que zona conviene pasar a whatsapp',
    'cuanto ahorro si paso la zona de bruno a whatsapp',
    'que zonas son mas caras',
    'que zona da perdida',
    'como bajo los costos de los vendedores',
    'asignale la zona 3 a bruno',
  ])('«%s» no es una consulta', (frase) => {
    expect(de(frase)).toBeNull()
  })
})

describe('entregas', () => {
  it.each([
    ['cómo viene el reparto', 'hoy', null],
    ['como viene el reparto hoy', 'hoy', null],
    ['cuantos pedidos entrego el repartidor hoy', 'hoy', null],
    ['qué quedó sin entregar esta semana', 'semana', 'sin_entregar'],
    ['que pedidos quedaron sin entregar esta semana', 'semana', 'sin_entregar'],
    ['cuantos no se entregaron ayer', 'ayer', 'sin_entregar'],
    ['entregas sin foto del mes', 'mes', 'sin_foto'],
    ['cuantas entregas sin foto del comprobante hubo este mes', 'mes', 'sin_foto'],
    ['entregas con faltante esta semana', 'semana', 'faltante'],
    ['entrgas de ayer', 'ayer', null],
  ])('«%s» → entregas, %s, %s', (frase, clave, foco) => {
    expect(de(frase)).toMatchObject({ tipo: 'entregas', buscado: '', periodo: { clave }, foco })
  })

  it('de un repartidor', () => {
    expect(de('cuántas entregas hizo Pedro ayer')).toMatchObject({ tipo: 'entregas', persona: { id: 'r-ped' }, buscado: '' })
    expect(de('cuanto entrego el repartidor pedro la semana pasada')).toMatchObject({ persona: { id: 'r-ped' }, periodo: { clave: 'semana_pasada' } })
    expect(de('cuantas entregas hizo bruno ayer')).toMatchObject({ tipo: 'entregas', persona: { id: 'v-orl' } })
  })

  it.each(['lo que quedó sin entregar', 'que quedo sin entregar', 'los atrasados', 'ya se entregó el 845'])('«%s» no es de entregas', (frase) => {
    expect(de(frase)?.tipo).not.toBe('entregas')
  })
})

describe('incidentes', () => {
  it.each([
    ['hubo incidentes esta semana', 'semana', false],
    ['novedades del reparto', 'semana', false],
    ['problemas en las entregas', 'semana', false],
    ['hubo incidentes graves esta semana', 'semana', true],
    ['que novedades tuvo el reparto hoy', 'hoy', false],
    ['algun problema grave en las entregas de ayer', 'ayer', true],
    ['hubo roturas o rechazos este mes', 'mes', false],
    ['insidentes de la semana', 'semana', false],
  ])('«%s» → %s, graves: %s', (frase, clave, soloGraves) => {
    expect(de(frase)).toMatchObject({ tipo: 'incidentes', buscado: '', periodo: { clave }, soloGraves })
  })

  it('de un repartidor', () => {
    expect(de('incidentes graves de Pedro')).toMatchObject({ tipo: 'incidentes', persona: { id: 'r-ped' }, soloGraves: true })
    expect(de('que incidentes tuvo ramiro')).toMatchObject({ tipo: 'incidentes', buscado: 'ramiro' })
  })
})

describe('el día de una persona', () => {
  it.each([
    ['cómo va Bruno hoy', null],
    ['el día de Bruno', null],
    ['qué le falta a Bruno', 'falta'],
    ['como va Bruno', null],
    ['como anda bruno', null],
    ['el dia de bruno ayer', null],
  ])('«%s»', (frase, foco) => {
    expect(de(frase)).toMatchObject({ tipo: 'mi_dia', persona: { id: 'v-orl' }, buscado: '', foco, propio: false })
  })

  it.each(['mi día', 'mi jornada', 'como va mi dia', 'qué me falta'])('«%s» → la propia', (frase) => {
    expect(de(frase)).toMatchObject({ tipo: 'mi_dia', propio: true, buscado: '', persona: null })
  })

  it('pedir la pantalla o las de sin visitar siguen como estaban', () => {
    expect(de('llevame a mi jornada')).toBeNull()
    expect(de('que me falta visitar')).toMatchObject({ tipo: 'sin_visitar' })
    expect(de('que le falta visitar a marta')).toMatchObject({ tipo: 'sin_visitar', persona: { id: 'v-mar' } })
    expect(de('el dia de ayer')).toBeNull()
  })

  it('quien no está, o dos a la vez', () => {
    expect(de('cómo va Ramiro')).toMatchObject({ tipo: 'mi_dia', buscado: 'Ramiro' })
    expect(de('el día de Bruno y Marta')).toMatchObject({ varias: true })
  })
})

describe('lo de la parte 2 sigue contestando lo mismo', () => {
  it.each([
    ['como vamos hoy', 'ventas'],
    ['como venimos este mes', 'ventas'],
    ['como venimos con las ventas esta semana', 'ventas'],
    ['sin visitar', 'sin_visitar'],
    ['el primer pedido de hoy', 'primero'],
    ['a que hora arranca bruno', 'primero'],
    ['pedidos de bruno de hoy', 'ventas'],
    ['cuanto vendio bruno', 'ventas'],
    ['cuanto hizo bruno hoy', 'ventas'],
    ['quien vendio mas hoy', 'vendedores'],
    ['lo mas vendido', 'mas_vendido'],
    ['ventas de alisos', 'rubros'],
    ['pedidos de kiosco la zona', 'cliente'],
    ['sin comprar hace 30 dias', 'sin_comprar'],
    ['cuanto nos debe almacen don pepe', 'sin_dato'],
  ])('«%s» → %s', (frase, tipo) => {
    expect(de(frase).tipo).toBe(tipo)
  })

  it.each(['cuanto ganamos este mes', 'que margen deja la coca', 'hay coca', 'cuántos pedidos quedan', 'cuánto queda para la meta', 'contame un chiste', 'escribime un poema'])(
    '«%s» sigue sin ser una consulta', (frase) => {
      expect(de(frase)).toBeNull()
    },
  )
})

describe('en Reparto del día, lo del equipo sólo si es inequívoco', () => {
  it.each([
    'avisos',
    'quién no reportó hoy',
    'quién toma pedidos lejos del comercio',
    'cómo viene Bruno',
    'quién está flojo',
    'análisis de zonas',
    'analisis de la zona 26',
    'hubo incidentes esta semana',
    'quién está en la calle',
  ])('«%s» se contesta acá', (frase) => {
    expect(enReparto(frase)).not.toBeNull()
  })

  it.each([
    'zona 5',
    'zonas',
    'la zona de Bruno',
    'Pedro Luna',
    'Pedro',
    'cuántas visitas hoy',
    'cómo viene el reparto',
    'cómo va Bruno hoy',
    'mi día',
    'quién está trabajando ahora',
    'dónde está Bruno',
    'los que están en la calle',
    'qué quedó sin entregar esta semana',
    'lo que quedó sin entregar',
    'cómo viene Las Pircas',
    'mostrame la zona 11 y 12',
    'los de la zona norte',
    'sacá el 677, no entró',
    'asigná los de Las Pircas a Bruno',
  ])('«%s» va al motor', (frase) => {
    expect(enReparto(frase)).toBeNull()
  })
})

describe('errores de tipeo', () => {
  const conocidas = new Set(['mejor', 'entrega'])

  it('corrige las palabras del equipo y deja las conocidas', () => {
    expect(corregirEquipo(['avizos', 'nobedades', 'mejor', 'entrega', 'pircas'], conocidas)).toEqual(['avisos', 'novedades', 'mejor', 'entrega', 'pircas'])
  })
})

describe('otras formas de preguntar por el equipo', () => {
  it.each(['cómo está el equipo', 'como estan los vendedores'])('«%s» → quién está en la calle', (frase) => {
    expect(de(frase)).toMatchObject({ tipo: 'en_calle', buscado: '', persona: null })
  })

  it.each([['qué hizo Bruno hoy', 'hoy'], ['que hizo bruno ayer', 'ayer'], ['cómo está Bruno', 'hoy'], ['qué está haciendo Bruno', 'hoy']])('«%s» → su día', (frase, clave) => {
    expect(de(frase)).toMatchObject({ tipo: 'mi_dia', buscado: '', persona: { id: 'v-orl' }, periodo: { clave } })
  })

  it('«quién está parado» → avisos', () => {
    expect(de('quién está parado')).toMatchObject({ tipo: 'avisos', aviso: 'quieto', buscado: '' })
  })

  it.each(['cómo está el pedido 677', 'cómo está la zona 3', 'cómo está el kiosco Sol', 'qué hizo Ramiro hoy'])('«%s» no es el día de nadie', (frase) => {
    expect(de(frase)?.tipo).not.toBe('mi_dia')
  })
})
