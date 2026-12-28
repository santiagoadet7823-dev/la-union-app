/** Sólo para las pruebas: un micrófono y un grabador de mentira, con la cuenta de pistas que quedaron abiertas. */
export function navegadorFalso({ tipos = ['audio/webm;codecs=opus', 'audio/webm'], falla = null, demora = null } = {}) {
  const pistas = []
  const grabadores = []
  class Grabador {
    static isTypeSupported(tipo) { return tipos.includes(tipo) }

    constructor(flujo, opciones) {
      this.opciones = opciones
      this.state = 'inactive'
      grabadores.push(this)
    }

    start() { this.state = 'recording' }

    // Como el del navegador: el audio y el aviso llegan después, no adentro de `stop()`.
    stop() {
      if (this.state === 'inactive') return
      this.state = 'inactive'
      queueMicrotask(() => {
        this.ondataavailable?.({ data: new Blob(['audio']) })
        this.onstop?.()
      })
    }
  }
  const documento = new EventTarget()
  documento.hidden = false
  return {
    mediaDevices: {
      getUserMedia: async () => {
        if (demora) await demora
        if (falla) throw Object.assign(new Error(falla), { name: falla })
        const pista = { abierta: true, stop() { this.abierta = false } }
        pistas.push(pista)
        return { getTracks: () => [pista] }
      },
    },
    MediaRecorder: Grabador,
    documento,
    ventana: new EventTarget(),
    grabadores,
    pedidas: () => pistas.length,
    abiertas: () => pistas.filter((p) => p.abierta).length,
  }
}

/** La app pasa a segundo plano (o vuelve). */
export function ocultar(nav, oculta = true) {
  nav.documento.hidden = oculta
  nav.documento.dispatchEvent(new Event('visibilitychange'))
}
