import { supabase, hasSupabase } from '../supabase'

/**
 * Telemetría en tiempo real sobre Supabase (reemplaza el MQTT del prototipo).
 *
 * Modelo de datos único: cada fix GPS se INSERTA en `posiciones`. Eso cumple dos
 * funciones a la vez:
 *   1) Deja el RASTRO de la jornada (breadcrumbs) para reproducir el recorrido.
 *   2) Vía Realtime (postgres_changes) el Admin recibe la posición en vivo.
 * El aislamiento por empresa lo garantiza RLS (el Admin solo ve su tenant).
 *
 * Las alertas (GPS on/off) son efímeras → canal broadcast privado por empresa (db/127).
 * La publicación/persistencia de posiciones va por la cola offline
 * (services/sync/queue.js); acá quedan la suscripción en vivo, el historial y las
 * alertas (suscribirPosiciones / historialPosiciones / publicarAlerta /
 * suscribirAlertas / estadoConexion).
 */

// ---------- Posiciones: vivo + historial ----------

/**
 * Se suscribe a las posiciones entrantes de UNA empresa (para el Admin).
 * handler recibe {id_usuario, rol, lat, lng, ts, id_empresa}. Devuelve baja.
 *
 * El `filter` va del lado del servidor y el canal lleva la empresa en el nombre:
 * mismo patrón que `temaAlertas` más abajo. Antes el canal era el literal fijo
 * 'rt-posiciones' sin filtro y el aislamiento quedaba solo en RLS — que para el
 * superadmin no filtra, así que veía los móviles de todos los tenants en su mapa.
 */
export function suscribirPosiciones(handler, idEmpresa) {
  if (!hasSupabase || !idEmpresa) return () => {}
  // `'*'` = TODAS las empresas (scope del superadmin, ver context/TenantContext.jsx). Ahí el canal
  // va SIN `filter` y el corte lo hace RLS: al superadmin le llega todo —que es lo que pidió— y a
  // cualquier otro rol le sigue llegando solo lo suyo. El nombre del canal igual se distingue,
  // porque Supabase reusa canales por nombre y uno filtrado no puede compartirse con uno abierto.
  const todas = idEmpresa === '*'
  const ch = supabase
    .channel('rt-posiciones-' + idEmpresa)
    .on('postgres_changes', {
      event: 'INSERT', schema: 'public', table: 'posiciones',
      ...(todas ? {} : { filter: 'id_empresa=eq.' + idEmpresa }),
    }, (payload) => {
      if (payload?.new) handler(payload.new)
    })
    .subscribe()
  return () => supabase.removeChannel(ch)
}

/**
 * Historial de posiciones de un usuario en el rango [desdeISO, hastaISO],
 * ordenado cronológicamente, para reproducir el recorrido de la jornada.
 */
export async function historialPosiciones(idUsuario, desdeISO, hastaISO, idEmpresa) {
  if (!hasSupabase || !idUsuario || !idEmpresa) return []
  // Se PAGINA (13/09/2026). PostgREST corta en `max-rows` (1.000) y devuelve 200 sin avisar; una
  // persona-día tiene hoy entre 735 y 2.628 puntos, así que la reproducción de la jornada llegaba
  // recortada a la mañana en silencio. Mismo bug ya arreglado en useRecorridosDelDia y en
  // snap-recorridos; el desempate por `id` da un orden total para que no se pierdan filas entre
  // páginas.
  const PAGE = 1000
  const MAX_VUELTAS = 20
  const filas = []
  for (let vuelta = 0; vuelta < MAX_VUELTAS; vuelta++) {
    const { data, error } = await supabase
      .from('posiciones')
      // `accuracy` (24/09/2026): sin ella `limpiarTrazo` no puede separar los puntos triangulados
      // (regla 40) y los dibujaría como GPS y los sumaría a los km. La ficha de Usuarios la necesita;
      // la reproducción de jornada la ignora.
      .select('lat,lng,ts,accuracy')
      .eq('id_empresa', idEmpresa)
      .eq('id_usuario', idUsuario)
      .gte('ts', desdeISO)
      .lte('ts', hastaISO)
      .order('ts', { ascending: true }).order('id', { ascending: true })
      .range(vuelta * PAGE, vuelta * PAGE + PAGE - 1)
    if (error) { console.warn('[realtime] historialPosiciones:', error.message); return filas }
    if (!data || !data.length) break
    filas.push(...data)
  }
  return filas
}

// ---------- Alertas efímeras (GPS on/off) por empresa ----------
//
// Canal PRIVADO (db/127): manda cualquier cuenta activa de la empresa y escucha solo gestión. El teléfono
// manda por HTTP sin unirse al canal (no puede escucharlo); los paneles se unen.
//
// V-09 / G-06: antes el teléfono publicaba en `alertas-<empresa>` y el panel escuchaba en
// `alertas-sub-<empresa>`, así que no llegaba nunca. Los dos nombres salen de acá.

const temaAlertas = (idEmpresa) => 'alertas-gps-' + idEmpresa
const canalPrivado = (idEmpresa) => supabase.channel(temaAlertas(idEmpresa), { config: { private: true } })

/** Publica una alerta. Nunca lanza: un aviso que no sale no puede frenar el GPS ni la pantalla. */
export async function publicarAlerta({ id, idEmpresa, tipo, ts }) {
  if (!hasSupabase || !id || !idEmpresa) return
  try {
    await supabase.realtime.setAuth() // el token de la sesión, renovado si venció
    // ⚠️ Sin `removeChannel`: `channel()` devuelve el mismo objeto que usa un panel abierto en este equipo.
    await canalPrivado(idEmpresa).httpSend('alerta', { id, tipo, ts })
  } catch (e) {
    console.warn('[alertas] no se pudo avisar:', e?.message || e)
  }
}

// Un canal por empresa, compartido entre los paneles montados. `channel()` reutiliza por nombre, así que
// sumar escuchas a un canal ya unido o volver a entrar a uno que se está yendo lo deja mudo.
const escuchas = new Map() // idEmpresa -> { canal, oyentes }
const saliendo = new Map() // idEmpresa -> promesa de salida

function escuchar(idEmpresa, handler) {
  let e = escuchas.get(idEmpresa)
  if (!e) {
    e = { canal: null, oyentes: new Set() }
    escuchas.set(idEmpresa, e)
    const nueva = e
    const entrar = () => {
      if (escuchas.get(idEmpresa) !== nueva) return
      try {
        let avisado = false
        nueva.canal = canalPrivado(idEmpresa)
          .on('broadcast', { event: 'alerta' }, ({ payload }) => nueva.oyentes.forEach((h) => h(payload, idEmpresa)))
          .subscribe((estado, err) => {
            // Reintenta solo (con el token renovado vuelve a entrar): se anota una vez, no en cada vuelta.
            if (estado !== 'CHANNEL_ERROR' || avisado) return
            avisado = true
            console.warn('[alertas] canal sin acceso:', err?.message || estado)
          })
      } catch (err) {
        console.warn('[alertas] no se pudo escuchar:', err?.message || err)
      }
    }
    if (saliendo.has(idEmpresa)) saliendo.get(idEmpresa).then(entrar)
    else entrar()
  }
  e.oyentes.add(handler)
  return () => {
    e.oyentes.delete(handler)
    // Diferido: al re-correr un efecto, la baja y el alta llegan seguidas y el canal se conserva.
    setTimeout(() => {
      if (e.oyentes.size || escuchas.get(idEmpresa) !== e) return
      escuchas.delete(idEmpresa)
      if (!e.canal) return
      saliendo.set(idEmpresa, Promise.resolve(supabase.removeChannel(e.canal))
        .catch(() => {})
        .finally(() => saliendo.delete(idEmpresa)))
    }, 0)
  }
}

/**
 * Escucha las alertas de una empresa (`'*'` = todas, para el superadmin). El handler recibe
 * `(payload, idEmpresaDelCanal)`: el payload lo escribe quien manda, así que quién es esa persona lo decide
 * el que escucha. Devuelve la baja.
 */
export function suscribirAlertas(handler, idEmpresa) {
  if (!hasSupabase || !idEmpresa) return () => {}
  if (idEmpresa !== '*') return escuchar(idEmpresa, handler)
  let viva = true
  const bajas = []
  // Un canal privado no admite comodines: uno por empresa.
  supabase.from('empresas').select('id').then(
    ({ data }) => { if (viva) for (const e of data || []) bajas.push(escuchar(e.id, handler)) },
    () => {},
  )
  return () => { viva = false; bajas.forEach((baja) => baja()) }
}

/** Estado de conexión del tiempo real. Supabase reconecta el socket solo. */
export function estadoConexion(cb) {
  if (!hasSupabase) { cb(false); return () => {} }
  cb(true)
  return () => {}
}
