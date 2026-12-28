/** Cuándo se pide la propuesta, y el recorrido entero de usar, confirmar y deshacer. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { superponerAsignaciones } from '../etapas'
import { DETALLE, filasDePrueba, HOY, NOMBRES, PROPUESTA } from './datosDePrueba'
import { crearAlmacen } from './hooksDePrueba'
import { pedidosDeParadas } from './propuesta'
import usePropuesta from './usePropuesta'
import useUso from './useUso'

const mini = await vi.hoisted(async () => (await import('./hooksDePrueba')).crearMiniReact())
const sesion = vi.hoisted(() => ({ rol: 'encargado', permisos: [], user: 'u', empresa: 'e1', esTodas: false }))
const rpc = vi.hoisted(() => vi.fn())

vi.mock('react', async (original) => ({
  ...(await original()),
  useState: mini.useState, useReducer: mini.useReducer, useRef: mini.useRef, useEffect: mini.useEffect,
}))
vi.mock('../../../services/supabase', () => ({ supabase: { rpc }, hasSupabase: false }))
vi.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: sesion.user }, rol: sesion.rol, permisos: sesion.permisos }),
}))
vi.mock('../../../context/TenantContext', () => ({
  useTenant: () => ({ idEmpresaActiva: sesion.empresa, esTodas: sesion.esTodas }),
}))

const responde = (data, error = null) => rpc.mockResolvedValue({ data, error })
const esperar = () => new Promise((r) => setTimeout(r, 0))
let persona = 0

describe('cuándo se pide la propuesta', () => {
  let props
  const dibujar = async (cambio) => {
    props = { ...props, ...cambio }
    mini.dibujar(() => usePropuesta(props))
    await esperar()
    return mini.dibujar(() => usePropuesta(props))
  }

  beforeEach(() => {
    mini.desmontar()
    rpc.mockReset()
    responde(PROPUESTA)
    // Cada prueba con su persona: la copia en memoria es del módulo.
    Object.assign(sesion, { rol: 'encargado', permisos: ['reparto_organizado'], user: `u${++persona}`, empresa: 'e1', esTodas: false })
    props = { vista: 'hoy', dia: HOY, leidoAt: null }
  })

  it.each([
    ['sin el permiso', () => { sesion.permisos = [] }],
    ['vendedor', () => { sesion.rol = 'vendedor' }],
    ['todas las empresas', () => { sesion.esTodas = true }],
    ['otra vista', () => { props.vista = 'manana' }],
  ])('%s: no se pide ni hay nada', async (_, preparar) => {
    preparar()
    const r = await dibujar({ leidoAt: 1 })
    expect(rpc).not.toHaveBeenCalled()
    expect(r.datos).toBeNull()
  })

  it('con el permiso se pide una vez, y las relecturas no la vuelven a pedir', async () => {
    const r = await dibujar()
    expect(rpc).toHaveBeenCalledWith('propuesta_de_reparto', { p_dia: HOY })
    expect(r.datos).toBe(PROPUESTA)
    await dibujar({ leidoAt: 1 })
    await dibujar({ leidoAt: 2 })
    await dibujar({ vista: 'manana' })
    await dibujar({ vista: 'hoy' })
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it('mientras no haya ninguna, cada relectura vuelve a preguntar', async () => {
    responde(null)
    expect((await dibujar()).datos).toBeNull()
    await dibujar({ leidoAt: 1 })
    expect(rpc).toHaveBeenCalledTimes(2)
    responde(PROPUESTA)
    expect((await dibujar({ leidoAt: 2 })).datos).toBe(PROPUESTA)
  })

  it('dos dibujos con el pedido en camino no lo repiten', () => {
    mini.dibujar(() => usePropuesta(props))
    mini.dibujar(() => usePropuesta({ ...props, leidoAt: 1 }))
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it('Actualizar la vuelve a pedir', async () => {
    const r = await dibujar()
    r.recargar()
    await dibujar()
    expect(rpc).toHaveBeenCalledTimes(2)
  })

  it('al volver a entrar a la pantalla usa la copia, también sin señal', async () => {
    await dibujar()
    mini.desmontar()
    responde(null, { message: 'TypeError: Failed to fetch' })
    expect((await dibujar()).datos).toBe(PROPUESTA)
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it('el superadmin manda la empresa que está mirando, y al cambiarla se vuelve a pedir', async () => {
    Object.assign(sesion, { rol: 'superadmin', permisos: [] })
    await dibujar()
    expect(rpc).toHaveBeenLastCalledWith('propuesta_de_reparto', { p_dia: HOY, p_empresa: 'e1' })
    sesion.empresa = 'e2'
    await dibujar()
    expect(rpc).toHaveBeenLastCalledWith('propuesta_de_reparto', { p_dia: HOY, p_empresa: 'e2' })
    sesion.empresa = 'e1'
    await dibujar()
    expect(rpc).toHaveBeenCalledTimes(3)
  })

  it('la función todavía no existe: no hay tarjeta', async () => {
    responde(null, { code: 'PGRST202', message: 'Could not find the function' })
    expect((await dibujar()).datos).toBeNull()
  })

  it.each([
    ['sin señal', { message: 'TypeError: Failed to fetch' }, PROPUESTA],
    ['un error del servidor', { message: 'Bad Gateway' }, PROPUESTA],
    ['le sacaron el permiso', { message: 'sin-permiso' }, null],
  ])('%s al actualizar', async (_, error, queda) => {
    const r = await dibujar()
    responde(null, error)
    r.recargar()
    expect((await dibujar()).datos).toBe(queda)
  })
})

describe('usar, confirmar y deshacer', () => {
  let filas
  let enBase // lo que hay en el servidor: id → { estado, id_repartidor }
  let leerPedidos
  let asignar
  let aplicar
  let onToast
  let clave
  const idsDe = (i) => pedidosDeParadas(DETALLE.recorridos[i].paradas).map((p) => p.id)
  /** Otro equipo asigna: el servidor cambia y la pantalla todavía no se enteró. */
  const otroAsigna = (ids, idRepartidor) => ids.forEach((id) => enBase.set(id, { ...enBase.get(id), id_repartidor: idRepartidor }))
  const enPantalla = (ids, idRepartidor) => { filas = superponerAsignaciones(filas, [{ ids, payload: { id_repartidor: idRepartidor } }]) }
  /** Un cambio que ya está en los dos lados. */
  const poner = (ids, idRepartidor) => { otroAsigna(ids, idRepartidor); enPantalla(ids, idRepartidor) }
  const sinSenal = () => Promise.reject(new TypeError('Failed to fetch'))
  const de = (id) => filas.find((p) => p.id === id).id_repartidor
  const dibujar = () => mini.dibujar(() => useUso({
    clave, detalle: DETALLE, filas, nombres: NOMBRES, asignar, aplicar, leerAlDia: (leer) => leer(), leerPedidos, onToast,
  }))

  beforeEach(() => {
    mini.desmontar()
    vi.stubGlobal('localStorage', crearAlmacen())
    filas = filasDePrueba()
    clave = 'u1|e1|2027-03-15'
    enBase = new Map(filas.map((p) => [p.id, { estado: p.estado, id_repartidor: null }]))
    leerPedidos = vi.fn(async (ids) => ids.filter((id) => enBase.has(id)).map((id) => ({ id, ...enBase.get(id) })))
    asignar = vi.fn(async (pedidos, idRepartidor) => {
      otroAsigna(pedidos.map((p) => p.id), idRepartidor)
      return pedidos.map((p) => ({ ...p, id_repartidor: idRepartidor }))
    })
    aplicar = vi.fn((hechas) => hechas.forEach((p) => enPantalla([p.id], p.id_repartidor)))
    onToast = vi.fn()
  })

  it('de punta a punta, con dos recorridos sin asignar y un pedido reasignado en el medio', async () => {
    let uso = dibujar()
    expect(uso.plan).toEqual([])
    expect(uso.deshacible.pedidos).toEqual([])

    uso.elegir(1, 'r1')
    dibujar().pedirConfirmacion()
    uso = dibujar()
    expect(uso.confirmando).toBe(true)
    expect(uso.enElPlan).toBe(idsDe(0).length)
    expect(uso.quedan).toBe(filas.length - idsDe(0).length)
    expect(asignar).not.toHaveBeenCalled()

    const [primero, segundo, tercero] = idsDe(0)
    poner([primero], 'r2') // otra persona, mientras el resumen está a la vista
    await dibujar().confirmar()
    expect(asignar).toHaveBeenCalledTimes(1)
    expect(asignar.mock.calls[0][0].map((p) => p.id)).not.toContain(primero)
    expect(de(primero)).toBe('r2')
    expect(de(segundo)).toBe('r1')
    expect(idsDe(1).concat(idsDe(2)).every((id) => de(id) === null)).toBe(true)
    expect(onToast).toHaveBeenLastCalledWith(`${idsDe(0).length - 1} pedidos asignados`)

    // Salir y volver a entrar: el Deshacer sigue.
    mini.desmontar()
    expect(dibujar().deshacible.pedidos).toHaveLength(idsDe(0).length - 1)

    poner([segundo], 'r2') // y uno de los asignados cambia de mano
    await dibujar().deshacer()
    expect(asignar.mock.calls[1][1]).toBeNull()
    expect(de(segundo)).toBe('r2')
    expect(de(tercero)).toBeNull()
    expect(dibujar().deshacible.pedidos).toEqual([])
    expect(dibujar().aviso).toBe(`Deshecho: ${idsDe(0).length - 2} pedido quedó sin repartidor.`)
    expect(localStorage.length).toBe(0)
  })

  describe('alguien asignó desde otro equipo', () => {
    const conUnoElegido = async () => {
      dibujar().elegir(1, 'r1')
      dibujar().pedirConfirmacion()
    }

    it('al confirmar, ese no se pisa y se dice', async () => {
      const [primero, segundo] = idsDe(0)
      await conUnoElegido()
      otroAsigna([primero], 'r2')
      await dibujar().confirmar()
      expect(leerPedidos).toHaveBeenCalledWith(expect.arrayContaining(idsDe(0)))
      expect(leerPedidos.mock.calls[0][0]).toHaveLength(idsDe(0).length)
      expect(asignar.mock.calls[0][0].map((p) => p.id)).not.toContain(primero)
      expect(enBase.get(primero).id_repartidor).toBe('r2')
      expect(enBase.get(segundo).id_repartidor).toBe('r1')
      expect(de(primero)).toBe('r2') // la pantalla se pone al día
      const uso = dibujar()
      expect(uso.aviso).toBe('1 pedido ya tenía repartidor y no se tocó.')
      expect(uso.deshacible.pedidos).toHaveLength(idsDe(0).length - 1)
      expect(onToast).toHaveBeenLastCalledWith(`${idsDe(0).length - 1} pedidos asignados`)
    })

    it('si ya no queda ninguno, no se asigna nada y se dice', async () => {
      await conUnoElegido()
      otroAsigna(idsDe(0), 'r2')
      await dibujar().confirmar()
      const uso = dibujar()
      expect(asignar).not.toHaveBeenCalled()
      expect(uso.aviso).toBe(`No se asignó nada. ${idsDe(0).length} pedidos ya tenían repartidor y no se tocaron.`)
      expect(uso.confirmando).toBe(false)
      expect(uso.trabajando).toBe(false)
      expect(uso.deshacible.pedidos).toEqual([])
      expect(onToast).not.toHaveBeenCalled()
    })

    it('uno anulado mientras tanto tampoco entra', async () => {
      const [primero] = idsDe(0)
      await conUnoElegido()
      enBase.set(primero, { estado: 'Anulado', id_repartidor: null })
      await dibujar().confirmar()
      expect(dibujar().aviso).toBe('1 pedido ya no está para asignar y no se tocó.')
    })

    it('al deshacer, ese no se toca y se dice', async () => {
      const [primero, segundo] = idsDe(0)
      await conUnoElegido()
      await dibujar().confirmar()
      otroAsigna([primero], 'r2')
      await dibujar().deshacer()
      expect(asignar.mock.calls[1][0].map((p) => p.id)).not.toContain(primero)
      expect(enBase.get(primero).id_repartidor).toBe('r2')
      expect(enBase.get(segundo).id_repartidor).toBeNull()
      expect(de(primero)).toBe('r2')
      const n = idsDe(0).length - 1
      expect(dibujar().aviso).toBe(`Deshecho: ${n} pedidos quedaron sin repartidor. 1 pedido cambió de repartidor y no se tocó.`)
      expect(dibujar().deshacible.pedidos).toEqual([])
    })

    it('al deshacer, si cambiaron todos no se escribe nada', async () => {
      await conUnoElegido()
      await dibujar().confirmar()
      otroAsigna(idsDe(0), 'r2')
      await dibujar().deshacer()
      expect(asignar).toHaveBeenCalledTimes(1)
      expect(dibujar().aviso).toBe(`No se deshizo nada. ${idsDe(0).length} pedidos cambiaron de repartidor y no se tocaron.`)
      expect(dibujar().deshacible.pedidos).toEqual([])
      expect(localStorage.length).toBe(0)
    })
  })

  describe('sin señal', () => {
    it('si la relectura falla, confirma y deshace con lo de la pantalla', async () => {
      leerPedidos.mockImplementation(sinSenal)
      dibujar().elegir(1, 'r1')
      await dibujar().confirmar()
      expect(asignar.mock.calls[0][0]).toHaveLength(idsDe(0).length)
      expect(dibujar().aviso).toBe('')
      await dibujar().deshacer()
      expect(asignar.mock.calls[1][0]).toHaveLength(idsDe(0).length)
      expect(dibujar().aviso).toBe(`Deshecho: ${idsDe(0).length} pedidos quedaron sin repartidor.`)
    })

    it('si tarda, a los 3 segundos sigue', async () => {
      vi.useFakeTimers()
      try {
        leerPedidos.mockImplementation(() => new Promise(() => {}))
        dibujar().elegir(1, 'r1')
        const confirmando = dibujar().confirmar()
        await vi.advanceTimersByTimeAsync(2900)
        expect(asignar).not.toHaveBeenCalled()
        expect(dibujar().trabajando).toBe(true)
        await vi.advanceTimersByTimeAsync(200)
        await confirmando
        expect(asignar.mock.calls[0][0]).toHaveLength(idsDe(0).length)
      } finally {
        vi.useRealTimers()
      }
    })
  })

  it('Volver no asigna nada', async () => {
    dibujar().elegir(2, 'r1')
    dibujar().pedirConfirmacion()
    dibujar().volver()
    expect(dibujar().confirmando).toBe(false)
    expect(asignar).not.toHaveBeenCalled()
  })

  it('no aparece en otro día, otra empresa u otra persona', async () => {
    dibujar().elegir(1, 'r1')
    await dibujar().confirmar()
    for (const otra of ['u1|e1|2027-03-16', 'u1|e2|2027-03-15', 'u2|e1|2027-03-15']) {
      mini.desmontar()
      clave = otra
      expect(dibujar().deshacible.pedidos).toEqual([])
    }
  })

  it('si falla la segunda tanda, se ve qué se asignó y qué no, y lo hecho se puede deshacer', async () => {
    asignar.mockImplementation(async (pedidos, idRepartidor) => {
      if (idRepartidor === 'r2') throw new Error('sin lugar')
      return pedidos.map((p) => ({ ...p, id_repartidor: idRepartidor }))
    })
    dibujar().elegir(1, 'r1')
    dibujar().elegir(2, 'r2')
    await dibujar().confirmar()
    const uso = dibujar()
    expect(uso.problema).toBe(`Se asignaron ${idsDe(0).length} pedidos a Chofer Uno. No se asignaron ${idsDe(1).length} pedidos de Chofer Dos: sin lugar.`)
    expect(uso.deshacible.pedidos).toHaveLength(idsDe(0).length)
    expect(uso.elegidos).toEqual({ 1: 'r1', 2: 'r2' })
    expect(onToast).not.toHaveBeenCalled()
  })

  it('si falla el deshacer, queda para reintentar', async () => {
    dibujar().elegir(1, 'r1')
    await dibujar().confirmar()
    asignar.mockRejectedValueOnce(new Error('sin lugar'))
    await dibujar().deshacer()
    expect(dibujar().problema).toBe('No se pudo deshacer: sin lugar.')
    expect(dibujar().deshacible.pedidos).toHaveLength(idsDe(0).length)
  })
})
