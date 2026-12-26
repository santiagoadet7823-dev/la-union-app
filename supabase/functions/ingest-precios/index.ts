// ingest-precios — el endpoint por el que el ERP del cliente actualiza la lista de precios.
// 27/08/2026. Pedido de la reunión de esa mañana.
//
// POR QUÉ EXISTE. La distribuidora maneja precios por cantidad (a partir de tantas unidades el
// unitario baja) y los mantiene en su sistema de gestión, un servidor Java que exporta texto
// tabulado. Hasta hoy la única forma de actualizar el catálogo era que una persona bajara una
// planilla, la editara y la subiera. Esto es el camino automático.
//
// CALCADO DE `ingest-posiciones`, que es el molde de ingesta externa del proyecto:
//   · `verify_jwt: false` — no hay sesión de usuario del otro lado, hay un servidor.
//   · Token opaco en la tabla `ingesta_tokens`, validado con service_role.
//   · 🔑 LA REGLA DE ORO: `id_empresa` sale del TOKEN, nunca del payload. El cliente no puede
//     falsear a qué distribuidora le está escribiendo el catálogo.
// Lo que se agrega respecto de aquél es `proposito`: un token de GPS no escribe precios y uno de
// precios no escribe posiciones (db/48).
//
// 🩸 ESTA FUNCIÓN NO DECIDE NADA. Parsea el archivo y delega:
//   · el formato de la planilla (qué encabezado es qué columna, cómo se lee un número, cómo se
//     arma una escala) vive en `lib/planillaProductos.js`, el MISMO módulo que usa la pantalla de
//     importación — ver el encabezado de ese archivo;
//   · el cruce por código y el upsert viven en la RPC `importar_precios` (db/49), donde la regla
//     "0041 ≡ 41" es una restricción de la base y no una comparación en memoria.
// Escribir cualquiera de las dos cosas acá sería ponerlas en dos runtimes que nadie sincroniza,
// que es la regla 36 de CLAUDE.md y el modo de falla más caro del proyecto.
//
// ⚠️ Los tres archivos de `lib/` se COPIAN desde `web/src/lib/` al desplegar
// (`scripts/sync-ingest-precios.mjs`). No editarlos acá: la fuente es la del bundle.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { ALIAS, filaAImportar, mapearEncabezados, parsearTexto, resolverEscalasDelArchivo } from './lib/planillaProductos.js'
import { normalizar } from './lib/texto.js'
import { leerCuerpo } from '../_compartido/cuerpo.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

// Tope por request. La lista real son ~530 filas; 5.000 deja margen de sobra y ataja un archivo
// mal armado antes de que llegue a la base.
const MAX_FILAS = 5000
// Tope del cuerpo (G-15, plan 57): el archivo real pesa hasta 61 KB.
const MAX_BYTES = 2 * 1024 * 1024

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'metodo-no-permitido' }, 405)

  try {
    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    )

    const url = new URL(req.url)
    /* 🔴 PRENDIDO POR DEFECTO EN ESTE CANAL (01/09/2026, db/54). El archivo del ERP ES la lista
     * completa: lo que no está en él no se vende, y el cliente lo pidió explícitamente ("si hay
     * productos en el catálogo que no vienen en el archivo, deben pasar automáticamente a
     * deshabilitado"). Se puede apagar con `?lista_completa=0`.
     *
     * Va acá y NO en el argumento de la tarea programada del cliente: un solo lugar (regla 36), no
     * se puede olvidar al reinstalar, y no depende de que nadie edite bien una tarea de Windows.
     *
     * ⚠️ Lo que NO cambia: `p_lista_completa` sigue siendo un PARÁMETRO de la RPC. La pantalla de
     * importación manual usa la misma función, y una persona subiendo una planilla parcial no puede
     * vaciar el catálogo. Este canal es autoritativo porque se autentica con el token del ERP; una
     * persona con un .xlsx no lo es. */
    const listaCompleta = url.searchParams.get('lista_completa') !== '0'
    // Por defecto NO se pisan las descripciones (ver la llamada a la RPC más abajo). Se puede pedir
    // lo contrario con `?pisar_descripcion=1`, para el día que su export mande los nombres completos.
    const pisarDescripcion = url.searchParams.get('pisar_descripcion') === '1'
    /* Se lee como BYTES y se decodifica aparte (25/10/2026, db/90): la copia del bucket tiene que
     * ser el archivo que mandó el ERP, no lo que quedó después de pasarlo a texto. El decodificado
     * es el mismo UTF-8 que hacía `req.text()`, así que el parseo no cambia. */
    // `null` = se pasó del tope. Sigue como cuerpo vacío para validar la llave del encabezado y dejar el rechazo.
    const leido = await leerCuerpo(req, MAX_BYTES)
    const bytes = leido ?? new Uint8Array(0)
    const crudo = new TextDecoder().decode(bytes)
    const tipo = (req.headers.get('content-type') || '').toLowerCase()
    const esJson = tipo.includes('application/json')

    /* QUIEN MANDA (db/60). Sale de los headers de la CDN y NO del payload: así el emisor no se
     * puede renombrar a sí mismo, y dos máquinas con el mismo token se distinguen. */
    const ip = req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for') || null
    const agente = req.headers.get('user-agent') || null
    /* DE DÓNDE SALIÓ EL ARCHIVO (db/90). Lo declara el agente del cliente: sirve para auditar y
     * para ver cuál de dos PCs manda, pero no autoriza nada. La ruta viaja codificada como URL
     * porque una cabecera HTTP no admite acentos. */
    const cabecera = (n: string, max = 500) => {
      const v = req.headers.get(n)
      if (!v) return null
      try { return decodeURIComponent(v).slice(0, max) } catch (_) { return v.slice(0, max) }
    }
    const rutaOrigen = cabecera('x-archivo-origen')
    const equipo = cabecera('x-equipo', 100)
    const versionAgente = cabecera('x-agente-version', 50)
    const modif = new Date(req.headers.get('x-archivo-modificado') || '')
    const modificadoOrigen = isNaN(modif.getTime()) ? null : modif.toISOString()
    const sha256Cliente = (req.headers.get('x-archivo-sha256') || '').trim().toLowerCase() || null
    const sha256Servidor = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
      .map((b) => b.toString(16).padStart(2, '0')).join('')
    // Ruta en el bucket; queda nula si la copia falla o si el request era sólo una consulta.
    let archivo: string | null = null
    // Se llenan al parsear; se declaran acá porque `registrarEmisor` corre en todos los caminos,
    // incluidos los que se van antes de parsear.
    let encabezadoCrudo: string | null = null
    let separadorDetectado: string | null = null
    let columnasOk: string[] = []
    let columnasIgnoradas: string[] = []

    // El token va en el header, que es lo que se le documentó al cliente. Se acepta también dentro
    // del cuerpo JSON por comodidad de quien lo pruebe con un `curl` a mano.
    let cuerpoJson: Record<string, unknown> | null = null
    /* 🩸 `crudo.trim()` y no sólo `esJson` (10/09/2026). Una consulta de config (`?solo_config=1`)
     * viaja con el cuerpo VACÍO, y `JSON.parse('')` tira: el request moría acá con `json-invalido`,
     * varias líneas antes del corte que lo iba a atender. El cliente no lo sufre —manda `text/csv`—
     * pero sí cualquier herramienta con la que se diagnostique esto: `pg_net`, por ejemplo, EXIGE
     * `Content-Type: application/json` y no deja mandar otra cosa.
     * Un cuerpo vacío con content-type JSON deja de ser `json-invalido` y cae más abajo en
     * `sin-filas`, que además lo describe mejor: el JSON no está mal escrito, no está. */
    if (esJson && crudo.trim()) {
      try { cuerpoJson = JSON.parse(crudo) } catch (_) { return json({ error: 'json-invalido' }, 400) }
    }
    const auth = req.headers.get('authorization') || ''
    const token = auth.toLowerCase().startsWith('bearer ')
      ? auth.slice(7).trim()
      : (typeof cuerpoJson?.token === 'string' ? cuerpoJson.token as string : '')
    if (!token) return json({ error: 'sin-token' }, 401)

    // 1) El token → identidad. El payload no aporta ni la empresa ni el usuario.
    const { data: tk } = await admin
      .from('ingesta_tokens')
      .select('id_usuario, id_empresa, revocado, proposito, config')
      .eq('token', token)
      .maybeSingle()
    if (!tk || tk.revocado) return json({ error: 'token-invalido' }, 401)
    // 🔑 Un token del uploader de GPS no puede escribir el catálogo. Son dos superficies distintas y
    // una de ellas vive dentro de nueve teléfonos que andan por la calle.
    if (tk.proposito !== 'precios') return json({ error: 'token-sin-permiso-de-precios' }, 401)

    /* ── El canal de vuelta (10/09/2026, db/59) ────────────────────────────────────────────────
     * Hasta hoy esta función solo recibía. El horario del envío vivía DENTRO del disparador de una
     * tarea programada de Windows en la PC del cliente, así que cambiarlo exigía que alguien
     * estuviera en esa máquina con permisos de administrador. Ahora el agente pregunta y nosotros
     * contestamos: `?solo_config=1` con el cuerpo vacío devuelve la config y NO toca el catálogo.
     *
     * Va en este endpoint y no en uno nuevo porque acá ya está resuelto lo único que hacía falta
     * —el token → la empresa—, y porque una sola URL en el script del cliente es una sola cosa que
     * puede quedar mal escrita en una PC a la que no tenemos acceso.
     *
     * 🔴 El corte va DESPUÉS de validar `proposito`, no antes: un token de GPS no puede leer la
     * config del canal de precios. Y va ANTES del parseo y de la copia al bucket, así una consulta
     * no gasta nada.
     *
     * ⚠️ Lo que sale por acá lo obedece un script que corre como SYSTEM con RunLevel Highest.
     * `config` es lo que la base dejó pasar por el CHECK de db/59: dos enteros. No agregar rutas,
     * URLs, nombres de archivo ni versiones de script — eso sería ejecución remota con máximos
     * privilegios autorizada por un token que viajó por mail. El código del agente se actualiza
     * mandando un ZIP, y así tiene que seguir siendo. */
    const config = (tk.config ?? null) as Record<string, unknown> | null
    if (url.searchParams.get('solo_config') === '1') return json({ config })

    /* 🩸 COPIA DEL ARCHIVO ANTES DE PARSEAR (25/10/2026, db/90). Va antes de cualquier rechazo para
     * que también quede el archivo que falló, que es el que más se quiere mirar. Si la copia falla,
     * la importación sigue: el catálogo al día importa más que el respaldo de una corrida. */
    if (bytes.length) {
      const ahora = new Date(Date.now() - 3 * 3600 * 1000).toISOString() // hora de Argentina
      const ruta = `${tk.id_empresa}/${ahora.slice(0, 10)}/${ahora.slice(11, 19).replaceAll(':', '-')}`
        + `-${sha256Servidor.slice(0, 8)}.${esJson ? 'json' : 'csv'}`
      try {
        const { error: eSubida } = await admin.storage.from('ingestas-precios')
          .upload(ruta, bytes, { contentType: tipo || 'text/csv', upsert: true })
        if (!eSubida) archivo = ruta
      } catch (_) { /* sin copia, pero con catálogo */ }
    }

    /* 🩸 UN ENVÍO RECHAZADO TAMBIÉN DEJA FILA (09/09/2026).
     *
     * Hasta hoy los 400 se devolvían acá arriba, ANTES de la RPC — y la RPC es la que escribe
     * `ingestas_precios`. O sea que un emisor que falla siempre no dejaba una sola marca en la base:
     * `select count(*) where error is not null` daba 0 con 139 ingestas, y eso se leía como "está
     * todo bien". No estaba todo bien. El 08/09 había DOS máquinas mandando con el mismo token y una
     * era rechazada cada hora, en punto; se descubrió mirando los logs de la CDN, que caducan.
     *
     * Ahora cada rechazo escribe su fila con `error`. Va con `service_role` (no hay policy de INSERT
     * en esa tabla, a propósito) y en `catch` propio: si la bitácora falla, el que manda tiene que
     * recibir igual su código de error, no un 500 nuevo.
     */
    const registrarRechazo = async (motivo: string, extra: Record<string, unknown>, status: number) => {
      try {
        await admin.from('ingestas_precios').insert({
          id_empresa: tk.id_empresa,
          id_usuario: tk.id_usuario,
          origen: 'endpoint',
          error: motivo,
        })
      } catch (_) { /* la bitácora nunca puede tapar la respuesta */ }
      await registrarEmisor(motivo)
      return json({ error: motivo, ...extra }, status)
    }

    /* QUIEN MANDÓ Y CON QUÉ ENCABEZADO (db/60). Va en su propia tabla y no en `ingestas_precios`
     * porque esa fila la escribe la RPC, que no devuelve su id — y con dos emisores disparando al
     * mismo minuto :00, "la fila más reciente" puede ser la del otro.
     *
     * Corre en TODOS los caminos, también en los rechazados: el emisor que falla es justamente el
     * que menos huella deja, que es al revés de lo que conviene. */
    const registrarEmisor = async (resultado: string) => {
      try {
        await admin.from('ingestas_emisor').insert({
          id_empresa: tk.id_empresa,
          id_usuario: tk.id_usuario,
          ip,
          agente,
          bytes: leido ? bytes.length : null,
          separador: separadorDetectado,
          encabezado: encabezadoCrudo,
          columnas_ok: columnasOk,
          columnas_ignoradas: columnasIgnoradas,
          resultado,
          ruta_origen: rutaOrigen,
          equipo,
          version_agente: versionAgente,
          modificado_origen: modificadoOrigen,
          sha256_cliente: sha256Cliente,
          sha256_servidor: leido ? sha256Servidor : null,
          archivo,
        })
      } catch (_) { /* un diagnóstico que rompe el envío es peor que no tenerlo */ }
    }

    // Demasiado grande (G-15): no se leyó entero ni se guardó, queda solo la fila del rechazo.
    if (!leido) return await registrarRechazo('archivo-muy-grande', { max_bytes: MAX_BYTES }, 413)

    /* 🔴 ARCHIVO CORTADO (db/90). Si el agente declaró el hash de lo que mandó y no es el de lo que
     * llegó, el cuerpo se perdió en el camino. No se importa: con `lista_completa` prendida, un
     * archivo a medias da de baja todo lo que no alcanzó a llegar (el freno del 20 % ataja lo grueso,
     * no un corte chico). La copia ya quedó en el bucket para ver qué llegó. */
    if (sha256Cliente && sha256Cliente !== sha256Servidor) {
      return await registrarRechazo('archivo-incompleto', { bytes_recibidos: bytes.length, sha256_recibido: sha256Servidor }, 400)
    }

    // 2) El archivo → filas crudas `{encabezado: valor}`.
    let crudas: Record<string, unknown>[]
    let separador: string | null = null
    if (esJson) {
      const arr = Array.isArray(cuerpoJson) ? cuerpoJson : (cuerpoJson?.filas ?? cuerpoJson?.productos)
      if (!Array.isArray(arr)) return await registrarRechazo('sin-filas', { detalle: 'Se esperaba un array en `filas`.' }, 400)
      crudas = arr as Record<string, unknown>[]
      // Mismo diagnóstico que en el camino de texto, pero las "columnas" son las claves del objeto.
      const claves = Object.keys(crudas[0] || {})
      encabezadoCrudo = claves.join(', ').slice(0, 500)
      separadorDetectado = 'json'
      for (const c of claves) {
        if (ALIAS[normalizar(c)]) columnasOk.push(c)
        else columnasIgnoradas.push(c)
      }
    } else {
      const r = parsearTexto(crudo)
      // Diagnóstico del emisor (db/60). Se recorta a 500: el encabezado alcanza para saber qué
      // manda el ERP. El archivo entero está en el bucket `ingestas-precios` (db/90).
      encabezadoCrudo = (r.primeraLinea || '').slice(0, 500)
      separadorDetectado = r.separador === '\t' ? 'TAB' : r.separador
      // Sólo tiene sentido clasificar si la primera línea ES un encabezado: si no, `columnas` son
      // datos y todo caería en "ignoradas", que se leería como un problema de columnas y no lo es.
      if (r.hayEncabezado) {
        for (const c of (r.columnas || [])) {
          if (ALIAS[normalizar(c)]) columnasOk.push(c)
          else columnasIgnoradas.push(c)
        }
      }
      /* 🩸 SIN ENCABEZADO NO SE ADIVINA (28/08/2026, con `ARTIK.csv`, el primer archivo real).
       *
       * Llegó sin fila de encabezados —arranca directo en `41;MANAOS 12X600ML COLA;9150.00;…`— y sin
       * este corte el resultado era técnicamente correcto pero inútil: la primera línea se tomaba
       * como nombres de columna, no matcheaba ninguno, las 541 filas salían vacías y la respuesta
       * decía "no hay filas válidas". Ese mensaje manda a buscar el problema a cualquier lado menos
       * al que era.
       *
       * Se podría inferir el orden de las columnas y seguir, pero sería un contrato invisible: el
       * día que su ERP inserte una columna, los precios entrarían corridos y **sin ningún error**.
       * Mejor un no rotundo que diga exactamente qué falta.
       */
      if (!r.hayEncabezado) {
        return await registrarRechazo('falta-encabezado', {
          detalle: 'La primera línea del archivo tiene que ser la fila de nombres de columna, con el mismo separador que los datos.',
          primera_linea_recibida: r.primeraLinea?.slice(0, 200),
          separador_detectado: r.separador === '\t' ? 'TAB' : r.separador,
          ejemplo: ['codigo', 'descripcion', 'precio', 'peso', 'unidades', 'categoria', 'marca',
                    'unidad_venta', 'nivel', 'oferta', 'precio_oferta', 'destacado', 'habilitado',
                    'desde_1', 'precio_1', 'desde_2', 'precio_2', 'desde_3', 'precio_3',
                    'desde_4', 'precio_4', 'desde_5', 'precio_5'].join(r.separador || ';'),
        }, 400)
      }
      crudas = r.filas
      separador = r.separador
    }
    if (!crudas.length) return await registrarRechazo('archivo-vacio', {}, 400)
    if (crudas.length > MAX_FILAS) return await registrarRechazo('demasiadas-filas', { max: MAX_FILAS, recibidas: crudas.length }, 413)

    // 3) Filas crudas → filas importables, con el MISMO código que la pantalla de importación.
    const rechazadas: { fila: number; codigo: string; motivo: string }[] = []
    const utiles: Record<string, unknown>[] = []
    crudas.forEach((cruda, i) => {
      const f = filaAImportar(mapearEncabezados(cruda))
      // La fila 1 del archivo son los encabezados, así que la primera de datos es la 2. Es el mismo
      // número que ve la persona al abrir el archivo en Excel — y el que va a buscar para corregir.
      const nroFila = esJson ? i + 1 : i + 2
      if (!f.codigo && !f.descripcion) {
        rechazadas.push({ fila: nroFila, codigo: '', motivo: 'sin código ni descripción' })
        return
      }
      // Los avisos (números ambiguos, escalones a medias) NO descartan la fila: el campo afectado
      // queda sin tocar y el resto entra. Perder el precio base por un escalón mal cargado sería
      // peor que el escalón faltante. Pero se informan, uno por uno.
      for (const a of f.avisos) rechazadas.push({ fila: nroFila, codigo: f.codigo, motivo: a })
      utiles.push(f as Record<string, unknown>)
    })

    /* 🔴 LA DECISIÓN DE BORRAR ESCALAS ES DEL ARCHIVO ENTERO, NO DE CADA FILA. (31/08/2026.)
     *
     * Va DESPUÉS del recorrido y antes de armar el payload, porque necesita ver todas las filas
     * juntas: si ninguna trae un descuento de verdad, el ERP no está usando la función y entonces
     * ninguna fila borra nada. El archivo real (`ARTIK.csv`) trae las tres columnas de escala en
     * CERO, y un cero pedía borrar — con el envío cada hora, eso vaciaba las escalas todos los días.
     * Ver el encabezado de `resolverEscalasDelArchivo`.
     */
    const esc = resolverEscalasDelArchivo(utiles)
    const filas: Record<string, unknown>[] = []
    esc.filas.forEach((fx) => {
      const f = fx as Record<string, any>
      filas.push({
        codigo: f.codigo || null,
        // Cadena vacía = "no vino": la RPC hace `coalesce` contra la fila viva y no la pisa.
        descripcion: f.descripcion || null,
        precio_unitario: f.precio_unitario,
        peso_kg: f.peso_kg,
        unidades: f.unidades,
        categoria: f.categoria || null,
        marca: f.marca || null,
        unidad_venta: f.unidad_venta || null,
        nivel_rentabilidad: f.nivel_rentabilidad,
        oferta: f.oferta,
        precio_oferta: f.precio_oferta,
        // DESTACADO (db/51). `null` = la columna no vino → la RPC hace `coalesce` y NO lo pisa. Sin
        // esa distinción, el envío de precios de todos los días —que no manda esta columna— borraría
        // todos los destacados que se marcaron a mano desde la app.
        destacado: f.destacado,
        /* 🩸 HABILITADO FALTABA ACÁ, Y LA PRUEBA DE PUNTA A PUNTA LO CAZÓ (01/09/2026, db/54).
         *
         * Ésta es la CUARTA lista blanca del camino de importación —las otras tres están en
         * `ImportarProductos.jsx` y en `CatalogContext`— y falla igual que las otras: sin la clave,
         * el CSV se parsea bien, `filaAImportar` devuelve `habilitado: false` correctamente, la
         * respuesta dice `creados: 1` y el producto queda VIGENTE. Ni un error, ni un aviso.
         * Verificado mandando un CSV con `habilitado;no` por el endpoint real: el producto se creó
         * habilitado.
         *
         * `null` = la columna no vino en el encabezado → la RPC no toca a nadie. */
        habilitado: f.habilitado,
        // Se omite la clave si la planilla no traía columnas de escala. La RPC distingue tres
        // casos y ausente ≠ `[]`: ausente es "no toques", `[]` es "borrá la escala".
        ...(f.escalas === null ? {} : { escalas: f.escalas }),
      })
    })

    if (!filas.length) {
      return await registrarRechazo('sin-filas-validas', { recibidas: crudas.length, rechazadas }, 400)
    }

    // 4) La RPC decide. Trae adentro el freno del 20 % de bajas y escribe la bitácora.
    const { data, error } = await admin.rpc('importar_precios', {
      p_empresa: tk.id_empresa,
      p_filas: filas,
      p_lista_completa: listaCompleta,
      p_usuario: tk.id_usuario,
      p_origen: 'endpoint',
      /* 🩸 EL ENVÍO AUTOMÁTICO NO PISA LOS NOMBRES (28/08/2026, ver db/50).
       *
       * El export del ERP trae la descripción cortada a 20 caracteres: 407 de 541 filas del primer
       * archivo real llegaron mutiladas (`MANAOS 12X600ML COLA` sin el `FDO`, `PLACER 12X500ML ANAN`
       * por `ANANA`). Es un ancho fijo de su sistema. En la base los nombres están completos, y
       * pisarlos degradaría todos los días —en silencio— el catálogo que ve el vendedor y el
       * comerciante en la tablet.
       *
       * Un producto NUEVO sí se lleva el nombre del archivo aunque venga cortado: una fila sin nombre
       * no se puede mostrar. Se corrige a mano desde el control de códigos.
       *
       * La planilla manual sigue pisando, que es lo que uno espera al editar un producto a mano.
       */
      p_pisar_descripcion: pisarDescripcion,
    })
    if (error) return await registrarRechazo('importar', { detalle: error.message }, 500)

    // 🔴 El freno devuelve 409 y NO es un fallo del cliente: es "esto es demasiado grande para
    // hacerlo sin que nadie mire". El cuerpo trae el número exacto para que se pueda decidir.
    if (data?.error === 'demasiadas-bajas') {
      await registrarEmisor('demasiadas-bajas')
      // `config` viaja también acá: un cliente trabado en 409 durante días igual tiene que poder
      // enterarse de un cambio de horario. Si sólo la mandáramos en el camino feliz, el único
      // cliente que necesita que lo ayudemos sería el que se queda sin recibir nada.
      return json({ ...data, rechazadas, separador, config }, 409)
    }

    // Las rechazadas de la RPC (filas sin código ni descripción) y las de acá (avisos de parseo)
    // se juntan: al cliente le da igual en qué capa se descartó algo, quiere la lista completa.
    const todas = [...(Array.isArray(data?.rechazadas) ? data.rechazadas : []), ...rechazadas]
    // Las escalas se informan SIEMPRE que el archivo hable de ellas, incluso para decir que no se
    // tocó ninguna. Queda en el registro diario que guarda el script del cliente, que es el único
    // lugar donde se puede notar un borrado que no correspondía.
    /* Cuántas categorías se ignoraron por venir como código de rubro. Queda en el registro diario
     * que guarda el script del cliente, que es el único lugar donde alguien de su lado lo puede
     * notar — y es la señal de que todavía no mandan los nombres. */
    const catsIgnoradas = esc.filas.filter((f) => (f as any).categoriaEsCodigo).length
    const infoCategorias = catsIgnoradas > 0 ? { categorias_ignoradas: catsIgnoradas } : {}
    const infoEscalas = esc.usaEscalas
      ? { escalas_cargadas: esc.filas.filter((f) => Array.isArray((f as any).escalas) && (f as any).escalas.length > 0).length,
          escalas_borradas: esc.aBorrar }
      : (esc.neutralizadas > 0 ? { escalas_sin_tocar: esc.neutralizadas } : {})
    await registrarEmisor('ok')
    // `config` va al final para que gane sobre cualquier clave homónima que devuelva la RPC.
    // `archivo` le dice al cliente dónde quedó la copia (null si no se pudo guardar).
    return json({ ...data, rechazadas: todas, separador, ...infoCategorias, ...infoEscalas, archivo, config })
  } catch (e) {
    return json({ error: 'excepcion', detalle: String((e as Error)?.message || e) }, 500)
  }
})
