// Cálculo del reparto propuesto. Funciones puras: sin base, sin archivos y sin reloj.
// Con los mismos datos, vengan en el orden que vengan, sale el mismo resultado.

/** Supuestos del cálculo. El pantallazo los muestra al pie. */
export const SUPUESTOS = Object.freeze({
  minutosPorParada: 6,
  kmPorHora: 50,
  factorCalle: 1.3, // camino real contra línea recta
  kmUbicacionDudosa: 25, // más lejos que esto del centro de su zona, la ubicación cargada no se usa
  kmZonaCercana: 25, // un comercio sin zona se suma a una zona del día que esté a menos de esto
  kmVecinosCentro: 10, // el centro de una zona sale de su grupo de comercios más poblado, de este radio
  parteRepartida: 0.3, // con más de esta parte de sus comercios lejos del centro, la zona se avisa
  kmMismoPueblo: 5, // zonas con los centros a menos de esto son un mismo pueblo
  margenPartirPueblo: 0.25, // un pueblo se parte solo si sin partirlo el recorrido más largo dura esto de más
});

const colador = new Intl.Collator('es', { numeric: true });
const comparar = (a, b) => colador.compare(String(a ?? ''), String(b ?? '')) || (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
const EPS = 1e-9;

// ---------------------------------------------------------------- geometría

export function distanciaKm(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function largoKm(puntos) {
  let km = 0;
  for (let i = 1; i < puntos.length; i++) km += distanciaKm(puntos[i - 1], puntos[i]);
  return km;
}

function vecinoMasCercano(desde, puntos) {
  const quedan = [...puntos];
  const ruta = [];
  let actual = desde;
  while (quedan.length) {
    let elegido = 0;
    let menor = Infinity;
    for (let i = 0; i < quedan.length; i++) {
      const d = distanciaKm(actual, quedan[i]);
      if (d < menor - EPS) { menor = d; elegido = i; }
    }
    actual = quedan.splice(elegido, 1)[0];
    ruta.push(actual);
  }
  return ruta;
}

/** 2-opt sobre un camino abierto. Los primeros `fijos` puntos no se mueven. Modifica y devuelve `ruta`. */
function dosOpt(ruta, fijos = 0) {
  let mejoro = true;
  while (mejoro) {
    mejoro = false;
    for (let i = fijos; i < ruta.length - 1; i++) {
      for (let j = i + 1; j < ruta.length; j++) {
        const previo = ruta[i - 1];
        const posterior = ruta[j + 1];
        const antes = (previo ? distanciaKm(previo, ruta[i]) : 0) + (posterior ? distanciaKm(ruta[j], posterior) : 0);
        const despues = (previo ? distanciaKm(previo, ruta[j]) : 0) + (posterior ? distanciaKm(ruta[i], posterior) : 0);
        if (despues < antes - EPS) {
          for (let a = i, b = j; a < b; a++, b--) [ruta[a], ruta[b]] = [ruta[b], ruta[a]];
          mejoro = true;
        }
      }
    }
  }
  return ruta;
}

/**
 * Camino abierto corto por todos los puntos: vecino más cercano probando cada inicio, mejora 2-opt y gana el
 * de menos km. `extra(ruta)` suma lo que cueste salir de una punta.
 */
export function caminoAbierto(puntos, extra = () => 0) {
  if (puntos.length < 2) return [...puntos];
  let mejor = null;
  for (let i = 0; i < puntos.length; i++) {
    const resto = puntos.filter((_, k) => k !== i);
    const ruta = dosOpt([puntos[i], ...vecinoMasCercano(puntos[i], resto)]);
    const km = largoKm(ruta) + extra(ruta);
    if (!mejor || km < mejor.km - EPS) mejor = { ruta, km };
  }
  return mejor.ruta;
}

/** Paradas de una zona cuando el recorrido ya viene desde `entrada`. */
function ordenarDesde(entrada, paradas) {
  return dosOpt([entrada, ...vecinoMasCercano(entrada, paradas)], 1).slice(1);
}

/** Paradas de la primera zona de un recorrido: no hay punto de entrada, así que termina cerca de `siguiente`. */
function ordenarPrimera(paradas, siguiente) {
  if (!siguiente) return caminoAbierto(paradas);
  const haciaSiguiente = (ruta) => Math.min(distanciaKm(ruta[0], siguiente), distanciaKm(ruta.at(-1), siguiente));
  const ruta = caminoAbierto(paradas, haciaSiguiente);
  if (distanciaKm(ruta[0], siguiente) < distanciaKm(ruta.at(-1), siguiente) - EPS) ruta.reverse();
  return ruta;
}

// ---------------------------------------------------------------- corte en recorridos

/**
 * Corta 0..cantidad-1 en hasta `tramos` pedazos contiguos, ninguno de costo mayor que `limite`. Gana, en este orden:
 * partir menos pueblos (`parte(i)` vale 1 si cortar antes de i parte uno), que el pedazo más caro cueste menos
 * y que la suma de los costos al cuadrado sea menor: a igual recorrido más largo, empareja los demás y no deja
 * un camión parado. Devuelve [[desde, hasta], ...].
 */
export function cortarEnTramos(cantidad, tramos, costo, { parte = () => 0, limite = Infinity } = {}) {
  const n = Math.min(tramos, cantidad);
  if (n < 1) return [];
  const esMejor = (a, b) => !b || a.partidos < b.partidos || (a.partidos === b.partidos
    && (a.max < b.max - EPS || (a.max < b.max + EPS && a.suma < b.suma - EPS)));
  const mejor = Array.from({ length: n + 1 }, () => new Array(cantidad + 1).fill(null));
  mejor[0][0] = { partidos: 0, max: 0, suma: 0 };
  for (let t = 1; t <= n; t++) {
    for (let fin = t; fin <= cantidad; fin++) {
      for (let desde = t - 1; desde < fin; desde++) {
        const previo = mejor[t - 1][desde];
        if (!previo) continue;
        const c = costo(desde, fin - 1);
        if (c > limite + EPS) continue;
        const nuevo = {
          partidos: previo.partidos + (desde > 0 ? parte(desde) : 0),
          max: Math.max(previo.max, c),
          suma: previo.suma + c * c,
          desde,
        };
        if (esMejor(nuevo, mejor[t][fin])) mejor[t][fin] = nuevo;
      }
    }
  }
  let usados = 0;
  for (let t = 1; t <= n; t++) {
    if (mejor[t][cantidad] && (!usados || esMejor(mejor[t][cantidad], mejor[usados][cantidad]))) usados = t;
  }
  const cortes = [];
  for (let t = usados, fin = cantidad; t > 0; t--) {
    const { desde } = mejor[t][fin];
    cortes.unshift([desde, fin - 1]);
    fin = desde;
  }
  return cortes;
}

// ---------------------------------------------------------------- paradas

const aNumero = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));

function ubicacionCargada(cliente) {
  const lat = aNumero(cliente?.lat);
  const lng = aNumero(cliente?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
  return { lat, lng };
}

export function mediana(valores) {
  const v = [...valores].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

const puntosDe = (zona) => (zona.puntos ?? [])
  .map((p) => ({ id: String(p.id), ...ubicacionCargada(p) }))
  .filter((p) => p.lat !== undefined)
  .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/**
 * Centro de una zona: la mediana de su grupo más poblado (el punto con más vecinos cerca, y esos vecinos; a
 * igualdad, el de menor id). Así no lo arrastran los comercios cargados desde otro pueblo. Null si no hay puntos.
 */
export function centroDeZona(zona) {
  const puntos = puntosDe(zona);
  let grupo = null;
  for (const p of puntos) {
    const vecinos = puntos.filter((q) => distanciaKm(p, q) < SUPUESTOS.kmVecinosCentro);
    if (!grupo || vecinos.length > grupo.length) grupo = vecinos;
  }
  return grupo ? { lat: mediana(grupo.map((p) => p.lat)), lng: mediana(grupo.map((p) => p.lng)) } : null;
}

/** "VILLA EJEMPLO 1" y "VILLA EJEMPLO 2" son "VILLA EJEMPLO". */
export function nombreDeLugar(zonas) {
  const nombres = [...new Set(zonas.map((z) => String(z.nombre ?? '').replace(/\s+\d+$/, '').trim() || etiquetaZona(z)))];
  return nombres.length > 3 ? `${nombres.slice(0, 2).join(' / ')} y ${nombres.length - 2} más` : nombres.join(' / ');
}

export function etiquetaZona(zona) {
  if (!zona) return 'Sin zona';
  return [zona.numero != null ? `#${zona.numero}` : null, zona.abrev, zona.nombre].filter(Boolean).join(' · ');
}

const sumarImporte = (pedidos) => pedidos.reduce((s, p) => s + Math.round(Number(p.monto_total ?? p.monto ?? 0) * 100), 0) / 100;
const claveCliente = (pedido) => pedido.id_cliente ?? `pedido:${pedido.id}`;
const porNumeroDeZona = (a, b) => (a.numero ?? Infinity) - (b.numero ?? Infinity) || comparar(a.id, b.id);

/**
 * Junta los pedidos por comercio y decide dónde queda cada parada.
 * Lo que ya tiene repartidor se cuenta aparte y no entra en la propuesta.
 */
export function armarParadas({ pedidos = [], clientes = [], zonas = [] }) {
  const clientePorId = new Map(clientes.map((c) => [c.id, c]));
  const zonaPorId = new Map(zonas.map((z) => [z.id, z]));
  const centros = new Map(zonas.map((z) => [z.id, centroDeZona(z)]));
  const ordenados = [...pedidos].sort((a, b) => comparar(a.numero, b.numero) || comparar(a.id, b.id));
  const asignados = ordenados.filter((p) => p.id_repartidor);

  const porComercio = new Map();
  for (const p of ordenados.filter((x) => !x.id_repartidor)) {
    const clave = claveCliente(p);
    if (!porComercio.has(clave)) porComercio.set(clave, []);
    porComercio.get(clave).push(p);
  }

  const todas = [...porComercio].map(([clave, propios]) => {
    const c = clientePorId.get(propios[0].id_cliente);
    const zona = zonaPorId.get(c?.id_zona) ?? null;
    return {
      clave,
      idCliente: propios[0].id_cliente ?? null,
      codigo: c?.codigo ?? '',
      comercio: c?.nombre_comercio || 'Comercio sin nombre',
      direccion: c?.direccion ?? '',
      localidad: c?.localidad ?? '',
      idZona: zona?.id ?? null,
      zona: etiquetaZona(zona),
      pedidos: propios.map((p) => ({
        id: p.id, numero: p.numero, estado: p.estado, monto: Number(p.monto_total ?? 0), bajadoAlErp: Boolean(p.exportado_ts),
      })),
      importe: sumarImporte(propios),
      cargada: ubicacionCargada(c),
      lat: null,
      lng: null,
      ubicacion: 'sin ubicar',
      kmAlCentro: null,
      zonaAdoptada: false,
    };
  }).sort((a, b) => comparar(a.codigo, b.codigo) || comparar(a.comercio, b.comercio) || comparar(a.clave, b.clave));

  const ubicar = (parada, punto, como) => Object.assign(parada, { lat: punto.lat, lng: punto.lng, ubicacion: como });

  // Primero las que tienen zona: son las que definen las zonas del día.
  for (const p of todas) {
    if (!p.idZona) continue;
    const centro = centros.get(p.idZona);
    if (p.cargada && centro) {
      const km = distanciaKm(p.cargada, centro);
      if (km > SUPUESTOS.kmUbicacionDudosa) {
        p.kmAlCentro = km;
        ubicar(p, centro, 'centro de zona');
      } else ubicar(p, p.cargada, 'propia');
    } else if (p.cargada) ubicar(p, p.cargada, 'propia');
    else if (centro) ubicar(p, centro, 'centro de zona');
  }

  const zonasDelDia = [...new Set(todas.filter((p) => p.idZona && p.lat !== null).map((p) => p.idZona))]
    .map((id) => ({ ...zonaPorId.get(id), centro: centros.get(id) }))
    .sort(porNumeroDeZona);

  // Sin zona pero con ubicación: a la zona del día más cercana, si está cerca.
  for (const p of todas) {
    if (p.idZona || !p.cargada) continue;
    let mejor = null;
    for (const z of zonasDelDia) {
      if (!z.centro) continue;
      const km = distanciaKm(p.cargada, z.centro);
      if (km < SUPUESTOS.kmZonaCercana && (!mejor || km < mejor.km - EPS)) mejor = { z, km };
    }
    if (!mejor) continue;
    p.idZona = mejor.z.id;
    p.zonaAdoptada = true;
    p.zona = `Sin zona, sumado a ${etiquetaZona(mejor.z)}`;
    ubicar(p, p.cargada, 'propia');
  }

  const paradas = todas.filter((p) => p.lat !== null && p.idZona);
  const paraUbicar = todas.filter((p) => !(p.lat !== null && p.idZona));

  const ejemplo = (p, mas = {}) => ({
    numero: p.pedidos[0].numero, otrosPedidos: p.pedidos.length - 1, comercio: p.comercio, zona: p.zona, ...mas,
  });
  const porNumero = (a, b) => comparar(a.numero, b.numero);
  const nombreDe = (pedido) => clientePorId.get(pedido.id_cliente)?.nombre_comercio || 'Comercio sin nombre';
  const zonaDe = (pedido) => etiquetaZona(zonaPorId.get(clientePorId.get(pedido.id_cliente)?.id_zona));
  const sinZonaCargada = (p) => !zonaPorId.has(clientePorId.get(p.idCliente)?.id_zona);

  const repartidas = zonasDelDia.filter((z) => z.centro).map((z) => {
    const puntos = puntosDe(z);
    const lejos = puntos.filter((p) => distanciaKm(p, z.centro) > SUPUESTOS.kmUbicacionDudosa).length;
    return { zona: etiquetaZona(z), lejos, total: puntos.length };
  }).filter((a) => a.lejos > a.total * SUPUESTOS.parteRepartida)
    .sort((a, b) => b.lejos / b.total - a.lejos / a.total || comparar(a.zona, b.zona));

  const avisos = {
    repartidas,
    sinUbicacion: todas.filter((p) => !p.cargada).map((p) => ejemplo(p)).sort(porNumero),
    dudosa: todas.filter((p) => p.kmAlCentro !== null)
      .map((p) => ejemplo(p, { km: Math.round(p.kmAlCentro) }))
      .sort((a, b) => b.km - a.km || porNumero(a, b)),
    sinZona: todas.filter(sinZonaCargada).map((p) => ejemplo(p)).sort(porNumero),
    sinBajar: ordenados.filter((p) => !p.exportado_ts)
      .map((p) => ({ numero: p.numero, otrosPedidos: 0, comercio: nombreDe(p), zona: zonaDe(p) })),
  };

  return {
    paradas,
    paraUbicar,
    zonasDelDia,
    avisos,
    totales: {
      pedidos: ordenados.length,
      comercios: new Set(ordenados.map(claveCliente)).size,
      importe: sumarImporte(ordenados),
    },
    yaAsignados: {
      pedidos: asignados.length,
      comercios: new Set(asignados.map(claveCliente)).size,
      importe: sumarImporte(asignados),
      lista: asignados.map((p) => ({ numero: p.numero, comercio: nombreDe(p), repartidor: p.repartidor ?? null })),
    },
  };
}

// ---------------------------------------------------------------- organización

const promedio = (puntos) => ({
  lat: puntos.reduce((s, p) => s + p.lat, 0) / puntos.length,
  lng: puntos.reduce((s, p) => s + p.lng, 0) / puntos.length,
});

/** Junta las zonas que son el mismo pueblo. */
function agruparPueblos(zonas) {
  const pueblos = [];
  for (const z of zonas) {
    const cerca = pueblos.filter((p) => p.some((o) => distanciaKm(o, z) < SUPUESTOS.kmMismoPueblo));
    const unido = [...cerca.flat(), z].sort(porNumeroDeZona);
    for (const p of cerca) pueblos.splice(pueblos.indexOf(p), 1);
    pueblos.push(unido);
  }
  return pueblos
    .sort((a, b) => porNumeroDeZona(a[0], b[0]))
    .map((propias) => ({ zonas: propias, nombre: nombreDeLugar(propias), ...promedio(propias) }));
}

/** Orden de las zonas de un pueblo según de dónde se llega y a dónde se sigue. */
function ordenarZonasDelPueblo(zonas, antes, despues) {
  if (zonas.length < 2) return zonas;
  const puntas = (ruta) => (antes ? distanciaKm(antes, ruta[0]) : 0) + (despues ? distanciaKm(ruta.at(-1), despues) : 0);
  const ruta = caminoAbierto(zonas, (r) => Math.min(puntas(r), puntas([...r].reverse())));
  return puntas([...ruta].reverse()) < puntas(ruta) - EPS ? ruta.reverse() : ruta;
}

/** `salida`: `{ nombre, lat, lng }` de donde salen y a donde vuelven los camiones. Sin ella, no se cuentan la ida ni la vuelta. */
export function organizar(datos, { recorridos = 5, salida = null } = {}) {
  const base = armarParadas(datos);
  const zonas = base.zonasDelDia.map((z) => {
    const paradas = base.paradas.filter((p) => p.idZona === z.id);
    return { id: z.id, numero: z.numero, abrev: z.abrev, nombre: z.nombre, ...(z.centro ?? promedio(paradas)), paradas };
  });

  // Camino por los pueblos. Entre los dos sentidos posibles, arranca por la zona de número más bajo.
  const pueblos = caminoAbierto(agruparPueblos(zonas));
  if (pueblos.length > 1 && porNumeroDeZona(pueblos.at(-1).zonas[0], pueblos[0].zonas[0]) < 0) pueblos.reverse();
  const camino = [];
  pueblos.forEach((pueblo, i) => {
    for (const z of ordenarZonasDelPueblo(pueblo.zonas, camino.at(-1), pueblos[i + 1])) camino.push({ ...z, pueblo });
  });

  const memoria = new Map();
  const tramo = (a, b) => {
    const clave = `${a}-${b}`;
    let t = memoria.get(clave);
    if (t) return t;
    let ruta;
    if (a === b) ruta = ordenarPrimera(camino[a].paradas, null);
    else {
      const previa = b === a + 1 ? ordenarPrimera(camino[a].paradas, camino[b]) : tramo(a, b - 1).ruta;
      ruta = previa.concat(ordenarDesde(previa.at(-1), camino[b].paradas));
    }
    const viaje = salida ? distanciaKm(salida, ruta[0]) + distanciaKm(ruta.at(-1), salida) : 0;
    const km = (largoKm(ruta) + viaje) * SUPUESTOS.factorCalle;
    t = { ruta, km, kmViaje: viaje * SUPUESTOS.factorCalle, minutos: ruta.length * SUPUESTOS.minutosPorParada + (km / SUPUESTOS.kmPorHora) * 60 };
    memoria.set(clave, t);
    return t;
  };

  // Primero se mide lo mejor que se puede partiendo pueblos a gusto; después se parte la menor cantidad posible
  // sin que el recorrido más largo se pase del margen.
  const costo = (a, b) => tramo(a, b).minutos;
  const libre = cortarEnTramos(camino.length, recorridos, costo);
  const tope = Math.max(0, ...libre.map(([a, b]) => costo(a, b))) * (1 + SUPUESTOS.margenPartirPueblo);
  const cortes = cortarEnTramos(camino.length, recorridos, costo, {
    parte: (i) => (camino[i].pueblo === camino[i - 1].pueblo ? 1 : 0),
    limite: tope,
  });
  const recorridosDe = (pueblo) => cortes.flatMap(([a, b], i) => (camino.slice(a, b + 1).some((z) => z.pueblo === pueblo) ? [i + 1] : []));

  const armados = cortes.map(([a, b], i) => {
    const { km, kmViaje, minutos } = tramo(a, b);
    const propias = camino.slice(a, b + 1);
    let { ruta } = tramo(a, b);
    // Se arranca por la punta más cercana a la salida. Ida y vuelta miden lo mismo en los dos sentidos.
    if (salida && distanciaKm(salida, ruta.at(-1)) < distanciaKm(salida, ruta[0]) - EPS) {
      ruta = [...ruta].reverse();
      propias.reverse();
    }
    const pedidos = ruta.flatMap((p) => p.pedidos);
    const kmRegreso = salida ? distanciaKm(ruta.at(-1), salida) * SUPUESTOS.factorCalle : 0;
    return {
      numero: i + 1,
      cantidadParadas: ruta.length,
      cantidadPedidos: pedidos.length,
      importe: sumarImporte(pedidos),
      km,
      kmViaje,
      minutos,
      // Los camiones a veces duermen afuera: esto es lo que lleva el día si no vuelven.
      minutosSinRegreso: minutos - (kmRegreso / SUPUESTOS.kmPorHora) * 60,
      zonas: propias.map((z) => ({
        id: z.id, nombre: z.nombre ?? '', etiqueta: etiquetaZona(z), paradas: z.paradas.length,
      })),
      comparte: [...new Set(propias.map((z) => z.pueblo))]
        .map((pueblo) => ({ pueblo: pueblo.nombre, con: recorridosDe(pueblo).filter((n) => n !== i + 1) }))
        .filter((c) => c.con.length),
      paradas: ruta.map((p, k) => ({ orden: k + 1, ...p })),
    };
  });

  return {
    salida,
    totales: base.totales,
    yaAsignados: base.yaAsignados,
    recorridos: armados,
    paraUbicar: base.paraUbicar,
    avisos: base.avisos,
  };
}
