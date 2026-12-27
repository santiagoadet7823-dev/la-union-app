/**
 * ENTENDER UNA FRASE (plan 59, etapa 1). Sin modelo, sin red y sin pantalla: busca una acción, un
 * lugar, un repartidor o un pedido y los compara con las listas de la empresa.
 *
 * Lo que no entiende lo devuelve (`noEntendido`, `bloquea`) y lo que tiene dos lecturas lo pregunta
 * (`dudas`). Nunca elige por la persona, y acá no se escribe nada.
 */
import { sumarDias } from '../etapas'
import { filtroVacio, hayCriterios, nombreParaMostrar } from './lugares'
import {
  ATRASADOS, AYUDA, CAMBIAR_REPARTIDOR, CANCELA, CONFIRMA, DE_COMERCIO, DE_LA_LISTA, DEL_CAMION, DIAS_SEMANA, distancia, ETAPAS_DICHAS, fonetica,
  EXCEPTUAN, LIMPIAR, MOTIVO_DEBIL, MOTIVOS_DICHOS, NO_VA, NUMEROS_DICHOS, palabrasDe, parecido, PREGUNTAS, REFERIDOS, RELLENO, SACAR_REPARTIDOR,
  SIN_REPARTIDOR, tokenizar, VER_TODO, VERBOS, VOCABULARIO,
} from './vocabulario'

const GENERICAS_PUEBLO = new Set(
  'el la los las de del san santa coronel general villa pueblo estacion paraje doctor dr gral cnel joaquin apolinario nuestra senora colonia puerto rio'.split(' '),
)
const ARTICULOS = new Set(['el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'lo'])
const PREPOSICIONES = new Set(['de', 'del', 'en', 'a', 'al', 'para', 'con'])
const HACIA = new Set(['a', 'al', 'para'])
const NEGADORES = new Set(['no', 'ni', 'nunca', 'tampoco', 'jamas'])
const DE_CAMBIO = new Set(['asignar', 'sacar', 'bajar', 'anular', 'cancelar', 'seleccionar', 'descargar', 'deshacer', 'confirmar'])
const RUIDO_HORARIO = ['a la manana', 'de la manana', 'por la manana', 'en la manana', 'esta manana', 'a la tarde', 'de la tarde', 'a la noche']
const VERBALES = new Set(Object.values(VERBOS).flatMap((s) => [...s]))
const IGNORABLES = new Set([...RELLENO, ...VERBALES, 'zona', 'zonas', 'semana', 'tarde', 'noche', 'proximo', 'pasado', 'filtro', 'filtros'])

const MOTIVOS = Object.entries(MOTIVOS_DICHOS)
  .flatMap(([motivo, frases]) => frases.map((frase) => ({ motivo, frase })))
  .sort((a, b) => b.frase.split(' ').length - a.frase.split(' ').length)

const esNumero = (t) => /^\d+$/.test(t)
const COMO_CRITERIO = new Set(['pueblo', 'persona', 'filtro', 'zona', 'comercio', 'numero'])
const DEJAR = /^(deja|dejar|dejalo|dejalos|dejala|dejalas|dejame|dejen|dejes|quede|queden|queda|quedan)$/
const POSTERGAR = /^(deja|dejar|dejalo|dejalos|dejale|pasa|pasar|pasalo|pasalos|pasale|queda|quedan|va|van|posterga|postergar|postergalo|pospone|posponer|cambia|cambiar|cambiale)$/

function vacio() {
  return {
    accion: 'no_entendio', filtro: filtroVacio(), dia: null, pedidos: [], numeros: [], noEncontrados: [], destino: null,
    destinoInactivo: null, motivo: null, referencia: null, todos: false, numeroCorto: null, dudas: [], noEntendido: [],
    bloquea: false, excepcion: null, variosDestinos: false, pedidoCorto: null, usados: { persona: [], comercio: [] },
  }
}

/* ── Días ─────────────────────────────────────────────────────────────────────────────────────── */

const utc = (dia) => Date.parse(`${dia}T00:00:00Z`)

/** 'dd/mm' sin año: el año que la deja más cerca de hoy. */
function fechaDe({ d, m, a }, hoy) {
  const armar = (anio) => new Date(Date.UTC(anio, m - 1, d)).toISOString().slice(0, 10)
  if (a) return armar(a)
  const este = +hoy.slice(0, 4)
  return [este - 1, este, este + 1].map(armar).sort((x, y) => Math.abs(utc(x) - utc(hoy)) - Math.abs(utc(y) - utc(hoy)))[0]
}

function leerDia(tokens, usado, fechas, hoy) {
  const libre = (i) => tokens[i] && !usado[i]
  const marcar = (...ids) => ids.forEach((i) => { usado[i] = 'dia' })
  for (let i = 0; i < tokens.length; i++) {
    if (!libre(i)) continue
    const t = tokens[i].t
    if (t[0] === '_') { marcar(i); return fechaDe(fechas[+t.slice(2, -1)], hoy) }
    if (t === 'pasado' && libre(i + 1) && tokens[i + 1].t === 'manana') { marcar(i, i + 1); return sumarDias(hoy, 2) }
    if (t === 'hoy') { marcar(i); return hoy }
    if (t === 'manana') { marcar(i); return sumarDias(hoy, 1) }
    if (t === 'ayer') { marcar(i); return sumarDias(hoy, -1) }
    if (Object.hasOwn(DIAS_SEMANA, t)) {
      marcar(i)
      let salto = (DIAS_SEMANA[t] - new Date(utc(hoy)).getUTCDay() + 7) % 7
      const vecinos = [tokens[i - 1]?.t, tokens[i + 1]?.t]
      if (vecinos.includes('pasado')) salto -= 7
      else if (salto === 0 && (vecinos.includes('proximo') || tokens[i + 2]?.t === 'viene')) salto = 7
      if (tokens[i + 1]?.t === 'que' && tokens[i + 2]?.t === 'viene') marcar(i + 1, i + 2)
      return sumarDias(hoy, salto)
    }
    if (t === 'dia' && libre(i + 1) && /^\d{1,2}$/.test(tokens[i + 1].t) && +tokens[i + 1].t >= 1 && +tokens[i + 1].t <= 31) {
      marcar(i, i + 1)
      const d = +tokens[i + 1].t
      const mes = +hoy.slice(5, 7)
      const opciones = [mes - 1, mes, mes + 1].map((m) => new Date(Date.UTC(+hoy.slice(0, 4), m - 1, d)).toISOString().slice(0, 10))
      return opciones.sort((x, y) => Math.abs(utc(x) - utc(hoy)) - Math.abs(utc(y) - utc(hoy)))[0]
    }
  }
  return null
}

/* ── Nombres (pueblos y repartidores) ─────────────────────────────────────────────────────────── */

function variantesDePueblo(nombre) {
  const w = palabrasDe(nombre)
  const v = [w]
  if (w.length > 1 && ARTICULOS.has(w[0])) v.push(w.slice(1))
  const distintiva = (d) => d.length >= 4 && !GENERICAS_PUEBLO.has(d)
  for (const d of w) if (distintiva(d)) v.push([d])
  // Como lo abrevian al escribir: las iniciales de las primeras palabras, juntas o sueltas, más el resto.
  const letras = w.map((x) => x[0])
  for (let k = 1; k <= w.length; k++) {
    const resto = w.slice(k)
    // Dos iniciales solas ("tp", "ll") se confunden con cualquier cosa.
    if (resto.length ? !resto.some(distintiva) : w.length < 3) continue
    for (const inicio of [[letras.slice(0, k).join('')], letras.slice(0, k)]) {
      if (!RELLENO.has(inicio[0])) v.push([...inicio, ...resto])
    }
  }
  return v
}

function variantesDePersona(nombre) {
  const w = palabrasDe(nombre).filter((x) => x.length >= 2)
  const v = w.length > 1 ? [w] : []
  for (const x of w) if (x.length >= 3 && !RELLENO.has(x)) v.push([x])
  return v
}

/** Cuánto se parecen las palabras desde `i` a esa variante, o null. */
function puntaje(tokens, usado, i, variante) {
  let total = 0
  for (let k = 0; k < variante.length; k++) {
    const tk = tokens[i + k]
    if (!tk || usado[i + k]) return null
    const palabra = variante[k]
    if (tk.t === palabra) continue
    if (VOCABULARIO.has(tk.t) || GENERICAS_PUEBLO.has(palabra)) return null
    const d = parecido(tk.t, palabra)
    if (d == null) return null
    total += d
  }
  if (variante.length === 1 && RELLENO.has(tokens[i].t)) return null
  return total
}

function candidatos(tokens, usado, tipo, items, variantes) {
  const salida = []
  for (const item of items) {
    for (const v of variantes(item.nombre)) {
      for (let i = 0; i + v.length <= tokens.length; i++) {
        if (DE_COMERCIO.has(tokens[i - 1]?.t)) continue
        const d = puntaje(tokens, usado, i, v)
        if (d != null) salida.push({ tipo, item, i, largo: v.length, d })
      }
    }
  }
  return salida
}

/** La palabra anterior que no sea un artículo, sin cruzar un signo. */
function anterior(tokens, i) {
  for (let k = i - 1; k >= 0 && !tokens[k + 1].corte; k--) if (!ARTICULOS.has(tokens[k].t)) return tokens[k].t
  return null
}

/** Reparte las palabras entre los nombres: el más largo primero, y ante el empate quedan todos. */
function elegirNombres(tokens, usado, lista) {
  const grupos = new Map()
  for (const c of lista) {
    const k = `${c.i}-${c.largo}`
    if (!grupos.has(k)) grupos.set(k, [])
    grupos.get(k).push(c)
  }
  const orden = [...grupos.values()].sort((a, b) =>
    b[0].largo - a[0].largo || Math.min(...a.map((c) => c.d)) - Math.min(...b.map((c) => c.d)) || a[0].i - b[0].i)
  const hallados = []
  for (const g of orden) {
    const { i, largo } = g[0]
    if (usado.slice(i, i + largo).some(Boolean)) continue
    const mejor = Math.min(...g.map((c) => c.d))
    const tope = mejor <= 0.5 ? 0.5 : mejor // "suena igual" empata con "igual" entre un pueblo y una persona
    const porTipo = (tipo) => {
      const del = g.filter((c) => c.tipo === tipo && c.d <= tope)
      const exactos = del.filter((c) => c.d === 0)
      const items = new Map((exactos.length ? exactos : del).map((c) => [c.item.id ?? c.item.nombre, c.item]))
      return [...items.values()]
    }
    let pueblos = porTipo('pueblo')
    let personas = porTipo('persona')
    if (pueblos.length && personas.length) {
      const antes = anterior(tokens, i)
      if (HACIA.has(antes) || antes === 'con') pueblos = []
      else if (antes === 'en') personas = []
    }
    for (let k = i; k < i + largo; k++) usado[k] = pueblos.length ? 'pueblo' : 'persona'
    hallados.push({ i, largo, pueblos, personas, dicho: tokens.slice(i, i + largo).map((x) => x.orig).join(' ') })
  }
  return hallados.sort((a, b) => a.i - b.i)
}

/* ── Comercios ────────────────────────────────────────────────────────────────────────────────── */

function buscarComercio(tokens, usado, filas) {
  const libres = tokens.map((tk, i) => i).filter((i) => !usado[i] && !PREPOSICIONES.has(tokens[i].t)
    && (DE_COMERCIO.has(tokens[i].t) || !VOCABULARIO.has(tokens[i].t)))
  if (!libres.length) return []
  const porNombre = new Map()
  for (const p of filas) {
    const nombre = p.comercio?.name
    if (!nombre) continue
    if (!porNombre.has(nombre)) porNombre.set(nombre, [])
    porNombre.get(nombre).push(p)
  }
  let mejor = 0
  let halladas = []
  for (const [nombre, pedidos] of porNombre) {
    const usados = []
    let propias = 0
    let rubro = 0
    let numero = 0
    for (const w of palabrasDe(nombre)) {
      if (RELLENO.has(w) || GENERICAS_PUEBLO.has(w)) continue
      const i = libres.find((k) => !usados.includes(k)
        && (tokens[k].t === w || (!DE_COMERCIO.has(w) && !esNumero(w) && w.length >= 4 && parecido(tokens[k].t, w) != null)))
      if (i == null) continue
      usados.push(i)
      if (esNumero(w)) numero++
      else if (DE_COMERCIO.has(w)) rubro++
      else if (w.length >= 3) propias++
    }
    if (!propias && !(rubro && numero)) continue
    const total = propias + numero + rubro / 2
    if (total > mejor) { mejor = total; halladas = [] }
    if (total === mejor) halladas.push({ nombre, pedidos, usados })
  }
  return halladas
}

/* ── La frase ─────────────────────────────────────────────────────────────────────────────────── */

export function entender(frase, contexto = {}) {
  const { filas = [], pueblos = [], repartidores = [], hoy } = contexto
  const { tokens, fechas, gritado } = tokenizar(frase)
  const r = vacio()
  const usado = new Array(tokens.length).fill(null)
  const texto = tokens.map((x) => x.t).join(' ')

  if (CONFIRMA.has(texto)) return { ...r, accion: 'confirmar' }
  if (CANCELA.has(texto)) return { ...r, accion: 'cancelar' }
  if (AYUDA.has(texto)) return { ...r, accion: 'ayuda' }

  /** Consume las frases hechas de la lista. */
  const tomar = (lista, marca) => {
    let hubo = false
    for (const dicha of lista) {
      const w = dicha.split(' ')
      for (let i = 0; i + w.length <= tokens.length; i++) {
        if (!w.every((x, k) => !usado[i + k] && tokens[i + k].t === x)) continue
        for (let k = 0; k < w.length; k++) usado[i + k] = marca
        hubo = true
      }
    }
    return hubo
  }

  if (tomar(LIMPIAR, 'orden')) return { ...r, accion: 'sacar_filtros' }
  const quitarRepartidor = tomar(SACAR_REPARTIDOR, 'orden')
  const cambiarRepartidor = tomar(CAMBIAR_REPARTIDOR, 'orden')
  let debil = false
  for (const m of MOTIVOS) if (tomar([m.frase], 'motivo') && !r.motivo) r.motivo = m.motivo
  if (!r.motivo) debil = tomar(MOTIVO_DEBIL, 'motivo')
  const noVa = tomar(NO_VA, 'motivo')
  r.filtro.sinRepartidor = tomar(SIN_REPARTIDOR, 'filtro')
  for (const [etapa, frases] of ETAPAS_DICHAS) if (tomar(frases, 'filtro') && !r.filtro.etapa) r.filtro.etapa = etapa
  const atrasados = tomar(ATRASADOS, 'dia')
  const verTodo = tomar(VER_TODO, 'todo')
  const delCamion = tomar(DEL_CAMION, 'orden')
  const paraPreparar = tomar(DE_LA_LISTA, 'lista')
  tomar(RUIDO_HORARIO, 'ruido')
  const fecha = leerDia(tokens, usado, fechas, hoy)
  if (atrasados) r.dia = { vista: 'atrasados', fecha: null }
  else if (fecha) r.dia = { vista: fecha === hoy ? 'hoy' : fecha === sumarDias(hoy, 1) ? 'manana' : 'fecha', fecha }
  if (tomar(REFERIDOS, 'ref')) r.referencia = 'plural'

  // Pueblos y repartidores compiten por las mismas palabras.
  const nombres = elegirNombres(tokens, usado, [
    ...candidatos(tokens, usado, 'pueblo', pueblos, variantesDePueblo),
    ...candidatos(tokens, usado, 'persona', repartidores, variantesDePersona),
  ])
  const numeroDicho = (i) => {
    const t = tokens[i]?.t
    if (!t || usado[i]) return null
    if (/^\d{1,2}$/.test(t)) return +t
    return Object.hasOwn(NUMEROS_DICHOS, t) ? NUMEROS_DICHOS[t] : null
  }
  for (const h of nombres) {
    if (h.pueblos.length !== 1 || h.personas.length) continue
    const n = numeroDicho(h.i + h.largo)
    if (n == null) r.filtro.pueblos.push(h.pueblos[0].nombre)
    else {
      usado[h.i + h.largo] = 'zona'
      r.filtro.zonas.push({ pueblo: h.pueblos[0].nombre, n })
    }
  }

  // "zona 11", "zona LJ" y las abreviaturas escritas en mayúsculas.
  const abreviaturas = new Set(filas.map((p) => palabrasDe(p.zona?.abrev).join('')).filter(Boolean))
  for (let i = 0; i < tokens.length; i++) {
    if (usado[i]) continue
    const { t, orig } = tokens[i]
    if (t === 'zona' || t === 'zonas') {
      let k = i + 1
      while (tokens[k] && !usado[k]) {
        const n = numeroDicho(k)
        if (n != null) { r.filtro.zonasNum.push(n); usado[k] = 'zona'; k++ }
        else if (abreviaturas.has(tokens[k].t)) { r.filtro.zonasAbrev.push(tokens[k].t); usado[k] = 'zona'; k++ }
        else break
        if (tokens[k]?.t === 'y') k++
      }
    } else if (!gritado && orig.length >= 2 && orig === orig.toUpperCase() && !esNumero(t) && !RELLENO.has(t) && abreviaturas.has(t)) {
      usado[i] = 'zona'
      r.filtro.zonasAbrev.push(t)
    }
  }

  // Números de pedido: tres cifras o más. Uno o dos no son nunca un pedido.
  for (let i = 0; i < tokens.length; i++) {
    let t = tokens[i].t
    if (usado[i] || !esNumero(t)) continue
    usado[i] = 'numero'
    if (t.length < 3) {
      const sigue = tokens[i + 1]
      if (sigue && !usado[i + 1] && !sigue.corte && /^\d{3}$/.test(sigue.t)) { // "11 677"
        t += sigue.t
        usado[i + 1] = 'numero'
      } else {
        usado[i] = null // puede ser parte del nombre de un comercio ("Almacén 12")
        continue
      }
    }
    r.numeros.push(t)
  }

  const verbos = {}
  const verboEn = new Array(tokens.length).fill(null)
  for (let i = 0; i < tokens.length; i++) {
    if (usado[i]) continue
    const t = tokens[i].t
    let accion = Object.keys(VERBOS).find((a) => VERBOS[a].has(t))
    // Un error de tipeo en un verbo largo ("mostrme", "seleciona").
    if (!accion && t.length >= 5 && !VOCABULARIO.has(t)) {
      const f = fonetica(t)
      accion = Object.keys(VERBOS).find((a) => [...VERBOS[a]].some((v) => v.length >= 6 && distancia(f, fonetica(v)) <= 1))
    }
    if (!accion) continue
    verboEn[i] = accion
    usado[i] = 'verbo'
    ;(verbos[accion] ||= []).push(i)
    // "sacalo", "asignaselos": el pronombre pegado al verbo se refiere a algo que ya está a la vista.
    const pegado = /(se)?(lo|la)(s?)$/.exec(t)
    if (pegado) {
      const base = t.slice(0, pegado.index)
      if (VERBALES.has(base) || VERBALES.has(`${base}r`)) r.referencia ||= pegado[3] ? 'plural' : 'singular'
    }
  }

  // "Dejá afuera el 677", "que quede afuera": es sacarlo del reparto.
  const afuera = tokens.findIndex((tk, i) => !usado[i] && (tk.t === 'afuera' || tk.t === 'fuera'))
  const dejaAfuera = afuera >= 0 && tokens.some((tk) => DEJAR.test(tk.t))
  if (dejaAfuera) {
    usado[afuera] = 'orden'
    tokens.forEach((tk, i) => { if (DEJAR.test(tk.t)) { usado[i] ||= 'verbo'; verboEn[i] = 'sacar' } })
  }

  for (let i = 0; i < tokens.length; i++) {
    if (!usado[i] && ['todo', 'todos', 'toda', 'todas'].includes(tokens[i].t)) { usado[i] = 'todo'; r.todos = true }
  }
  if (verTodo) r.todos = true

  const comercios = buscarComercio(tokens, usado, filas)
  for (const c of comercios) for (const i of c.usados) { usado[i] = 'comercio'; r.usados.comercio.push(tokens[i].t) }
  if (comercios.length === 1) r.pedidos.push(...comercios[0].pedidos.map((p) => p.id))

  // "No lo saques": la negación delante de un verbo que cambia algo no ejecuta nada.
  const negado = tokens.some((tk, i) => {
    if (usado[i] || !NEGADORES.has(tk.t)) return false
    for (let k = i + 1; k < tokens.length && k <= i + 5; k++) {
      if (tokens[k].corte) return false
      if (DE_CAMBIO.has(verboEn[k]) || usado[k] === 'motivo') return true // "no quedó afuera"
      if (!RELLENO.has(tokens[k].t) && !verboEn[k]) return false
    }
    return false
  })

  // "Todos menos…", "sin los de…", "los que no son de…": una excepción.
  const exceptua = tokens.findIndex((tk, i) => {
    if (usado[i]) return false
    if (EXCEPTUAN.has(tk.t)) return true
    if (tk.t !== 'sin' && !NEGADORES.has(tk.t)) return false
    if (tk.t === 'ni' && r.motivo) return false // "no entró el 677 ni el 680"
    for (let k = i + 1; k < tokens.length && k <= i + 4; k++) {
      if (tokens[k].corte || verboEn[k]) return false
      if (COMO_CRITERIO.has(usado[k])) return true
      if (!RELLENO.has(tokens[k].t)) return false
    }
    return false
  })
  if (exceptua >= 0) r.excepcion = tokens[exceptua].orig

  r.numeroCorto = tokens.find((tk, i) => !usado[i] && esNumero(tk.t))?.t || null

  // Cada número, contra los pedidos de la vista: entero o por como termina.
  for (const dicho of r.numeros) {
    const conNumero = filas.filter((p) => p.numero != null)
    let hay = conNumero.filter((p) => Number(p.numero) === Number(dicho))
    if (!hay.length) hay = conNumero.filter((p) => String(p.numero).endsWith(dicho))
    if (!hay.length) r.noEncontrados.push(dicho)
    else if (hay.length === 1) r.pedidos.push(hay[0].id)
    else {
      r.dudas.push({
        tipo: 'pedido',
        pregunta: `Hay ${hay.length} pedidos terminados en ${dicho}. ¿Cuál?`,
        opciones: hay.slice(0, 5).map((p) => ({ etiqueta: `#${p.numero} · ${p.comercio?.name || 'sin comercio'}`, clave: `pedido:${p.numero}`, parche: { pedidos: [p.id] } })),
      })
    }
  }
  r.pedidos = [...new Set(r.pedidos)]
  if (comercios.length > 1) {
    r.dudas.push({
      tipo: 'comercio',
      pregunta: '¿Cuál de estos comercios?',
      opciones: comercios.slice(0, 5).map((c) => ({ etiqueta: c.nombre, clave: 'comercio', parche: { pedidos: c.pedidos.map((p) => p.id) } })),
    })
  }

  const desconocidas = tokens.map((tk, i) => i)
    .filter((i) => !usado[i] && !IGNORABLES.has(tokens[i].t) && !EXCEPTUAN.has(tokens[i].t) && !esNumero(tokens[i].t))
  r.noEntendido = desconocidas.map((i) => tokens[i].orig)

  /* ── Qué acción ───────────────────────────────────────────────────────────────────────────── */
  const tiene = (a) => !!verbos[a]
  const palabra = (w) => tokens.some((tk) => tk.t === w)
  const hayPedido = r.numeros.length > 0 || comercios.length > 0
  const personas = nombres.filter((h) => h.personas.length)
  const haciaAlguien = personas.some((h) => HACIA.has(anterior(tokens, h.i)))
  const conPreguntas = tokens.some((tk) => PREGUNTAS.has(tk.t))
  const criterios = () => hayCriterios(r.filtro) || personas.length > 0 || nombres.some((h) => h.pueblos.length)
  if (debil && (hayPedido || tiene('sacar'))) r.motivo = 'falta_mercaderia'

  if (negado) r.accion = 'negado'
  else if (tiene('anular') || (tiene('cancelar') && (hayPedido || palabra('pedido')))) r.accion = 'anular'
  else if (tiene('deshacer') || texto.includes('volve atras') || texto.includes('me equivoque')) r.accion = 'deshacer'
  else if (quitarRepartidor || cambiarRepartidor) r.accion = 'asignar'
  else if (dejaAfuera || ((r.motivo || (noVa && hayPedido)) && !tiene('asignar'))) r.accion = 'sacar'
  else if (tiene('sacar')) r.accion = 'sacar'
  else if (tiene('bajar')) r.accion = delCamion ? 'sacar' : paraPreparar || palabra('lista') ? 'descargar' : 'dudoso'
  else if (tiene('asignar')) r.accion = 'asignar'
  else if (tiene('descargar')) {
    const soloPreparar = verbos.descargar.every((i) => /^(preparar|armar|arma)$/.test(tokens[i].t))
    r.accion = delCamion ? 'sacar' : tiene('termine') && soloPreparar ? 'termine' : 'descargar'
  } else if (paraPreparar) r.accion = 'descargar'
  else if (tiene('seleccionar')) r.accion = 'seleccionar'
  else if (tiene('buscar')) r.accion = !hayPedido && criterios() ? 'mostrar' : 'buscar'
  else if (tiene('termine')) r.accion = 'termine'
  else if (tiene('mostrar') || conPreguntas) r.accion = hayPedido ? 'buscar' : 'mostrar'
  // Con una palabra sin entender no se supone una asignación: "quitale todo a Gabriel" dice lo contrario.
  else if (haciaAlguien && !desconocidas.length) r.accion = 'asignar'
  else if (tiene('cancelar')) r.accion = 'cancelar'
  else if (hayPedido) r.accion = 'buscar'
  else if (criterios() || r.dia || r.referencia || r.todos) r.accion = 'mostrar'
  if (r.accion === 'termine' && haciaAlguien && !desconocidas.length) r.accion = 'asignar'

  // Ni cambia la fecha de entrega ni baja al ERP.
  const paraOtroDia = tokens.some((tk, i) => tk.t === 'para'
    && [i + 1, i + 2].some((k) => usado[k] === 'dia' && !['hoy', 'prioridad'].includes(tokens[k].t)))
  if (paraOtroDia && (hayPedido || r.referencia) && r.accion !== 'negado' && tokens.some((tk) => POSTERGAR.test(tk.t))) {
    r.accion = 'reprogramar'
    r.dia = null
  }
  if (tokens.some((tk, i) => tk.t === 'erp' && !usado[i]) && (tiene('bajar') || tiene('descargar') || tiene('asignar'))
    && r.accion !== 'negado') r.accion = 'erp'

  // "Dejalos sin repartidor" y "sacale el repartidor" no filtran: ese es el destino.
  const dejar = (verbos.asignar || []).some((i) => tokens[i].t.startsWith('deja'))
  if (r.accion === 'asignar' && (quitarRepartidor || (dejar && r.filtro.sinRepartidor))) {
    r.destino = 'sin'
    r.filtro.sinRepartidor = false
  }

  /* ── Quién es destino y quién es filtro ───────────────────────────────────────────────────── */
  const destinos = []
  for (const h of nombres) {
    const antes = anterior(tokens, h.i)
    const despues = tokens[h.i + h.largo]?.t
    const esDestino = r.accion === 'asignar' && r.destino !== 'sin' && !['de', 'del', 'tiene', 'lleva'].includes(antes)
      && !['tiene', 'lleva'].includes(despues)
    const parcheDe = (rep) => (esDestino ? { destino: rep.id } : { filtro: { repartidores: [rep.id] } })
    for (let k = h.i; k < h.i + h.largo; k++) if (h.personas.length) r.usados.persona.push(tokens[k].t)

    if (h.pueblos.length && h.personas.length) {
      r.dudas.push({
        tipo: 'pueblo_o_persona',
        pregunta: `¿«${h.dicho}» es el pueblo o la persona?`,
        opciones: [
          ...h.pueblos.map((x) => ({ etiqueta: `El pueblo ${nombreParaMostrar(x.nombre)}`, clave: `pueblo:${x.nombre}`, parche: { filtro: { pueblos: [x.nombre] } } })),
          ...h.personas.map((x) => ({ etiqueta: x.nombre, clave: `repartidor:${x.id}`, parche: parcheDe(x) })),
        ],
      })
    } else if (h.pueblos.length > 1) {
      r.dudas.push({
        tipo: 'pueblo',
        pregunta: `¿Cuál «${h.dicho}»?`,
        opciones: h.pueblos.map((x) => ({ etiqueta: nombreParaMostrar(x.nombre), clave: `pueblo:${x.nombre}`, parche: { filtro: { pueblos: [x.nombre] } } })),
      })
    } else if (h.personas.length > 1) {
      r.dudas.push({
        tipo: 'repartidor',
        pregunta: `¿Cuál «${h.dicho}»?`,
        opciones: h.personas.map((x) => ({ etiqueta: x.nombre, clave: `repartidor:${x.id}`, parche: parcheDe(x) })),
      })
    } else if (h.personas.length === 1) {
      const rep = h.personas[0]
      if (!esDestino) r.filtro.repartidores.push(rep.id)
      else if (rep.activo === false) r.destinoInactivo = rep.nombre
      else destinos.push(rep)
    }
  }
  const distintos = [...new Map(destinos.map((x) => [x.id, x])).values()]
  if (distintos.length === 1) r.destino = distintos[0].id
  else r.variosDestinos = distintos.length > 1

  // "Sacá el 12 de Gaona" habla de un pedido, no de Gaona entera.
  const corto = tokens.findIndex((tk, i) => !usado[i] && /^\d{1,2}$/.test(tk.t) && ['el', 'pedido', 'numero', 'nro'].includes(tokens[i - 1]?.t))
  if (corto >= 0 && !hayPedido && ['sacar', 'asignar', 'anular', 'dudoso'].includes(r.accion)) r.pedidoCorto = tokens[corto].t

  if (r.accion === 'dudoso') {
    r.dudas.unshift({
      tipo: 'accion',
      pregunta: r.pedidos.length === 1
        ? '¿Querés la lista para preparar o sacarlo del reparto?'
        : '¿Querés la lista para preparar o sacarlos del reparto?',
      opciones: [
        { etiqueta: 'Descargar para preparar', clave: 'accion:descargar', parche: { accion: 'descargar' } },
        { etiqueta: 'Sacar del reparto', clave: 'accion:sacar', parche: { accion: 'sacar' } },
      ],
    })
  }
  // "Sacale a Gabriel…" puede ser dejarlos sin repartidor o sacarlos del reparto.
  if (r.accion === 'sacar' && !r.motivo && haciaAlguien) {
    r.dudas.unshift({
      tipo: 'accion',
      pregunta: r.pedidos.length === 1 ? '¿Lo dejo sin repartidor o lo saco del reparto?' : '¿Los dejo sin repartidor o los saco del reparto?',
      opciones: [
        { etiqueta: 'Dejar sin repartidor', clave: 'accion:sin_repartidor', parche: { accion: 'asignar', destino: 'sin' } },
        { etiqueta: 'Sacar del reparto', clave: 'accion:sacar', parche: { accion: 'sacar' } },
      ],
    })
  }
  if (verTodo && r.accion === 'mostrar' && !hayCriterios(r.filtro) && !hayPedido && !r.dudas.length) r.accion = 'sacar_filtros'

  /* ── Lo que no se entendió ────────────────────────────────────────────────────────────────── */
  const conjunto = ['mostrar', 'seleccionar', 'descargar', 'asignar', 'sacar', 'buscar', 'dudoso', 'termine'].includes(r.accion)
  if (conjunto && desconocidas.length && !hayPedido) {
    // "Los de Salta" sin conocer Salta no puede terminar mostrando (ni cambiando) todo.
    const complemento = desconocidas.some((i) => {
      const antes = anterior(tokens, i)
      return PREPOSICIONES.has(antes) && !(r.accion === 'asignar' && HACIA.has(antes))
    })
    const sinNada = !hayCriterios(r.filtro) && !r.referencia && !r.todos && !r.dudas.some((d) => d.tipo !== 'accion') && !r.destino
    r.bloquea = complemento || (sinNada && !['asignar', 'termine'].includes(r.accion))
  }
  return r
}

/** La respuesta a una pregunta: pone lo elegido y saca la duda. */
export function aplicarParche(entendido, duda, parche) {
  const e = { ...entendido, dudas: entendido.dudas.filter((d) => d !== duda), filtro: { ...entendido.filtro } }
  if (parche.accion) e.accion = parche.accion
  if (parche.destino) e.destino = parche.destino
  if (parche.todos) e.todos = true
  if (parche.pedidos) e.pedidos = [...new Set([...e.pedidos, ...parche.pedidos])]
  if (parche.entendido) { e.noEntendido = []; e.bloquea = false }
  for (const [k, v] of Object.entries(parche.filtro || {})) e.filtro[k] = Array.isArray(v) ? [...new Set([...e.filtro[k], ...v])] : v
  return e
}
