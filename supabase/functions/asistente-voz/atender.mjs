// Lo que hace `asistente-voz`, sin nada propio de Deno: el cliente de Supabase, la lectura del cuerpo, las variables y
// `fetch` llegan de afuera, así se prueba con node (`atender.test.mjs`).
//
// No guarda el audio ni el texto, y en el registro solo van códigos de error.

import { armarVocabulario, limpiarTexto, pueblos, soloFrases } from './texto.mjs'

export const SEGUNDOS = 30
export const MAX_BYTES = 1536 * 1024 // 30 s de sobra: aun a 256 kbps son 960 KB
export const POR_MINUTO = 10
const MAX_DELANTE = 4 // con 4 esperando turno el que llega aguardaría demasiado
const ESPERA_VOZ_MS = 40_000
const GUARDAR_VOCABULARIO_MS = 5 * 60_000

const ROLES = new Set(['admin', 'encargado', 'vendedor', 'repartidor']) // superadmin aparte; los demás, nunca
const TIPOS = new Set(['audio/webm', 'audio/ogg', 'audio/mp4'])
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ESTADOS_DE_VOZ = { 413: 'largo', 429: 'demasiados', 503: 'ocupado' }

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const responder = (cuerpo, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const rechazar = (error, status) => responder({ error }, status)

/** WebM, OGG o MP4 por sus primeros bytes: a ffmpeg no le llega otra cosa, diga lo que diga el encabezado. */
function pareceAudio(b) {
  const texto = (desde) => String.fromCharCode(...b.subarray(desde, desde + 4))
  return (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) || texto(0) === 'OggS' || texto(4) === 'ftyp'
}

/** PostgREST corta en 1.000 filas: se piden de a tandas. */
async function todas(consulta) {
  const filas = []
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await consulta().range(desde, desde + 999)
    if (error) throw error
    filas.push(...data)
    if (data.length < 1000) return filas
  }
}

export function crearAtencion({ crearCliente, leerCuerpo, env, pedir = fetch, ahora = Date.now }) {
  const guardados = new Map() // empresa -> { hasta, texto }

  async function vocabularioDe(db, idEmpresa) {
    const guardado = guardados.get(idEmpresa)
    if (guardado && guardado.hasta > ahora()) return guardado.texto
    const [zonas, gente, clientes] = await Promise.all([
      todas(() => db.from('zonas').select('id, nombre').eq('id_empresa', idEmpresa).order('id')),
      todas(() => db.from('perfiles').select('nombre').eq('id_empresa', idEmpresa).eq('activo', true)
        .in('rol', ['repartidor', 'vendedor']).not('sistema', 'is', true).order('nombre')),
      todas(() => db.from('clientes').select('id_zona').eq('id_empresa', idEmpresa).is('archivado_ts', null)
        .not('id_zona', 'is', null).order('id')),
    ])
    const texto = armarVocabulario(pueblos(zonas, clientes), gente.map((p) => p.nombre))
    guardados.set(idEmpresa, { hasta: ahora() + GUARDAR_VOCABULARIO_MS, texto })
    return texto
  }

  return async function atender(req) {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
    if (req.method !== 'POST') return rechazar('fallo', 405)
    try {
      const url = env('SUPABASE_URL')
      const sinGuardar = { persistSession: false, autoRefreshToken: false }
      const comoYo = crearCliente(url, env('SUPABASE_ANON_KEY'), {
        global: { headers: { Authorization: req.headers.get('authorization') ?? '' } }, auth: sinGuardar,
      })
      const { data: sesion } = await comoYo.auth.getUser()
      const uid = sesion?.user?.id
      if (!uid) return rechazar('sin-sesion', 401)

      const db = crearCliente(url, env('SUPABASE_SERVICE_ROLE_KEY'), { auth: sinGuardar })
      const { data: yo, error: errPerfil } = await db.from('perfiles').select('rol, id_empresa, activo').eq('id', uid).maybeSingle()
      if (errPerfil) throw errPerfil
      const esSuper = yo?.rol === 'superadmin'
      if (!yo?.activo || !(esSuper || ROLES.has(yo.rol))) return rechazar('sin-permiso', 403)

      // La empresa sale del perfil. Solo el superadmin puede mirar otra.
      const pedida = esSuper ? new URL(req.url).searchParams.get('empresa') : null
      const idEmpresa = pedida && UUID.test(pedida) ? pedida : yo.id_empresa
      if (!esSuper) {
        if (!idEmpresa) return rechazar('sin-permiso', 403)
        const { data: empresa, error } = await db.from('empresas').select('activo, asistente').eq('id', idEmpresa).maybeSingle()
        if (error) throw error
        if (empresa?.activo !== true || empresa.asistente !== true) return rechazar('sin-permiso', 403)
      }

      const tipo = (req.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
      if (!TIPOS.has(tipo)) return rechazar('fallo', 415)
      const audio = await leerCuerpo(req, MAX_BYTES)
      if (!audio) return rechazar('largo', 413)
      if (!audio.length) return rechazar('vacio', 400)
      if (!pareceAudio(audio)) return rechazar('fallo', 415)

      let vocabulario = ''
      try {
        vocabulario = soloFrases(yo.rol) ?? (idEmpresa ? await vocabularioDe(db, idEmpresa) : '')
      } catch (e) {
        // Sin vocabulario se entiende peor, pero se entiende.
        console.error(`asistente-voz: sin vocabulario (${e?.code || e?.name || 'error'})`)
      }

      let r
      try {
        // Los 10 por minuto los cuenta el programa de voz, que es un solo proceso: acá la función se recicla.
        r = await pedir(`${env('VOZ_URL') || 'http://voz:8080'}/transcribir`, {
          method: 'POST',
          body: audio,
          headers: {
            'X-Voz-Vocabulario': encodeURIComponent(vocabulario),
            'X-Voz-Max-Segundos': String(SEGUNDOS + 1),
            'X-Voz-Max-Delante': String(MAX_DELANTE),
            'X-Voz-Persona': uid,
            'X-Voz-Por-Minuto': String(POR_MINUTO),
          },
          signal: AbortSignal.timeout(ESPERA_VOZ_MS),
        })
      } catch (e) {
        console.error(`asistente-voz: voz no contestó (${e?.name || 'error'})`)
        return e?.name === 'TimeoutError' ? rechazar('ocupado', 503) : rechazar('fallo', 500)
      }
      if (!r.ok) {
        const codigo = ESTADOS_DE_VOZ[r.status]
        if (codigo) return rechazar(codigo, r.status)
        console.error(`asistente-voz: voz respondió ${r.status}`)
        return rechazar('fallo', 500) // 502 y 504 los reemplaza Cloudflare por su página, sin CORS
      }
      const { texto } = await r.json()
      return responder({ texto: limpiarTexto(texto) })
    } catch (e) {
      console.error(`asistente-voz: ${e?.code || e?.name || 'error'}`)
      return rechazar('fallo', 500)
    }
  }
}
