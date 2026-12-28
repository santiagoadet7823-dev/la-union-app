// Los dos textos de `asistente-voz`: el vocabulario que orienta a Whisper y la limpieza de lo que escribe.

// Con el texto fijo del programa de voz tiene que entrar en lo que mira Whisper (unos 224 tokens). Si se pasa, Whisper
// descarta el comienzo, que es ese texto fijo.
export const MAX_VOCABULARIO = 540
const MAX_NOMBRES = 20
const CONECTORES = new Set(['de', 'del', 'el', 'la', 'las', 'los', 'y'])

/** Las zonas vienen en mayúsculas: «PAMPA DE LOS TOROS» queda «Pampa de los Toros». */
function enTitulo(texto) {
  if (texto !== texto.toLocaleUpperCase('es')) return texto
  return texto.toLocaleLowerCase('es').split(' ')
    .map((p, i) => (i > 0 && CONECTORES.has(p) ? p : p.charAt(0).toLocaleUpperCase('es') + p.slice(1)))
    .join(' ')
}

/**
 * Los pueblos, de más a menos comercios. El pueblo es el nombre de la zona sin el número final, igual que en
 * `asistente_pueblos` (db/131).
 */
export function pueblos(zonas, clientes) {
  const porZona = new Map()
  for (const c of clientes) porZona.set(c.id_zona, (porZona.get(c.id_zona) ?? 0) + 1)
  const juntos = new Map()
  for (const z of zonas) {
    const nombre = String(z.nombre ?? '').replace(/\s+/g, ' ').trim().replace(/\s*\d+$/, '')
    if (!nombre) continue
    const clave = nombre.toLocaleLowerCase('es')
    const p = juntos.get(clave) ?? { nombre: enTitulo(nombre), comercios: 0 }
    p.comercios += porZona.get(z.id) ?? 0
    juntos.set(clave, p)
  }
  return [...juntos.values()].sort((a, b) => b.comercios - a.comercios || a.nombre.localeCompare(b.nombre, 'es')).map((p) => p.nombre)
}

// Lo que más pide cada uno, con sus palabras. Sin esto, «cuánto vendí hoy» salió «cuánto han de ellos».
const DE_LO_PROPIO = {
  vendedor: '¿Cuánto vendí hoy? ¿Cuánto vendí esta semana? Mi día. ¿Cómo vengo? ¿Qué me falta visitar? Precio de la yerba. Pedido 677. Lo más vendido.',
  repartidor: '¿Cuántas entregas me quedan? Mi día. ¿Qué me falta entregar? Pedido 677.',
}
const DE_QUIEN_SUPERVISA = 'Ventas de hoy. ¿Quién está en la calle? Asigná los de. Sacá el pedido 677.'

/** Vendedor y repartidor consultan sólo lo suyo: no nombran a nadie ni piden por pueblo. */
export const soloFrases = (rol) => DE_LO_PROPIO[rol] ?? null

/** Las frases, los nombres de pila y tantos pueblos como entren. Nunca se corta una palabra al medio. */
export function armarVocabulario(listaPueblos, nombresCompletos) {
  const pila = [...new Set(nombresCompletos.map((n) => String(n ?? '').trim().split(/\s+/)[0]).filter((n) => n.length > 1))]
    .slice(0, MAX_NOMBRES).map(enTitulo)
  let texto = DE_QUIEN_SUPERVISA
  const agregar = (rotulo, lista) => {
    const elegidos = []
    const armar = (items) => `${texto}${texto ? ' ' : ''}${rotulo}: ${items.join(', ')}.`
    for (const item of lista) {
      if (armar([...elegidos, item]).length > MAX_VOCABULARIO) break
      elegidos.push(item)
    }
    if (elegidos.length) texto = armar(elegidos)
  }
  agregar('Repartidores y vendedores', pila)
  agregar('Localidades', listaPueblos)
  return texto
}

// Con silencio o ruido Whisper escribe anotaciones entre corchetes («[SILENCIO]», «[AUDIO_EN_BLANCO]»)...
const ANOTACION = /\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|[♪♫]+/g
// ...o frases de subtítulos de video (con vocabulario y silencio se probó «Subtítulos por la Iglesia de Jesucristo…» y
// «…por la comunidad de Amara.org»), y a veces repite el texto con el que se lo orienta. Nada de esto pide nadie.
const INVENTADA = /\b(subtitul\w*|amara org|www|gracias por ver|suscri(bete|banse|bite)|distribuidora de alimentos)\b/
// Estas solo se descartan si son TODO lo que salió. «sí» y «no» no están: contestan preguntas del asistente.
const SOLAS = new Set(['que', 'gracias', 'muchas gracias', 'chau', 'adios', 'you', 'hasta la proxima'])

// «Mostrame los pedidos» sale «Mostrá menos pedidos» o «Mostramen los pedidos», 8 de cada 10 veces con la voz de prueba y
// aunque el vocabulario traiga la frase. Nadie pide que le muestren menos.
const arreglarMostrame = (t) => t.replace(/\b(mostr)[aá]\s*menos\b/gi, '$1ame los').replace(/\b(mostr)[aá]men\b/gi, '$1ame')

const normal = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** Lo que escribió Whisper sin lo que inventa. Vacío si no había nada dicho. */
export function limpiarTexto(crudo) {
  const texto = arreglarMostrame(String(crudo ?? ''))
    .replace(ANOTACION, ' ')
    .split(/(?<=[.!?…])\s+/)
    .filter((frase) => !INVENTADA.test(normal(frase)))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
  const clave = normal(texto)
  return !clave || SOLAS.has(clave) ? '' : texto
}
