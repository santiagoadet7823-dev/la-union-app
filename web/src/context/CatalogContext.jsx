import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from './AuthContext'
import { inferCategoria } from '../lib/categoria'
import { codigoKey } from '../lib/texto'
import { normalizarEscalas } from '../lib/precios'
import { uid } from '../lib/uid'
import { supabase, hasSupabase } from '../services/supabase'
import { enqueueMutacion, flushMutaciones, startWriteQueue } from '../services/sync/writeQueue'
import { iniciarRespaldoPedidos } from '../services/sync/respaldoPedidos'
import { startPosQueue } from '../services/sync/queue'
import { fetchCatalogo, leerCacheCatalogo, escribirCacheCatalogo, selloDePrecios, selloDeClientes } from '../services/data/catalogo'
import { BUCKET_PRODUCTOS, rutasImagenProducto } from '../services/data/productoImagen'

/**
 * Catálogo real desde Supabase (clientes + productos), aislado por empresa vía
 * RLS. Ya no hay datos de prueba: arranca vacío y los cargan los usuarios
 * (los clientes los cargan a mano vendedor/repartidor/admin; el catálogo, el admin).
 *
 * Expone shapes cómodos para las vistas + acciones de alta y recarga.
 */
const CatalogContext = createContext(null)

// Mapea fila de `clientes` (DB) a la forma que consumen las vistas.
export function mapCliente(c) {
  return {
    id: c.id,
    codigo: c.codigo,
    name: c.nombre_comercio,
    loc: c.localidad || '',
    // Calle y número (db/99, plan 30). No viaja al ERP: es para encontrar el comercio.
    direccion: c.direccion || '',
    lat: c.lat,
    lng: c.lng,
    dias: c.dias_visita || '',
    frecuencia: c.frecuencia || '',
    geofence: c.geofence_radio || 75,
    horario: c.horario || '',
    telefono: c.telefono || '',
    contacto: c.contacto || '',
    // `activo` = CONFIRMADO (lo cargó un móvil y falta que gestión lo valide).
    // `archivado` = sacado de circulación. Son dos ejes independientes, no dos valores del mismo.
    activo: c.activo,
    archivado: !!c.archivado_ts,
    idZona: c.id_zona || null,
    idVendedor: c.id_vendedor || null,
    // La condición de pago pactada con el comercio (db/62). Sin esto el vendedor elegiría lo
    // mismo cuarenta veces por día, y a la cuadragésima elegiría mal.
    formaPagoDefault: c.forma_pago_default || null,
    // Quién lo dio de alta y cuándo (db/89, los pone el servidor). Null en los anteriores al
    // historial. Decide si el vendedor ve el desplegable "Historial": sólo el que lo creó.
    creadoPor: c.creado_por || null,
    creadoTs: c.creado_ts || null,
    // db/92. `exportado` = el ERP ya conoce a este comercio por su código, que desde ahí no se
    // cambia desde la app (lo frena también un trigger). `codigoSolicitado` = el número que pidió
    // el teléfono cuando el servidor tuvo que darle otro por una colisión offline.
    exportado: !!c.exportado_ts,
    codigoSolicitado: c.codigo_reasignado_ts ? (c.codigo_solicitado || null) : null,
  }
}

// Mapea fila de `productos` (DB) a la forma que consumen las vistas.
function mapProducto(p) {
  return {
    id: p.id,
    codigo: p.codigo,
    name: p.descripcion,
    price: Number(p.precio_unitario) || 0,
    kg: Number(p.peso_kg) || 0,
    cat: p.categoria || inferCategoria(p.descripcion || ''),
    // Catálogo visual: foto, unidades por bulto, nivel de rentabilidad (1..4 → color del
    // marco, NO es el margen real) y oferta. Ver db/08_catalogo_visual.sql.
    imagen: p.imagen_url || null,
    unidades: p.unidades != null ? Number(p.unidades) : null,
    nivel: p.nivel_rentabilidad != null ? Number(p.nivel_rentabilidad) : null,
    oferta: !!p.oferta,
    precioOferta: p.precio_oferta != null ? Number(p.precio_oferta) : null,
    // DESTACADO (db/51): lo que hay que empujar. Alimenta el chip "Destacados" del vendedor, que va
    // primero en la fila de filtros. Es un flag explícito —lo marca el catálogo o la lista del ERP—
    // y NO se deduce del historial de pedidos: ver el encabezado de db/51_destacado.sql.
    destacado: !!p.destacado,
    // `marca` es un EJE DISTINTO de `cat`, no un sinónimo (db/38). Hasta que existió la columna, la
    // marca se venía colando dentro de la categoría: por eso "Manaos" quedó partido en 5 categorías
    // por tamaño de envase y 183 productos cayeron en "Otros".
    marca: p.marca || null,
    unidadVenta: p.unidad_venta || null,
    // Escalones de precio por cantidad (db/48). Se NORMALIZA al leer aunque la base ya guarde la
    // forma canónica: la columna es `jsonb` y la puede haber escrito la planilla, el editor de la
    // ficha o el endpoint del ERP. Que las tres ordenen bien es una suposición; esto es un hecho.
    // El `check` de la base sólo valida que sea un array de hasta 5, no la forma de adentro.
    escalas: normalizarEscalas(p.escalas),
    // NULL = vigente, igual que `clientes.archivado_ts` (ver `descontinuado_ts` en db/38).
    descontinuado: !!p.descontinuado_ts,
    // Lo sostiene una PERSONA (alta a mano o rehabilitado desde el catálogo): la importación no lo
    // da de baja por estar ausente del archivo del ERP. Ver db/54.
    fijado: !!p.fijado_ts,
  }
}

/**
 * Cada cuánto se pregunta el sello de precios con la app ABIERTA, y el piso mínimo entre dos
 * consultas. El piso es lo que evita que abrir y cerrar la app diez veces en un mostrador dispare
 * diez viajes:  es un gesto humano y se repite mucho más seguido que el reloj.
 *
 * 20 min contra un envío que llega 3 veces al día: el peor caso es que un precio nuevo tarde 20
 * minutos en verse si el vendedor tiene la app abierta y quieta — y 0 si la vuelve a abrir, que es
 * lo que pasa en cada comercio.
 */
const REFRESCO_MS = 20 * 60 * 1000
const SELLO_MIN_MS = 5 * 60 * 1000

export function CatalogProvider({ children }) {
  const { idEmpresa, rol, user } = useAuth()
  // El encargado también carga clientes como preventista (quedan como "suyos").
  const esMovil = rol === 'vendedor' || rol === 'repartidor' || rol === 'encargado'
  // Marketing trabaja SOLO el catálogo (db/82): ni descarga ni cachea clientes ni zonas.
  const soloCatalogo = rol === 'marketing'
  // Depósito trabaja en el WMS (db/128): acá no se descarga ni se cachea nada, y no se arrancan las colas de subida
  // porque la base le cierra esas tablas. Lo que haya quedado sin subir de otro rol sigue guardado en el equipo.
  const sinDatos = rol === 'deposito'
  const [productos, setProductos] = useState([])
  const [clientes, setClientes] = useState([])
  const [zonas, setZonas] = useState([])
  const [categorias, setCategorias] = useState([]) // filas de la tabla `categorias` (gestionadas)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  // Marca si ya se aplicó un snapshot de RED, para que la hidratación de caché (que
  // resuelve async, más lenta en el APK por el init de SQLite) no pise datos frescos.
  const netAppliedRef = useRef(false)
  // ¿Ya hay algo en pantalla (de caché o de red)? Es lo que decide si `recargar` muestra el
  // spinner o revalida en silencio. Va en ref y no en estado: sólo se lee dentro de callbacks.
  const hayDatosRef = useRef(false)
  /**
   * CON QUE CATALOGO se esta trabajando: `{ bajadoTs, sello }`.
   *   · `bajadoTs` — cuando ESTE telefono bajo el catalogo (epoch ms).
   *   · `sello`    — cuando el ERP cambio la lista de precios (ISO, o null).
   * Sale de la cache al arrancar y se refresca en cada `recargar()` con red. Se estampa en cada
   * pedido (useJornada) y se imprime en el ticket, para poder detectar al vendedor que estuvo
   * offline con precios viejos. El ref es para leerlo desde callbacks sin re-suscribirse.
   */
  const [catalogoMeta, setCatalogoMeta] = useState({ bajadoTs: null, sello: null })
  const metaRef = useRef(catalogoMeta)

  // Aplica un snapshot CRUDO de DB al estado de vista.
  const aplicar = useCallback((raw) => {
    hayDatosRef.current = true
    setProductos((raw?.productos || []).map(mapProducto))
    setClientes((raw?.clientes || []).map(mapCliente))
    setZonas(raw?.zonas || [])
    setCategorias(raw?.categorias || [])
  }, [])

  // El sello de la última importación de precios que este teléfono ya aplicó, y cuándo se preguntó
  // por última vez. Van en refs y no en estado: cambiarlos no tiene que redibujar nada.
  const selloRef = useRef(null)
  // Ídem para la cartera (db/92): altas y reasignaciones de código. Ver `selloDeClientes`.
  const selloClientesRef = useRef(null)
  const ultimoSelloChequeoRef = useRef(0)

  const recargar = useCallback(async () => {
    if (sinDatos) return
    // 🩸 EL SPINNER SÓLO SI NO HAY NADA QUE MOSTRAR (10/09/2026). Acá había un `setLoading(true)`
    // incondicional, y es lo que hacía desaparecer la lista de clientes en la calle.
    //
    // La secuencia era: la caché hidrata y pinta los 2.016 clientes → este `recargar` se dispara y
    // pone `loading` en true → `InicioTab` cambia la lista entera por "Cargando clientes…" → y con
    // señal mala `fetchCatalogo` no volvía por dos minutos. O sea: el vendedor con TODOS los datos
    // guardados en el teléfono mirando un cartel de carga. Peor todavía, no era sólo al arrancar:
    // el refresco por sello de precios llama a `recargar()` a mitad de jornada, así que la lista
    // podía volver a "Cargando…" en cualquier momento.
    //
    // `loading` significa "no tengo nada que mostrarte", no "estoy revalidando". Revalidar con
    // datos en pantalla es justo lo que hace bien un offline-first: se hace callado y, si falla,
    // el guard de abajo conserva lo que había.
    if (!hayDatosRef.current) setLoading(true)
    const { productos: prod, clientes: cli, zonas: zon, categorias: cat, error: err } = await fetchCatalogo(idEmpresa, { soloCatalogo })
    // Offline / falla sin datos: NO pisar con vacío — se conserva lo hidratado de
    // caché (mejor mostrar los últimos datos conocidos que una lista vacía).
    if (err && prod.length === 0 && cli.length === 0 && zon.length === 0) {
      setError(err)
      setLoading(false)
      return
    }
    setError(err || null)
    const raw = { productos: prod, clientes: cli, zonas: zon, categorias: cat }
    netAppliedRef.current = true
    aplicar(raw)
    // Solo persistir un snapshot COMPLETO (sin error). Un fallo PARCIAL (una tabla
    // vacía por error de red/RLS mientras otra sí trajo datos) no debe pisar la caché
    // buena de la tabla que falló.
    if (!err) {
      // 🩸 EL SELLO SE PIDE ACÁ Y SE GUARDA CON EL SNAPSHOT (10/09/2026). Es un escalar (una RPC
      // que devuelve un timestamp) al lado de las cuatro consultas paginadas que acaban de correr:
      // el costo es despreciable y a cambio el teléfono queda sabiendo, OFFLINE, con qué lista de
      // precios está trabajando y desde cuándo. Antes el sello vivía sólo en un `useRef` que se
      // perdía en cada recarga del WebView, y la primera vuelta encima lo descartaba.
      // Si la RPC falla, `selloDePrecios` devuelve null y se guarda igual: el `bajadoTs` —que es
      // el dato que de verdad delata al que trabajó offline— no depende de ella.
      const sello = await selloDePrecios(idEmpresa)
      const meta = { bajadoTs: Date.now(), sello }
      metaRef.current = meta
      setCatalogoMeta(meta)
      escribirCacheCatalogo(idEmpresa, raw, meta, soloCatalogo)
    }
    setLoading(false)
  }, [idEmpresa, aplicar, soloCatalogo, sinDatos])

  // Offline-first: hidratar de inmediato desde la caché (si existe) para que la app
  // muestre datos al toque aunque no haya red, y luego revalidar contra Supabase. Si
  // la red ya aplicó un snapshot, la caché NO lo pisa (evita el race hidratación/red).
  useEffect(() => {
    let alive = true
    netAppliedRef.current = false // nueva empresa / mount: permitir hidratar de caché
    // Empresa nueva = no hay nada de ella en pantalla, así que el spinner SÍ corresponde. Sin
    // esto, cambiar de empresa mostraría el catálogo de la anterior mientras carga el nuevo.
    hayDatosRef.current = false
    if (sinDatos) {
      // Si el rol cambió con la app abierta, lo que ya estaba en memoria también se va.
      aplicar(null)
      setLoading(false)
      return undefined
    }
    leerCacheCatalogo(idEmpresa, soloCatalogo).then((cached) => {
      if (alive && cached && !netAppliedRef.current) {
        aplicar(cached)
        // `bajadoTs`/`sello` pueden no estar: es la cache escrita antes del 10/09/2026. Se hidrata
        // igual con null y el ticket no dibuja el bloque — nunca descartar la cache por eso.
        const meta = { bajadoTs: cached.bajadoTs ?? null, sello: cached.sello ?? null }
        metaRef.current = meta
        setCatalogoMeta(meta)
        setLoading(false)
      }
    })
    return () => { alive = false }
  }, [idEmpresa, aplicar, soloCatalogo, sinDatos])

  useEffect(() => { recargar() }, [recargar])

  /**
   * 🩸 QUE UN PRECIO NUEVO LLEGUE AL TELÉFONO QUE YA ESTÁ EN LA CALLE (29/08/2026).
   *
   * Hasta hoy el efecto de arriba era TODO el refresco: una sola carga al montar. El vendedor abre
   * la app a las 8 y el catálogo le queda congelado la jornada entera. Con el envío automático de
   * precios pasando a varios horarios —porque la distribuidora corrige precios a media mañana y a
   * la tarde— eso deja de ser un detalle: el teléfono mostraría los precios de las 6 hasta el día
   * siguiente, y el vendedor cobraría mal con el comerciante enfrente.
   *
   * CÓMO, sin quemar los datos del empleado (regla 48). No se recarga por reloj: se pregunta el
   * SELLO —una fila, ~200 bytes— y sólo si cambió se paga `recargar()`, que baja 529 productos y
   * 2.014 clientes. Con tres envíos por día son tres recargas, no una cada veinte minutos.
   *
   * CUÁNDO se pregunta:
   *   · al volver la app a primer plano — que es el gesto real: el vendedor la abre en cada
   *     comercio, y ése es justo el momento en que el precio importa;
   *   · y cada `REFRESCO_MS` mientras está abierta, para el caso de que la tenga a la vista.
   * Con un piso de `SELLO_MIN_MS` entre consultas, para que abrir y cerrar la app diez veces en un
   * mostrador no dispare diez viajes.
   *
   * ⚠️ `visibilitychange` y NO `requestAnimationFrame` ni nada que dependa de frames: con el
   * documento oculto rAF no corre (regla 35), y esto tiene que despertar justo al volver.
   */
  useEffect(() => {
    if (!idEmpresa || sinDatos) return undefined
    let vivo = true

    const chequear = async () => {
      if (!vivo || document.visibilityState !== 'visible') return
      const ahora = Date.now()
      if (ahora - ultimoSelloChequeoRef.current < SELLO_MIN_MS) return
      ultimoSelloChequeoRef.current = ahora
      // Los dos sellos en paralelo: son dos filas, y cualquiera de los dos que se haya movido paga
      // UNA sola recarga. Marketing no baja clientes (db/82), así que no pregunta el de la cartera.
      const [sello, selloCli] = await Promise.all([
        selloDePrecios(idEmpresa),
        soloCatalogo ? null : selloDeClientes(idEmpresa),
      ])
      if (!vivo) return
      // La primera vuelta de cada sello sólo memoriza: no se sabe con qué datos se arrancó, y
      // recargar acá sería pagar la bajada completa en cada arranque para nada. Un sello null (sin
      // envíos todavía, o error de red) no cuenta como cambio.
      let cambio = false
      if (sello) {
        if (selloRef.current === null) selloRef.current = sello
        else if (sello !== selloRef.current) { selloRef.current = sello; cambio = true }
      }
      if (selloCli) {
        if (selloClientesRef.current === null) selloClientesRef.current = selloCli
        else if (selloCli !== selloClientesRef.current) { selloClientesRef.current = selloCli; cambio = true }
      }
      if (cambio) recargar()
    }

    const alVolver = () => { if (document.visibilityState === 'visible') chequear() }
    document.addEventListener('visibilitychange', alVolver)
    const i = setInterval(chequear, REFRESCO_MS)
    chequear()
    return () => { vivo = false; document.removeEventListener('visibilitychange', alVolver); clearInterval(i) }
  }, [idEmpresa, recargar, soloCatalogo, sinDatos])
  // Arranca el auto-flush GLOBAL de ambas colas offline (escrituras de catálogo + posiciones GPS),
  // independiente del rastreo. Así el recorrido capturado sin internet sube al reconectar/volver a
  // primer plano aunque la jornada ya haya terminado.
  useEffect(() => {
    if (sinDatos) return
    startWriteQueue(); startPosQueue(); iniciarRespaldoPedidos()
  }, [sinDatos])

  /**
   * Alta de cliente. Offline-first: genera el id (uuid) del lado del cliente,
   * actualiza el estado local YA (optimista) y encola la escritura; si no hay red,
   * NO se pierde — se sincroniza al reconectar. Los que carga un vendedor/repartidor
   * quedan sin confirmar (activo=false) hasta que el admin los confirme.
   */
  const addCliente = useCallback(async (c) => {
    const row = {
      id: uid(),
      id_empresa: idEmpresa,
      codigo: c.codigo || null,
      nombre_comercio: c.nombre_comercio,
      lat: c.lat ?? null,
      lng: c.lng ?? null,
      localidad: c.localidad || null,
      direccion: c.direccion || null,
      dias_visita: c.dias_visita || null,
      frecuencia: c.frecuencia || null,
      geofence_radio: c.geofence_radio || 75,
      horario: c.horario || null,
      telefono: c.telefono || null,
      contacto: c.contacto || null,
      id_vendedor: esMovil ? (user?.id || null) : (c.id_vendedor || null),
      id_zona: c.id_zona || null,
      activo: !esMovil,
      // Lo pisa el servidor con `auth.uid()` (db/89); va acá para que la vista sepa ya quién lo creó.
      creado_por: user?.id || null,
      // La hora del DISPOSITIVO al tocar "Guardar", no la de subida (db/92): es la que decide quién
      // se queda el código si dos vendedores sin señal tomaron el mismo. El servidor la recorta a su
      // `now()`. Sin db/92 aplicada, el trigger de db/89 la pisa con `now()` y no pasa nada.
      creado_ts: new Date().toISOString(),
    }
    setClientes((prev) => [...prev, mapCliente(row)].sort((a, b) => a.name.localeCompare(b.name)))
    await enqueueMutacion({ op_uid: uid(), table: 'clientes', op: 'insert', payload: row })
    flushMutaciones()
    return { ok: true, cliente: mapCliente(row), requiereConfirmacion: esMovil }
  }, [idEmpresa, esMovil, user])

  /** Alta de producto (admin/encargado), offline-first. */
  const addProducto = useCallback(async (p) => {
    const row = {
      // 🩸 SE RESPETA EL `id` QUE MANDA EL LLAMADOR (27/08/2026). Acá había un `uid()` a secas que
      // DESCARTABA el id recibido, y `NuevoProducto.jsx` lo genera antes de guardar justamente
      // porque la ruta de la foto en Storage es `${idEmpresa}/${id}.webp`: la imagen se subía con un
      // id y la fila quedaba con otro. La foto se veía igual (la URL es absoluta), así que el bug
      // era invisible — pero `deleteProducto` borra por `rutasImagenProducto(idEmpresa, id)` y nunca
      // encontraba ese archivo. Cada alta con foto dejaba una huérfana en el bucket.
      id: p.id || uid(),
      id_empresa: idEmpresa,
      codigo: p.codigo || null,
      descripcion: p.descripcion,
      precio_unitario: p.precio_unitario || 0,
      peso_kg: p.peso_kg || 0,
      categoria: p.categoria || inferCategoria(p.descripcion || ''),
      imagen_url: p.imagen_url || null,
      unidades: p.unidades ?? null,
      nivel_rentabilidad: p.nivel_rentabilidad ?? null,
      oferta: !!p.oferta,
      precio_oferta: p.precio_oferta ?? null,
      destacado: !!p.destacado,
      // 🩸 `marca` y `unidad_venta` FALTABAN ACÁ (encontrado el 27/08/2026 al agregar `escalas`).
      // Esta lista es una lista blanca IMPLÍCITA: se arma campo por campo y lo que no está, no se
      // guarda. `NuevoProducto.jsx` los manda en `base` desde que existen (db/38), así que dar de
      // alta un producto desde el formulario venía perdiendo la marca y la unidad de venta **sin un
      // solo error** — el alta decía "listo" y el producto quedaba a medias. Es el modo de falla que
      // esta forma de escribir invita: agregar una columna en la base y en el form no alcanza, hay
      // que acordarse de esta lista.
      marca: p.marca ?? null,
      unidad_venta: p.unidad_venta ?? null,
      escalas: normalizarEscalas(p.escalas),
      // 🩸 UN ALTA A MANO NACE FIJADA (db/54). El envío del ERP corre CADA HORA con la baja por
      // ausencia prendida, y un producto cargado acá no está en su archivo: sin esto, marketing
      // carga un producto y lo ve desaparecer antes de que termine la hora, sin ninguna
      // explicación. La columna ya tiene `default now()`, pero se manda explícito para que la fila
      // optimista que se pinta en pantalla diga lo mismo que la que va a quedar en la base.
      fijado_ts: new Date().toISOString(),
    }
    setProductos((prev) => [...prev, mapProducto(row)].sort((a, b) => a.name.localeCompare(b.name)))
    await enqueueMutacion({ op_uid: uid(), table: 'productos', op: 'insert', payload: row })
    flushMutaciones()
    return { ok: true, producto: mapProducto(row) }
  }, [idEmpresa])

  /**
   * Edición parcial de producto (ABM admin). `patch` en columnas de DB. Offline-first,
   * mismo patrón que updateCliente: merge optimista + encolar update idempotente.
   */
  const updateProducto = useCallback(async (id, patch) => {
    // Mapea las columnas DB del patch a la forma de vista para el merge optimista.
    const vista = {}
    if ('descripcion' in patch) vista.name = patch.descripcion
    if ('codigo' in patch) vista.codigo = patch.codigo || null
    if ('precio_unitario' in patch) vista.price = Number(patch.precio_unitario) || 0
    if ('peso_kg' in patch) vista.kg = Number(patch.peso_kg) || 0
    if ('categoria' in patch) vista.cat = patch.categoria || inferCategoria(patch.descripcion || '')
    if ('imagen_url' in patch) vista.imagen = patch.imagen_url || null
    if ('unidades' in patch) vista.unidades = patch.unidades ?? null
    if ('nivel_rentabilidad' in patch) vista.nivel = patch.nivel_rentabilidad ?? null
    if ('oferta' in patch) vista.oferta = !!patch.oferta
    if ('precio_oferta' in patch) vista.precioOferta = patch.precio_oferta ?? null
    if ('destacado' in patch) vista.destacado = !!patch.destacado
    if ('marca' in patch) vista.marca = patch.marca || null
    if ('unidad_venta' in patch) vista.unidadVenta = patch.unidad_venta || null
    if ('escalas' in patch) vista.escalas = normalizarEscalas(patch.escalas)
    if ('descontinuado_ts' in patch) vista.descontinuado = !!patch.descontinuado_ts
    if ('fijado_ts' in patch) vista.fijado = !!patch.fijado_ts
    setProductos((prev) => prev.map((p) => (p.id === id ? { ...p, ...vista } : p)).sort((a, b) => a.name.localeCompare(b.name)))
    await enqueueMutacion({ op_uid: uid(), table: 'productos', op: 'update', id, payload: patch })
    flushMutaciones()
    return { ok: true }
  }, [])

  /**
   * Baja de producto (ABM admin). Offline-first; el DELETE es idempotente al reintentar.
   *
   * 🩸 Y SE LLEVA LA FOTO (18/08/2026). Hasta hoy esto borraba la fila y dejaba la imagen en
   * Storage para siempre: medido, **626 fotos huérfanas (13 MB) contra 0 productos**. Nadie se
   * entera nunca, porque una foto sin producto no se muestra en ningún lado — solo se paga.
   *
   * Las dos operaciones van por la MISMA cola y en este orden, que importa: si se borrara la foto
   * primero y la fila fallara, quedaría un producto visible con la imagen rota. Al revés, lo peor
   * que puede pasar es lo que ya pasaba (una huérfana), y encima se reintenta.
   *
   * ⚠️ `idEmpresa` es el de la IDENTIDAD (`useAuth`), no el scope activo — regla 32. La ruta de la
   * foto se armó con ese mismo valor al subirla, así que tienen que coincidir o el borrado apunta
   * a una carpeta que no es.
   */
  const deleteProducto = useCallback(async (id) => {
    setProductos((prev) => prev.filter((p) => p.id !== id))
    await enqueueMutacion({ op_uid: uid(), table: 'productos', op: 'delete', id })
    await enqueueMutacion({
      op_uid: uid(), op: 'borrarArchivos',
      bucket: BUCKET_PRODUCTOS, paths: rutasImagenProducto(idEmpresa, id),
    })
    flushMutaciones()
    return { ok: true }
  }, [idEmpresa])

  /** Edición parcial de cliente (ficha admin). patch en columnas de DB. Offline-first. */
  const updateCliente = useCallback(async (id, patchEntrante) => {
    // 🩸 LA ZONA LLEVA EL VENDEDOR, también acá (18/09/2026, db/75). Cambiar la zona de un cliente
    // le pone el dueño de esa zona, salvo que el patch ya traiga un vendedor explícito. La base lo
    // garantiza con un trigger; esto es para que la vista y el modo offline muestren AHORA lo que la
    // base va a decir cuando drene la cola — antes el select de zona del menú Zonas dejaba 25
    // clientes de BURELA sin vendedor hasta que alguien se diera cuenta.
    let patch = patchEntrante
    if ('id_zona' in patch && !('id_vendedor' in patch) && patch.id_zona) {
      const z = zonas.find((x) => x.id === patch.id_zona)
      if (z?.id_vendedor) patch = { ...patch, id_vendedor: z.id_vendedor }
    }
    // Merge optimista: mapea las columnas DB del patch a la forma de vista.
    const vista = {}
    if ('id_zona' in patch) vista.idZona = patch.id_zona || null
    if ('id_vendedor' in patch) vista.idVendedor = patch.id_vendedor || null
    if ('activo' in patch) vista.activo = patch.activo
    if ('archivado_ts' in patch) vista.archivado = !!patch.archivado_ts
    if ('nombre_comercio' in patch) vista.name = patch.nombre_comercio
    if ('localidad' in patch) vista.loc = patch.localidad || ''
    if ('direccion' in patch) vista.direccion = patch.direccion || ''
    // Edición a profundidad (ficha admin): reflejar también estos campos en la vista al toque.
    if ('codigo' in patch) vista.codigo = patch.codigo || null
    if ('horario' in patch) vista.horario = patch.horario || ''
    if ('dias_visita' in patch) vista.dias = patch.dias_visita || ''
    if ('frecuencia' in patch) vista.frecuencia = patch.frecuencia || ''
    if ('geofence_radio' in patch) vista.geofence = patch.geofence_radio || 75
    if ('telefono' in patch) vista.telefono = patch.telefono || ''
    if ('contacto' in patch) vista.contacto = patch.contacto || ''
    if ('forma_pago_default' in patch) vista.formaPagoDefault = patch.forma_pago_default || null
    // Ubicar un cliente importado sin coordenadas: reflejar lat/lng en la vista al toque.
    if ('lat' in patch) vista.lat = patch.lat ?? null
    if ('lng' in patch) vista.lng = patch.lng ?? null
    setClientes((prev) => prev.map((c) => (c.id === id ? { ...c, ...vista } : c)).sort((a, b) => a.name.localeCompare(b.name)))
    await enqueueMutacion({ op_uid: uid(), table: 'clientes', op: 'update', id, payload: patch })
    flushMutaciones()
    return { ok: true }
  }, [zonas])

  /**
   * Baja de cliente (solo gestión: admin/encargado/superadmin — la RLS `clientes_del` lo
   * exige). Offline-first: saca la fila del estado local YA y encola el DELETE; si no hay
   * red, se sincroniza al reconectar. Reintentar es idempotente (borrar lo ya borrado no falla).
   *
   * 🩸 Un cliente con pedidos o visitas NO se borra: `pedidos.id_cliente` y `visitas.id_cliente`
   * son FK sin ON DELETE a propósito, y el DELETE rebota con 23503 DESPUÉS de que la pantalla ya
   * dijo "eliminado" (25/10/2026: "Prueba pedido 2" rebotó 4 veces, primero por un pedido anulado
   * y después por dos visitas del día). Antes de llamar a esto, `historialDeCliente`; con
   * historial, se archiva.
   */
  const deleteCliente = useCallback(async (id) => {
    setClientes((prev) => prev.filter((c) => c.id !== id))
    await enqueueMutacion({ op_uid: uid(), table: 'clientes', op: 'delete', id })
    flushMutaciones()
    return { ok: true }
  }, [])

  /**
   * Cuántos pedidos y visitas apuntan a un cliente, preguntado al servidor. `null` si no contestó
   * (sin señal): en ese caso no se sabe si borrar va a rebotar, así que no se borra.
   * @returns {Promise<{pedidos:number, visitas:number}|null>}
   */
  const historialDeCliente = useCallback(async (id) => {
    if (!hasSupabase) return null
    try {
      const [p, v] = await Promise.all([
        supabase.from('pedidos').select('id', { count: 'exact', head: true }).eq('id_cliente', id),
        supabase.from('visitas').select('id', { count: 'exact', head: true }).eq('id_cliente', id),
      ])
      if (p.error || v.error || p.count == null || v.count == null) return null
      return { pedidos: p.count, visitas: v.count }
    } catch (_) {
      return null
    }
  }, [])

  /**
   * Archiva (o desarchiva) VARIOS clientes de una. Los saca de circulación sin borrarlos.
   *
   * 🩸 Va por `updateMany`, UNA entrada en la cola para las N filas. Encolar N mutaciones sueltas
   * era lo obvio y está mal: la cola tiene tope de 2.000 con `slice(-MAX)`, así que archivar 195
   * clientes puede empujar fuera de la ventana mutaciones más viejas todavía sin subir, y se
   * pierden calladas (regla 20 de CLAUDE.md).
   *
   * `archivado_ts` lo pone el cliente y no `now()` de Postgres a propósito: la operación tiene que
   * poder encolarse sin red y conservar el instante REAL en que la persona la hizo, no el de
   * cuando la cola drenó — que puede ser horas después.
   *
   * @param {string[]} ids
   * @param {boolean} archivar  true archiva, false devuelve a circulación
   */
  const archivarClientes = useCallback(async (ids, archivar = true) => {
    if (!Array.isArray(ids) || !ids.length) return { ok: true, n: 0 }
    const ts = archivar ? new Date().toISOString() : null
    const set = new Set(ids)
    setClientes((prev) => prev.map((c) => (set.has(c.id) ? { ...c, archivado: archivar } : c)))
    await enqueueMutacion({ op_uid: uid(), table: 'clientes', op: 'updateMany', ids, payload: { archivado_ts: ts } })
    flushMutaciones()
    return { ok: true, n: ids.length }
  }, [])

  /** Alta de zona (admin/encargado), offline-first. La zona lleva número (código) y vendedor dueño. */
  const addZona = useCallback(async (z) => {
    const row = {
      id: uid(), id_empresa: idEmpresa, nombre: z.nombre, color: z.color || null,
      numero: z.numero ?? null, id_vendedor: z.id_vendedor || null, abrev: z.abrev || null,
    }
    setZonas((prev) => [...prev, row].sort((a, b) => a.nombre.localeCompare(b.nombre)))
    await enqueueMutacion({ op_uid: uid(), table: 'zonas', op: 'insert', payload: row })
    flushMutaciones()
    return { ok: true, zona: row }
  }, [idEmpresa])

  /**
   * Importación masiva de clientes (planilla). Acción de admin: NO aplica el override
   * `esMovil` de addCliente (que forzaría id_vendedor=user y activo=false).
   *
   * UPSERT por `codigo`: si el código YA existe en la cartera, la fila NO se saltea — se
   * ACTUALIZA (ej. reimportar "pepito 113" agregándole ubicación/zona/vendedor). El update es
   * PARCIAL: solo toca las columnas que la planilla trae con dato; las celdas vacías NO pisan lo
   * cargado a mano (en particular NO toca lat/lng salvo que vengan). Los duplicados DENTRO del
   * mismo lote sí se saltan (no tiene sentido aplicar dos veces la misma fila). Offline-first.
   *
   * El pareo va por `codigoKey()` —igual que `importProductos` y que `codigo_norm()` en la base—
   * y no por el string crudo: `0041` y `41` son el mismo cliente para el índice único, así que
   * tienen que serlo también acá o el insert revienta con 23505.
   *
   * ARCHIVADO desde la planilla (12/09/2026). La planilla que se baja desde Clientes trae la
   * columna `archivado` (si/no) para que el ida y vuelta sea seguro:
   *   - `archivado: true`  sobre un vigente  → se archiva.
   *   - `archivado: false` o `null` (la columna no vino) sobre un archivado → VUELVE a la cartera.
   *     Misma regla que productos: si la planilla lo nombra, está vigente salvo que diga lo
   *     contrario. Un archivado que reaparece en la lista del ERP es un comercio que volvió.
   *
   * 🩸 `listaCompleta` NO ES UN DETALLE DE UI. Con la opción prendida, todo cliente vigente CON
   * código que NO venga en la planilla se ARCHIVA (`archivado_ts`). Es lo que hace que borrar una
   * fila en Excel y volver a subir la planilla saque al cliente del sistema — y es una catástrofe
   * si alguien sube una planilla de 10 filas para corregir 10 teléfonos. Por eso viene en `false`
   * y la pantalla lo pide explícito, con el número de bajas contado ANTES de confirmar.
   *
   * Se ARCHIVA y no se borra: `pedidos.id_cliente` y `visitas.id_cliente` son FK sin ON DELETE,
   * así que un DELETE de un cliente con historial falla (23503) y va a cuarentena. Archivar es
   * reversible desde el filtro "archivados" y no pierde nada.
   *
   * Solo alcanza a los que TIENEN código: un cliente sin código nunca estuvo en ninguna lista, así
   * que su ausencia no prueba nada.
   *
   * @param {Array<{codigo?, nombre_comercio, localidad?, direccion?, dias_visita?, frecuencia?, horario?, telefono?, contacto?, id_zona?, id_vendedor?, lat?, lng?, archivado?: boolean|null, condicion_iva?, cuit?}>} rows
   * @param {{listaCompleta?: boolean, fiscalActual?: Map, clientesBase: object[]}} [opts]  `fiscalActual` = `fetchClientesFiscal`;
   *   `clientesBase` = `fetchClientesServidor` pasado por `mapCliente` (OBLIGATORIO, ver 🩸 adentro)
   * @returns {{insertados:number, actualizados:number, archivados:number, desarchivados:number, saltados:number, avisos:string[]}}
   */
  const importClientes = useCallback(async (rows, { listaCompleta = false, fiscalActual = null, clientesBase = null } = {}) => {
    // 🩸 `clientesBase` = la cartera LEÍDA DEL SERVIDOR al abrir la planilla (`fetchClientesServidor`).
    // Cruzar contra `clientes` (la memoria) creó 2000 copias el 26/10/2026: la PC tenía la cartera a
    // medio bajar y ningún código se encontró. Sin la lectura del servidor no se importa.
    if (!Array.isArray(clientesBase)) {
      return { insertados: 0, actualizados: 0, archivados: 0, desarchivados: 0, saltados: rows?.length || 0, fiscales: 0, avisos: [], error: 'sin-cartera-del-servidor' }
    }
    const base = clientesBase
    // Map codigo→cliente (con su id) para poder ACTUALIZAR, no solo detectar duplicado.
    const porCodigo = new Map()
    base.forEach((c) => { const k = codigoKey(c.codigo); if (k) porCodigo.set(k, c) })
    const vistosEnLote = new Set()
    const avisos = []
    const nuevos = []
    const updates = [] // { id, patch }
    // SITUACIÓN FISCAL Y CUIT (db/88, plan 20). Van a `clientes_fiscal`, no a `clientes`. Mismo
    // criterio que el resto: vacío no pisa, y lo igual a lo que ya hay (`fiscalActual`, leído al
    // abrir la planilla) no se manda — bajar y volver a subir la planilla no reescribe 2.000 filas
    // ni pisa quién y cuándo las cargó. Si no se pudo leer, se manda todo lo que traiga dato.
    const fiscales = []
    const anotarFiscal = (idCliente, r) => {
      const actual = fiscalActual?.get(idCliente)
      const f = { id_cliente: idCliente, id_empresa: idEmpresa }
      if (r.condicion_iva && r.condicion_iva !== actual?.condicion_iva) f.condicion_iva = r.condicion_iva
      if (r.cuit && r.cuit !== actual?.cuit) f.cuit = r.cuit
      if ('condicion_iva' in f || 'cuit' in f) fiscales.push(f)
    }
    const ahora = new Date().toISOString()
    let archivados = 0
    let desarchivados = 0
    for (const r of rows || []) {
      const cod = (r.codigo || '').trim()
      const codKey = codigoKey(cod)
      if (codKey && vistosEnLote.has(codKey)) {
        avisos.push(`Código repetido en la planilla, se saltó: ${cod}`)
        continue
      }
      if (codKey) vistosEnLote.add(codKey)

      const existente = codKey ? porCodigo.get(codKey) : null
      if (existente) {
        // UPDATE parcial: solo columnas con dato en la planilla (no pisar con vacío) Y que sean
        // distintas de lo que ya hay. Lo segundo importa desde que existe "Descargar planilla":
        // bajar la cartera y volver a subirla sin tocar nada es un gesto normal, y sin este diff
        // eran 2.001 updates idénticos entrando a la cola de escrituras para no cambiar nada.
        const patch = {}
        const pon = (col, valor, actual) => { if (valor && valor !== actual) patch[col] = valor }
        pon('nombre_comercio', r.nombre_comercio, existente.name)
        pon('localidad', r.localidad, existente.loc)
        pon('direccion', r.direccion, existente.direccion)
        pon('dias_visita', r.dias_visita, existente.dias)
        pon('frecuencia', r.frecuencia, existente.frecuencia)
        pon('horario', r.horario, existente.horario)
        pon('telefono', r.telefono, existente.telefono)
        pon('contacto', r.contacto, existente.contacto)
        pon('id_zona', r.id_zona, existente.idZona)
        pon('id_vendedor', r.id_vendedor, existente.idVendedor)
        if (r.lat != null && r.lat !== existente.lat) patch.lat = r.lat
        if (r.lng != null && r.lng !== existente.lng) patch.lng = r.lng
        if (r.archivado === true) {
          if (!existente.archivado) { patch.archivado_ts = ahora; archivados++ }
        } else if (existente.archivado) {
          patch.archivado_ts = null; desarchivados++
        }
        if (Object.keys(patch).length) updates.push({ id: existente.id, patch })
        anotarFiscal(existente.id, r)
        continue
      }
      const nuevo = {
        id: uid(),
        id_empresa: idEmpresa,
        codigo: cod || null,
        nombre_comercio: r.nombre_comercio,
        lat: r.lat ?? null,
        lng: r.lng ?? null,
        localidad: r.localidad || null,
        direccion: r.direccion || null,
        dias_visita: r.dias_visita || null,
        frecuencia: r.frecuencia || null,
        geofence_radio: 75,
        horario: r.horario || null,
        telefono: r.telefono || null,
        contacto: r.contacto || null,
        id_vendedor: r.id_vendedor || null,
        id_zona: r.id_zona || null,
        activo: true, // importación de admin → confirmados
        // Puede nacer archivado: el ERP ya lo tiene dado de baja pero lo lista igual.
        archivado_ts: r.archivado === true ? ahora : null,
      }
      nuevos.push(nuevo)
      anotarFiscal(nuevo.id, r)
    }

    // Bajas por ausencia. Va DESPUÉS del recorrido completo porque la pregunta es "¿este código
    // apareció en ALGUNA fila?", no "¿apareció en la que estoy mirando?".
    //
    // 🩸 Va por UN `updateMany`, no por N `update` (regla de writeQueue.js): una acción de lote que
    // encole 200 mutaciones sueltas puede empujar fuera de la ventana de 2.000 escrituras más
    // viejas todavía sin subir, y se pierden calladas.
    const idsAusentes = []
    if (listaCompleta) {
      for (const c of base) {
        const k = codigoKey(c.codigo)
        if (!k || vistosEnLote.has(k) || c.archivado) continue
        idsAusentes.push(c.id)
      }
      const sinCodigo = base.filter((c) => !c.archivado && !codigoKey(c.codigo)).length
      if (sinCodigo) avisos.push(`${sinCodigo} cliente(s) sin código: quedan en la cartera (no se pueden cruzar con la planilla)`)
    }

    // Ediciones agrupadas: las que cambian lo MISMO (p. ej. 300 clientes a la misma zona) viajan en
    // un solo `updateMany`. Las distintas siguen de a una.
    const gruposUpdate = new Map()
    for (const u of updates) {
      const k = JSON.stringify(u.patch)
      if (!gruposUpdate.has(k)) gruposUpdate.set(k, { patch: u.patch, ids: [] })
      gruposUpdate.get(k).ids.push(u.id)
    }
    // 🩸 LA COLA TIENE TOPE DE 2000 Y DESCARTA LO MÁS VIEJO (writeQueue.js). El 26/10/2026 un import
    // de 2027 altas, una por mutación, perdió las 27 primeras sin avisar. Las altas ahora van en
    // lotes de 500; si las ediciones distintas igual no entran con margen, no se encola nada.
    const LOTE_ALTAS = 500
    const entradas = Math.ceil(nuevos.length / LOTE_ALTAS) + gruposUpdate.size + (idsAusentes.length ? 1 : 0) + 3
    if (entradas > 1500) {
      return { insertados: 0, actualizados: 0, archivados: 0, desarchivados: 0, saltados: rows?.length || 0, fiscales: 0, avisos, error: 'demasiados-cambios', entradas }
    }

    // Aplicar altas (optimista + encolar).
    if (nuevos.length) {
      setClientes((prev) => [...prev, ...nuevos.map(mapCliente)].sort((a, b) => a.name.localeCompare(b.name)))
      for (let i = 0; i < nuevos.length; i += LOTE_ALTAS) {
        await enqueueMutacion({ op_uid: uid(), table: 'clientes', op: 'insert', payload: nuevos.slice(i, i + LOTE_ALTAS) })
      }
    }
    // Aplicar actualizaciones (mismo merge de vista que updateCliente).
    if (updates.length) {
      setClientes((prev) => prev.map((c) => {
        const u = updates.find((x) => x.id === c.id)
        if (!u) return c
        const v = {}
        const p = u.patch
        if ('nombre_comercio' in p) v.name = p.nombre_comercio
        if ('localidad' in p) v.loc = p.localidad || ''
        if ('direccion' in p) v.direccion = p.direccion || ''
        if ('id_zona' in p) v.idZona = p.id_zona || null
        if ('id_vendedor' in p) v.idVendedor = p.id_vendedor || null
        if ('dias_visita' in p) v.dias = p.dias_visita || ''
        if ('frecuencia' in p) v.frecuencia = p.frecuencia || ''
        if ('horario' in p) v.horario = p.horario || ''
        if ('telefono' in p) v.telefono = p.telefono || ''
        if ('contacto' in p) v.contacto = p.contacto || ''
        if ('lat' in p) v.lat = p.lat ?? null
        if ('lng' in p) v.lng = p.lng ?? null
        if ('archivado_ts' in p) v.archivado = !!p.archivado_ts
        return { ...c, ...v }
      }).sort((a, b) => a.name.localeCompare(b.name)))
      for (const g of gruposUpdate.values()) {
        await enqueueMutacion(g.ids.length === 1
          ? { op_uid: uid(), table: 'clientes', op: 'update', id: g.ids[0], payload: g.patch }
          : { op_uid: uid(), table: 'clientes', op: 'updateMany', ids: g.ids, payload: g.patch })
      }
    }
    if (idsAusentes.length) {
      const set = new Set(idsAusentes)
      setClientes((prev) => prev.map((c) => (set.has(c.id) ? { ...c, archivado: true } : c)))
      await enqueueMutacion({ op_uid: uid(), table: 'clientes', op: 'updateMany', ids: idsAusentes, payload: { archivado_ts: ahora } })
    }
    // Lo fiscal, DETRÁS de las altas (la FK pide el cliente). Un upsert por cada combinación de
    // columnas presentes (máx. 3): en un lote, una columna que una fila no trae viajaría como NULL
    // y borraría lo cargado. Nunca una mutación por fila (ver `updateMany` en writeQueue.js).
    const gruposFiscal = new Map()
    for (const f of fiscales) {
      const k = Object.keys(f).sort().join(',')
      if (!gruposFiscal.has(k)) gruposFiscal.set(k, [])
      gruposFiscal.get(k).push(f)
    }
    for (const payload of gruposFiscal.values()) {
      await enqueueMutacion({ op_uid: uid(), table: 'clientes_fiscal', op: 'upsert', onConflict: 'id_cliente', payload })
    }
    if (nuevos.length || updates.length || idsAusentes.length || fiscales.length) flushMutaciones()
    const total = rows?.length || 0
    return {
      insertados: nuevos.length,
      actualizados: updates.length,
      // Los que se archivan: los que la planilla marcó + los que faltaron (si era la lista completa).
      archivados: archivados + idsAusentes.length,
      desarchivados,
      saltados: total - nuevos.length - updates.length,
      fiscales: fiscales.length, // clientes con situación fiscal o CUIT nuevos o cambiados
      avisos,
    }
  }, [idEmpresa])

  /**
   * Edición de zona (número, abreviatura, nombre, color, vendedor), offline-first.
   *
   * "La zona lleva el vendedor": cambiar el dueño de una zona pasa a ese vendedor TODOS sus clientes
   * —vigentes y archivados, para que uno que vuelva no quede con dueño viejo— en UN `updateMany`
   * (regla de writeQueue: nunca un `for` de updates para un lote).
   *
   * 🩸 YA NO ES OPCIONAL (18/09/2026, db/75). Hasta el 13/09 no propagaba nada; desde entonces
   * preguntaba "¿pasar también los clientes?" con un botón "Sólo la zona", y el cliente eligió mal
   * una vez y vio la zona con un dueño y sus comercios con otro. La base ahora lo hace sola con un
   * trigger AFTER UPDATE en `zonas`; acá se repite para que la vista y el modo offline lo muestren
   * al toque. Dejar la zona SIN dueño no desasigna a nadie: mismo criterio que el trigger.
   */
  const updateZona = useCallback(async (id, patch) => {
    setZonas((prev) => prev.map((z) => (z.id === id ? { ...z, ...patch } : z)).sort((a, b) => a.nombre.localeCompare(b.nombre)))
    await enqueueMutacion({ op_uid: uid(), table: 'zonas', op: 'update', id, payload: patch })
    let movidos = 0
    if ('id_vendedor' in patch && patch.id_vendedor) {
      const idVendedor = patch.id_vendedor
      const ids = clientes.filter((c) => c.idZona === id && (c.idVendedor || null) !== idVendedor).map((c) => c.id)
      if (ids.length) {
        const set = new Set(ids)
        setClientes((prev) => prev.map((c) => (set.has(c.id) ? { ...c, idVendedor } : c)))
        await enqueueMutacion({ op_uid: uid(), table: 'clientes', op: 'updateMany', ids, payload: { id_vendedor: idVendedor } })
        movidos = ids.length
      }
    }
    flushMutaciones()
    return { ok: true, movidos }
  }, [clientes])

  /**
   * Borrar una zona. Sus clientes (vigentes y archivados) van a `moverA` —y heredan el vendedor
   * dueño de esa zona, mismo criterio que la ficha— o quedan sin zona CONSERVANDO su vendedor: que
   * nadie pierda cartera por borrar una zona. Un solo `updateMany` y después el delete.
   *
   * En la base `clientes.id_zona` y `perfiles.id_zona` son `ON DELETE SET NULL`, así que el delete
   * nunca falla por FK; y aunque drenara antes que el updateMany, éste vuelve a poner `id_zona`.
   */
  const deleteZona = useCallback(async (id, { moverA = null } = {}) => {
    const destino = moverA ? zonas.find((z) => z.id === moverA) || null : null
    const idZona = destino ? destino.id : null
    const afectados = clientes.filter((c) => c.idZona === id)
    if (afectados.length) {
      const ids = afectados.map((c) => c.id)
      const set = new Set(ids)
      const payload = destino ? { id_zona: idZona, id_vendedor: destino.id_vendedor || null } : { id_zona: null }
      setClientes((prev) => prev.map((c) => (set.has(c.id) ? { ...c, idZona, ...(destino ? { idVendedor: destino.id_vendedor || null } : {}) } : c)))
      await enqueueMutacion({ op_uid: uid(), table: 'clientes', op: 'updateMany', ids, payload })
    }
    setZonas((prev) => prev.filter((z) => z.id !== id))
    await enqueueMutacion({ op_uid: uid(), table: 'zonas', op: 'delete', id })
    flushMutaciones()
    return { ok: true, movidos: afectados.length }
  }, [zonas, clientes])

  // ---------- Categorías (gestionadas por empresa) ----------
  /** Alta de categoría, offline-first. */
  const addCategoria = useCallback(async (nombre) => {
    const n = (nombre || '').trim()
    if (!n) return { ok: false, error: new Error('Nombre vacío') }
    if (categorias.some((c) => c.nombre.toLowerCase() === n.toLowerCase())) return { ok: false, error: new Error('Ya existe esa categoría') }
    const row = { id: uid(), id_empresa: idEmpresa, nombre: n }
    setCategorias((prev) => [...prev, row].sort((a, b) => a.nombre.localeCompare(b.nombre)))
    await enqueueMutacion({ op_uid: uid(), table: 'categorias', op: 'insert', payload: row })
    flushMutaciones()
    return { ok: true }
  }, [idEmpresa, categorias])

  /**
   * Renombrar categoría: además de la fila, PROPAGA el nombre nuevo a todos los productos que
   * tengan el nombre viejo (productos.categoria es texto, no FK). Optimista + UNA entrada en la cola
   * (`updateMany`) para todos los afectados: hasta el 13/09/2026 era un `for` con N updates
   * sueltos, que es justo lo que el encabezado de writeQueue.js prohíbe — 200 productos de una
   * categoría empujaban fuera de la ventana de 2.000 mutaciones más viejas sin subir.
   */
  const updateCategoria = useCallback(async (id, nuevoNombre) => {
    const nombre = (nuevoNombre || '').trim()
    if (!nombre) return { ok: false, error: new Error('Nombre vacío') }
    const anterior = categorias.find((c) => c.id === id)?.nombre
    setCategorias((prev) => prev.map((c) => (c.id === id ? { ...c, nombre } : c)).sort((a, b) => a.nombre.localeCompare(b.nombre)))
    await enqueueMutacion({ op_uid: uid(), table: 'categorias', op: 'update', id, payload: { nombre } })
    if (anterior && anterior !== nombre) {
      const afectados = productos.filter((p) => p.cat === anterior)
      setProductos((prev) => prev.map((p) => (p.cat === anterior ? { ...p, cat: nombre } : p)))
      if (afectados.length) {
        await enqueueMutacion({ op_uid: uid(), table: 'productos', op: 'updateMany', ids: afectados.map((p) => p.id), payload: { categoria: nombre } })
      }
    }
    flushMutaciones()
    return { ok: true }
  }, [categorias, productos])

  /** Quitar categoría: sus productos pasan a 'Otros' (no quedan huérfanos) y luego se borra la fila. */
  const deleteCategoria = useCallback(async (id) => {
    const nombre = categorias.find((c) => c.id === id)?.nombre
    if (nombre) {
      const afectados = productos.filter((p) => p.cat === nombre)
      if (afectados.length) {
        setProductos((prev) => prev.map((p) => (p.cat === nombre ? { ...p, cat: 'Otros' } : p)))
        // `updateMany`, no un `for` de updates (ver updateCategoria y el encabezado de writeQueue.js).
        await enqueueMutacion({ op_uid: uid(), table: 'productos', op: 'updateMany', ids: afectados.map((p) => p.id), payload: { categoria: 'Otros' } })
      }
    }
    setCategorias((prev) => prev.filter((c) => c.id !== id))
    await enqueueMutacion({ op_uid: uid(), table: 'categorias', op: 'delete', id })
    flushMutaciones()
    return { ok: true }
  }, [categorias, productos])

  /**
   * Importación masiva de productos (planilla). UPSERT por `codigo`: existe → update PARCIAL
   * (solo columnas con dato, no pisa lo vacío); no existe → insert. Sirve para carga inicial y
   * para actualización. Offline-first. Duplicados dentro del lote se saltan.
   *
   * El pareo va por `codigoKey()` (ver `lib/texto.js`), no por el string crudo: la lista de precios
   * del ERP trae `0041` y la base tiene `41`. Sin eso, una actualización de precios entra entera
   * como productos nuevos sin foto.
   *
   * 🩸 `listaCompleta` NO ES UN DETALLE DE UI (12/08/2026). Con la opción prendida, todo producto
   * con código que NO venga en la planilla se marca `descontinuado_ts` y desaparece del catálogo
   * del vendedor. Es lo correcto cuando la planilla ES la lista de precios vigente del ERP —los
   * 368 productos que no vinieron en la del 08/08 salieron de circulación y hoy se le ofrecen al
   * cliente con precio $0—, y es una catástrofe si alguien sube una planilla de 10 filas para
   * corregir 10 precios. Por eso viene en `false` y la pantalla lo pide explícito, con el número
   * de bajas contado ANTES de confirmar.
   *
   * Solo alcanza a los que TIENEN código: un producto sin código nunca estuvo en ninguna lista, así
   * que su ausencia no prueba nada.
   *
   * Un producto que vuelve a aparecer se REACTIVA solo (`descontinuado_ts = null`) conservando su
   * foto y su historial. Ese es todo el argumento de descontinuar en vez de borrar.
   *
   * @param {Array<{codigo?, descripcion, precio_unitario?, peso_kg?, unidades?, categoria?, marca?, unidad_venta?, nivel_rentabilidad?, oferta?, precio_oferta?, destacado?}>} rows
   * @param {{listaCompleta?: boolean}} [opts]
   * @returns {{insertados:number, actualizados:number, descontinuados:number, saltados:number, avisos:string[]}}
   */
  const importProductos = useCallback(async (rows, { listaCompleta = false } = {}) => {
    const porCodigo = new Map()
    productos.forEach((p) => { const k = codigoKey(p.codigo); if (k) porCodigo.set(k, p) })
    const vistos = new Set()
    const avisos = []
    const nuevos = []
    const updates = [] // { id, patch }
    for (const r of rows || []) {
      if (!r.descripcion || !String(r.descripcion).trim()) { avisos.push('Fila sin descripción, se saltó'); continue }
      const cod = (r.codigo || '').trim()
      const codKey = codigoKey(cod)
      if (codKey && vistos.has(codKey)) { avisos.push(`Código repetido en la planilla, se saltó: ${cod}`); continue }
      if (codKey) vistos.add(codKey)

      const existente = codKey ? porCodigo.get(codKey) : null
      if (existente) {
        const patch = {}
        if (r.descripcion) patch.descripcion = String(r.descripcion).trim()
        if (r.precio_unitario != null && r.precio_unitario !== '') patch.precio_unitario = Number(r.precio_unitario) || 0
        if (r.peso_kg != null && r.peso_kg !== '') patch.peso_kg = Number(r.peso_kg) || 0
        if (r.unidades != null && r.unidades !== '') patch.unidades = Math.round(Number(r.unidades)) || null
        if (r.categoria) patch.categoria = r.categoria
        if (r.marca) patch.marca = r.marca
        if (r.unidad_venta) patch.unidad_venta = r.unidad_venta
        if (r.nivel_rentabilidad != null && r.nivel_rentabilidad !== '') patch.nivel_rentabilidad = Number(r.nivel_rentabilidad) || null
        if (r.oferta != null && r.oferta !== '') patch.oferta = !!r.oferta
        if (r.precio_oferta != null && r.precio_oferta !== '') patch.precio_oferta = Number(r.precio_oferta) || null
        // `destacado` viene como `null` cuando la columna no estaba en la planilla (db/51): sin esta
        // guarda, subir la lista de precios de todos los días desmarcaría todos los destacados.
        if (r.destacado != null && r.destacado !== '') patch.destacado = !!r.destacado
        // Escalones (db/48). El importador manda `escalas: null` cuando la planilla no trae NINGUNA
        // columna de escala, y un array (posiblemente vacío) cuando sí: así una planilla de sólo
        // código y precio no borra la escala que el producto ya tenía, y `desde_1 = 0` sí la borra.
        // Es la misma semántica de "celda vacía no toca" del resto, pero necesita el `null` porque
        // acá el valor vacío legítimo —la escala borrada— también es un array vacío.
        if (r.escalas != null) patch.escalas = normalizarEscalas(r.escalas)
        /* HABILITACIÓN (db/54). Tres casos, y el orden importa:
         *   - `false` → apagar, pero SÓLO si estaba vigente: reescribir el `descontinuado_ts` de
         *     algo ya apagado lo haría contar como modificado en cada envío por hora.
         *   - `true` o `null` sobre algo apagado → vuelve a la lista, con su foto y su historial.
         *   - cualquier otra combinación → no se toca, y así el patch queda vacío y no se encola
         *     una escritura por nada.
         * `null` es "la columna no vino en el encabezado", que preserva el comportamiento viejo. */
        if (r.habilitado === false) {
          if (!existente.descontinuado) patch.descontinuado_ts = new Date().toISOString()
        } else if (existente.descontinuado) {
          patch.descontinuado_ts = null
        }
        // El archivo habla de este producto, así que la protección contra la baja por ausencia
        // deja de tener sentido: de acá en más lo gobierna la lista.
        if (existente.fijado) patch.fijado_ts = null
        if (Object.keys(patch).length) updates.push({ id: existente.id, patch })
        continue
      }
      nuevos.push({
        id: uid(),
        id_empresa: idEmpresa,
        codigo: cod || null,
        descripcion: String(r.descripcion).trim(),
        precio_unitario: Number(r.precio_unitario) || 0,
        peso_kg: Number(r.peso_kg) || 0,
        unidades: r.unidades ? Math.round(Number(r.unidades)) : null,
        categoria: r.categoria || inferCategoria(String(r.descripcion) || ''),
        marca: r.marca || null,
        unidad_venta: r.unidad_venta || null,
        nivel_rentabilidad: r.nivel_rentabilidad ? Number(r.nivel_rentabilidad) : null,
        oferta: !!r.oferta,
        precio_oferta: r.precio_oferta ? Number(r.precio_oferta) : null,
        destacado: !!r.destacado,
        escalas: normalizarEscalas(r.escalas),
        imagen_url: null,
        // Puede nacer apagado: viene por primera vez y ya con `habilitado = no`.
        descontinuado_ts: r.habilitado === false ? new Date().toISOString() : null,
        // 🩸 EXPLÍCITO contra el `default now()` de la columna. El default está para el alta a mano;
        // un producto que llega por la lista lo gobierna la lista, y si naciera fijado quedaría
        // inmune a la baja por ausencia para siempre.
        fijado_ts: null,
      })
    }

    // Bajas por ausencia. Va DESPUÉS del recorrido completo porque la pregunta es "¿este código
    // apareció en ALGUNA fila?", no "¿apareció en la que estoy mirando?".
    let descontinuados = 0
    if (listaCompleta) {
      const ahora = new Date().toISOString()
      let fijadosSalvados = 0
      for (const p of productos) {
        const k = codigoKey(p.codigo)
        if (!k || vistos.has(k) || p.descontinuado) continue
        // Lo que sostiene una persona no se apaga solo: es toda la razón de ser de `fijado_ts`.
        if (p.fijado) { fijadosSalvados++; continue }
        updates.push({ id: p.id, patch: { descontinuado_ts: ahora } })
        descontinuados++
      }
      if (fijadosSalvados) avisos.push(`${fijadosSalvados} producto(s) sostenidos a mano: NO se dan de baja aunque falten en la lista`)
      const sinCodigo = productos.filter((p) => !codigoKey(p.codigo)).length
      if (sinCodigo) avisos.push(`${sinCodigo} producto(s) sin código: quedan vigentes (no se pueden cruzar con la lista)`)
    }

    if (nuevos.length) {
      setProductos((prev) => [...prev, ...nuevos.map(mapProducto)].sort((a, b) => a.name.localeCompare(b.name)))
      for (const row of nuevos) {
        await enqueueMutacion({ op_uid: uid(), table: 'productos', op: 'insert', payload: row })
      }
    }
    if (updates.length) {
      setProductos((prev) => prev.map((p) => {
        const u = updates.find((x) => x.id === p.id)
        if (!u) return p
        const v = {}; const q = u.patch
        if ('descripcion' in q) v.name = q.descripcion
        if ('precio_unitario' in q) v.price = Number(q.precio_unitario) || 0
        if ('peso_kg' in q) v.kg = Number(q.peso_kg) || 0
        if ('unidades' in q) v.unidades = q.unidades ?? null
        if ('categoria' in q) v.cat = q.categoria
        if ('nivel_rentabilidad' in q) v.nivel = q.nivel_rentabilidad ?? null
        if ('oferta' in q) v.oferta = !!q.oferta
        if ('precio_oferta' in q) v.precioOferta = q.precio_oferta ?? null
        if ('marca' in q) v.marca = q.marca || null
        if ('unidad_venta' in q) v.unidadVenta = q.unidad_venta || null
        if ('escalas' in q) v.escalas = normalizarEscalas(q.escalas)
        if ('descontinuado_ts' in q) v.descontinuado = !!q.descontinuado_ts
        return { ...p, ...v }
      }).sort((a, b) => a.name.localeCompare(b.name)))
      for (const u of updates) {
        await enqueueMutacion({ op_uid: uid(), table: 'productos', op: 'update', id: u.id, payload: u.patch })
      }
    }
    if (nuevos.length || updates.length) flushMutaciones()
    const total = rows?.length || 0
    // `actualizados` cuenta filas de la planilla que pegaron, así que las bajas por ausencia —que
    // no salen de ninguna fila— se restan para que los tres números sigan sumando el total.
    const actualizados = updates.length - descontinuados
    return {
      insertados: nuevos.length,
      actualizados,
      descontinuados,
      saltados: total - nuevos.length - actualizados,
      avisos,
    }
  }, [idEmpresa, productos])

  // `clientes` que ve la app = SOLO los vigentes. La inversión es deliberada: hay 8 consumidores
  // (jornada del vendedor, capa de clientes de los dos mapas, zonas, importador…) y si el default
  // fuera "todos", cualquiera que se olvide de filtrar muestra clientes archivados como si nada.
  // Con este default, olvidarse es seguro. Quien necesita ver lo archivado lo pide explícito.
  const clientesVigentes = useMemo(() => clientes.filter((c) => !c.archivado), [clientes])

  // Mismo criterio para los productos, y por la misma razón (db/38). El consumidor que importa es
  // `VisitaCatalogo`: un producto que salió de la lista de precios no se le puede seguir ofreciendo
  // al comercio con el precio viejo o en $0. Quien necesita ver lo descontinuado —hoy solo la
  // pantalla de marketing— pide `productosTodos` explícito.
  //
  // ⚠️ `importProductos` NO usa esta lista: parea contra el estado completo, porque un producto
  // descontinuado que vuelve en una lista nueva tiene que RE-ACTIVARSE, no entrar de nuevo como
  // producto nuevo sin foto.
  const productosVigentes = useMemo(() => productos.filter((p) => !p.descontinuado), [productos])

  return (
    <CatalogContext.Provider value={{ productos: productosVigentes, productosTodos: productos, clientes: clientesVigentes, clientesTodos: clientes, zonas, categorias, catalogoMeta, loading, error, recargar, addCliente, addProducto, updateProducto, deleteProducto, updateCliente, deleteCliente, historialDeCliente, archivarClientes, importClientes, importProductos, addZona, updateZona, deleteZona, addCategoria, updateCategoria, deleteCategoria }}>
      {children}
    </CatalogContext.Provider>
  )
}

export function useCatalog() {
  const ctx = useContext(CatalogContext)
  if (!ctx) throw new Error('useCatalog debe usarse dentro de <CatalogProvider>')
  return ctx
}
