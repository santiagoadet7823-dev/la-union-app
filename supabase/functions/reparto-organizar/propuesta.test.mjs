// Pruebas de la propuesta que se guarda, con datos inventados. Correr:
//   node --test supabase/functions/reparto-organizar/propuesta.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { armarPropuesta } from './propuesta.mjs';

// Coordenadas en medio del océano y valores llamativos, para poder buscarlos en el texto de la silueta.
const SALIDA = { nombre: 'Partida Qwzk', lat: -10.654321, lng: -20.654321 };
const LAT = -10.123456;
const LNG = -20.123456;

/** Cuatro zonas en fila de oeste a este, con cinco comercios cada una, y uno con repartidor. */
function datosDePrueba() {
  const zonas = [1, 2, 3, 4].map((n) => ({ id: `zona-${n}`, numero: 7000 + n, abrev: `QX${n}`, nombre: `Zyxofila ${'ABCD'[n - 1]}` }));
  const clientes = [];
  const pedidos = [];
  const agregar = (id, datos, extra = {}) => {
    const n = clientes.length + 1;
    clientes.push({ id, codigo: `COD-${77000 + n}`, nombre_comercio: `Almacen Wvk ${id}`, direccion: `Calle Jjx ${4300 + n}`, localidad: 'Villa Kqz', ...datos });
    pedidos.push({ id: `pedido-${id}`, numero: String(900000 + n), estado: 'Pendiente', monto_total: 98765.43 + n, id_cliente: id, id_repartidor: null, exportado_ts: null, ...extra });
  };
  zonas.forEach((z, i) => {
    for (let k = 0; k < 5; k++) agregar(`${z.id}-c${k}`, { id_zona: z.id, lat: LAT - k * 0.004, lng: LNG + i * 0.5 + (k % 2) * 0.006 });
  });
  agregar('sin-nada', { id_zona: null, lat: null, lng: null });
  agregar('ya-asignado', { id_zona: 'zona-4', lat: LAT, lng: LNG + 1.5 }, { id_repartidor: 'repartidor-1', repartidor: 'Chofer Zzyx' });
  for (const z of zonas) z.puntos = clientes.filter((c) => c.id_zona === z.id && c.lat != null).map((c) => ({ id: c.id, lat: c.lat, lng: c.lng }));
  return { empresa: 'Empresa Qqwz', pedidos, clientes, zonas };
}

/** Comercios sueltos en una sola zona, en los puntos `[lat, lng]` que se pasan. */
function datosEn(puntos) {
  const clientes = puntos.map(([lat, lng], i) => ({ id: `c${i}`, codigo: `${i}`, nombre_comercio: `C${i}`, id_zona: 'z', lat, lng }));
  return {
    clientes,
    pedidos: clientes.map((c, i) => ({ id: `p${i}`, numero: String(i + 1), monto_total: 1, id_cliente: c.id, id_repartidor: null })),
    zonas: [{ id: 'z', numero: 1, nombre: 'Z', puntos: clientes.map((c) => ({ id: c.id, lat: c.lat, lng: c.lng })) }],
  };
}

const puntosDe = (silueta) => silueta.rutas.flat();

function revisarForma(silueta) {
  assert.deepEqual(Object.keys(silueta).sort(), ['comercios', 'recorridos', 'rutas']);
  assert.equal(silueta.rutas.length, silueta.recorridos);
  for (const ruta of silueta.rutas) {
    assert.ok(ruta.length >= 1);
    ruta.forEach((punto, i) => {
      assert.equal(punto.length, 2);
      for (const v of punto) assert.ok(Number.isInteger(v) && v >= 0 && v <= 100, `fuera de 0 a 100: ${v}`);
      if (i) assert.notDeepEqual(punto, ruta[i - 1], 'dos puntos seguidos iguales');
    });
  }
}

test('la silueta trae solo cantidades y puntos de 0 a 100', () => {
  for (const recorridos of [1, 2, 3, 9]) {
    for (const salida of [null, SALIDA]) {
      const { silueta, detalle } = armarPropuesta(datosDePrueba(), { recorridos, salida });
      revisarForma(silueta);
      assert.equal(silueta.recorridos, detalle.recorridos.length);
      // Con punto de salida puede armar menos: no suma un camión que no acorta el recorrido más largo.
      if (salida) assert.ok(silueta.recorridos >= 1 && silueta.recorridos <= Math.min(recorridos, 4));
      else assert.equal(silueta.recorridos, Math.min(recorridos, 4));
      assert.equal(silueta.comercios, detalle.recorridos.reduce((s, r) => s + r.cantidadParadas, 0));
      assert.equal(silueta.comercios, 20); // sin el que no se puede ubicar ni el que ya tiene repartidor
    }
  }
});

test('en el texto de la silueta no aparece nada de los datos de entrada', () => {
  const datos = datosDePrueba();
  const texto = JSON.stringify(armarPropuesta(datos, { recorridos: 3, salida: SALIDA }).silueta);
  // Fuera de las tres claves, solo hay dígitos, comas y corchetes: ni letras sueltas ni decimales.
  assert.match(texto, /^\{"recorridos":\d+,"comercios":\d+,"rutas":\[[0-9,[\]]*\]\}$/);
  const prohibidos = [
    datos.empresa, SALIDA.nombre,
    ...datos.zonas.flatMap((z) => [z.id, z.nombre, z.abrev, z.numero]),
    ...datos.clientes.flatMap((c) => [c.id, c.codigo, c.nombre_comercio, c.direccion, c.localidad]),
    ...datos.pedidos.flatMap((p) => [p.id, p.numero, p.monto_total, Math.round(p.monto_total), p.repartidor]),
    ...[...datos.clientes, SALIDA].flatMap((c) => [c.lat, c.lng])
      .filter((v) => v != null).flatMap((v) => [v, v.toFixed(4), v.toFixed(2), v.toFixed(1)]),
  ];
  for (const valor of prohibidos.filter((v) => v != null)) assert.ok(!texto.includes(String(valor)), `aparece ${valor}`);
});

test('una sola escala, con la proporción real y el norte arriba', () => {
  // 0,2 grados de norte a sur y 0,1 de oeste a este: el ancho queda en la mitad (algo menos, por la latitud) y centrado.
  const datos = datosEn([[-10, -20], [-10.2, -20], [-10, -19.9]]);
  const { silueta, detalle } = armarPropuesta(datos, { recorridos: 1 });
  const paradas = detalle.recorridos[0].paradas;
  const punto = (idCliente) => silueta.rutas[0][paradas.findIndex((p) => p.idCliente === idCliente)];
  assert.deepEqual(punto('c0'), [25, 0]);
  assert.deepEqual(punto('c1'), [25, 100]);
  assert.deepEqual(punto('c2'), [75, 0]);

  // Entre recorridos también: el de más al oeste queda entero a la izquierda del de más al este.
  const dos = armarPropuesta(datosDePrueba(), { recorridos: 2 });
  const [oeste, este] = dos.silueta.rutas.map((ruta) => ruta.map(([x]) => x)).sort((a, b) => a[0] - b[0]);
  assert.ok(Math.max(...oeste) < Math.min(...este));
  assert.equal(Math.min(...puntosDe(dos.silueta).map(([x]) => x)), 0);
  assert.equal(Math.max(...puntosDe(dos.silueta).map(([x]) => x)), 100);
});

test('con un solo comercio, o todos en el mismo lugar, queda dentro del cuadrado', () => {
  for (const puntos of [[[-10, -20]], [[-10, -20], [-10, -20], [-10, -20]]]) {
    const { silueta } = armarPropuesta(datosEn(puntos), { recorridos: 3 });
    revisarForma(silueta);
    assert.deepEqual(silueta.rutas, [[[50, 50]]]);
    assert.equal(silueta.comercios, puntos.length);
  }
  // En línea recta, sin ancho o sin alto.
  for (const puntos of [[[-10, -20], [-10.1, -20]], [[-10, -20], [-10, -20.1]]]) {
    revisarForma(armarPropuesta(datosEn(puntos), { recorridos: 1 }).silueta);
  }
});

test('el detalle trae el id de cada pedido, y de lo ya asignado solo las cantidades', () => {
  const datos = datosDePrueba();
  const { detalle } = armarPropuesta(datos, { recorridos: 3, salida: SALIDA });
  assert.deepEqual(Object.keys(detalle).sort(), ['avisos', 'paraUbicar', 'recorridos', 'salida', 'supuestos', 'totales', 'yaAsignados']);
  const paradas = [...detalle.recorridos.flatMap((r) => r.paradas), ...detalle.paraUbicar];
  const pedidos = paradas.flatMap((p) => p.pedidos);
  for (const p of pedidos) assert.ok(p.id, `pedido sin id: ${p.numero}`);
  assert.deepEqual(pedidos.map((p) => p.id).sort(), datos.pedidos.filter((p) => !p.id_repartidor).map((p) => p.id).sort());
  assert.deepEqual(Object.keys(detalle.yaAsignados).sort(), ['comercios', 'importe', 'pedidos']);
  assert.equal(detalle.yaAsignados.pedidos, 1);
  assert.ok(!JSON.stringify(detalle).includes('Chofer Zzyx'));
  assert.deepEqual(detalle.salida, SALIDA);
  for (const r of detalle.recorridos) assert.ok(r.minutosSinRegreso > 0 && r.minutosSinRegreso < r.minutos);
  assert.equal(armarPropuesta(datos, { recorridos: 3 }).detalle.salida, null);
  // Va a una columna jsonb: no puede perder nada al pasar a texto.
  assert.deepEqual(JSON.parse(JSON.stringify(detalle)), structuredClone({ ...detalle, supuestos: { ...detalle.supuestos } }));
});

test('sin nada para repartir devuelve null', () => {
  assert.equal(armarPropuesta({ pedidos: [], clientes: [], zonas: [] }, { recorridos: 3 }), null);
  assert.equal(armarPropuesta({ empresa: null, pedidos: [], clientes: [], zonas: [] }, { recorridos: 3, salida: SALIDA }), null);
  const asignados = datosDePrueba();
  for (const p of asignados.pedidos) p.id_repartidor = 'repartidor-1';
  assert.equal(armarPropuesta(asignados, { recorridos: 3 }), null);
  // Hay pedidos sin repartidor, pero ninguno se puede ubicar.
  const sueltos = datosDePrueba();
  sueltos.pedidos = sueltos.pedidos.filter((p) => p.id_cliente === 'sin-nada');
  assert.equal(armarPropuesta(sueltos, { recorridos: 3 }), null);
});

test('mismo resultado con los datos en otro orden', () => {
  const datos = datosDePrueba();
  const mezclar = (lista) => lista.map((v, i) => [(i * 37 + 11) % 101, v]).sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  const otro = { ...datos, pedidos: mezclar(datos.pedidos), clientes: mezclar(datos.clientes), zonas: mezclar(datos.zonas) };
  for (const recorridos of [2, 3]) {
    assert.deepEqual(armarPropuesta(otro, { recorridos, salida: SALIDA }), armarPropuesta(datos, { recorridos, salida: SALIDA }));
  }
});
