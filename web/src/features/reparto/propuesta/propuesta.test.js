/** Las reglas de la propuesta: quién la ve, qué se asigna, cómo se deshace y lo que queda guardado. */
import { describe, expect, it, vi } from 'vitest'
import { superponerAsignaciones } from '../etapas'
import { DETALLE, filasDePrueba, SILUETA } from './datosDePrueba'
import { crearAlmacen } from './hooksDePrueba'
import {
  aplicarPlan, capasDelMapa, claveDePropuesta, colorRecorrido, estadoDeRecorridos, fmtMinutos, fueraDeLaPropuesta,
  datosDeRecorrido, guardarPlegada, guardarUsado, leerPlegada, leerUsado, lugaresDe, pedidosDeParadas, planDeDeshacer,
  planDeUso, puedeVerPropuesta, rehacerDeshacer, rehacerPlan, sumarHechos, textoTiempos,
} from './propuesta'

const idsDe = (i) => pedidosDeParadas(DETALLE.recorridos[i].paradas).map((p) => p.id)
const poner = (filas, ids, idRepartidor) => superponerAsignaciones(filas, [{ ids, payload: { id_repartidor: idRepartidor } }])
const conEstado = (filas, id, estado) => filas.map((p) => (p.id === id ? { ...p, estado } : p))

describe('el día de prueba tiene la forma del servidor', () => {
  it('tres recorridos y un comercio sin ubicar', () => {
    expect(DETALLE.recorridos.map((r) => r.numero)).toEqual([1, 2, 3])
    expect(SILUETA.recorridos).toBe(3)
    expect(pedidosDeParadas(DETALLE.paraUbicar)).toHaveLength(1)
  })
})

describe('quién la pide', () => {
  const base = { rol: 'encargado', permisos: ['reparto_organizado'], vista: 'hoy', idUsuario: 'u', idEmpresa: 'e', dia: '2027-03-15' }

  it('superadmin sin permiso, y admin o encargado con él', () => {
    expect(puedeVerPropuesta({ rol: 'superadmin', permisos: [] })).toBe(true)
    expect(claveDePropuesta(base)).toBe('u|e|2027-03-15')
    expect(claveDePropuesta({ ...base, rol: 'admin' })).not.toBeNull()
  })

  it.each([
    ['sin el permiso', { permisos: ['catalogo'] }],
    ['sin la lista de permisos', { permisos: undefined }],
    ['vendedor con el permiso', { rol: 'vendedor' }],
    ['repartidor con el permiso', { rol: 'repartidor' }],
    ['en otra vista', { vista: 'manana' }],
    ['sin empresa elegida', { idEmpresa: null }],
  ])('%s: no', (_, cambio) => expect(claveDePropuesta({ ...base, ...cambio })).toBeNull())
})

describe('la propuesta contra los pedidos de la pantalla', () => {
  it('separa lo libre, lo que ya tiene repartidor y lo que no está', () => {
    const [a, b, c] = idsDe(0)
    let filas = poner(filasDePrueba(), [a], 'r9')
    filas = filas.filter((p) => p.id !== b)
    const [uno] = estadoDeRecorridos(DETALLE.recorridos, filas)
    expect(uno.conRepartidor).toBe(1)
    expect(uno.lleva).toEqual(['r9'])
    expect(uno.noEstan).toBe(1)
    expect(uno.libres.map((p) => p.id)).toContain(c)
    expect(uno.libres).toHaveLength(idsDe(0).length - 2)
  })

  it('lo que ya salió sin repartidor no se asigna', () => {
    const [a] = idsDe(0)
    const [uno] = estadoDeRecorridos(DETALLE.recorridos, conEstado(filasDePrueba(), a, 'Entregado'))
    expect(uno.noEstan).toBe(1)
    expect(uno.libres.map((p) => p.id)).not.toContain(a)
  })

  it('cuenta aparte lo que entró después y lo que no se pudo ubicar', () => {
    const nuevo = { id: 'express', estado: 'Pendiente', id_repartidor: null }
    const filas = [...filasDePrueba(), nuevo, { ...nuevo, id: 'otro', id_repartidor: 'r1' }]
    expect(fueraDeLaPropuesta(DETALLE, filas)).toEqual({ despues: 1, paraUbicar: 1 })
  })
})

describe('usar', () => {
  it('dos recorridos sin asignar: va solo el elegido', () => {
    const estado = estadoDeRecorridos(DETALLE.recorridos, filasDePrueba())
    const plan = planDeUso(estado, { 2: 'r1', 1: '' })
    expect(plan).toHaveLength(1)
    expect(plan[0]).toMatchObject({ idRepartidor: 'r1', recorridos: [2] })
    expect(plan[0].pedidos.map((p) => p.id).sort()).toEqual(idsDe(1).sort())
  })

  it('el mismo repartidor con dos recorridos va en una sola tanda', async () => {
    const plan = planDeUso(estadoDeRecorridos(DETALLE.recorridos, filasDePrueba()), { 1: 'r1', 3: 'r1' })
    expect(plan).toHaveLength(1)
    expect(plan[0].recorridos).toEqual([1, 3])
    const asignar = vi.fn(async (pedidos, id) => pedidos.map((p) => ({ ...p, id_repartidor: id })))
    await aplicarPlan(plan, { asignar, aplicar: () => {} })
    expect(asignar).toHaveBeenCalledTimes(1)
  })

  it('sin nadie elegido no hay plan', () => {
    expect(planDeUso(estadoDeRecorridos(DETALLE.recorridos, filasDePrueba()), {})).toEqual([])
  })

  it('si una tanda falla, dice qué quedó hecho y qué no, y no sigue', async () => {
    const plan = planDeUso(estadoDeRecorridos(DETALLE.recorridos, filasDePrueba()), { 1: 'r1', 2: 'r2', 3: 'r3' })
    const asignar = vi.fn(async (pedidos, id) => {
      if (id === 'r2') throw new Error('sin lugar')
      return pedidos.map((p) => ({ ...p, id_repartidor: id }))
    })
    const aplicar = vi.fn()
    const r = await aplicarPlan(plan, { asignar, aplicar })
    expect(r.hechos.map((h) => h.idRepartidor)).toEqual(['r1'])
    expect(r.pendientes.map((t) => t.idRepartidor)).toEqual(['r2', 'r3'])
    expect(r.error.message).toBe('sin lugar')
    expect(asignar).toHaveBeenCalledTimes(2)
    expect(aplicar).toHaveBeenCalledTimes(1)
  })
})

describe('deshacer', () => {
  const [a, b, c] = ['p-z1c0', 'p-z1c1', 'p-z1c2']
  const hechos = [{ idRepartidor: 'r1', ids: [a, b, c] }]

  it('solo lo que sigue con el repartidor que se le puso', () => {
    let filas = poner(filasDePrueba(), [a, b, c], 'r1')
    filas = poner(filas, [b], 'r2') // lo reasignaron en el medio
    filas = conEstado(filas, c, 'En camino') // ya salió
    const { pedidos, yaSalieron } = planDeDeshacer(hechos, filas)
    expect(pedidos.map((p) => p.id)).toEqual([a])
    expect(yaSalieron).toBe(1)
  })

  it('una segunda tanda se suma, y cada pedido queda con el último repartidor', () => {
    expect(sumarHechos(hechos, [{ idRepartidor: 'r2', ids: [b] }, { idRepartidor: 'r1', ids: ['x'] }])).toEqual([
      { idRepartidor: 'r1', ids: [a, c, 'x'] },
      { idRepartidor: 'r2', ids: [b] },
    ])
  })
})

describe('con los pedidos recién leídos', () => {
  const fresco = (id, extra) => ({ id, estado: 'Pendiente', id_repartidor: null, ...extra })
  const ids = ['a', 'b', 'c', 'd', 'e']

  it('al confirmar entran sólo los que siguen sin repartidor', () => {
    const plan = [{ idRepartidor: 'r1', pedidos: ids.map((id) => fresco(id)), recorridos: [1] }, { idRepartidor: 'r2', pedidos: [fresco('f')], recorridos: [2] }]
    const r = rehacerPlan(plan, [fresco('a'), fresco('b', { id_repartidor: 'r9' }), fresco('c', { estado: 'Anulado', id_repartidor: 'r9' }), fresco('d', { estado: 'Entregado' }), fresco('f', { id_repartidor: 'r9' })])
    expect(r.plan).toHaveLength(1)
    expect(r.plan[0]).toMatchObject({ idRepartidor: 'r1', recorridos: [1] })
    expect(r.plan[0].pedidos.map((p) => p.id)).toEqual(['a'])
    expect([r.conRepartidor, r.noEstan]).toEqual([2, 3])
  })

  it('al deshacer, sólo los que todavía tienen el que se puso', () => {
    const puestos = ids.map((id) => fresco(id, { id_repartidor: 'r1' }))
    const r = rehacerDeshacer(puestos, [fresco('a', { id_repartidor: 'r1' }), fresco('b', { id_repartidor: 'r2' }), fresco('c'), fresco('d', { estado: 'En camino', id_repartidor: 'r1' })])
    expect(r.pedidos.map((p) => p.id)).toEqual(['a'])
    expect(r).toMatchObject({ cambiaron: 2, yaSalieron: 1, noEstan: 1 })
  })
})

describe('lo que queda en el equipo', () => {
  const hechos = [{ idRepartidor: 'r1', ids: ['p1'] }]

  it('no aparece para otro día, otra empresa u otra persona', () => {
    const s = crearAlmacen()
    guardarUsado('u1|e1|2027-03-15', hechos, s)
    expect(leerUsado('u1|e1|2027-03-15', s)).toEqual(hechos)
    for (const otra of ['u1|e1|2027-03-16', 'u1|e2|2027-03-15', 'u2|e1|2027-03-15']) expect(leerUsado(otra, s)).toEqual([])
  })

  it('al guardar un día nuevo se borran los anteriores, y sólo ellos', () => {
    const s = crearAlmacen()
    s.setItem('otra-cosa', '1')
    guardarUsado('u1|e1|2027-03-15', hechos, s)
    guardarUsado('u1|e2|2027-03-15', hechos, s)
    guardarUsado('u1|e1|2027-03-16', hechos, s)
    expect(leerUsado('u1|e1|2027-03-15', s)).toEqual([])
    expect(leerUsado('u1|e2|2027-03-15', s)).toEqual([])
    expect(leerUsado('u1|e1|2027-03-16', s)).toEqual(hechos)
    expect(s.getItem('otra-cosa')).toBe('1')
    guardarUsado('u1|e1|2027-03-16', [], s)
    expect(s.length).toBe(1)
  })

  it('sin almacenamiento o con basura no rompe', () => {
    expect(leerUsado('x', null)).toEqual([])
    expect(() => guardarUsado('u|e|d', hechos, null)).not.toThrow()
    const s = crearAlmacen()
    s.setItem('lu-reparto-usado:x', '{"a":1}')
    expect(leerUsado('x', s)).toEqual([])
  })

  it('la tarjeta plegada se recuerda por persona', () => {
    const s = crearAlmacen()
    guardarPlegada('u1', true, s)
    expect(leerPlegada('u1', s)).toBe(true)
    expect(leerPlegada('u2', s)).toBe(false)
  })
})

describe('textos y mapa', () => {
  // `·` marca un espacio que no corta.
  const marcado = (t) => t.replace(/\u00a0/g, '_')

  it('las horas y los minutos, sin cortes entre número y unidad', () => {
    expect([fmtMinutos(784), fmtMinutos(571), fmtMinutos(45.4), fmtMinutos(120)].map(marcado)).toEqual(['13_h_04_min', '9_h_31_min', '45_min', '2_h_00_min'])
    expect(marcado(textoTiempos({ minutos: 784, minutosSinRegreso: 571 }, true))).toBe('13_h_04_min si vuelve en el día, 9_h_31_min hasta la última entrega')
    expect(marcado(textoTiempos({ minutos: 571, minutosSinRegreso: 571 }, false))).toBe('9_h_31_min entre la primera y la última entrega')
  })

  it('los datos del recorrido: importe sin centavos, y se corta sólo entre un dato y otro', () => {
    const r = { cantidadParadas: 32, cantidadPedidos: 1, importe: 1234567.89, km: 518.6 }
    expect(marcado(datosDeRecorrido(r))).toBe('32_paradas_· 1_pedido_· $_1.234.568_· 519_km')
  })

  it('las zonas en orden, sin repetir la de al lado', () => {
    expect(lugaresDe({ zonas: [{ nombre: 'A' }, { nombre: 'A' }, { nombre: '', etiqueta: '#2' }, { nombre: 'A' }] })).toBe('A, #2, A')
  })

  it('doce recorridos, doce colores', () => {
    expect(new Set(Array.from({ length: 12 }, (_, i) => colorRecorrido(i + 1))).size).toBe(12)
  })

  it('una línea por recorrido, con su número en la primera parada y en cada pin', () => {
    const { trails, markers, clients } = capasDelMapa(DETALLE.recorridos)
    expect(trails).toHaveLength(3)
    expect(markers.map((m) => m.label)).toEqual(['1', '2', '3'])
    expect(trails.map((t) => t.color)).toEqual(markers.map((m) => m.color))
    expect(clients).toHaveLength(SILUETA.comercios)
    expect(clients.every((c) => c.abrev && Number.isFinite(c.lat))).toBe(true)
  })
})
