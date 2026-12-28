// Pruebas de `asistente-voz` con una base y un programa de voz de mentira, y datos inventados. Correr:
//   node --test supabase/functions/asistente-voz/atender.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { leerCuerpo } from '../_compartido/cuerpo.ts'
import { crearAtencion, MAX_BYTES } from './atender.mjs'
import { armarVocabulario, limpiarTexto, MAX_VOCABULARIO, pueblos } from './texto.mjs'

const EMP = '11111111-1111-4111-8111-111111111111'
const OTRA = '22222222-2222-4222-8222-222222222222'
const WEBM = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4])

function datos() {
  const persona = (id, rol, extra = {}) => ({ id, rol, id_empresa: EMP, activo: true, nombre: `Persona ${id}`, sistema: false, ...extra })
  return {
    perfiles: [
      persona('super', 'superadmin', { id_empresa: null }),
      persona('admin', 'admin'),
      persona('encargado', 'encargado'),
      persona('vendedor', 'vendedor', { nombre: 'Juan Paz' }),
      persona('repartidor', 'repartidor', { nombre: 'Martín Vera' }),
      persona('otro', 'vendedor', { nombre: 'Daniel Medina', id_empresa: OTRA }),
      persona('baja', 'vendedor', { nombre: 'Nora Gil', activo: false }),
      persona('marketing', 'marketing'),
      persona('deposito', 'deposito'),
      persona('suelto', 'vendedor', { id_empresa: null }),
    ],
    empresas: [{ id: EMP, activo: true, asistente: true }, { id: OTRA, activo: true, asistente: true }],
    zonas: [
      { id: 'z1', id_empresa: EMP, nombre: 'LAS VARAS 1' },
      { id: 'z2', id_empresa: EMP, nombre: 'EL QUEBRACHAL 1' },
      { id: 'z3', id_empresa: EMP, nombre: 'EL QUEBRACHAL 2' },
      { id: 'z4', id_empresa: OTRA, nombre: 'PUEBLO AJENO' },
    ],
    clientes: [
      { id_zona: 'z1', id_empresa: EMP, archivado_ts: null },
      ...Array.from({ length: 1500 }, (_, i) => ({ id_zona: i % 2 ? 'z2' : 'z3', id_empresa: EMP, archivado_ts: null })),
      { id_zona: 'z4', id_empresa: OTRA, archivado_ts: null },
    ],
  }
}

/** Lo justo de supabase-js: filtra las filas de la tabla y corta como PostgREST. */
function fabricaDeClientes(base, fallaEn = null) {
  return (_url, _llave, opciones) => {
    const token = opciones?.global?.headers?.Authorization?.replace('Bearer ', '')
    return {
      auth: { getUser: async () => ({ data: { user: base.perfiles.some((p) => p.id === token) ? { id: token } : null } }) },
      from(tabla) {
        const filtros = []
        const filas = () => (base[tabla] ?? []).filter((f) => filtros.every((pasa) => pasa(f)))
        const contestar = (data) => Promise.resolve(tabla === fallaEn ? { data: null, error: { code: '42P01' } } : { data, error: null })
        const q = {
          select: () => q,
          order: () => q,
          eq: (c, v) => (filtros.push((f) => f[c] === v), q),
          in: (c, v) => (filtros.push((f) => v.includes(f[c])), q),
          is: (c, v) => (filtros.push((f) => (f[c] ?? null) === v), q),
          not: (c, _op, v) => (filtros.push((f) => (f[c] ?? null) !== v), q),
          range: (a, b) => contestar(filas().slice(a, Math.min(b + 1, a + 1000))),
          maybeSingle: () => contestar(filas()[0] ?? null),
        }
        return q
      },
    }
  }
}

function armar({ base = datos(), voz = () => Response.json({ texto: 'cuánto vendí hoy' }), fallaEn = null } = {}) {
  const pedidos = []
  const atender = crearAtencion({
    crearCliente: fabricaDeClientes(base, fallaEn),
    leerCuerpo,
    env: (n) => ({ SUPABASE_URL: 'http://base', SUPABASE_ANON_KEY: 'a', SUPABASE_SERVICE_ROLE_KEY: 's', VOZ_URL: 'http://voz-falsa' })[n],
    pedir: async (url, opciones) => { pedidos.push({ url, ...opciones }); return voz(url, opciones) },
  })
  const llamar = async ({ quien = 'vendedor', cuerpo = WEBM, tipo = 'audio/webm;codecs=opus', consulta = '', metodo = 'POST' } = {}) => {
    const r = await atender(new Request(`http://f/asistente-voz${consulta}`, {
      method: metodo,
      headers: { 'content-type': tipo, ...(quien ? { authorization: `Bearer ${quien}` } : {}) },
      body: metodo === 'POST' ? cuerpo : undefined,
    }))
    const texto = await r.text()
    return { status: r.status, cors: r.headers.get('access-control-allow-origin'), ...(texto.startsWith('{') ? JSON.parse(texto) : { texto }) }
  }
  const vocabulario = (i = 0) => decodeURIComponent(pedidos[i].headers['X-Voz-Vocabulario'])
  return { llamar, pedidos, vocabulario }
}

test('sin sesión: 401 y el audio no llega al programa de voz', async () => {
  const { llamar, pedidos } = armar()
  for (const quien of [null, 'no-existe']) {
    const r = await llamar({ quien })
    assert.deepEqual([r.status, r.error, r.cors], [401, 'sin-sesion', '*'])
  }
  assert.equal(pedidos.length, 0)
})

test('quién puede: con la empresa encendida, los cuatro roles; con la empresa apagada, solo el superadmin', async () => {
  const prendida = armar()
  for (const quien of ['super', 'admin', 'encargado', 'vendedor', 'repartidor']) {
    assert.equal((await prendida.llamar({ quien })).status, 200, quien)
  }
  for (const quien of ['marketing', 'deposito', 'baja', 'suelto']) {
    const r = await prendida.llamar({ quien })
    assert.deepEqual([r.status, r.error], [403, 'sin-permiso'], quien)
  }
  for (const cambio of [{ asistente: false }, { activo: false }, { asistente: null }]) {
    const base = datos()
    Object.assign(base.empresas[0], cambio)
    const { llamar } = armar({ base })
    for (const quien of ['admin', 'encargado', 'vendedor', 'repartidor']) assert.equal((await llamar({ quien })).status, 403, quien)
    assert.equal((await llamar({ quien: 'super' })).status, 200)
  }
})

test('el vocabulario sale de la empresa del token: pueblos por cantidad de comercios y nombres de pila', async () => {
  const { llamar, pedidos, vocabulario } = armar()
  await llamar({ quien: 'admin', consulta: `?empresa=${OTRA}` }) // un admin no puede pedir otra
  // Más de 1.000 comercios: se leen de a tandas, y los dos «Quebrachal» son un solo pueblo.
  assert.match(vocabulario(), / Repartidores y vendedores: Juan, Martín\. Localidades: El Quebrachal, Las Varas\.$/)
  assert.equal(pedidos[0].url, 'http://voz-falsa/transcribir')
  assert.equal(pedidos[0].headers['X-Voz-Persona'], 'admin')
  assert.equal(pedidos[0].headers['X-Voz-Por-Minuto'], '10')
  assert.equal(pedidos[0].headers['X-Voz-Max-Segundos'], '31')
  assert.ok(Number(pedidos[0].headers['X-Voz-Max-Delante']) > 0)
  assert.deepEqual([...pedidos[0].body], [...WEBM])

  await llamar({ quien: 'super', consulta: `?empresa=${OTRA}` })
  assert.match(vocabulario(1), / Repartidores y vendedores: Daniel\. Localidades: Pueblo Ajeno\.$/)
  await llamar({ quien: 'super', consulta: '?empresa=cualquier-cosa' }) // sin empresa propia: sin vocabulario
  assert.equal(vocabulario(2), '')
})

test('a vendedor y repartidor los orientan sus frases, sin nombres ni pueblos', async () => {
  const { llamar, vocabulario } = armar()
  await llamar()
  await llamar({ quien: 'repartidor' })
  assert.match(vocabulario(0), /¿Cuánto vendí hoy\?/)
  assert.match(vocabulario(1), /¿Cuántas entregas me quedan\?/)
  for (const i of [0, 1]) assert.doesNotMatch(vocabulario(i), /Juan|Martín|Quebrachal/)
})

test('si el vocabulario falla, el audio se transcribe igual', async () => {
  const { llamar, vocabulario } = armar({ fallaEn: 'zonas' })
  const r = await llamar({ quien: 'admin' })
  assert.deepEqual([r.status, r.texto, vocabulario()], [200, 'cuánto vendí hoy', ''])
})

test('tipos, vacío y tamaño', async () => {
  const { llamar, pedidos } = armar()
  const casos = [
    [{ tipo: 'text/plain' }, 415, 'fallo'],
    [{ tipo: 'application/json' }, 415, 'fallo'],
    [{ cuerpo: new TextEncoder().encode('#EXTM3U\nfile:///etc/passwd') }, 415, 'fallo'],
    [{ cuerpo: new Uint8Array(0) }, 400, 'vacio'],
    [{ cuerpo: new Uint8Array(MAX_BYTES + 1) }, 413, 'largo'],
    [{ metodo: 'GET' }, 405, 'fallo'],
  ]
  for (const [pedido, status, error] of casos) {
    const r = await llamar(pedido)
    assert.deepEqual([r.status, r.error], [status, error], JSON.stringify({ ...pedido, cuerpo: pedido.cuerpo?.length }))
  }
  assert.equal(pedidos.length, 0)
  for (const [tipo, cabeza] of [['audio/ogg', [...Buffer.from('OggS....')]], ['audio/mp4', [...Buffer.from('....ftypisom')]]]) {
    assert.equal((await llamar({ tipo, cuerpo: new Uint8Array(cabeza) })).status, 200, tipo)
  }
})

test('lo que contesta el programa de voz se traduce a un código corto', async () => {
  const responde = (status) => () => Response.json({ error: 'x' }, { status })
  const lanza = (name) => () => { throw Object.assign(new Error('x'), { name }) }
  const casos = [
    [responde(429), 429, 'demasiados'], [responde(503), 503, 'ocupado'], [responde(413), 413, 'largo'],
    [responde(422), 500, 'fallo'], [responde(504), 500, 'fallo'],
    [lanza('TimeoutError'), 503, 'ocupado'], [lanza('TypeError'), 500, 'fallo'],
  ]
  for (const [voz, status, error] of casos) {
    const r = await armar({ voz }).llamar()
    assert.deepEqual([r.status, r.error], [status, error])
  }
})

test('lo que Whisper inventa con el silencio se descarta', () => {
  for (const inventado of [
    '[AUDIO_EN_BLANCO]', '[SILENCIO]', '[SILENCIA] [SILENCIA]', '[Silencio de la cámara]', '(música)', '♪♪',
    'Subtítulos realizados por la comunidad de Amara.org', 'Subtítulos por la Iglesia de Jesucristo de los Santos de los Últimos días.',
    'Más información www.alimentos.example', '[Ruido de venta]', '¡Gracias por ver el video!', 'Gracias.', '¡Suscríbete!', '', '  .  ',
    'Consulta de una distribuidora de alimentos de Salta sobre ventas, pedidos.',
  ]) assert.equal(limpiarTexto(inventado), '', inventado)
  for (const dicho of ['cuánto vendí hoy', 'Sí.', 'No, gracias.', 'Pedido 11.677', 'Asigná los de El Quebrachal.', 'Mostrame los repartidores y vendedores']) {
    assert.equal(limpiarTexto(dicho), dicho)
  }
  assert.equal(limpiarTexto('¿Cuánto vendí hoy? Gracias por ver el video.'), '¿Cuánto vendí hoy?')
})

test('la respuesta llega limpia', async () => {
  const r = await armar({ voz: () => Response.json({ texto: '[SILENCIO]' }) }).llamar()
  assert.deepEqual([r.status, r.texto], [200, ''])
})

test('el vocabulario no pasa del tope ni corta palabras', () => {
  const muchos = Array.from({ length: 200 }, (_, i) => `Pueblo Inventado ${String.fromCharCode(65 + (i % 26))}${i}`)
  const texto = armarVocabulario(muchos, ['Juan Paz', 'Juan Vera', 'Martín Vera'])
  assert.ok(texto.length <= MAX_VOCABULARIO)
  assert.match(texto, / Repartidores y vendedores: Juan, Martín\. Localidades: Pueblo Inventado A0, .*\d\.$/)
  assert.deepEqual(pueblos([{ id: 'a', nombre: ' PAMPA  DE LOS TOROS 2 ' }, { id: 'b', nombre: '7' }], []), ['Pampa de los Toros'])
})

test('nada de lo dicho ni de los nombres queda en el registro', async (t) => {
  const registro = []
  for (const metodo of ['log', 'warn', 'error', 'info']) t.mock.method(console, metodo, (...a) => registro.push(a.join(' ')))
  await armar().llamar()
  await armar({ fallaEn: 'zonas' }).llamar()
  await armar({ voz: () => Response.json({ error: 'x' }, { status: 500 }) }).llamar()
  assert.ok(registro.length > 0)
  assert.doesNotMatch(registro.join('\n'), /Juan|Martín|Quebrachal|vendí/)
})

test('con silencio Whisper escribe «¿Qué?»: solo eso no se manda, dentro de una frase sí', () => {
  assert.equal(limpiarTexto('¿Qué?'), '')
  assert.equal(limpiarTexto('¿Qué me falta visitar?'), '¿Qué me falta visitar?')
})

test('«mostrame los» mal oído se arregla, y otro «menos» queda como está', () => {
  for (const oido of ['Mostrá menos pedidos del Quebrachal.', 'Mostra menos pedidos del Quebrachal.', 'Mostramenos pedidos del Quebrachal.', 'Mostramen los pedidos del Quebrachal.']) {
    assert.equal(limpiarTexto(oido), 'Mostrame los pedidos del Quebrachal.', oido)
  }
  for (const dicho of ['Mostrame los de Gaona menos el 677.', '¿Cuál es el producto menos vendido?', 'Todos menos Gaona.', 'Mostrame menos.']) {
    assert.equal(limpiarTexto(dicho), dicho)
  }
})
