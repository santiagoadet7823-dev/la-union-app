/** Sólo para las pruebas: el motor con una pantalla de mentira que se comporta como Reparto del día. */
import { vi } from 'vitest'
import { elegibleReparto } from '../etapas'
import { sacadosDelDia, superponerQuitados } from './cambios'
import { FILAS, HOY, PUEBLOS, REPARTIDORES } from './datosDePrueba'
import { pasaFiltro } from './lugares'
import { crearMotor } from './motor'

/** El motor con una pantalla de mentira que se comporta como Reparto del día. */
export function montar({
  quitados = [], rango = null, repartoDesde = null, filas: iniciales = FILAS, pueblos = PUEBLOS, repartidores = REPARTIDORES, hoy = HOY,
} = {}) {
  const estado = { filas: iniciales.map((p) => ({ ...p })), filtro: null, tildados: new Set(), quitados, vista: 'hoy', dia: hoy, hoy }
  const escrituras = [] // en orden
  let n = 0

  const acciones = {
    aplicar: (filas) => {
      const nuevo = new Map(filas.map((p) => [p.id, p.id_repartidor]))
      estado.filas = estado.filas.map((p) => (nuevo.has(p.id) ? { ...p, id_repartidor: nuevo.get(p.id) } : p))
    },
    leerAlDia: (leer) => leer(),
    ponerFiltro: (f) => { estado.filtro = f },
    sacarFiltros: () => { estado.filtro = null },
    abrirZonas: vi.fn(),
    tildar: (ids) => { estado.tildados = new Set(ids) },
    irADia: vi.fn((vista, fecha) => { estado.vista = vista; estado.dia = fecha; estado.filas = null }),
    abrirPedido: vi.fn(),
    descargar: vi.fn(),
    enfocarEntrada: vi.fn(),
  }
  const agregar = async (renglones) => {
    escrituras.push(['quitar', renglones.map((q) => q.id_pedido)])
    estado.quitados = superponerQuitados(estado.quitados, renglones, [])
  }
  const deshacer = async (ids) => {
    escrituras.push(['deshacer-quitado', ids])
    estado.quitados = superponerQuitados(estado.quitados, [], [{ ids, payload: { deshecho_ts: 'x' } }])
  }

  const pantalla = () => {
    const filas = estado.filas || []
    const visibles = filas.filter((p) => pasaFiltro(p, estado.filtro?.criterios, estado.filtro?.pueblos))
    return {
      ...acciones,
      idEmpresa: 'emp', idUsuario: 'u1', quien: 'Nora Quiroga', equipo: ['Lucía Ferreyra'],
      vista: estado.vista, dia: estado.dia, hoy: estado.hoy, rango, repartoDesde, filas: estado.filas, error: null, visibles,
      seleccionados: visibles.filter((p) => estado.tildados.has(p.id) && elegibleReparto(p)),
      filtro: estado.filtro,
      repartidores,
      nombres: new Map(repartidores.map((r) => [r.id, r.nombre])),
      sacados: sacadosDelDia(estado.quitados, filas, estado.dia || estado.hoy),
      quitados: { filas: estado.quitados, cargado: true, agregar, deshacer },
    }
  }

  const puertos = {
    pantalla,
    pueblos: async () => pueblos,
    asignar: vi.fn(async (filas, idRepartidor) => {
      escrituras.push(['asignar', filas.map((p) => p.id), idRepartidor])
      return filas.map((p) => ({ ...p, id_repartidor: idRepartidor }))
    }),
    leerPedido: vi.fn(async (id) => estado.filas.find((p) => p.id === id)),
    leerPedidos: vi.fn(async (ids) => estado.filas.filter((p) => ids.includes(p.id))),
    registrar: vi.fn(),
    uid: () => `id-${++n}`,
    ahora: () => `${estado.hoy}T15:00:00.000Z`,
  }
  const motor = crearMotor(puertos)
  const ultimo = () => [...motor.leer().mensajes].reverse().find((m) => m.de === 'asistente')
  const tocar = (etiqueta) => ultimo().opciones.find((o) => o.etiqueta === etiqueta).hacer()
  const registros = () => puertos.registrar.mock.calls.map(([fila]) => fila)
  return { motor, puertos, estado, escrituras, acciones, ultimo, tocar, registros }
}
