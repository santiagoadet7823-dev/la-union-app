import { useEffect, useMemo, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { obtenerRutaMulti, obtenerRutaOptimaTSP } from '../services/routing'
import { CENTRO_DEFECTO } from '../services/maps'
import { usableBasemaps, getBasemap, setBasemap, basemapById, onBasemapChange } from '../services/maps/basemap'
import { crearAnimadorPines } from '../features/supervision/animarPin'

/**
 * Mapa real con Leaflet + tiles CARTO (OSM) y ruteo por calles vía OSRM.
 * NO requiere API key ni facturación. Misma API de props que el componente de
 * Google, para intercambiarse sin tocar las vistas.
 *
 * props: theme, center, zoom, markers[{lat,lng,label,color,labelColor,title,selected}],
 *        depot{lat,lng,title}, live{lat,lng}, route[{lat,lng}], routeColor,
 *        circle{lat,lng,radiusM,color}, dwells[{lat,lng,label,sub,color}], height,
 *        onMarkerClick(index), onClientClick(index), onMoveEnd({lat,lng}), clientRadius,
 *        clients[{lat,lng,nombre,color,abrev,zona,glifo,hueco,sel,radio,stroke,peso}]
 */

// El basemap ya NO depende del tema: lo elige el usuario y es global (services/maps/basemap.js).
// Acá solo se crea la capa Leaflet a partir del id elegido. Los pines/trazos SÍ siguen usando
// `theme` para su color.
function crearTileLayer(id) {
  const b = basemapById(id)
  return L.tileLayer(b.url, b.opts)
}

// Control custom para elegir el basemap. Vive dentro del mapa → aparece en todas las vistas.
// Botón "capas" que despliega la lista; al elegir, setBasemap() persiste y avisa a los demás mapas.
//
// Desde el 28/07/2026 este menú también lleva el CRÉDITO del proveedor de tiles al pie. El cartel
// de atribución que Leaflet dibuja solo (abajo a la derecha, sobre el mapa) está apagado —
// `attributionControl: false`— porque en un mapa a pantalla completa tapa contenido y no se puede
// mover. Pero la atribución NO se elimina: la política de uso de los tiles de OSM la exige. Vive
// acá, a un toque de distancia, que es lo que hacen las apps de mapas full-screen.
function crearControlBasemap(getId, position) {
  const ctrl = L.control({ position: position || 'topright' })
  ctrl.onAdd = () => {
    const wrap = L.DomUtil.create('div', 'leaflet-bar lu-basemap-ctrl')
    wrap.style.cssText = 'background:var(--surface,#FCFBF8);border-radius:8px;overflow:hidden;box-shadow:0 1px 5px rgba(0,0,0,.3)'
    const btn = L.DomUtil.create('a', '', wrap)
    btn.href = '#'; btn.title = 'Cambiar mapa'
    btn.setAttribute('role', 'button'); btn.setAttribute('aria-label', 'Cambiar mapa')
    // 44 px (01/10/2026): mínimo táctil del brief (§4.3); medía 34.
    btn.style.cssText = 'display:grid;place-items:center;width:44px;height:44px;color:var(--text,#2E3A44)'
    btn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 22 8.5 12 15 2 8.5 12 2"/><polyline points="2 15.5 12 22 22 15.5"/></svg>'
    const menu = L.DomUtil.create('div', '', wrap)
    menu.style.cssText = 'display:none;border-top:1px solid var(--line,#DDE4E1)'
    const opciones = usableBasemaps()
    opciones.forEach((b) => {
      const item = L.DomUtil.create('a', '', menu)
      item.href = '#'; item.textContent = b.label
      item.dataset.id = b.id
      item.style.cssText = 'display:block;padding:7px 12px;font:600 12px/1 var(--font-body,sans-serif);color:var(--text,#2E3A44);white-space:nowrap;text-decoration:none;border:none;width:auto;height:auto'
      L.DomEvent.on(item, 'click', (e) => {
        L.DomEvent.stop(e)
        setBasemap(b.id)
        menu.style.display = 'none'
        pintarActivo()
      })
    })
    // Crédito del proveedor, al pie del menú. Se actualiza al cambiar de capa porque cada una
    // tiene el suyo (OSM / Stadia + OpenMapTiles / satélite).
    const credito = L.DomUtil.create('div', '', menu)
    credito.style.cssText = 'padding:6px 12px 7px;border-top:1px solid var(--line,#DDE4E1);font:400 11px/1.4 var(--font-mono,monospace);color:var(--faint,#5A6D76);max-width:190px'

    const pintarActivo = () => {
      const cur = getId()
      // `a[data-id]` y no `a` a secas: el crédito del pie puede traer enlaces del proveedor.
      menu.querySelectorAll('a[data-id]').forEach((a) => {
        const on = a.dataset.id === cur
        a.style.background = on ? 'var(--primary-tint,rgba(45,103,120,.12))' : 'transparent'
        a.style.color = on ? 'var(--deep,#1E4B59)' : 'var(--text,#2E3A44)'
      })
      // innerHTML y no textContent: los `attribution` traen entidades (&copy;) y enlaces.
      credito.innerHTML = basemapById(cur).opts?.attribution || ''
    }
    L.DomEvent.on(btn, 'click', (e) => {
      L.DomEvent.stop(e)
      const abierto = menu.style.display === 'block'
      menu.style.display = abierto ? 'none' : 'block'
      if (!abierto) pintarActivo()
    })
    // No dejar que los clicks/scroll del control muevan el mapa.
    L.DomEvent.disableClickPropagation(wrap)
    L.DomEvent.disableScrollPropagation(wrap)
    pintarActivo()
    return wrap
  }
  return ctrl
}

/**
 * Tinta del texto sobre un relleno de color: la de más contraste entre blanco y la tinta oscura del Grafito
 * (`#0E0E10`). Antes el texto iba en `#fff` fijo, y en el tema Oscuro los rellenos son claros (`#93B3D3`,
 * `#D2A857`, `#7CB8C9`): blanco sobre ellos daba 2.2:1. Solo entiende `#rrggbb`; con otra cosa, blanco.
 */
function tintaSobre(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex || '')
  if (!m) return '#fff'
  const c = [0, 2, 4].map((i) => {
    const v = parseInt(m[1].slice(i, i + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
  })
  const L = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
  return 1.05 / (L + 0.05) >= (L + 0.05) / 0.0546 ? '#fff' : '#0E0E10'
}

// (02/10/2026) Excepción al piso de 11 px: la abreviatura va a 10 px DENTRO de un pin fijo de
// 22/26 px (borde de 2 incluido). Subirla sin agrandar el pin la pega a los bordes; lo mismo el
// glifo de 7 px del círculo de 14 en `hitoIcon`.
function pinIcon(color, label, labelColor, selected) {
  const size = selected ? 26 : 22
  const ring = selected ? '#7CB8C9' : '#ffffff'
  const fondo = colorSeguro(color, '#7CB8C9')
  return L.divIcon({
    className: 'lu-pin',
    html: `<div style="width:${size}px;height:${size}px;border-radius:50% 50% 50% 3px;background:${fondo};border:2px solid ${ring};box-shadow:0 1px 5px rgba(0,0,0,.35);display:grid;place-items:center;font-family:'IBM Plex Mono',monospace;font-size:10px;font-weight:600;color:${colorSeguro(labelColor, tintaSobre(fondo))}">${esc(label || '')}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  })
}

// Cuánto se hunde en el apilado un cartel/hito que no es de la persona enfocada. Ver el 🩸 del
// efecto de carteles: tiene que superar la altura del mundo en píxeles, porque Leaflet deriva el
// z de cada marker de su latitud. Un millón sobra y no cuesta nada.
const Z_ATENUADO = -1000000

/**
 * Cartel de PARADA ("permaneció 5 min acá"): píldora con texto libre. Es una VARIANTE de
 * pinIcon, no un reemplazo: pinIcon es un círculo fijo de 22/26px con font-size 10 donde
 * un "5 min" no entra, y además lo usa SupervisionDesktop tal cual está.
 *
 * Se dibuja con iconSize [0,0] + hijo centrado por transform: la píldora mide lo que mida
 * el texto (no hay que adivinar el ancho) y queda centrada sobre la coordenada.
 *
 * 🩸 `k` es el factor de escala, 1 o 1.5 (30/07/2026). A 10 px, leer un cartel de parada a un
 * brazo de distancia con sol de frente no se puede — el mismo pedido que ya había agrandado la
 * tarjeta del pin, que resultó ser otra cosa. TODAS las medidas se derivan de `k`, así que no hay
 * dos versiones del cartel que se puedan desincronizar, y con k = 1 el HTML es idéntico al de
 * antes (10 · 1 = 10; los decimales que aparecen en 1.5 no molestan a nadie).
 *
 * `extra` es el tercer renglón, que SOLO existe ampliado: hoy `sub` tiene que elegir entre el
 * horario y el nombre del comercio (dwells.js) y descarta el otro. Ampliar sirve para mostrar más,
 * no para mostrar lo mismo más grande — mismo criterio que la tarjeta del pin.
 *
 * `orden` (08/08/2026) es el número de parada dentro de la jornada de ESA persona, y nace de un
 * pedido de campo: con doce carteles en pantalla el cliente veía cuánto duró cada parada pero no en
 * qué orden ocurrieron, así que el recorrido no se podía reconstruir. Va en un círculo blanco a la
 * izquierda, el mismo lenguaje que el ▶ de `hitoIcon`: sobre el color de la persona, un disco blanco
 * es lo único que se lee sin importar qué color le tocó.
 *
 * `atenuado` (08/08/2026) es el cartel de alguien que NO es la persona enfocada. Ver el 🩸 del
 * efecto de carteles: la atenuación de una píldora no es la de un trazo.
 */
function dwellIcon({ label, sub, extra, color, k = 1, orden = null, atenuado = false }) {
  const c = colorSeguro(color, '#7CB8C9')
  const px = (n) => n * k
  // `sub` va en un segundo renglón, más chico y translúcido. En una sola línea la píldora se iba a
  // ~180 px: como el ancho lo fija el texto (nowrap + iconSize [0,0]), apilar es lo que la mantiene
  // angosta. El radio baja de 99 a 9 cuando hay más de una línea — una píldora de dos renglones con
  // borde 99 parece un huevo.
  const renglones = [
    sub && `<div style="font-size:${px(8.5)}px;font-weight:500;opacity:.82;letter-spacing:.02em">${esc(sub)}</div>`,
    extra && `<div style="font-size:${px(8.5)}px;font-weight:500;opacity:.7;letter-spacing:.02em">${esc(extra)}</div>`,
  ].filter(Boolean).join('')
  const apilado = !!renglones
  // El disco del número. `flex:none` para que no se ovale cuando el texto de al lado es largo.
  const badge = orden == null ? '' :
    `<span style="display:grid;place-items:center;flex:none;width:${px(13)}px;height:${px(13)}px;border-radius:50%;background:#fff;color:#2E3A44;font-size:${px(8)}px;font-weight:700;line-height:1">${esc(orden)}</span>`
  // Con badge el padding izquierdo se achica para abrazar el disco (mismo criterio que `hitoIcon`).
  const padIzq = orden == null ? px(7) : px(3)
  return L.divIcon({
    className: 'lu-dwell',
    // `pointer-events:auto` (antes `none`): el cartel es el objetivo del toque. Le gana el click a
    // la polilínea que tenga debajo —que no es clickeable— y NO a los pines en vivo, que viven en
    // markerPane (z 600) por encima de este pane (450). Atenuado vuelve a `none`: un cartel de
    // fondo no puede robarle el toque al de la persona que se está revisando.
    html: `<div style="position:absolute;left:0;top:0;transform:translate(-50%,-50%);white-space:nowrap;pointer-events:${atenuado ? 'none' : 'auto'};cursor:${atenuado ? 'default' : 'pointer'};display:flex;align-items:center;gap:${px(4)}px;text-align:center;opacity:${atenuado ? 0.32 : 1};background:${c};color:${tintaSobre(c)};border:${px(1.5)}px solid rgba(255,255,255,.9);border-radius:${apilado ? px(9) : 99}px;padding:${apilado ? `${px(3)}px ${px(7)}px ${px(3)}px ${padIzq}px` : `${px(2)}px ${px(7)}px ${px(2)}px ${padIzq}px`};box-shadow:${atenuado ? 'none' : '0 1px 5px rgba(0,0,0,.35)'};font-family:'IBM Plex Mono',monospace;font-size:${px(10)}px;font-weight:600;line-height:1.35">${badge}<div>${esc(label || '')}${renglones}</div></div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  })
}

// Escapa texto para meterlo en el html del divIcon (el nombre es dato de usuario).
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ))
}

// Los colores también vienen de la base (`zonas.color`, `perfiles.color_trazo`) y van dentro de
// `style="..."`, donde una comilla cierra el atributo. Solo pasan las formas de color conocidas.
function colorSeguro(c, porDefecto) {
  const s = typeof c === 'string' ? c.trim() : ''
  return /^(#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})|(rgb|hsl)a?\([\d.,%\s/]+\)|var\(--[\w-]+\)|[a-z]+)$/i.test(s) ? s : porDefecto
}

// Frescura de la última posición según su antigüedad. El vendedor con la app cerrada
// deja de emitir: en vez de desaparecer del mapa, su burbuja queda con el punto en gris
// ("hace rato / app cerrada"), así se ve de un vistazo quién está desactualizado sin
// abrir cada cartel. Umbrales: <2 min fresco, <15 min reciente, resto viejo.
// Los colores espejan `--success`, `--warning` y el gris `#7E939C` de la paleta, en su variante del
// CLARO: el punto no conoce el tema y va siempre con aro blanco, y son las que se leen contra él.
// La FORMA también cambia (30/09/2026): el verde y el ocre tienen casi la misma luminosidad (~1:1) y
// sin otra pista no se distinguen: fresco = círculo, reciente = rombo, viejo = círculo apagado.
function frescura(ts) {
  const edad = Date.now() - (ts || 0)
  if (!ts) return { color: '#7E939C', dim: true, forma: 'circulo' }
  if (edad < 2 * 60000) return { color: '#346B46', dim: false, forma: 'circulo' }
  if (edad < 15 * 60000) return { color: '#735D21', dim: false, forma: 'rombo' }
  return { color: '#7E939C', dim: true, forma: 'circulo' }
}

/**
 * Burbuja de perfil estilo Life360 para los móviles en vivo: avatar circular (FOTO si el
 * perfil tiene `foto`, si no las INICIALES sobre el color de la persona), borde blanco,
 * sombra y una PUNTA inferior que ancla la burbuja al punto exacto. Un punto de frescura
 * (esquina) indica qué tan vieja es la última posición. El nombre va en una píldora arriba.
 *
 * opts: { foto, iniciales, color, nombre, ts, selected }
 */
function bubbleIcon(opts) {
  const { foto, iniciales, color, nombre, ts, selected } = opts
  const D = selected ? 48 : 42            // diámetro del avatar
  const fr = frescura(ts)
  const fondo = colorSeguro(color, '#39638A')
  const contenido = foto
    ? `<img src="${esc(foto)}" style="width:100%;height:100%;object-fit:cover;display:block" />`
    : `<div style="width:100%;height:100%;display:grid;place-items:center;background:${fondo};color:${tintaSobre(fondo)};font-family:'IBM Plex Mono',monospace;font-size:${selected ? 15 : 13}px;font-weight:700">${esc(iniciales || '')}</div>`
  const label = nombre
    ? `<div style="margin-bottom:3px;max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:rgba(46,58,68,.82);color:#fff;font-family:Inter,sans-serif;font-size:11px;line-height:14px;font-weight:600;padding:1px 7px;border-radius:99px">${esc(nombre)}</div>`
    : ''
  // Alto de referencia para el ancla: avatar + punta (la píldora del nombre queda por
  // encima y no debe correr el ancla). iconAnchor = tip de la punta sobre la coordenada.
  const punta = 8
  const html = `
    <div style="display:flex;flex-direction:column;align-items:center;pointer-events:auto;opacity:${fr.dim ? 0.72 : 1}">
      ${label}
      <div style="position:relative;width:${D}px;height:${D}px">
        <div style="width:100%;height:100%;border-radius:50%;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.4);overflow:hidden;box-sizing:border-box">
          ${contenido}
        </div>
        ${fr.forma === 'rombo'
          ? `<div style="position:absolute;bottom:1px;right:1px;width:10px;height:10px;border-radius:2px;background:${fr.color};border:2px solid #fff;box-sizing:border-box;transform:rotate(45deg)"></div>`
          : `<div style="position:absolute;bottom:0;right:0;width:12px;height:12px;border-radius:50%;background:${fr.color};border:2px solid #fff;box-sizing:border-box"></div>`}
      </div>
      <div style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:${punta}px solid #fff;margin-top:-2px;filter:drop-shadow(0 2px 1px rgba(0,0,0,.3))"></div>
    </div>`
  const W = 130
  // (02/10/2026) La píldora del nombre pasó de 9.5 a 11 px (piso de 11, decisión 15) con
  // line-height fijo de 14: 1 + 14 + 1 de padding + 3 de margen = 19 (antes ~17).
  const H = (nombre ? 19 : 0) + D + punta
  return L.divIcon({
    className: 'lu-bubble',
    html,
    iconSize: [W, H],
    iconAnchor: [W / 2, H],
  })
}

/* ============================================================================================
   FIRMAS DE REDIBUJO — 🩸 NINGUNA de estas funciones puede recorrer las coordenadas de un
   recorrido (28/07/2026).

   Antes había UNA sola clave para todo el mapa:
       JSON.stringify({ markers, depot, live, route, circle, movers, trail, trails, dwells })
   Eso serializaba los recorridos completos —miles de puntos por persona— y corría en CADA
   render, y el padre re-renderiza con cada posición que llega por Realtime. Era el costo más
   alto del componente y se pagaba entero aunque no hubiera cambiado nada.

   Estas firmas son O(cantidad de trazos), no O(cantidad de puntos): de cada lista de puntos
   miran el largo y los dos extremos. Con eso alcanza — un recorrido crece agregando puntos al
   final (cambia el largo y el último punto) y al pegarlo a las calles se reemplaza entero
   (cambian los extremos). Si alguna vez apareciera una transformación que conserve largo Y
   extremos y mueva solo el medio, hay que sumarle un contador de versión, NO volver al
   stringify.

   MEDIDO sobre un día real de la empresa (5 personas, 5.203 puntos, 7 móviles, 85 carteles),
   en una PC: la clave vieja costaba 2,08 ms por render y las firmas cuestan 0,045 ms — 46 veces
   menos. En un Android de gama baja hay que multiplicar las dos cifras por 5-10.
   ============================================================================================ */
const firmaPunto = (p) => (p ? p.lat + ',' + p.lng : '')

function firmaPuntos(pts) {
  if (!pts || !pts.length) return '0'
  return pts.length + '@' + firmaPunto(pts[0]) + '>' + firmaPunto(pts[pts.length - 1])
}

/**
 * Las líneas de una pieza de trail. Desde el agrupado del 10/08/2026 una pieza trae `lineas`
 * (array de arrays: multi-polilínea, una capa de Leaflet para todos los tramos de una persona).
 * Se acepta `points` igual para cualquier llamador que todavía pase una sola línea suelta.
 */
const lineasDe = (t) => (t?.lineas?.length ? t.lineas : (t?.points?.length ? [t.points] : []))

function firmaTrails(trails) {
  if (!trails || !trails.length) return ''
  let s = ''
  for (const t of trails) {
    s += (t.id || '') + ':' + (t.color || '') + ':' + (t.opacity ?? '') + ':' + (t.weight ?? '') + ':' + (t.dashArray || '') + ':'
    for (const l of lineasDe(t)) s += firmaPuntos(l) + ';'
    s += '|'
  }
  return s
}

function firmaMarkers(ms) {
  if (!ms || !ms.length) return ''
  let s = ''
  for (const m of ms) {
    s += firmaPunto(m) + ':' + (m.label || '') + ':' + (m.color || '') + ':' + (m.labelColor || '') +
         ':' + (m.title || '') + ':' + (m.selected ? 1 : 0) + ':' + (m.bubble ? 1 : 0) +
         // `id`: sin él, dos personas que intercambian posición en la lista dan la misma firma y el
         // mapa no redibuja — con marcadores persistentes eso dejaría la burbuja en la persona
         // equivocada, no solo un pin desactualizado.
         ':' + (m.id || '') + ':' + (m.foto || '') + ':' + (m.ts || '') + '|'
  }
  return s
}

function firmaMovers(ms) {
  if (!ms || !ms.length) return ''
  let s = ''
  for (const m of ms) {
    s += firmaPunto(m) + ':' + (m.rol || '') + ':' + (m.color || '') + ':' + (m.iniciales || '') +
         ':' + (m.id || '') + ':' + (m.nombre || '') + ':' + (m.foto || '') + ':' + (m.ts || '') + ':' + (m.selected ? 1 : 0) + '|'
  }
  return s
}

function firmaDwells(ds) {
  if (!ds || !ds.length) return ''
  let s = ''
  // `orden` e `id` entran a la firma: dos paradas pueden tener el mismo texto y distinto número
  // (o ser de personas distintas), y sin esto un reordenamiento no redibujaría nada.
  for (const d of ds) s += firmaPunto(d) + ':' + (d.label || '') + ':' + (d.sub || '') + ':' + (d.extra || '') + ':' + (d.color || '') + ':' + (d.orden ?? '') + ':' + (d.id || '') + '|'
  return s
}

// Sirve para los DOS hitos de la jornada —inicios y fines—, que tienen la misma forma
// ({lat,lng,hora,color,id}). Una firma por lista, dos llamadas.
function firmaHitos(hs) {
  if (!hs || !hs.length) return ''
  let s = ''
  for (const h of hs) s += firmaPunto(h) + ':' + (h.hora || '') + ':' + (h.color || '') + ':' + (h.id || '') + '|'
  return s
}

function depotIcon(theme) {
  const bg = theme === 'dark' ? '#F2F2F5' : '#2E3A44'
  const fg = theme === 'dark' ? '#2E3A44' : '#F2F2F5'
  return L.divIcon({
    className: 'lu-depot',
    html: `<div style="width:26px;height:26px;border-radius:8px;background:${bg};display:grid;place-items:center;box-shadow:0 1px 5px rgba(0,0,0,.35)"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="${fg}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21V9l9-6 9 6v12"/><path d="M9 21v-8h6v8"/></svg></div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  })
}

/**
 * Los dos HITOS de la jornada: "▶ 08:47" en el primer punto del día y "■ 17:20" en el último.
 *
 * 🩸 05/08/2026 — el de inicio es la contracara visual del arranque tardío del rastreo (ver
 * `construirInicios` en features/supervision/trazos.js). El dato ya estaba en el mapa —el trazo
 * empieza donde empieza— pero sin hora y sin nada que lo distinga del resto de la línea.
 *
 * Es una VARIANTE de `dwellIcon`, no un uso de él: comparte la técnica (iconSize [0,0] + hijo
 * centrado por transform, así el ancho lo fija el texto y no hay que adivinarlo) pero no la
 * semántica. Un cartel de parada se toca para ampliarse; estos son ETIQUETAS —`interactive:false`
 * en el marcador— y no deben robarle el toque a nada.
 *
 * 🩸 08/08/2026 — LA PÍLDORA ES BLANCA, no del color de la persona. Pedido de campo, y el motivo es
 * el mismo que lo hizo nacer: pintado del color de la persona, el hito queda camuflado justo contra
 * el trazo de esa misma persona, que le pasa por debajo. "Cuesta encontrarlo" era literal. El color
 * no se pierde, se muda al BORDE y al disco del glifo — así sigue diciendo de quién es sin dejar de
 * gritar "acá empieza". El borde de color, además, es lo que lo salva en los dos extremos: sobre el
 * basemap claro un blanco pelado se disuelve, y sobre satélite/oscuro brilla de más.
 *
 * Inicio y fin salen de la MISMA función a propósito: son la misma etiqueta con otro glifo, y dos
 * copias serían dos cosas que se pueden desincronizar (regla 31, en chico). Lo único que los
 * distingue es la FORMA del glifo —triángulo vs. cuadrado—, no el color: a un vistazo, y también
 * para quien no distingue bien los colores.
 *
 * El cuadrado del fin se dibuja con un div y no con el carácter '■' porque el glifo depende de la
 * fuente y en IBM Plex Mono no queda centrado ni del tamaño que se pide.
 */
function hitoIcon({ hora, color, glifo, atenuado = false }) {
  const c = colorSeguro(color, '#7CB8C9')
  return L.divIcon({
    className: 'lu-hito',
    html: `<div style="position:absolute;left:0;top:0;transform:translate(-50%,-50%);display:flex;align-items:center;gap:4px;white-space:nowrap;pointer-events:none;opacity:${atenuado ? 0.32 : 1};background:#fff;color:#2E3A44;border:2px solid ${c};border-radius:99px;padding:2px 7px 2px 3px;box-shadow:${atenuado ? 'none' : '0 2px 8px rgba(0,0,0,.45)'};font-family:'IBM Plex Mono',monospace;font-size:11px;font-weight:700;line-height:1.35"><span style="display:grid;place-items:center;flex:none;width:14px;height:14px;border-radius:50%;background:${c};color:${tintaSobre(c)};font-size:7px;line-height:1">${glifo}</span>${esc(hora || '')}</div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  })
}

const GLIFO_INICIO = '<span style="margin-left:1px">▶</span>'
const GLIFO_FIN = '<span style="width:5px;height:5px;background:currentColor;border-radius:1px"></span>'

const inicioIcon = (o) => hitoIcon({ ...o, glifo: GLIFO_INICIO })
const finIcon = (o) => hitoIcon({ ...o, glifo: GLIFO_FIN })

/**
 * Hito de TRANSPORTE (17/09/2026): la misma píldora que inicio/fin, con un punto como glifo y
 * "10:42 · 78 km/h" como texto. Sale de `construirHitosTransporte` (features/supervision/trazos.js)
 * cada 10 minutos de tramo, y la velocidad es la MEDIA desde el hito anterior — para leerla, no
 * para calcularla a ojo entre dos horas. Sin velocidad (primer hito, o hueco) va la hora sola.
 */
const GLIFO_HITO = '<span style="width:5px;height:5px;background:currentColor;border-radius:50%"></span>'
const hitoTransporteIcon = ({ hora, kmh, color, atenuado }) =>
  hitoIcon({ hora: kmh != null ? `${hora} · ${kmh} km/h` : hora, color, glifo: GLIFO_HITO, atenuado })
/** Por debajo de este zoom los hitos no se dibujan: son nodos del DOM y de lejos sólo se encimarían. */
const ZOOM_HITOS = 12

/**
 * Zoom desde el cual la capa de clientes dibuja un PIN DE UBICACIÓN en vez del puntito (17/09/2026).
 *
 * Es 15 y no 14 a propósito: a 14 todavía se ve el pueblo entero y 700 pines de 26 px serían una
 * mancha; a 15 se ven unas pocas manzanas, que es cuando el vendedor pregunta "¿cuál es cuál?".
 *
 * 🩸 EL PIN ES EL ÚNICO MARCADOR DE CERCA, EN TODOS LOS MODOS (17/09/2026, segunda pasada). La
 * primera versión conservaba el chip rectangular de la zona (`zonaChipIcon`, desde zoom 14) para
 * el modo "por zona" de la supervisión y usaba el pin sólo cuando los puntos traían estado. Dos
 * problemas: los comercios SIN zona quedaban con un chip vacío —una raya gris de 9 px que el cliente
 * describió como "un guion grueso"— y el mapa cambiaba de lenguaje según el botón. Ahora el pin
 * lleva la abreviatura de la zona como glifo y el color de la zona; sin zona, gris neutro y sin
 * glifo. Un comercio se ve igual en todos los mapas y en todos los modos.
 */
const ZOOM_PIN_COMERCIO = 15

/**
 * Cuánto se agranda el recuadro del viewport para decidir qué marcadores del DOM se crean. 0,25 =
 * un cuarto de pantalla de margen para cada lado, así un paneo corto no deja huecos mientras
 * Leaflet todavía no disparó `moveend`.
 */
const PAD_VIEWPORT = 0.25

/**
 * Cuántos pines se dibujan como máximo antes de volver a los círculos. **Es un techo de
 * LEGIBILIDAD antes que de performance**, y por eso no se sube "porque la máquina aguanta".
 *
 * Medido el 17/09/2026 con 800 comercios sintéticos en un teléfono de 400 px: a zoom 15 sobre una
 * mancha densa entran ~680 en pantalla, el redibujo cuesta 75 ms y el mapa queda con 2.267 nodos.
 * Pero el problema real es otro: 680 gotas de 25×30 px sobre 400×800 px se tapan unas a otras y no
 * se distingue ninguna — se ve peor que el punto, que al menos deja ver la calle debajo.
 *
 * 120 pines son ~90.000 px² sobre ~320.000: ya es un cuarto de la pantalla cubierta, que es el
 * límite de "puedo señalar uno con el dedo". Pasado eso se dibuja el círculo, que es la respuesta
 * correcta a "hay demasiados para mirarlos de a uno: acercate más".
 */
const MAX_PINES = 120

/**
 * PIN DE COMERCIO: gota con la punta abajo, con la identidad del estado adentro (17/09/2026).
 *
 * 🩸 NO ES `pinIcon`, Y NO LO REEMPLAZA. `pinIcon` ancla al CENTRO (`iconAnchor: [size/2, size/2]`)
 * y lo usan las fichas de cliente, la próxima parada y los marcadores sueltos de media docena de
 * pantallas: moverle el ancla a la punta correría 11 px todos los marcadores que ya existen, en
 * mapas donde el punto ES el dato (la ficha desde la que se corrige una ubicación). Este nace con
 * la punta abajo y `iconAnchor` en la punta, que es lo que hace que un pin marque la coordenada
 * exacta en vez de flotar arriba de ella.
 *
 * 🩸 EL COLOR NUNCA VA SOLO: `glifo` es el segundo canal. Verde / naranja / rojo juntos son el trío
 * que peor se distingue con daltonismo (deuteranopia), y el parque es de varones — donde eso es
 * ~8 %. Es la misma regla que ya se aplicó en `components/charts/paleta.js` ("la identidad nunca es
 * color solo"). El glifo también sirve para el número de orden de la ruta, que son 1-2 dígitos.
 *
 * `hueco` es el comercio que HOY NO TOCA: sin relleno y más chico. Se hunde en vez de gritar — por
 * eso no lleva un color de alarma, que era la primera idea y se descartó (ver el código de colores
 * en DOCUMENTACION_FUNCIONAL.md).
 */
// El glifo del pin: un carácter (escapado) o `{ svg }` con markup propio — el logo de WhatsApp
// para los pedidos del bot (`lib/estadoComercio`). El SVG viene de una constante del repo, nunca
// de datos, por eso se inserta sin escapar.
const glifoHtml = (g) => (g && typeof g === 'object' && g.svg ? g.svg : esc(g || ''))
// Un carácter entra a 11 px en la cabeza de 25; la abreviatura de zona a 8,5 px si son 2-3 letras
// y a 7 px si son 4 (db/73, "LJ1": a 8,5 px de mono, 4 caracteres miden ~20 px y la cabeza libre
// entre bordes son ~22 — entra, pero pegado; a 7 px quedan ~17 y respira).
const tamGlifo = (g, w) => {
  if (typeof g !== 'string' || g.length <= 1) return w >= 25 ? 11 : 9
  if (g.length >= 4) return w >= 25 ? 7 : 6
  return w >= 25 ? 8.5 : 7
}

function pinComercioIcon({ color, glifo, hueco, sel, stroke, tintaGlifo = '#F6F4EE' }) {
  // Todas las medidas salen de `w`, como en `dwellIcon`: no hay dos versiones del pin que se puedan
  // desincronizar.
  //
  // El alto NO es un número elegido a ojo: el cuadrado girado 45° asoma su esquina hasta
  // (w/2)·√2 ≈ 0,707w por debajo del centro, así que la gota entera mide w/2 + 0,707w = 1,207w.
  // Si `h` fuera menos, `translate(-50%,-100%)` dejaría la punta POR DEBAJO de la coordenada y el
  // pin marcaría un lugar donde no está el comercio — que es justo el error que este icono existe
  // para no cometer.
  const w = sel ? 30 : hueco ? 19 : 25
  const h = Math.round(w * 1.207)
  const c = colorSeguro(color, '#7E939C')
  const fondo = hueco ? 'transparent' : c
  const borde = hueco ? c : (sel ? '#7CB8C9' : stroke)
  const tinta = hueco ? c : tintaGlifo
  const grosor = hueco ? 2 : sel ? 2.5 : 1.5
  return L.divIcon({
    className: 'lu-pin-comercio',
    // `rotate(-45deg)` sobre un borde 50%/50%/50%/0 da la gota clásica con la punta abajo a la
    // izquierda; el wrapper la endereza girando el contenido al revés para que el glifo se lea.
    // La gota va pegada ARRIBA del recuadro (top:0) y el glifo centrado sobre esa misma cabeza de
    // w×w, no sobre el recuadro entero: centrarlo en `h` lo bajaría hacia la punta, donde no entra.
    // `rotate(-45deg)` sobre la esquina sin redondear (abajo a la izquierda) es lo que la deja
    // apuntando hacia abajo; el glifo NO se rota, por eso son dos elementos y no uno.
    html: `<div style="position:absolute;left:0;top:0;transform:translate(-50%,-100%);width:${w}px;height:${h}px">
      <div style="position:absolute;left:0;top:0;width:${w}px;height:${w}px;background:${fondo};border:${grosor}px solid ${borde};border-radius:50% 50% 50% 0;transform:rotate(-45deg);box-shadow:0 1px 4px rgba(0,0,0,.35);box-sizing:border-box"></div>
      <div style="position:absolute;left:0;top:0;width:${w}px;height:${w}px;display:grid;place-items:center;font-family:'IBM Plex Mono',monospace;font-size:${tamGlifo(glifo, w)}px;font-weight:700;line-height:1;letter-spacing:${typeof glifo === 'string' && glifo.length > 1 ? '-.02em' : '0'};color:${tinta};pointer-events:none">${glifoHtml(glifo)}</div>
    </div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  })
}


export default function LeafletMap({
  theme = 'dark',
  center = CENTRO_DEFECTO,
  zoom = 14,
  markers = [],
  depot = null,
  live = null,
  route = null,
  routeColor = '#7CB8C9',
  optimize = false,
  roundtrip = true,
  onRouteInfo,
  circle = null,
  // Carteles de permanencia ("5 min"): [{lat,lng,label,color}]. Opcional; con [] o undefined
  // el mapa se comporta exactamente igual que antes (SupervisionDesktop no la pasa).
  dwells = [],
  // Índice del cartel de parada AMPLIADO (o null). Va como prop suelta y NO adentro de cada
  // `dwells[i]` a propósito: `dwells` sale de `calcularDwells`, que cuesta ~250 ms por persona-día,
  // y meter la selección adentro obligaría a recalcular el detector de paradas entero cada vez que
  // se toca un cartel. Así la selección solo re-dibuja la capa.
  dwellSel = null,
  onDwellClick,
  // Marcadores de ARRANQUE de jornada: [{id,lat,lng,hora,color}] — el primer punto del día de cada
  // persona (features/supervision/trazos.js → construirInicios). Opcional: con [] o undefined el
  // mapa se comporta exactamente igual que antes.
  inicios = [],
  // Marcadores de CIERRE: el último punto del día (→ construirFines). Misma forma que `inicios`.
  // ⚠️ Es el último punto RECIBIDO, no un cierre declarado: no existe botón de finalizar jornada.
  // Si el teléfono se quedó sin batería a las 14:10, el marcador dice 14:10 — por eso el title
  // habla de "último punto" y no de "fin".
  fines = [],
  // Hitos de HORA sobre los tramos de transporte: [{id,lat,lng,hora,kmh,color}]
  // (→ construirHitosTransporte). Misma forma que `inicios` más `kmh`. Sólo se dibujan desde
  // `ZOOM_HITOS`; opcional, con [] el mapa no cambia.
  hitos = [],
  // Persona ENFOCADA, o null. Va como prop suelta por el mismo motivo que `dwellSel` (ver arriba):
  // `dwells` sale de `calcularDwells`, que cuesta ~250 ms por persona-día, y las vistas lo memoizan
  // a propósito SIN el foco en las dependencias. Si la atenuación se resolviera dentro de cada
  // `dwells[i]`, tocar a una persona recalcularía el detector de paradas entero del equipo.
  focoId = null,
  height = 460,
  followLive = false,
  fit = true, // si es false, no reencuadra (preserva el zoom/pan del usuario)
  // Padding del encuadre (fitBounds/setView). Permite reservar el espacio que tapan
  // el header y la bottom-nav cuando el mapa va a pantalla completa. Default 40 en las
  // cuatro (simétrico) para NO alterar el comportamiento previo de MapaOperativo.
  edgePadding = { top: 40, right: 40, bottom: 40, left: 40 },
  movers = [],
  // Clientes geolocalizados de la cartera: [{lat,lng,nombre}]. Capa de CONTEXTO opcional (se
  // prende/apaga con un toggle en Supervisión). NO entran al fitBounds (el encuadre lo mandan
  // los recorridos/móviles, no los 2.000 comercios) y viven en su propio layerGroup con efecto
  // propio, para no re-dibujarlos en cada tick de "hace Xs".
  // Cada uno puede traer `radio`, `stroke` y `peso` propios (el mapa del vendedor resalta así al
  // comercio tocado); si no vienen, se usan `clientRadius` y el borde por tema.
  // Desde ZOOM_PIN_COMERCIO cada uno es un PIN de ubicación: con `glifo` (un carácter o `{ svg }`)
  // adentro si lo trae, si no con `abrev` (la zona); `hueco` = sin relleno y más chico; `sel` =
  // agrandado. De lejos, un puntito de canvas.
  clients = [],
  // Toque sobre un cliente de la capa de contexto: `(index)` dentro de `clients`. Opcional (16/09/2026,
  // mapa de cartera del vendedor): sin él la capa sigue siendo puramente informativa, como en las
  // supervisiones. Va por ref igual que `onMarkerClick`, para no redibujar 700 puntos por render.
  onClientClick,
  // Fin de un movimiento del mapa (arrastre, zoom, `setView`): `({ lat, lng })` del CENTRO. Lo usa
  // `SelectorUbicacion` (17/09/2026): el pin queda clavado en el centro del contenedor y lo que se
  // mueve es el mapa, así que "dónde quedó el pin" es exactamente el centro al soltar. Por ref,
  // como `onMapClick`, para no re-suscribir el listener en cada render.
  onMoveEnd,
  // Radio del puntito de cliente. 4 es el de siempre (contexto detrás de un recorrido); el mapa del
  // vendedor pasa más, porque ahí el punto es el TARGET TÁCTIL y con 4 px no lo agarra un dedo.
  clientRadius = 4,
  trail = null,
  trailColor = '#7CB8C9',
  trails = null, // varios recorridos a la vez: [{ points:[{lat,lng}], color }]
  // Enfoque imperativo puntual: al clickear una persona en la lista, encuadrar SU recorrido.
  // { points:[{lat,lng}], nonce }. El nonce (timestamp por click) permite re-enfocar al
  // mismo usuario dos veces. Es independiente del encuadre automático (fit/fitDone): no lo
  // pisa ni lo desactiva. Ver el efecto de más abajo.
  focus = null,
  // SEGUIMIENTO de la persona monitoreada: { lat, lng, ts } o null. Mientras esté, la cámara se
  // reengancha con CADA posición nueva — la sensación de "en vivo" tipo Google Maps.
  //
  // No se puede usar `followLive` para esto: aquel sigue a `live`, que es la posición PROPIA del
  // que mira (Admin observando su propio teléfono), no la de un monitoreado.
  //
  // 🔑 `dragstart` es el ÚNICO evento que sirve para desengancharlo, y por eso está solo ese:
  // `flyTo`/`panTo` disparan `movestart` y `zoomstart` por su cuenta, así que escuchar cualquiera
  // de esos dos haría que el seguimiento se apagara solo en el primer vuelo. Arrastrar, en cambio,
  // siempre lo hace un dedo.
  // `{ id, lat, lng, ts, nonce }`. El `id` no es decorativo: con él, la cámara la lleva la animación
  // del pin frame a frame en vez de panear por su cuenta (si no, cámara y pin llegan en momentos
  // distintos y se ve un tironeo). Sin `id` sigue funcionando el paneo de siempre.
  // El `nonce` se sella cada vez que el usuario APRIETA el botón de seguir, y es lo que distingue
  // "me pidieron enganchar" de "llegó otra posición del mismo". Sin él, volver a apretar el botón
  // no hace nada cuando la persona está quieta — ver el 🩸 del efecto de seguimiento.
  seguir = null,
  onSeguirCancelado,
  liveColor = null,
  onMarkerClick,
  onMapClick,
  basemapControl = true, // muestra el selector de capas (se puede apagar en algún mapa puntual)
  basemapPosition = 'topright', // esquina del selector de capas (para no chocar con otros controles)
  // Mapa de SOLO LECTURA: sin arrastre, sin zoom, sin controles. Lo usa el dashboard del dueño
  // (28/07/2026), donde el mapa del inicio es "una imagen que se lee" y el único target táctil es
  // la tarjeta entera, que lo abre a pantalla completa. Sin esto, un dedo que quiere scrollear la
  // página arrastra el mapa y la pantalla se traba.
  interactive = true,
  // Radio de las esquinas. 16 (= --r-lg) es el de siempre, para no cambiar ninguna vista existente;
  // el modo inmersivo lo pone en 0, porque un mapa a pantalla completa con esquinas redondeadas
  // deja cuatro muescas del fondo contra el borde del teléfono.
  radius = 16,
}) {
  const routeInfoRef = useRef(onRouteInfo)
  routeInfoRef.current = onRouteInfo
  const divRef = useRef(null)
  const mapRef = useRef(null)
  const tileRef = useRef(null)
  const basemapRef = useRef(getBasemap()) // id del basemap activo (para el control y el redibujo)
  // 🩸 UNA CAPA POR FRECUENCIA DE ACTUALIZACIÓN (28/07/2026) — no volver a juntarlas.
  //
  // Hasta hoy TODO vivía en un solo layerGroup que se vaciaba con clearLayers() cada vez que
  // cambiaba cualquier cosa. Como los móviles en vivo publican posición cada 5-15 segundos, la
  // llegada de UN punto borraba y volvía a dibujar los recorridos enteros del día y todos los
  // carteles de permanencia. El mapa se estaba reconstruyendo solo, permanentemente; a pantalla
  // completa —más viewport, más elementos visibles— se notaba como que "la app se pone lenta".
  //
  // Ahora cada capa se redibuja únicamente cuando cambia LO SUYO:
  //   estáticos → depósito, punto en vivo, ruta, círculo, rastro suelto (casi nunca)
  //   trazos    → recorridos del día (al recargar o cambiar filtro/fecha)
  //   carteles  → paradas (derivadas de los trazos, ya diferidas)
  //   móviles   → burbujas en vivo (ALTA frecuencia: es la única que se redibuja seguido)
  //   clientes  → cartera geolocalizada (ya estaba separada, y es el patrón que se copió)
  //
  // El orden de addTo() define el apilado dentro del mismo pane: primero lo de más abajo.
  const staticLayerRef = useRef(null)
  const trailsLayerRef = useRef(null)
  const dwellsLayerRef = useRef(null)
  const iniciosLayerRef = useRef(null)
  const finesLayerRef = useRef(null)
  const hitosLayerRef = useRef(null)
  const moversLayerRef = useRef(null)
  const clientsLayerRef = useRef(null)
  const clickRef = useRef(onMarkerClick)
  clickRef.current = onMarkerClick
  const dwellClickRef = useRef(onDwellClick)
  dwellClickRef.current = onDwellClick
  const clientClickRef = useRef(onClientClick)
  clientClickRef.current = onClientClick
  const mapClickRef = useRef(onMapClick)
  mapClickRef.current = onMapClick
  const moveEndRef = useRef(onMoveEnd)
  moveEndRef.current = onMoveEnd
  const seguirFinRef = useRef(onSeguirCancelado)
  seguirFinRef.current = onSeguirCancelado
  // Pines en vivo que PERSISTEN entre refrescos: id → { marker, firma, indice, lat, lng, ts }.
  // Es la condición para poder animarlos; ver el efecto de pines y features/supervision/animarPin.js.
  // `lat`/`lng` son el ÚLTIMO DESTINO MANDADO al animador, no dónde está dibujado el marcador: esa
  // distinción es todo el arreglo del 03/08/2026, ver el 🩸 del efecto.
  const pinesLayerRef = useRef(null)
  const pinesRef = useRef(new Map())
  const animadorRef = useRef(null)
  if (!animadorRef.current) animadorRef.current = crearAnimadorPines()
  // A quién está siguiendo la cámara, por ref: el efecto de pines lo lee dentro del callback de
  // animación y no puede depender de él (re-suscribiría en cada posición).
  const seguirIdRef = useRef(null)
  seguirIdRef.current = seguir?.id || null

  // Init único.
  useEffect(() => {
    if (!divRef.current || mapRef.current) return
    const map = L.map(divRef.current, {
      center: [center.lat, center.lng],
      zoom,
      // 🩸 CANVAS Y NO SVG (10/08/2026). Con SVG, Leaflet crea un `<path>` del DOM por capa
      // vectorial y lo re-proyecta en cada pan y cada zoom. Al final de la jornada eso eran
      // cientos de nodos y el mapa quedaba "re lento y trabado" (reporte del cliente, medido:
      // 352 paths + 111 markers). Con canvas, TODOS los vectores —trazos, conectores, círculos
      // de cliente— se dibujan en un solo `<canvas>`.
      //
      // ⚠️ No alcanza solo con esto: lo que más pesa es la CANTIDAD de capas, y eso se arregla
      // agrupando (ver `construirLeaflet`). Las dos cosas van juntas.
      // ⚠️ No afecta a `L.marker`: los marcadores con icono siguen siendo elementos del DOM.
      preferCanvas: true,
      // Sin el cartel "Leaflet | © OpenStreetMap" flotando abajo a la derecha. En un mapa a
      // pantalla completa tapa contenido y Leaflet no deja moverlo de esquina sin pelearse con
      // los demás controles. El crédito NO se pierde: va al pie del menú de capas
      // (crearControlBasemap), que es de donde sale la capa que se está mirando.
      attributionControl: false,
      zoomControl: interactive,
      dragging: interactive,
      scrollWheelZoom: interactive,
      touchZoom: interactive,
      doubleClickZoom: interactive,
      boxZoom: interactive,
      keyboard: interactive,
      tap: interactive,
    })
    mapRef.current = map
    // El contenedor deja pasar el scroll vertical de la página cuando el mapa no se opera.
    if (!interactive) divRef.current.style.touchAction = 'pan-y'
    // Pane propio para los carteles de permanencia, con z-index EXPLÍCITO entre el de los
    // trazos (overlayPane, 400) y el de los pines en vivo (markerPane, 600).
    //
    // Antes los carteles iban en 'overlayPane' junto con las polilíneas: dentro de un mismo
    // pane conviven el <svg> de los trazos y los <div> de los marcadores, y quién tapa a
    // quién depende de internals de Leaflet — el trazo terminaba encima y el cartel no se
    // leía. Un pane propio hace el apilado determinista en vez de accidental.
    map.createPane('luDwells')
    map.getPane('luDwells').style.zIndex = 450
    // El pane NO lleva `pointerEvents:'none'` desde el 30/07/2026: los carteles se tocan para
    // ampliarlos. No genera un bloqueador de pantalla — un pane de Leaflet es un contenedor de 0×0
    // y lo único que ocupa lugar son los divs de cada cartel.
    tileRef.current = crearTileLayer(basemapRef.current).addTo(map)
    // Selector de capas (arriba a la derecha, no choca con el zoom que va arriba a la izquierda).
    // Solo si hay 2+ capas usables (en producción sin key Stadia queda solo OSM → sin selector).
    if (basemapControl && usableBasemaps().length >= 2) crearControlBasemap(() => basemapRef.current, basemapPosition).addTo(map)
    // Capa de clientes DEBAJO de todo (se agrega primero) → los recorridos y pines en vivo
    // quedan por encima de los puntitos de comercios.
    clientsLayerRef.current = L.layerGroup().addTo(map)
    staticLayerRef.current = L.layerGroup().addTo(map)
    trailsLayerRef.current = L.layerGroup().addTo(map)
    moversLayerRef.current = L.layerGroup().addTo(map)
    // Capa de PINES EN VIVO, separada de la de móviles porque sus marcadores NO se recrean: son
    // los únicos que sobreviven entre refrescos para poder animarse (ver el efecto más abajo).
    pinesLayerRef.current = L.layerGroup().addTo(map)
    // Los carteles de permanencia van a su propio pane ('luDwells', z 450), así que su lugar en
    // este orden no cambia nada: el grupo existe solo para poder vaciarlos por separado.
    dwellsLayerRef.current = L.layerGroup().addTo(map)
    // Los marcadores de arranque comparten el pane 'luDwells' (z 450) con los carteles de parada:
    // el mismo lugar en el apilado es el correcto para los dos (sobre los trazos, bajo los pines en
    // vivo) y no hace falta un pane nuevo. El layerGroup propio sí, para vaciarlos por separado —
    // los inicios cambian con la fecha y los carteles con el toggle de paradas.
    iniciosLayerRef.current = L.layerGroup().addTo(map)
    finesLayerRef.current = L.layerGroup().addTo(map)
    hitosLayerRef.current = L.layerGroup().addTo(map)
    map.on('click', (e) => mapClickRef.current?.({ lat: e.latlng.lat, lng: e.latlng.lng }))
    map.on('moveend', () => { if (moveEndRef.current) { const c = map.getCenter(); moveEndRef.current({ lat: c.lat, lng: c.lng }) } })
    // Arrastrar el mapa desengancha el seguimiento. Va acá (una sola vez, en el init) y no en el
    // efecto de `seguir`: el handler es estable porque lee el callback de un ref, y re-suscribirlo
    // en cada posición nueva sería registrar y quitar un listener cada 5 segundos.
    map.on('dragstart', () => seguirFinRef.current?.())
    // 🩸 Se guarda el id para poder CANCELARLO al desmontar (08/08/2026). Sin eso, un mapa que se
    // va antes de los 60 ms deja el timer vivo y `invalidateSize()` corre sobre un mapa ya
    // destruido: "Cannot read properties of undefined (reading '_leaflet_pos')", una excepción NO
    // capturable por el ErrorBoundary (es asincrónica) que se llevaba puesta la pantalla entera.
    // Aparecía en cascada detrás de cualquier otro fallo del mapa, y hacía ver un bug acotado como
    // una app rota.
    const tInvalidar = setTimeout(() => map.invalidateSize(), 60)
    // Reajustar el mapa al rotar / cambiar tamaño (alturas en vh).
    const onResize = () => map.invalidateSize()
    window.addEventListener('resize', onResize)

    // 🩸 28/07/2026 — El `resize` de window NO alcanza: Leaflet cachea el tamaño del contenedor y
    // solo lo recalcula cuando se le avisa. Si el DIV cambia de alto sin que cambie la ventana
    // —modo inmersivo, un panel que se colapsa, un sheet que se abre— el mapa sigue dibujando con
    // el tamaño viejo: aparecen franjas de tiles GRISES y los clicks caen desplazados respecto de
    // lo que se ve. Con `position:fixed` y alturas en vh eso pasa sin un solo evento de window.
    //
    // El rAF no es decorativo: `invalidateSize` fuerza layout, y llamarlo sincrónicamente dentro
    // del callback del observer puede volver a disparar el observer ("ResizeObserver loop
    // completed with undelivered notifications").
    let pendiente = 0
    const ro = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          if (pendiente) return
          pendiente = requestAnimationFrame(() => { pendiente = 0; map.invalidateSize() })
        })
      : null
    if (ro && divRef.current) ro.observe(divRef.current)

    return () => {
      clearTimeout(tInvalidar)
      window.removeEventListener('resize', onResize)
      if (pendiente) cancelAnimationFrame(pendiente)
      if (ro) ro.disconnect()
      // Cortar los rAF de los pines ANTES de destruir el mapa: si no, el siguiente frame llamaría
      // setLatLng sobre marcadores de un mapa que ya no existe.
      animadorRef.current?.cancelarTodo()
      pinesRef.current.clear()
      // 🩸 `remove()` puede TIRAR si el mapa muere con un gesto a medias (17/09/2026): al
      // desmontar un `SelectorUbicacion` durante un arrastre, Leaflet corta el drag
      // (`finishDrag` → `removeClass` sobre un elemento que ya no existe → "reading 'baseVal'") y
      // el error subía hasta el ErrorBoundary de la pantalla ENTERA, que mostraba "Esta pantalla no
      // se pudo abrir" por un mapa que justamente se estaba cerrando. Lo mismo el `clearRect` del
      // canvas ya destruido. Un mapa que se está yendo no tiene nada que reportar.
      try { map.remove() } catch (_) { /* ver arriba */ }
      mapRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Cambio de basemap (elegido por el usuario en CUALQUIER mapa/vista): se recrea la capa de
  // tiles en este mapa también. El id es global (localStorage) y llega por CustomEvent.
  useEffect(() => {
    return onBasemapChange((id) => {
      basemapRef.current = id
      const map = mapRef.current
      if (!map) return
      if (tileRef.current) tileRef.current.remove()
      tileRef.current = crearTileLayer(id).addTo(map)
    })
  }, [])

  // Recentrar en la base declarada (center) mientras no haya overlays que encuadrar.
  // El mapa se inicializa una sola vez, pero center (la base de la empresa) llega async;
  // sin esto se queda en el centro inicial y nunca "abre en la base". Cuando llegan
  // markers/movers/trails/etc. el fitBounds toma el control, y con fit=false nada mueve
  // la cámara. Depende solo de lat/lng/fit/hasOverlays → no salta en refrescos periódicos.
  const hasOverlays = !!(markers.length || (trails && trails.length) || movers.length || depot || circle || (route && route.length) || (trail && trail.length))
  useEffect(() => {
    const map = mapRef.current
    if (!map || !center || !fit || hasOverlays) return
    map.setView([center.lat, center.lng], map.getZoom() || zoom, { animate: false })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center && center.lat, center && center.lng, fit, hasOverlays])

  // ---- Firmas de cada capa (ver el bloque de refs para el porqué del corte) ----------------
  // Las vistas arman estos arrays nuevos en cada render, así que comparar por referencia no
  // sirve. Se comparan por firma, y la firma NUNCA recorre las coordenadas de un recorrido.
  const kStatic = useMemo(
    () => [firmaPunto(depot), firmaPunto(live), firmaPunto(circle), circle?.radiusM ?? '', circle?.color ?? '', firmaPuntos(trail), trailColor, firmaPuntos(route), routeColor, optimize ? 1 : 0, roundtrip ? 1 : 0].join('~'),
    [depot, live, circle, trail, trailColor, route, routeColor, optimize, roundtrip]
  )
  const kTrails = useMemo(() => firmaTrails(trails), [trails])
  const kMarkers = useMemo(() => firmaMarkers(markers), [markers])
  const kMovers = useMemo(() => firmaMovers(movers), [movers])
  const kDwells = useMemo(() => firmaDwells(dwells), [dwells])
  const kInicios = useMemo(() => firmaHitos(inicios), [inicios])
  const kFines = useMemo(() => firmaHitos(fines), [fines])
  const kHitos = useMemo(() => firmaHitos(hitos) + (hitos || []).map((h) => h.kmh ?? '').join(','), [hitos])

  // ---- Capa ESTÁTICA: depósito, punto en vivo, círculo, rastro suelto y ruta por calles ----
  useEffect(() => {
    const map = mapRef.current
    const layer = staticLayerRef.current
    if (!map || !layer) return
    let cancelado = false
    layer.clearLayers()

    if (depot) L.marker([depot.lat, depot.lng], { icon: depotIcon(theme), title: depot.title || 'Depósito' }).addTo(layer)

    if (live) {
      // Posición GPS en vivo. No se incluye en el fitBounds para no descuadrar el
      // encuadre del recorrido si el dispositivo está lejos del área de trabajo.
      const lc = liveColor || (theme === 'dark' ? '#93B3D3' : '#39638A')
      L.circleMarker([live.lat, live.lng], { radius: 7, color: '#fff', weight: 3, fillColor: lc, fillOpacity: 1 }).addTo(layer)
    }

    if (circle) {
      L.circle([circle.lat, circle.lng], { radius: circle.radiusM, color: circle.color, weight: 1.5, fillColor: circle.color, fillOpacity: 0.12 }).addTo(layer)
    }

    // Rastro crudo (recorrido GPS grabado): polilínea literal, sin ruteo por calles.
    if (trail && trail.length >= 2) {
      L.polyline(trail.map((p) => [p.lat, p.lng]), { color: trailColor, weight: 4, opacity: 0.85, lineJoin: 'round' }).addTo(layer)
    }

    // Ruteo por calles (OSRM). optimize=true → orden óptimo (TSP). Si falla la red,
    // cae a línea punteada directa para no dejar el mapa sin recorrido.
    if (route && route.length >= 2) {
      const pedido = optimize ? obtenerRutaOptimaTSP(route, { roundtrip }) : obtenerRutaMulti(route)
      pedido
        .then((r) => {
          if (cancelado || !staticLayerRef.current) return
          if (r.coords?.length) L.polyline(r.coords, { color: routeColor, weight: 5, opacity: 0.9 }).addTo(staticLayerRef.current)
          routeInfoRef.current?.({ distancia: r.distancia, duracion: r.duracion, orden: r.orden })
        })
        .catch(() => {
          if (cancelado || !staticLayerRef.current) return
          // Sin red / OSRM caído: línea directa punteada y aviso a la vista.
          L.polyline(route.map((p) => [p.lat, p.lng]), { color: routeColor, weight: 3, opacity: 0.5, dashArray: '6 6' }).addTo(staticLayerRef.current)
          routeInfoRef.current?.({ error: true })
        })
    }

    return () => { cancelado = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kStatic, theme])

  // ---- Capa de TRAZOS: los recorridos del día, uno por persona ------------------------------
  // Es la capa CARA (miles de puntos) y la que menos cambia: se recarga cada 60 s o al tocar un
  // filtro. Separarla de los móviles en vivo es el grueso del arreglo de performance.
  useEffect(() => {
    const layer = trailsLayerRef.current
    if (!layer) return
    layer.clearLayers()
    // `opacity`/`weight` por trail: al enfocar a una persona, su trazo va nítido y el resto
    // muy tenue. Si el trail no los trae, se usa el valor de siempre (0.85 / 4).
    ;(trails || []).forEach((t) => {
      // UNA capa por pieza, con TODOS sus tramos adentro (multi-polilínea). Ver el 🩸 de
      // `construirLeaflet` en features/supervision/trazos.js: antes era una capa por tramo y el
      // mapa llegaba a 352 `<path>` para 719 vértices, que es lo que lo trababa.
      const lineas = lineasDe(t).filter((l) => l.length >= 2)
      if (!lineas.length) return
      L.polyline(lineas.map((l) => l.map((p) => [p.lat, p.lng])), {
        color: t.color || trailColor, weight: t.weight ?? 4, opacity: t.opacity ?? 0.85, lineJoin: 'round',
        // `dashArray`: lo usan los CONECTORES DE HUECO (features/supervision/trazos.js). Un trazo
        // se parte en segmentos donde el GPS dejó de reportar, y entre dos segmentos va una línea
        // punteada: dice "siguió siendo la misma persona" sin afirmar que fue por esa recta.
        // Undefined = línea llena, que es el trazo normal.
        dashArray: t.dashArray,
      }).addTo(layer)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kTrails, trailColor])

  // ---- Capa de MÓVILES: pines de cliente + burbujas en vivo ---------------------------------
  // La de ALTA frecuencia: se redibuja con cada posición que llega por Realtime. Es barata
  // (una docena de marcadores) y ahora es la única que se toca en ese evento.
  useEffect(() => {
    const layer = moversLayerRef.current
    if (!layer) return
    layer.clearLayers()

    markers.forEach((mk, i) => {
      // Las burbujas CON `id` las maneja el efecto de pines vivos (persisten y se animan). Acá
      // quedan los pines de cliente/parada y cualquier burbuja sin identidad, que son estáticos y
      // no ganan nada con sobrevivir al refresco.
      if (mk.bubble && mk.id) return
      const icon = mk.bubble
        ? bubbleIcon({ foto: mk.foto, iniciales: mk.label, color: mk.color, nombre: mk.title, ts: mk.ts, selected: mk.selected })
        : pinIcon(mk.color, mk.label, mk.labelColor, mk.selected)
      const m = L.marker([mk.lat, mk.lng], { icon, title: mk.title || '' })
      // Con handler, el toque es DEL PIN y no llega al mapa: si no, un `onMapClick` que cierra la
      // tarjeta (mapa del vendedor) la cerraría en el mismo toque que la abre. Sin handler no se
      // frena nada — las fichas de cliente usan el click del mapa para mover el punto.
      m.on('click', (e) => { if (!clickRef.current) return; L.DomEvent.stopPropagation(e); clickRef.current(i) })
      m.addTo(layer)
    })

    // Movers = personas en vivo (vendedor/repartidor) que el Admin sigue. Cada uno
    // con su color propio (mv.color) para diferenciarlos; si no viene, por rol.
    movers.forEach((mv) => {
      if (mv.id) return // idem: los que tienen identidad viven en la capa de pines
      const color = mv.color || (mv.rol === 'repartidor'
        ? (theme === 'dark' ? '#D2A857' : '#735D21')
        : (theme === 'dark' ? '#93B3D3' : '#39638A'))
      // Burbuja de perfil (Life360): foto o iniciales, ancla al punto, frescura por ts.
      const icon = bubbleIcon({ foto: mv.foto, iniciales: mv.iniciales, color, nombre: mv.nombre, ts: mv.ts, selected: mv.selected })
      L.marker([mv.lat, mv.lng], { icon }).addTo(layer)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kMarkers, kMovers, theme])

  /* ---- Capa de PINES EN VIVO: los únicos marcadores que NO se recrean --------------------------
   *
   * 🩸 02/08/2026. La capa de arriba hace `clearLayers()` y vuelve a construir todos los marcadores
   * con cada posición que llega por Realtime. Eso hacía imposible animar el seguimiento: el pin de
   * antes se destruía y el nuevo nacía ya en el destino, así que la persona "saltaba" de A a B. No
   * era un problema de duración de la animación — era que no había ningún objeto moviéndose.
   *
   * Acá cada persona tiene UN marcador que vive mientras esté en pantalla. Al llegar una posición
   * nueva se le pide al animador que lo lleve hasta ahí, pegado a las calles (ver animarPin.js).
   *
   * El ícono se rehace SOLO si cambió algo que se ve. En particular NO depende del `ts` exacto —
   * cambia con cada latido— sino del bucket de frescura que ya calcula `frescura()`: si dependiera
   * del ts, el ícono se reconstruiría en cada posición y estaríamos otra vez recreando el DOM que
   * este efecto existe para conservar.
   */
  useEffect(() => {
    const layer = pinesLayerRef.current
    const map = mapRef.current
    if (!layer || !map) return

    const vivos = []
    ;(markers || []).forEach((mk, i) => {
      if (mk.bubble && mk.id) vivos.push({ ...mk, iniciales: mk.label, nombre: mk.title, indice: i })
    })
    ;(movers || []).forEach((mv) => {
      if (!mv.id) return
      const color = mv.color || (mv.rol === 'repartidor'
        ? (theme === 'dark' ? '#D2A857' : '#735D21')
        : (theme === 'dark' ? '#93B3D3' : '#39638A'))
      vivos.push({ ...mv, color, indice: null })
    })

    const pines = pinesRef.current
    const presentes = new Set()

    vivos.forEach((v) => {
      presentes.add(v.id)
      const fr = frescura(v.ts)
      const firma = [v.foto || '', v.iniciales || '', v.color || '', v.nombre || '', v.selected ? 1 : 0, fr.color, fr.dim ? 1 : 0].join('|')
      let pin = pines.get(v.id)

      if (!pin) {
        const icon = bubbleIcon({ foto: v.foto, iniciales: v.iniciales, color: v.color, nombre: v.nombre, ts: v.ts, selected: v.selected })
        const m = L.marker([v.lat, v.lng], { icon, title: v.nombre || '' })
        m.addTo(layer)
        pin = { marker: m, firma, indice: v.indice, lat: v.lat, lng: v.lng, ts: v.ts }
        pines.set(v.id, pin)
      } else {
        if (pin.firma !== firma) {
          pin.marker.setIcon(bubbleIcon({ foto: v.foto, iniciales: v.iniciales, color: v.color, nombre: v.nombre, ts: v.ts, selected: v.selected }))
          pin.firma = firma
        }
        /* 🩸 SE COMPARA CONTRA EL ÚLTIMO DESTINO MANDADO, NUNCA CONTRA `getLatLng()` (03/08/2026).
         *
         * Hasta hoy la condición era `pin.marker.getLatLng() !== v`, o sea la posición DIBUJADA. A
         * mitad de una animación eso es el fotograma actual, no el destino — y este efecto no corre
         * solo cuando esta persona se movió: `kMarkers` lleva el `ts` de TODOS y el `selected`, así
         * que el latido de cualquiera del equipo (y tocar a alguien, que conmuta `selected` en dos
         * marcadores) lo vuelve a disparar. Cada pin en vuelo se encontraba "fuera de lugar" y
         * reiniciaba su tramo, además con `dt = 0` (porque `pin.ts` ya se había pisado abajo) → 6 s
         * nuevos desde la mitad. Con el equipo entero reportando, el pin nunca terminaba de llegar.
         *
         * Y con el tramo pegado a calles no convergía nunca: la polilínea de OSRM termina en el
         * punto ENCAJADO a la calle, a metros de la coordenada GPS, así que la comparación daba
         * verdadero para siempre y el pin quedaba temblando entre la calle y el dato.
         *
         * `duracionMs` sale del tiempo real entre esta posición y la anterior: así el pin tarda en
         * cruzar el tramo más o menos lo que tardó la persona, en vez de correr a una velocidad
         * inventada.
         */
        if (pin.lat !== v.lat || pin.lng !== v.lng) {
          const dt = pin.ts && v.ts ? v.ts - pin.ts : 0
          animadorRef.current.mover(v.id, pin.marker, [v.lat, v.lng], {
            duracionMs: dt > 0 ? dt : undefined,
            // La cámara se mueve EN EL MISMO FRAME que el pin. Con `panTo` de Leaflet por fuera
            // habría dos animaciones compitiendo (la suya y la nuestra) y se ve como un tironeo;
            // acá la cámara no anima, simplemente está donde está el pin.
            alFrame: seguirIdRef.current === v.id
              ? (p) => { try { map.panTo(p, { animate: false }) } catch (_) {} }
              : undefined,
          })
          pin.lat = v.lat
          pin.lng = v.lng
          // 🩸 `ts` avanza SOLO cuando el destino cambió. Estando quieto el teléfono manda un punto
          // de cortesía cada 30 s: si el reloj se adelantara con esos, el `dt` del próximo tramo
          // real se mediría desde un latido que no movió nada y la duración saldría corta (el pin
          // cruzaría la cuadra a las corridas). Medido desde el último MOVIMIENTO, es el tiempo que
          // la persona tardó de verdad.
          pin.ts = v.ts
        }
      }
      pin.indice = v.indice
      // El click se re-cablea porque el índice dentro de `markers` puede cambiar entre refrescos
      // aunque el marcador sea el mismo objeto.
      pin.marker.off('click')
      if (pin.indice != null) pin.marker.on('click', () => clickRef.current?.(pin.indice))
    })

    // Los que ya no están (cambió el filtro, el día o la empresa): sacar el marcador y cortar su
    // animación, si no el rAF seguiría corriendo sobre un marcador huérfano.
    Array.from(pines.keys()).forEach((id) => {
      if (presentes.has(id)) return
      animadorRef.current.cancelar(id)
      try { layer.removeLayer(pines.get(id).marker) } catch (_) {}
      pines.delete(id)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kMarkers, kMovers, theme])

  // ---- Capa de CARTELES de permanencia ("permaneció 5 min acá") ------------------------------
  //  - pane 'luDwells' (z 450, creado al montar) → ENCIMA del trazo (overlayPane, 400) y
  //    debajo de los pines en vivo (markerPane, 600). Estuvieron en 'overlayPane', el mismo
  //    pane que las polilíneas, y el trazo los tapaba: el cartel no se podía leer. Con
  //    zIndexOffset tampoco alcanza — el z de un marker depende de su latitud, así que un
  //    cartel al norte treparía por encima de los pines.
  //  - interactive:TRUE desde el 30/07/2026 (antes false, "para no robarle el click al pin que
  //    tengan debajo"). Ahora el cartel ES un objetivo: se toca para ampliarlo al 150 % y ver el
  //    horario junto con el comercio. Lo único que queda debajo de este pane son las polilíneas
  //    de los recorridos, que no son clickeables; los pines en vivo viven en markerPane (z 600),
  //    por encima, así que siguen ganando el toque.
  //  - NO entran al fitBounds (a diferencia de `circle`): un cartel lejano descuadraría
  //    el encuadre del recorrido.
  //
  // 🩸 ATENUACIÓN POR FOCO (08/08/2026). Con una persona enfocada, `construirLeaflet` baja los
  // trazos ajenos a 0.12 — pero los carteles seguían a todo color, y al ser más grandes que una
  // línea TAPABAN los de la persona que se estaba revisando. Dos cosas que hay que saber:
  //
  //  1. Atenuar no destapa nada. Una píldora tenue ocupa los mismos píxeles y sigue estando
  //     encima, así que el arreglo de verdad es el zIndexOffset; la opacidad es lo que la manda
  //     al fondo a la vista. Hacen falta las dos.
  //  2. El offset es ENORME (un millón) y no un 100 cualquiera: Leaflet calcula el z de un marker
  //     a partir de su LATITUD en píxeles, así que un cartel al norte trepa por encima de otro al
  //     sur. Es el mismo motivo por el que estos carteles necesitaron un pane propio (ver arriba).
  //     Cualquier número del orden de la altura del mundo en píxeles alcanza; un millón sobra y no
  //     cuesta nada. Queda dentro del pane 'luDwells' (z 450), que es su propio contexto de
  //     apilamiento, así que no se escapa por debajo de los trazos.
  //
  // Y la atenuación de un cartel NO es la de un trazo: una línea a 0.12 sigue siendo una línea, un
  // texto a 0.12 es ruido ilegible. Por eso 0.32 y sin sombra, no 0.12.
  useEffect(() => {
    const layer = dwellsLayerRef.current
    if (!layer) return
    layer.clearLayers()
    ;(dwells || []).forEach((d, i) => {
      const abierto = dwellSel === i
      const atenuado = !!focoId && !!d.id && d.id !== focoId
      const m = L.marker([d.lat, d.lng], {
        icon: dwellIcon({ label: d.label, sub: d.sub, extra: abierto ? d.extra : null, color: d.color, k: abierto ? 1.5 : 1, orden: d.orden, atenuado }),
        pane: 'luDwells',
        keyboard: false,
        // El ampliado se dibuja por encima de sus vecinos: si no, un cartel chico de al lado le
        // puede tapar justo el renglón que se acaba de destapar.
        zIndexOffset: atenuado ? Z_ATENUADO : (abierto ? 100 : 0),
        title: atenuado ? '' : (abierto ? 'Tocar para achicar' : 'Tocar para ampliar'),
      })
      m.on('click', () => dwellClickRef.current?.(i))
      m.addTo(layer)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kDwells, dwellSel, focoId])

  // ---- Capa de MARCADORES DE ARRANQUE ("▶ 08:47") ---------------------------------------------
  // Efecto propio y no un agregado al de los carteles de parada: cambian por motivos distintos
  // (estos con la fecha o el filtro; aquellos con el toggle de paradas y con la selección), y
  // juntarlos haría que tocar un cartel redibujara también los inicios. Es exactamente el error
  // que costó el 🩸 del 28/07/2026 con la capa única, en chico.
  //
  //  - `interactive:false`: es una etiqueta, no un objetivo. No le roba el toque ni al cartel de
  //    parada que pueda quedar cerca ni a los pines en vivo (que además viven en markerPane, 600).
  //  - NO entran al fitBounds, igual que los dwells: el arranque puede estar lejos del resto de la
  //    jornada (justamente cuando alguien arrancó en su casa) y descuadraría el encuadre.
  useEffect(() => {
    const layer = iniciosLayerRef.current
    if (!layer) return
    layer.clearLayers()
    ;(inicios || []).forEach((i) => {
      const atenuado = !!focoId && !!i.id && i.id !== focoId
      L.marker([i.lat, i.lng], {
        icon: inicioIcon({ hora: i.hora, color: i.color, atenuado }),
        pane: 'luDwells',
        interactive: false,
        keyboard: false,
        zIndexOffset: atenuado ? Z_ATENUADO : 0,
        title: i.hora ? 'Inicio de jornada ' + i.hora : 'Inicio de jornada',
      }).addTo(layer)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kInicios, focoId])

  // ---- Capa de MARCADORES DE CIERRE ("■ 17:20") -----------------------------------------------
  // Capa propia y no un agregado a la de inicios por el mismo motivo por el que los inicios no
  // están con los carteles: se vacían por separado.
  //
  // ⚠️ El título dice "último punto" y NO "fin de jornada", y la diferencia no es cosmética: no
  // existe un botón de finalizar jornada en esta app, así que esto es el último punto que llegó.
  // Un teléfono que se quedó sin batería a las 14:10 pone el marcador a las 14:10, y afirmar ahí
  // "terminó a las 14:10" sería exactamente la clase de mentira que documenta la regla 22-bis: un
  // ícono asegurando una hora y un lugar que nadie verificó.
  useEffect(() => {
    const layer = finesLayerRef.current
    if (!layer) return
    layer.clearLayers()
    ;(fines || []).forEach((f) => {
      const atenuado = !!focoId && !!f.id && f.id !== focoId
      L.marker([f.lat, f.lng], {
        icon: finIcon({ hora: f.hora, color: f.color, atenuado }),
        pane: 'luDwells',
        interactive: false,
        keyboard: false,
        zIndexOffset: atenuado ? Z_ATENUADO : 0,
        title: f.hora ? 'Último punto ' + f.hora : 'Último punto',
      }).addTo(layer)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kFines, focoId])

  // ---- Capa de HITOS DE TRANSPORTE ("• 10:42 · 78 km/h") --------------------------------------
  // Igual que inicios/fines (pane `luDwells`, `interactive:false`, fuera del fitBounds), con una
  // diferencia: son varios por persona y por eso llevan ZOOM MÍNIMO. De lejos, 48 píldoras sobre
  // 200 km de ruta se enciman en una mancha ilegible (misma lección que `MAX_PINES`, 1.39.0); a
  // partir de `ZOOM_HITOS` cada una tiene lugar. Se vacía y se vuelve a dibujar al cruzar el zoom.
  useEffect(() => {
    const map = mapRef.current
    const layer = hitosLayerRef.current
    if (!map || !layer) return
    let dibujado = null
    const dibujar = () => {
      const visible = (map.getZoom() || 0) >= ZOOM_HITOS && (hitos || []).length > 0
      if (visible === dibujado) return
      dibujado = visible
      layer.clearLayers()
      if (!visible) return
      ;(hitos || []).forEach((h) => {
        const atenuado = !!focoId && !!h.id && h.id !== focoId
        L.marker([h.lat, h.lng], {
          icon: hitoTransporteIcon({ hora: h.hora, kmh: h.kmh, color: h.color, atenuado }),
          pane: 'luDwells',
          interactive: false,
          keyboard: false,
          zIndexOffset: atenuado ? Z_ATENUADO : 0,
          title: h.kmh != null ? `Transporte ${h.hora} · ${h.kmh} km/h` : `Transporte ${h.hora}`,
        }).addTo(layer)
      })
    }
    dibujar()
    map.on('zoomend', dibujar)
    return () => { map.off('zoomend', dibujar); layer.clearLayers() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kHitos, focoId])

  // ---- ENCUADRE ------------------------------------------------------------------------------
  // El encuadre necesita ver TODAS las geometrías juntas, así que no puede vivir dentro de
  // ninguna capa: es su propio efecto. El recorrido de puntos se hace solo si `fit` está
  // encendido — en las supervisiones eso es `!fitDone`, o sea la primera vez y nada más.
  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    if (followLive && live) {
      // Modo seguimiento: la cámara sigue al vendedor en vivo (Admin observando el teléfono).
      map.setView([live.lat, live.lng], Math.max(map.getZoom() || zoom, 16))
      return
    }
    // Con seguimiento activo la cámara la manda el efecto de `seguir`. Sin esta guarda, cada
    // posición nueva cambiaría `kMovers` y el encuadre automático pelearía contra el seguimiento
    // en el mismo frame: se vería como un tironeo entre el zoom cerrado y el general.
    if (seguir) return
    if (!fit) return

    let bounds = null
    const extend = (latlng) => { bounds = bounds ? bounds.extend(latlng) : L.latLngBounds(latlng, latlng) }

    if (depot) extend([depot.lat, depot.lng])
    markers.forEach((mk) => extend([mk.lat, mk.lng]))
    movers.forEach((mv) => extend([mv.lat, mv.lng]))
    if (trail && trail.length >= 2) trail.forEach((p) => extend([p.lat, p.lng]))
    ;(trails || []).forEach((t) => {
      // Los trazos atenuados (enfoque de otra persona) NO entran al encuadre: el fit lo
      // manda el recorrido enfocado, no los tenues de fondo.
      if ((t.opacity ?? 0.85) < 0.5) return
      for (const l of lineasDe(t)) {
        if (l.length < 2) continue
        l.forEach((p) => extend([p.lat, p.lng]))
      }
    })
    if (circle) {
      // 🩸 08/08/2026 — ACÁ NO SE PUEDE USAR `L.circle(...).getBounds()`. Un `Circle` de Leaflet
      // guarda su radio en METROS y solo sabe convertirlo a grados cuando está agregado a un mapa:
      // `getBounds()` hace `this._map.layerPointToLatLng(...)`, y en un círculo suelto `_map` es
      // `undefined`. Reventaba con "Cannot read properties of undefined (reading
      // 'layerPointToLatLng')", el ErrorBoundary tapaba el mapa entero con "No se pudo cargar el
      // mini-mapa", y el único lugar donde se veía era la ficha de un cliente YA ubicado — que es
      // justo la pantalla desde la que se corrige una ubicación.
      //
      // `latLng.toBounds(size)` hace la misma cuenta sin mapa. Toma el LADO del cuadrado, no el
      // radio: por eso el ×2.
      bounds = bounds
        ? bounds.extend(L.latLng(circle.lat, circle.lng).toBounds(circle.radiusM * 2))
        : L.latLng(circle.lat, circle.lng).toBounds(circle.radiusM * 2)
    }
    if (!bounds || !bounds.isValid()) return

    // "Un solo punto" = todos los puntos extendidos coinciden (NE == SW). Se decide por
    // la extensión REAL del bounds, no por el conteo de markers: en la Supervisión Móvil
    // el contenido son recorridos (trails) y móviles en vivo, así que contar solo markers
    // mandaba un trazo entero a setView(zoom fijo) y lo recortaba. Con 2+ coords distintas
    // → fitBounds. No cambia MapaOperativo (depot + cartera + ruta → siempre multi).
    const single = !circle && bounds.getNorthEast().equals(bounds.getSouthWest())
    if (single) {
      map.setView(bounds.getCenter(), zoom)
      // Un solo punto: setView lo centra en el viewport, pero header/nav lo taparían.
      // Desplazamos el centro para compensar el chrome asimétrico (más abajo → el punto
      // sube; más a la derecha → el punto va a la izquierda) y así queda visible.
      map.panBy([(edgePadding.right - edgePadding.left) / 2, (edgePadding.bottom - edgePadding.top) / 2], { animate: false })
    } else {
      // Padding asimétrico: reserva arriba/abajo/izq/der según el chrome que flota encima.
      map.fitBounds(bounds, { paddingTopLeft: [edgePadding.left, edgePadding.top], paddingBottomRight: [edgePadding.right, edgePadding.bottom] })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kStatic, kTrails, kMarkers, kMovers, fit, followLive, !!seguir])

  // Enfoque puntual al recorrido de una persona (click en la lista de equipo). Efecto
  // aparte del redibujo/encuadre: se dispara SOLO cuando cambia `focus.nonce` (un timestamp
  // por click), así re-enfocar al mismo usuario vuelve a funcionar y no interfiere con el
  // `fit` automático. `flyToBounds`/`flyTo` dan la animación suave de cámara.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !focus || !focus.points || !focus.points.length) return
    let bounds = null
    focus.points.forEach((p) => {
      if (p.lat == null || p.lng == null) return
      const ll = [p.lat, p.lng]
      bounds = bounds ? bounds.extend(ll) : L.latLngBounds(ll, ll)
    })
    if (!bounds || !bounds.isValid()) return
    // Un solo punto (o todos iguales): fitBounds no puede elegir zoom → flyTo con zoom fijo.
    if (bounds.getNorthEast().equals(bounds.getSouthWest())) {
      map.flyTo(bounds.getCenter(), Math.max(map.getZoom() || zoom, 16), { duration: 0.6 })
    } else {
      map.flyToBounds(bounds, {
        paddingTopLeft: [edgePadding.left, edgePadding.top],
        paddingBottomRight: [edgePadding.right, edgePadding.bottom],
        duration: 0.6,
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus && focus.nonce])

  // SEGUIMIENTO en vivo de la persona monitoreada. Efecto propio y con dependencia en las
  // COORDENADAS (no en el objeto): así se reengancha exactamente una vez por posición nueva.
  //
  // La diferencia entre `flyTo` y `panTo` es lo que separa "seguir" de "saltar": la primera vez
  // hay que acercar la cámara (flyTo con zoom), pero de ahí en adelante el zoom ya es el bueno y
  // solo hay que desplazarse. Volver a hacer flyTo en cada fix daría un rebote de zoom cada pocos
  // segundos, que es exactamente lo que NO hace Google Maps.
  //
  // 🩸 EL ENGANCHE ES UN EVENTO, NO UNA COORDENADA (03/08/2026). Reportado así: "al hacer zoom con
  // el mapa abierto y volver a darle al botón de centrar, el seguimiento ya no funciona". Y no
  // funcionaba nunca, no "a veces": apretar el botón pone `seguirId`, pero **no cambia la posición
  // de la persona**, así que con las coordenadas como única dependencia este efecto NI SIQUIERA
  // CORRÍA. Y si corría —porque justo llegó un punto— se iba por la guarda de abajo, que le delega
  // la cámara a la animación del pin: una animación que solo existe cuando el pin se MUEVE. Con la
  // persona parada en un cliente, el botón no hacía absolutamente nada.
  //
  // Por eso ahora depende también del `nonce` que sella el botón al apretarlo (mismo patrón que
  // `focus.nonce`, que ya resuelve esto mismo para poder enfocar dos veces a la misma persona) y
  // del `id`. Y en el enganche SIEMPRE encuadra, con `flyTo` y acercando: es la única acción que el
  // usuario pidió explícitamente, así que es la única que no puede quedar supeditada a que llegue
  // un dato.
  const engancheRef = useRef(null)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !seguir || seguir.lat == null || seguir.lng == null) return
    const destino = [seguir.lat, seguir.lng]
    // ¿Es un enganche nuevo (botón) o una posición más de alguien a quien ya seguíamos?
    const enganche = `${seguir.id || ''}|${seguir.nonce || ''}`
    const recienEnganchado = engancheRef.current !== enganche
    engancheRef.current = enganche
    const z = map.getZoom() || zoom
    if (recienEnganchado || z < 16) { map.flyTo(destino, Math.max(z, 16), { duration: 0.6 }); return }
    // 🩸 Ya acercada, la cámara la lleva la ANIMACIÓN del pin, frame a frame (`alFrame` en el efecto
    // de pines vivos). Si además paneáramos acá, habría dos animaciones hacia el mismo destino con
    // curvas y duraciones distintas: la cámara llegaría antes que el pin y se vería el tironeo que
    // este rediseño vino a sacar. Solo se panea cuando NO hay un pin animando a esa persona —
    // ubicaciones compartidas de otra empresa, o un `seguir` sin id.
    if (seguir.id && pinesRef.current.has(seguir.id)) return
    map.panTo(destino, { animate: true, duration: 0.6 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seguir && seguir.lat, seguir && seguir.lng, seguir && seguir.id, seguir && seguir.nonce])

  // Capa de clientes (contexto). Efecto SEPARADO del redibujo de overlays: `clients` llega
  // memoizado desde la vista, así que su referencia es estable entre ticks y este efecto no se
  // dispara cada segundo aunque haya 2.000 puntos. Puntito chico, distinto de los móviles en vivo
  // (círculos grandes de color). No modifica el encuadre.
  //
  // DOS FORMAS SEGÚN EL ZOOM:
  //   · `circulo` (lejos, CANVAS) — dónde hay comercios. Los 700 en un solo nodo.
  //   · `pin`     (≥ 15, DOM)     — cuál es cuál: el pin de ubicación con el glifo del estado
  //                                 (vendedor/repartidor) o la abreviatura de la zona (supervisor).
  // Se redibuja SÓLO al cruzar el umbral, no en cada paso de zoom. (Hasta el 17/09 había una
  // tercera forma, el chip rectangular de zona; ver el 🩸 en ZOOM_PIN_COMERCIO.)
  //
  // 🩸 EN MODO PIN SE RECORTA POR VIEWPORT (17/09/2026). Cada pin es un `<div>`: sin recorte, la
  // cartera entera son ~700 nodos creados de golpe, que es exactamente lo que se sacó del mapa del
  // vendedor el 16/09 por lentitud (regla 50) y lo que el chip de zona venía haciendo desde siempre
  // con sus 686. Con el recorte se crean sólo los que se ven (más un cuarto de pantalla de margen),
  // o sea decenas. En modo círculo NO se recorta: el canvas dibuja los 700 barato y recortar sólo
  // agregaría parpadeo al panear.
  useEffect(() => {
    const map = mapRef.current
    const layer = clientsLayerRef.current
    if (!map || !layer) return
    const neutro = theme === 'dark' ? '#9A9AA6' : '#7E939C'
    const stroke = theme === 'dark' ? '#0E0E10' : '#ffffff'
    // El glifo va sobre el relleno del estado: espeja `--on-primary` (crema en Claro, tinta en Oscuro,
    // donde el blanco sobre los rellenos claros daba 2.2-2.8:1).
    const tintaGlifo = theme === 'dark' ? '#0E0E10' : '#F6F4EE'
    let modo = null
    const modoDeZoom = () => {
      const z = map.getZoom() || 0
      // De cerca, pin; de lejos, círculo. Vale para cualquier capa de comercios: el pin lleva el
      // glifo que venga (estado) o, si no, la abreviatura de la zona.
      return z >= ZOOM_PIN_COMERCIO ? 'pin' : 'circulo'
    }
    const dibujar = (forzar) => {
      let m = modoDeZoom()
      // En los modos del DOM hay que redibujar también al PANEAR (entran y salen marcadores del
      // recuadro); en círculo, sólo si cambió el modo.
      if (!forzar && m === modo && m === 'circulo') return
      layer.clearLayers()
      const tocable = !!clientClickRef.current
      const limite = m === 'circulo' ? null : map.getBounds().pad(PAD_VIEWPORT)
      // Se cuenta ANTES de dibujar: con demasiados a la vista, el pin deja de informar y se cae a
      // círculo (ver MAX_PINES). Recorrer el array dos veces cuesta microsegundos; crear 680 nodos
      // del DOM para borrarlos, no.
      if (m === 'pin') {
        let visibles = 0
        for (const cl of clients || []) {
          if (cl.lat == null || cl.lng == null) continue
          if (limite.contains([cl.lat, cl.lng]) && ++visibles > MAX_PINES) break
        }
        if (visibles > MAX_PINES) m = 'circulo'
      }
      modo = m
      ;(clients || []).forEach((cl, i) => {
        if (cl.lat == null || cl.lng == null) return
        if (m !== 'circulo' && limite && !limite.contains([cl.lat, cl.lng])) return
        const color = cl.color || neutro
        const tip = [cl.abrev, cl.nombre, cl.zona].filter(Boolean).join(' · ')
        const mk = m === 'pin'
          ? L.marker([cl.lat, cl.lng], { icon: pinComercioIcon({ color, glifo: cl.glifo ?? cl.abrev ?? '', hueco: cl.hueco, sel: cl.sel, stroke, tintaGlifo }), interactive: true, keyboard: false })
          : L.circleMarker([cl.lat, cl.lng], { radius: cl.radio || clientRadius, color: cl.stroke || stroke, weight: cl.peso || 1, fillColor: color, fillOpacity: cl.hueco ? 0.25 : 0.95 })
        // Con handler, el tooltip sobra: el toque abre algo más rico que un globito, y en un
        // teléfono el tooltip aparecería junto con el toque y taparía justo lo que se abrió.
        // Escapado: Leaflet mete el string del tooltip con innerHTML.
        if (tip && !tocable) mk.bindTooltip(esc(tip), { direction: 'top', offset: [0, m === 'circulo' ? -4 : -26] })
        if (tocable) mk.on('click', (e) => { L.DomEvent.stopPropagation(e); clientClickRef.current?.(i) })
        mk.addTo(layer)
      })
    }
    // Los dos van envueltos: Leaflet le pasa el EVENTO al handler, y ese objeto como `forzar`
    // haría que el modo círculo se redibujara en cada zoom en vez de sólo al cruzar el umbral.
    const alZoom = () => dibujar(false)
    // Se redibuja al panear también desde círculo cuando el ZOOM es de pin: puede que en el nuevo
    // encuadre entren pocos y corresponda volver a las gotas (o al revés).
    const alMover = () => { if (modo !== 'circulo' || modoDeZoom() !== 'circulo') dibujar(true) }
    dibujar(true)
    map.on('zoomend', alZoom)
    map.on('moveend', alMover)
    return () => { map.off('zoomend', alZoom); map.off('moveend', alMover) }
  }, [clients, theme, clientRadius])

  // 🩸 `isolation: isolate` (20/07/2026) — NO SACAR.
  //
  // Leaflet asigna z-index internos altísimos a sus propias capas: los panes van de
  // 400 a 700, el contenedor de controles 800, y hay reglas que llegan a 1000
  // (leaflet.css). Sin un stacking context propio, esos números compiten de igual a
  // igual contra el chrome de la app: el desplegable de "Mi cuenta" quedaba DEBAJO
  // del mapa de monitoreo, porque los popovers están en --z-popover (200).
  //
  // Con `isolate` el mapa crea su propio contexto y todo lo de Leaflet queda
  // confinado adentro: alcanza cualquier z-index >= 1 para taparlo. Eso es lo que
  // permite que la escala de tokens siga siendo chica y legible en vez de tener que
  // perseguir los números de la librería.
  //
  // SupervisionMovil.jsx:268 ya hacía esto a mano en su capa de mapa; acá pasa a
  // valer para TODOS los mapas (SupervisionDesktop, MapaOperativo, RecorridosView,
  // los mini-mapas de las fichas, etc.), que era donde faltaba.
  return <div ref={divRef} style={{ width: '100%', height, borderRadius: radius, overflow: 'hidden', background: 'var(--map-bg)', isolation: 'isolate' }} />
}
