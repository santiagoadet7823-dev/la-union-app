/** Los dos módulos pagos: lo que se lee, el mensaje de cada cartel y lo que guarda el panel. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { crearAlmacen } from '../reparto/propuesta/hooksDePrueba'
import BotonVentas from './BotonVentas'
import PanelModulos from './PanelModulos'
import { useModulos } from './useModulos'

const mini = await vi.hoisted(async () => (await import('../reparto/propuesta/hooksDePrueba')).crearMiniReact())
const base = vi.hoisted(() => ({ respuestas: {}, escrituras: [], rpc: null, abiertos: [] }))

vi.mock('react', async (original) => ({
  ...(await original()),
  useState: mini.useState, useRef: mini.useRef, useEffect: mini.useEffect, useCallback: mini.useCallback,
}))
vi.mock('../../services/supabase', () => {
  const consulta = (tabla) => {
    let columnas = ''
    const q = {
      select: (c) => { columnas = c; return q },
      in: () => q,
      eq: () => q,
      insert: (fila) => { base.escrituras.push(['insert', tabla, fila]); return q },
      update: (fila) => { base.escrituras.push(['update', tabla, fila]); return q },
      maybeSingle: () => q,
      then: (ok, mal) => Promise.resolve(base.respuestas[`${tabla}:${columnas}`] || base.respuestas[tabla] || { data: [{ id: 'e1' }], error: null }).then(ok, mal),
    }
    return q
  }
  return { supabase: { from: consulta, rpc: (...a) => base.rpc(...a) } }
})
vi.mock('../../services/abrirExterno', () => ({ abrirExterno: (url) => base.abiertos.push(url) }))
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ perfil: { nombre: 'Nora' }, rol: 'encargado' }) }))
vi.mock('../../context/TenantContext', () => ({ useTenant: () => ({ idEmpresaActiva: 'e1', esTodas: false, nombreActiva: 'Distribuidora de Prueba' }) }))

const esperar = () => new Promise((r) => setTimeout(r, 0))
/** Todos los elementos del árbol, abriendo los componentes sin estado. */
function elementos(nodo) {
  if (Array.isArray(nodo)) return nodo.flatMap(elementos)
  if (!nodo || typeof nodo !== 'object') return []
  if (typeof nodo.type === 'function') return elementos(nodo.type(nodo.props))
  return [nodo, ...elementos(nodo.props?.children)]
}
const letras = (nodo) => {
  if (Array.isArray(nodo)) return nodo.map(letras).join('')
  if (typeof nodo === 'string' || typeof nodo === 'number') return String(nodo)
  return nodo?.props ? letras(nodo.props.children) : ''
}

beforeEach(() => {
  mini.desmontar()
  vi.stubGlobal('localStorage', crearAlmacen())
  vi.stubGlobal('window', { confirm: () => true })
  Object.assign(base, { respuestas: {}, escrituras: [], abiertos: [], rpc: vi.fn(async () => ({ data: null, error: { message: 'Failed to fetch' } })) })
})

describe('useModulos', () => {
  it('una copia anterior, sin `reparto`, vale como que no lo tiene', async () => {
    localStorage.setItem('lu-modulos:e1', JSON.stringify({ informes: true, analisis_vendedor: [] }))
    expect(mini.dibujar(useModulos).modulos).toEqual({ informes: true, reparto: false, analisis_vendedor: [] })
  })

  it('lee `reparto` y lo guarda en la copia', async () => {
    base.rpc.mockResolvedValue({ data: { informes: false, reparto: true, analisis_vendedor: [] }, error: null })
    mini.dibujar(useModulos)
    await esperar()
    expect(mini.dibujar(useModulos).modulos.reparto).toBe(true)
    expect(JSON.parse(localStorage.getItem('lu-modulos:e1')).reparto).toBe(true)
  })
})

describe('el botón de WhatsApp', () => {
  it.each([
    ['el servicio de Informes', 'Hola, soy Nora (encargado) de Distribuidora de Prueba. Quiero activar el servicio de Informes en DisT-At.'],
    ['el reparto organizado', 'Hola, soy Nora (encargado) de Distribuidora de Prueba. Quiero activar el reparto organizado en DisT-At.'],
  ])('%s', async (pedido, mensaje) => {
    base.respuestas.app_config = { data: { whatsapp_ventas: '54 9 000 000 0000' }, error: null }
    mini.dibujar(() => BotonVentas({ pedido }))
    await esperar()
    const boton = elementos(mini.dibujar(() => BotonVentas({ pedido })).props.children).find((e) => e.type === 'button')
    boton.props.onClick()
    const url = new URL(base.abiertos[0])
    expect(url.pathname).toBe('/5490000000000')
    expect(url.searchParams.get('text')).toBe(mensaje)
  })
})

describe('el panel de módulos', () => {
  const empresas = [{ id: 'e1', nombre: 'Distribuidora de Prueba' }]
  const onToast = vi.fn()
  const dibujar = () => elementos(mini.dibujar(() => PanelModulos({ empresas, onToast })))
  const montar = async () => { dibujar(); await esperar(); return dibujar() }
  const boton = (arbol, texto) => arbol.find((e) => e.type === 'button' && letras(e).startsWith(texto))
  const campo = (arbol) => arbol.find((e) => e.type === 'input' && e.props.type === 'number')

  beforeEach(() => {
    base.respuestas.suscripciones = { data: [], error: null }
    base.respuestas['empresas:id, reparto_recorridos'] = { data: [{ id: 'e1', reparto_recorridos: 3 }], error: null }
  })

  it('activa cada módulo con su nombre', async () => {
    const arbol = await montar()
    await boton(arbol, 'Activar Reparto organizado').props.onClick()
    await boton(arbol, 'Prueba 30 días de Informes').props.onClick()
    expect(base.escrituras.map(([, , fila]) => [fila.modulo, fila.estado])).toEqual([['reparto', 'activa'], ['informes', 'prueba']])
    expect(onToast).toHaveBeenCalledWith('Reparto organizado activado para Distribuidora de Prueba')
  })

  it('vaciar los recorridos o poner cero no guarda nada', async () => {
    let arbol = await montar()
    expect(campo(arbol).props.value).toBe('3')
    for (const texto of ['', '0', '13']) {
      campo(arbol).props.onChange({ target: { value: texto } })
      arbol = dibujar()
      expect(campo(arbol).props.value).toBe(texto)
      expect(boton(arbol, 'Guardar recorridos').props.disabled).toBe(true)
      await boton(arbol, 'Guardar recorridos').props.onClick()
    }
    expect(base.escrituras).toEqual([])
  })

  it('guarda un número de 1 a 12', async () => {
    const arbol = await montar()
    campo(arbol).props.onChange({ target: { value: '5' } })
    await boton(dibujar(), 'Guardar recorridos').props.onClick()
    expect(base.escrituras).toEqual([['update', 'empresas', { reparto_recorridos: 5 }]])
    expect(boton(dibujar(), 'Guardar recorridos')).toBeUndefined()
  })

  it('sin la columna queda como antes: Informes solo', async () => {
    base.respuestas['empresas:id, reparto_recorridos'] = { data: null, error: { message: 'column does not exist' } }
    const arbol = await montar()
    expect(boton(arbol, 'Activar Informes')).toBeDefined()
    expect(boton(arbol, 'Activar Reparto')).toBeUndefined()
    expect(campo(arbol)).toBeUndefined()
  })
})
