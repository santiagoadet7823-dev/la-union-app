// Edge Function: arma el reparto organizado de cada empresa (plan 63, db/132).
//
// La invoca pg_cron todos los días a las 6:50 de Salta (trabajo `reparto-organizar`). Por cada empresa activa lee los
// pedidos sin entregar del día (`reparto_para_organizar`), arma la propuesta con `propuesta.mjs` y la guarda en
// `reparto_propuestas`. No asigna repartidores ni toca pedidos.
//
// `?dia=AAAA-MM-DD` arma otro día. `?probar=1` calcula y no escribe.
// La respuesta queda guardada en `net._http_response`: lleva solo cantidades y milisegundos, sin nombres ni ids.
//
// `organizar.mjs` tiene una copia idéntica en el repo de operación (el reparto diario): si cambia una, cambia la otra.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { armarPropuesta } from './propuesta.mjs'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const hoyEnSalta = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Salta' }).format(new Date())

function diaValido(texto: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false
  const fecha = new Date(`${texto}T00:00:00Z`)
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === texto
}

/** Para el registro: código y mensaje. `details` de Postgres no, que puede traer la fila con datos de clientes. */
// deno-lint-ignore no-explicit-any
const resumen = (e: any) => `${e?.code || e?.name || 'error'}: ${String(e?.message ?? e).slice(0, 200)}`

Deno.serve(async (req) => {
  const inicio = Date.now()
  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    )
    // Solo el cron (db/119): con `verify_jwt` alcanza la clave `anon`, que es pública.
    const { data: valido } = await supabase.rpc('cron_token_valido', { p_token: req.headers.get('x-cron-token') ?? '' })
    if (valido !== true) return new Response('no autorizado', { status: 401 })

    const url = new URL(req.url)
    const probar = url.searchParams.get('probar') === '1'
    const dia = url.searchParams.get('dia') ?? hoyEnSalta()
    if (!diaValido(dia)) return json({ error: 'dia-invalido' }, 400)

    // La única lectura por filas (PostgREST corta en 1.000, y son empresas). Los datos del día llegan en un solo jsonb.
    const { data: empresas, error } = await supabase
      .from('empresas').select('id, reparto_recorridos, base_lat, base_lng').eq('activo', true).order('id')
    if (error) throw error

    let armadas = 0
    let sinPedidos = 0
    let conError = 0
    // De a una: así no se juntan en memoria los datos de varias empresas.
    for (const e of empresas ?? []) {
      try {
        const { data: datos, error: errDatos } = await supabase.rpc('reparto_para_organizar', { p_empresa: e.id, p_dia: dia })
        if (errDatos) throw errDatos
        const salida = e.base_lat != null && e.base_lng != null ? { nombre: 'Salida', lat: e.base_lat, lng: e.base_lng } : null
        const propuesta = armarPropuesta(datos, { recorridos: e.reparto_recorridos, salida })
        if (!probar) {
          // Sin nada para repartir se borra la del día, para que no quede una vieja.
          const { error: errGuardar } = propuesta
            ? await supabase.from('reparto_propuestas')
              .upsert({ id_empresa: e.id, dia, armado_ts: new Date().toISOString(), ...propuesta }, { onConflict: 'id_empresa,dia' })
            : await supabase.from('reparto_propuestas').delete().eq('id_empresa', e.id).eq('dia', dia)
          if (errGuardar) throw errGuardar
        }
        if (propuesta) armadas++
        else sinPedidos++
      } catch (err) {
        conError++
        console.error(`reparto-organizar: falló la empresa ${e.id}: ${resumen(err)}`)
      }
    }

    return json(
      { empresas: (empresas ?? []).length, armadas, sin_pedidos: sinPedidos, con_error: conError, ms: Date.now() - inicio },
      conError ? 500 : 200,
    )
  } catch (err) {
    console.error(`reparto-organizar: ${resumen(err)}`)
    return json({ error: 'fallo', ms: Date.now() - inicio }, 500)
  }
})
