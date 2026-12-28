/**
 * LA GRABACIÓN PARA EL ASISTENTE (plan 59, etapa 2), sin React. Se toca, se habla, se vuelve a tocar, y lo dicho vuelve
 * como texto. A los 30 s se corta y se manda sola.
 *
 * El micrófono nunca queda abierto: se suelta al terminar, al cancelar, al salir de la pantalla y cuando la app pasa a
 * segundo plano. Lo que se corta sin que la persona toque NO se manda.
 *
 * Estados (`fase`): quieta → pidiendo (el permiso) → grabando → pasando (a texto) → quieta. Un problema vuelve a
 * «quieta» con su código en `error`.
 */
export const TOPE_SEGUNDOS = 30
const MINIMO_MS = 700 // menos que esto es un toque doble, no una frase

// En este orden: Chrome y Firefox graban WebM u OGG; Safari del iPhone, MP4.
const TIPOS = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/ogg;codecs=opus']

export function formatoDe(MediaRecorder) {
  if (!MediaRecorder?.isTypeSupported) return null
  return TIPOS.find((t) => {
    try { return MediaRecorder.isTypeSupported(t) } catch (_) { return false }
  }) || null
}

/** Lo del navegador, aparte para poder probar sin él. */
export function navegadorReal() {
  const hay = typeof window !== 'undefined'
  return {
    mediaDevices: hay ? window.navigator.mediaDevices : undefined,
    MediaRecorder: hay ? window.MediaRecorder : undefined,
    documento: hay ? document : undefined,
    ventana: hay ? window : undefined,
  }
}

function codigoDeMicrofono(error, enLaApp) {
  // Los APK anteriores a 1.45.2 (y los piloto anteriores a 1.46.3) no traen el permiso, y el WebView no dice si falta en el
  // APK o lo negó la persona: el mensaje sirve para los dos.
  if (enLaApp) return 'permiso-app'
  if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') return 'permiso'
  if (error?.name === 'NotFoundError' || error?.name === 'OverconstrainedError') return 'sin-microfono'
  return 'microfono'
}

const soltar = (flujo) => flujo?.getTracks().forEach((t) => t.stop())

/**
 * `transcribir(blob, { signal })` contesta `{ ok: true, texto }` o `{ ok: false, codigo }`. `onTexto(texto)` se llama
 * solo con algo dicho.
 */
export function crearGrabadora({
  mediaDevices, MediaRecorder, documento, ventana, transcribir, onTexto, esNativo = () => false, tope = TOPE_SEGUNDOS,
}) {
  let estado = { fase: 'quieta', segundos: 0, error: null }
  const oyentes = new Set()
  // Sube con cada grabación y con cada corte: lo que llega tarde de una anterior se descarta.
  let turno = 0
  let grabador = null
  let flujo = null
  let pedido = null
  let reloj = null
  let limite = null
  let desde = 0

  const poner = (cambio) => {
    estado = { ...estado, ...cambio }
    oyentes.forEach((avisar) => avisar())
  }
  const volver = (error = null) => poner({ fase: 'quieta', segundos: 0, error })

  function soltarMicrofono() {
    clearInterval(reloj)
    clearTimeout(limite)
    soltar(flujo)
    flujo = null
  }

  /** Tira lo que haya sin mandarlo. */
  function cortar() {
    turno += 1
    pedido?.abort()
    pedido = null
    if (grabador) {
      grabador.ondataavailable = null
      grabador.onstop = null
      grabador.onerror = null
      try { grabador.stop() } catch (_) { /* ya estaba detenido */ }
      grabador = null
    }
    soltarMicrofono()
  }

  async function empezar() {
    const mio = ++turno
    poner({ fase: 'pidiendo', segundos: 0, error: null })
    const tipo = formatoDe(MediaRecorder)
    if (!tipo || !mediaDevices?.getUserMedia) return volver(esNativo() ? 'permiso-app' : 'sin-formato')
    let nuevo
    try {
      nuevo = await mediaDevices.getUserMedia({ audio: true })
    } catch (e) {
      if (mio === turno) volver(codigoDeMicrofono(e, esNativo()))
      return
    }
    // Cancelaron (o salieron) mientras el navegador pedía el permiso.
    if (mio !== turno) return soltar(nuevo)
    if (documento?.hidden) {
      soltar(nuevo)
      return volver('interrumpido')
    }
    flujo = nuevo
    const partes = []
    try {
      grabador = new MediaRecorder(flujo, { mimeType: tipo, audioBitsPerSecond: 32000 })
      grabador.ondataavailable = (e) => { if (e.data?.size) partes.push(e.data) }
      grabador.onerror = () => { cortar(); volver('microfono') }
      // Si se detiene solo (otra app se quedó con el micrófono), no se manda: nadie tocó.
      grabador.onstop = () => {
        if (estado.fase === 'pasando') return mandar(mio, new Blob(partes, { type: tipo.split(';')[0] }))
        cortar()
        volver('interrumpido')
      }
      grabador.start()
    } catch (_) {
      cortar()
      return volver('microfono')
    }
    desde = Date.now()
    reloj = setInterval(() => {
      const segundos = Math.min(tope, Math.floor((Date.now() - desde) / 1000))
      if (segundos !== estado.segundos) poner({ segundos })
    }, 250)
    limite = setTimeout(terminar, tope * 1000)
    poner({ fase: 'grabando' })
  }

  function terminar() {
    if (estado.fase !== 'grabando') return
    if (Date.now() - desde < MINIMO_MS) {
      cortar()
      return volver('no-se-escucho')
    }
    poner({ fase: 'pasando' })
    try { grabador.stop() } catch (_) { cortar(); return volver('microfono') }
    // El audio ya está en el grabador: el micrófono se suelta enseguida, no cuando vuelve el texto.
    soltarMicrofono()
  }

  async function mandar(mio, audio) {
    grabador = null
    if (mio !== turno) return
    if (!audio.size) return volver('no-se-escucho')
    pedido = new AbortController()
    let r
    try {
      r = await transcribir(audio, { signal: pedido.signal })
    } catch (_) {
      r = { ok: false, codigo: 'sin-senal' }
    }
    if (mio !== turno) return
    pedido = null
    if (!r.ok) return volver(r.codigo)
    const texto = String(r.texto || '').trim()
    if (!texto) return volver('no-se-escucho')
    volver()
    onTexto?.(texto)
  }

  function cancelar() {
    cortar()
    volver()
  }

  function interrumpir() {
    if (estado.fase !== 'grabando') return
    cortar()
    volver('interrumpido')
  }

  return {
    disponible: Boolean(mediaDevices?.getUserMedia && formatoDe(MediaRecorder)),
    estado: () => estado,
    suscribir: (avisar) => {
      oyentes.add(avisar)
      return () => oyentes.delete(avisar)
    },
    /** El botón: empieza, o termina y manda. */
    tocar: () => {
      if (estado.fase === 'quieta') empezar()
      else if (estado.fase === 'grabando') terminar()
    },
    cancelar,
    /** Vigila que la app siga a la vista. Devuelve cómo dejar de hacerlo, que además corta todo. */
    vigilar: () => {
      const alCambiar = () => { if (documento.hidden) interrumpir() }
      documento?.addEventListener('visibilitychange', alCambiar)
      ventana?.addEventListener('pagehide', interrumpir)
      return () => {
        documento?.removeEventListener('visibilitychange', alCambiar)
        ventana?.removeEventListener('pagehide', interrumpir)
        cancelar()
      }
    },
  }
}
