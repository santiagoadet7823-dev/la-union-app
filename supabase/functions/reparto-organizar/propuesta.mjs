// La propuesta de reparto tal como se guarda en `reparto_propuestas` (plan 63, db/132). Función pura, igual que
// `organizar.mjs`: sin base, sin archivos y sin reloj.
import { SUPUESTOS, organizar } from './organizar.mjs';

const LADO = 100; // la silueta entra en un cuadrado de 0 a 100

/**
 * El dibujo de los recorridos sin nada que se pueda leer: es lo que la base entrega a quien no paga el módulo. Una sola
 * escala para todos (se mantiene la proporción), centrado, con el norte arriba (`y` crece hacia abajo, como en un SVG)
 * y sin el punto de salida.
 */
function dibujar(recorridos) {
  const paradas = recorridos.flatMap((r) => r.paradas);
  const lats = paradas.map((p) => p.lat);
  const achique = Math.cos((((Math.min(...lats) + Math.max(...lats)) / 2) * Math.PI) / 180); // un grado de lng mide menos
  const xs = paradas.map((p) => p.lng * achique);
  const minX = Math.min(...xs);
  const maxY = Math.max(...lats);
  const ancho = Math.max(...xs) - minX;
  const alto = maxY - Math.min(...lats);
  const lado = Math.max(ancho, alto);
  // Con un solo comercio, o todos en el mismo lugar, no hay escala: van al medio.
  const escalar = (desde) => (lado > 0 ? Math.round((desde / lado) * LADO) : LADO / 2);

  return recorridos.map((r) => r.paradas
    .map((p) => [escalar(p.lng * achique - minX + (lado - ancho) / 2), escalar(maxY - p.lat + (lado - alto) / 2)])
    .filter((punto, i, todos) => i === 0 || punto[0] !== todos[i - 1][0] || punto[1] !== todos[i - 1][1]));
}

/**
 * `{ silueta, detalle }` para guardar, o null si no hay ningún pedido sin repartidor que entre en un recorrido.
 * `datos` es lo que devuelve `reparto_para_organizar`; las opciones son las de `organizar`.
 */
export function armarPropuesta(datos, { recorridos, salida = null } = {}) {
  const r = organizar(datos, { recorridos, salida });
  if (!r.recorridos.length) return null;
  const { pedidos, comercios, importe } = r.yaAsignados; // la lista de lo ya asignado no se guarda
  return {
    silueta: {
      recorridos: r.recorridos.length,
      comercios: r.recorridos.reduce((s, x) => s + x.cantidadParadas, 0),
      rutas: dibujar(r.recorridos),
    },
    detalle: {
      salida: r.salida,
      supuestos: SUPUESTOS,
      totales: r.totales,
      yaAsignados: { pedidos, comercios, importe },
      recorridos: r.recorridos,
      paraUbicar: r.paraUbicar,
      avisos: r.avisos,
    },
  };
}
