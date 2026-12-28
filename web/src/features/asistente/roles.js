/**
 * QUÉ CONSULTA CADA ROL (plan 59 §14, parte 4), sin React. Vendedor y repartidor abren la ventana y ven
 * sólo lo suyo: ésta es la única lista de lo que se les contesta, y con qué botones y textos.
 * Admin, encargado y superadmin consultan todo y no figuran acá.
 */
export const CONSULTAS_POR_ROL = {
  vendedor: new Set(['ventas', 'visitas', 'mas_vendido', 'pedido', 'cliente', 'primero', 'sin_comprar', 'sin_visitar', 'precio', 'mi_dia']),
  repartidor: new Set(['mi_dia', 'entregas', 'pedido', 'cliente']),
}

export const esPropio = (rol) => Object.hasOwn(CONSULTAS_POR_ROL, rol)

/** `sin_dato` no lee nada: sólo avisa que ese dato no está en la app. */
export const puede = (rol, tipo) => !esPropio(rol) || tipo === 'sin_dato' || CONSULTAS_POR_ROL[rol].has(tipo)

/** Los botones del pie. `manda` corre la consulta; `escribe` deja el comienzo en el campo. */
export const PIE_DE_ROL = {
  vendedor: [
    { rotulo: 'Mi día', manda: 'mi día' },
    { rotulo: 'Cuánto vendí hoy', manda: 'cuánto vendí hoy' },
    { rotulo: 'Me falta visitar', manda: 'qué me falta visitar' },
  ],
  repartidor: [
    { rotulo: 'Mi día', manda: 'mi día' },
    { rotulo: 'Cuántas me quedan', manda: 'cuántas entregas me quedan' },
    { rotulo: 'Buscar un pedido', escribe: 'pedido ' },
  ],
}

export const BIENVENIDA_DE_ROL = {
  vendedor: 'Preguntame por lo tuyo: tus ventas, tus visitas, lo que te falta visitar, tus pedidos, un comercio o un precio. Sólo consulto, no cambio nada.',
  repartidor: 'Preguntame por tus entregas, tu día, un pedido tuyo o un comercio. Sólo consulto, no cambio nada.',
}

/** Para el «No entendí». */
export const EJEMPLO_DE_ROL = { vendedor: 'cuánto vendí hoy', repartidor: 'cuántas entregas me quedan' }
