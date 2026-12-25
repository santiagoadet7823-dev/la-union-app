import { Capacitor } from '@capacitor/core'
import { supabase, hasSupabase } from './supabase'

/**
 * Le cuenta al servidor qué empresa está MIRANDO el superadmin en este teléfono, para que los avisos
 * push sean los de esa empresa (db/121). El selector vive en `localStorage` y el servidor no lo ve.
 *
 * Solo la app nativa: el push llega al teléfono, así que manda lo elegido ahí. Elegir otra empresa en
 * la web de la PC no cambia lo que suena en el bolsillo.
 *
 * No toca la identidad ni el GPS (reglas 11 y 32): escribe una tabla aparte, en la fila propia.
 *
 * Una escritura a la vez y siempre gana la última elección: con dos en vuelo, un salto rápido A → B
 * podía terminar guardado como A. Sin señal se reintenta; si el servidor CONTESTÓ con un error no se
 * insiste (regla 19-ter), y el próximo arranque de la app vuelve a mandarla.
 */
const REINTENTO_MS = 30000

let deseada = null
let corriendo = false

const esperar = (ms) => new Promise((r) => { setTimeout(r, ms) })

/** @returns {Promise<boolean>} true si el servidor contestó (bien o mal); false si no hubo red. */
async function guardar({ idUsuario, idEmpresa }) {
  try {
    const { error } = await supabase
      .from('superadmin_empresa_mirada')
      .upsert(
        { id_usuario: idUsuario, id_empresa: idEmpresa, updated_at: new Date().toISOString() },
        { onConflict: 'id_usuario' },
      )
    if (error?.code) console.warn('empresa mirada: ' + error.message)
    return !error || !!error.code
  } catch (_) {
    return false
  }
}

async function drenar() {
  corriendo = true
  try {
    while (deseada) {
      const actual = deseada
      const contesto = await guardar(actual)
      if (deseada !== actual) continue
      if (contesto) deseada = null
      else await esperar(REINTENTO_MS)
    }
  } finally {
    corriendo = false
  }
}

/** @param {string} idUsuario @param {string|null} idEmpresa  `null` = todas las empresas. */
export function publicarEmpresaMirada(idUsuario, idEmpresa) {
  if (!hasSupabase || !idUsuario || !Capacitor.isNativePlatform()) return
  deseada = { idUsuario, idEmpresa }
  if (!corriendo) drenar()
}

/** Al salir de la cuenta: lo que quedó sin mandar ya no corresponde. */
export function olvidarEmpresaMirada() {
  deseada = null
}
