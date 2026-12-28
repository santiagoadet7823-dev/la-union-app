/**
 * LAS PALABRAS DEL ASISTENTE (plan 59, etapa 1). Funciones puras: cómo se parte una frase, cuándo dos
 * nombres "son el mismo" y qué dice cada acción.
 */

export const sinAcentos = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '')
export const palabrasDe = (s) => sinAcentos(s).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)

const PALABRA = /_F\d+_|[0-9A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+|[.,;:!?¿¡()]/g

const CIFRAS = { cero: '0', uno: '1', dos: '2', tres: '3', cuatro: '4', cinco: '5', seis: '6', siete: '7', ocho: '8', nueve: '9' }
const cifra = (t) => (/^\d$/.test(t) ? t : Object.hasOwn(CIFRAS, t) ? CIFRAS[t] : null)

/**
 * `{ tokens: [{ t, orig, corte }], fechas, gritado }`. `corte` = venía después de un signo (una
 * negación no lo cruza). `gritado` = toda la frase en mayúsculas: ahí las mayúsculas no dicen nada.
 */
export function tokenizar(frase) {
  const fechas = []
  const texto = String(frase == null ? '' : frase)
    .replace(/(\d{1,3})\.(\d{3})(?!\d)/g, '$1$2') // "11.677"
    .replace(/(\d{1,3})\s+mil\s+(\d{3})(?!\d)/gi, '$1$2') // "11 mil 677"
    .replace(/(\d{1,2})\s*[/-]\s*(\d{1,2})(?:\s*[/-]\s*(\d{2,4}))?(?!\d)/g, (todo, d, m, a) => {
      if (+d < 1 || +d > 31 || +m < 1 || +m > 12) return todo
      fechas.push({ d: +d, m: +m, a: a ? (+a < 100 ? 2000 + +a : +a) : null })
      return ` _F${fechas.length - 1}_ `
    })
  const tokens = []
  let corte = false
  for (const orig of texto.match(PALABRA) || []) {
    if (/^[.,;:!?¿¡()]$/.test(orig)) { corte = true; continue }
    tokens.push({ t: orig[0] === '_' ? orig : sinAcentos(orig).toLowerCase(), orig, corte })
    corte = false
  }
  // Un número dictado cifra por cifra ("6, 7, 7" o "seis, siete, siete") es uno solo. Con menos de tres no se junta.
  const juntos = []
  for (let i = 0; i < tokens.length; i++) {
    let j = i
    while (j < tokens.length && cifra(tokens[j].t) != null) j++
    if (j - i >= 3) {
      const t = tokens.slice(i, j).map((x) => cifra(x.t)).join('')
      juntos.push({ t, orig: t, corte: tokens[i].corte })
      i = j - 1
    } else juntos.push(tokens[i])
  }
  const letras = sinAcentos(frase).replace(/[^A-Za-z]/g, '')
  return { tokens: juntos, fechas, gritado: letras.length > 3 && letras === letras.toUpperCase() }
}

/** Cómo suena en el norte argentino: sin letras dobles, sin h inicial, y s/z/c, b/v iguales. */
export const fonetica = (w) => w
  .replace(/(.)\1+/g, '$1')
  .replace(/^h/, '')
  .replace(/qu(?=[ei])/g, 'k')
  .replace(/c(?=[ei])/g, 's')
  .replace(/c(?!h)/g, 'k')
  .replace(/z/g, 's')
  .replace(/v/g, 'b')

/** Distancia de edición con letras cruzadas ("gaoan" está a 1 de "gaona"). */
export function distancia(a, b) {
  const filas = [Array.from({ length: b.length + 1 }, (_, j) => j)]
  for (let i = 1; i <= a.length; i++) {
    const fila = [i]
    for (let j = 1; j <= b.length; j++) {
      const igual = a[i - 1] === b[j - 1] ? 0 : 1
      let d = Math.min(filas[i - 1][j] + 1, fila[j - 1] + 1, filas[i - 1][j - 1] + igual)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, filas[i - 2][j - 2] + 1)
      fila.push(d)
    }
    filas.push(fila)
  }
  return filas[a.length][b.length]
}

/**
 * Cuánto se parece lo dicho a un nombre: 0 igual, 0,5 suena igual, 1 o 2 errores, null no es.
 * Los nombres cortos casi no admiten error: a "Gaona" no la puede activar "zona" ni "gana".
 */
export function parecido(dicho, nombre) {
  if (dicho === nombre) return 0
  if (/\d/.test(dicho) || /\d/.test(nombre)) return null
  const a = fonetica(dicho)
  const b = fonetica(nombre)
  if (a === b) return 0.5
  if (Math.min(a.length, b.length) < 5) return null
  if (b.length < 7 && a[0] !== b[0]) return null
  const tope = b.length >= 8 ? 2 : 1
  if (Math.abs(a.length - b.length) > tope) return null
  const d = distancia(a, b)
  return d <= tope ? d : null
}

export const lista = (s) => new Set(s.split(' '))

/** Palabras que no dicen nada solas: no se comparan con nombres ni se informan como no entendidas. */
export const RELLENO = lista(
  'a al ante de del el la los las un una unos unas que q y e o u en con para por pa favor porfa porfavor porfis che '
  + 'bueno buen buenas buenos hola gracias eh ahora entonces pues tambien ademas solo solamente nomas ya me te se le '
  + 'les lo mi tu su nos vos quiero queres quisiera queremos necesito necesitamos podes puede podria hay es son esta '
  + 'este estan tiene tienen tengo tenemos tenga tengan van va voy vamos ir hacer hace haceme pedido pedidos comercio '
  + 'comercios cliente clientes reparto camion camioneta dia fecha numero nro lista listado cual cuales cuanto '
  + 'cuantos cuantas donde quien como sean sea ser ocurra vayas vaya repartidor repartidores chofer ahi aca alla asi '
  + 'mismo tambien porque digo decime toca tocan lleva llevan mas sin no ni nunca tampoco jamas todavia quedo quedaron '
  + 'que porque cuando entro entra favorcito algo nada a ver esten',
)

export const PREGUNTAS = lista('cuanto cuantos cuantas cual cuales donde quien toca tocan tiene tienen lleva llevan')

/** Verbos y palabras de acción, por acción. */
export const VERBOS = {
  mostrar: lista('mostralo mostralos mostrame mostra mostrar mostranos muestra muestrame ver verlos veamos dame damelos tirame listame listar pasame fijate filtra filtrame filtrar traeme ensename'),
  seleccionar: lista('selecciona seleccioname seleccionar selecciones seleccionalos seleccionalo marca marcame marcar marcalos marcalo marques tilda tildame tildar tildalos tildalo tildes elegi elegir elegilos agarra agarrame agarralos'),
  descargar: lista('armalo armalos descarga descargar descargame descargalos descargalo descargala descargalas descargues descarguen imprimi imprimir imprimilos imprimime preparar preparame preparalos consolidado armame armar arma'),
  bajar: lista('baja bajar bajame bajalo bajalos bajala bajalas bajes bajen bajamelos'),
  asignar: lista('cargale cargales cargaselos cargalos dar manda mandar anota anotar pone poner asigna asignar asignale asignales asignalo asignalos asignalas asignaselo asignaselos asignaselas asignarlos asignes asignen reasigna reasignar reasignale reasignalos reasignalo pasale pasales pasaselo pasaselos pasalos pasalo pasar mandale mandaselo mandaselos mandalos mandalo anotale anotaselos ponele ponelos ponelo ponerle poneselos lleve lleven llevate daselos daselo reparta repartan dejalos dejalo dejar deja dejale'),
  sacar: lista('quitale quitales saquenle saca sacar sacalo sacalos sacala sacalas sacame sacale sacales saques saque saquen quita quitar quitalo quitalos quites quite retira retirar retiralo retiralos retires sacamos'),
  buscar: lista('busca buscar buscame buscalo abri abrir abrime abrilo ficha detalle'),
  anular: lista('anula anular anulalo anulalos anulame anules anule anulen borra borrar borralo borralos borrame borres borre borren elimina eliminar eliminalo eliminalos elimines elimine'),
  cancelar: lista('cancela cancelar cancelalo cancelalos canceles cancelen'),
  deshacer: lista('deshacer deshace deshacelo deshagas deshaga revertir reverti'),
  termine: lista('termine terminamos termino terminado preparado preparados preparada preparadas listo listos prepare preparamos armado armados'),
  confirmar: lista('confirma confirmar confirmo confirmado confirmes confirmalo confirme dale ok okey'),
}

export const CONFIRMA = new Set([
  'si', 'sii', 'dale', 'confirmar', 'confirmo', 'confirmado', 'confirma', 'confirmalo', 'ok', 'okey', 'si dale', 'dale si',
  'si confirmar', 'si confirmo', 'si confirma', 'dale confirmar', 'dale confirmado', 'si por favor',
])
export const CANCELA = new Set([
  'no', 'cancelar', 'cancela', 'cancelalo', 'dejalo', 'deja', 'mejor no', 'no gracias', 'no cancelar', 'no deja',
  'no dejalo', 'para', 'dejalo asi', 'no confirmar', 'olvidalo', 'no cancela', 'no cancelalo',
])
export const AYUDA = new Set([
  'ayuda', 'ayudame', 'help', 'que puedo decir', 'que puedo escribir', 'que te puedo pedir', 'como se usa', 'como funciona',
  'que haces', 'que sabes hacer', 'que podes hacer', 'que puedo hacer',
])

/* Las frases hechas se buscan en este orden: la más larga antes que la que la contiene. */
export const LIMPIAR = [
  'saca los filtros', 'sacar los filtros', 'sacame los filtros', 'saca el filtro', 'sacar el filtro', 'saca filtros',
  'sacar filtros', 'saca filtro', 'quita los filtros', 'quita el filtro', 'quitar filtros', 'quitar los filtros',
  'limpia los filtros', 'limpiar los filtros', 'limpiar filtros', 'limpia el filtro', 'sin filtros', 'borra los filtros',
  'borrar filtros', 'borrar los filtros',
]
export const VER_TODO = [
  'mostrame todos', 'mostrame todo', 'mostra todos', 'mostra todo', 'mostrar todos', 'mostrar todo', 'ver todos',
  'ver todo', 'todos de nuevo', 'volver a todos',
]
export const SACAR_REPARTIDOR = [
  'sacale el repartidor', 'sacales el repartidor', 'saca el repartidor', 'sacar el repartidor', 'sacale repartidor',
  'saca repartidor', 'quitale el repartidor', 'quitales el repartidor', 'quita el repartidor', 'quitar el repartidor',
  'sacale el chofer', 'saca el chofer',
]
export const CAMBIAR_REPARTIDOR = [
  'cambiale el repartidor', 'cambiales el repartidor', 'cambia el repartidor', 'cambiar el repartidor', 'cambialo de repartidor',
  'cambiale el chofer', 'cambia el chofer',
]
/** "El 677 no va": sacarlo, si la frase nombra un pedido. */
export const NO_VA = ['no va', 'no van', 'no sale', 'no salen', 'no salio', 'no salieron']
export const MOTIVOS_DICHOS = {
  no_entro: [
    'no entro en el camion', 'no entro al camion', 'no entraron en el camion', 'no entraron al camion', 'no entra en el camion',
    'no entra al camion', 'no entran en el camion', 'no cabe en el camion', 'no entro', 'no entraron', 'no entra', 'no entran',
    'no cabe', 'no caben', 'no cabia', 'no cabian', 'no cupo', 'no habia lugar', 'no hay lugar', 'camion lleno',
    'esta lleno el camion', 'se lleno el camion', 'quedo afuera', 'quedo abajo', 'no subio', 'no se pudo cargar', 'no se cargo',
  ],
  falta_mercaderia: [
    'por falta de mercaderia', 'falta de mercaderia', 'falta mercaderia', 'falto mercaderia', 'faltaba mercaderia',
    'faltan productos', 'falto producto', 'sin stock', 'no hay stock', 'no habia stock', 'no hay mercaderia',
    'no habia mercaderia', 'sin mercaderia',
  ],
  pidio_cliente: [
    'lo pidio el cliente', 'el cliente lo pidio', 'el cliente pidio', 'pidio el cliente', 'el cliente no lo quiere',
    'el cliente no quiere', 'el cliente cancelo', 'cancelo el cliente', 'no lo quiere', 'no lo quieren', 'no quiere', 'no quieren',
  ],
}
/** "No hay" a secas sólo es un motivo si la frase habla de un pedido. */
export const MOTIVO_DEBIL = ['no hay', 'no habia']
export const SIN_REPARTIDOR = [
  'que no tienen repartidor', 'no tienen repartidor', 'no tiene repartidor', 'que no tengan repartidor',
  'sin repartidor asignado', 'sin repartidor', 'sin repartidores', 'sin chofer', 'no tienen chofer', 'no tiene chofer',
  'que no estan asignados', 'no estan asignados', 'no asignados', 'no asignado', 'sin asignar', 'sin repartir',
  'faltan asignar', 'falta asignar', 'faltan repartir', 'por asignar', 'sin nadie', 'no tienen a nadie', 'no tiene a nadie',
]
export const ETAPAS_DICHAS = [
  ['no_entregado', ['no entregados', 'no entregado', 'no se entregaron', 'no se entrego']],
  ['en_camino', ['en camino', 'en la calle']],
  ['entregado', ['entregados', 'entregado']],
  ['cargado', ['cargados', 'cargado']],
  ['en_erp', ['bajados al erp', 'pasados al erp', 'en el erp', 'en erp']],
]
export const ATRASADOS = [
  'lo que quedo sin entregar', 'quedo sin entregar', 'quedaron sin entregar', 'sin entregar', 'de dias anteriores',
  'dias anteriores', 'de prioridad', 'prioridad', 'prioritarios', 'prioridades', 'priori', 'urgentes', 'urgente', 'atrasados',
  'atrasado', 'atrasadas', 'atrasada', 'atrasos',
]
export const DEL_CAMION = ['del camion', 'del reparto', 'de la camioneta', 'del camioncito']
export const DE_LA_LISTA = [
  'lista para preparar', 'lista de preparacion', 'para preparar', 'para preparacion', 'para armar', 'de preparacion', 'preparacion',
  'el consolidado',
]
export const REFERIDOS = [
  'los tildados', 'los seleccionados', 'los marcados', 'los elegidos', 'esos mismos', 'estos mismos', 'esos', 'esas', 'estos',
  'estas', 'aquellos', 'ellos',
]

export const NUMEROS_DICHOS = {
  uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12,
}
export const DIAS_SEMANA = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 }

/** Piden "todos los que no sean…": el asistente todavía no lo sabe hacer y no puede entender lo contrario. */
export const EXCEPTUAN = new Set(['menos', 'salvo', 'excepto', 'excluyendo', 'sacando'])

/** Van delante de un nombre de comercio: lo que sigue no es un pueblo ni un repartidor. */
export const DE_COMERCIO = lista(
  'almacen kiosco kiosko maxikiosco despensa super supermercado minimercado minimarket autoservicio mercado mercadito '
  + 'don dona polirrubro proveeduria carniceria verduleria distribuidora',
)

/** Todo lo que el asistente reconoce como idioma suyo, y por eso no puede ser un nombre mal escrito. */
export const VOCABULARIO = new Set([
  ...RELLENO,
  ...Object.values(VERBOS).flatMap((s) => [...s]),
  ...Object.keys(DIAS_SEMANA), ...Object.keys(NUMEROS_DICHOS),
  ...[
    ...LIMPIAR, ...VER_TODO, ...SACAR_REPARTIDOR, ...CAMBIAR_REPARTIDOR, ...NO_VA, ...SIN_REPARTIDOR, ...ATRASADOS, ...DEL_CAMION, ...DE_LA_LISTA, ...REFERIDOS,
    ...Object.values(MOTIVOS_DICHOS).flat(), ...ETAPAS_DICHAS.flatMap(([, f]) => f),
  ].flatMap((f) => f.split(' ')),
  ...EXCEPTUAN,
  'zona', 'zonas', 'hoy', 'manana', 'ayer', 'pasado', 'proximo', 'semana', 'tarde', 'noche', 'todo', 'todos', 'toda', 'todas',
  'filtro', 'filtros', 'ayuda',
])
