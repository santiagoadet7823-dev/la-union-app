/** La ventana del asistente en Reparto del día, dibujada con y sin tarjeta abierta. */
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { Contexto } from '../../asistente/contexto'
import { crearTienda } from '../../asistente/tienda'
import Asistente from './Asistente'
import { cuadroDemo } from './demo'
import { HOY } from './datosDePrueba'

const conversacion = vi.hoisted(() => ({ tarjeta: null }))

vi.mock('../../../services/supabase', () => ({ supabase: {}, hasSupabase: false }))
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' }, rol: 'superadmin', permisos: [], perfil: { nombre: 'Nora' } }) }))
vi.mock('../../../context/TenantContext', () => ({ useTenant: () => ({ idEmpresaActiva: 'emp', esTodas: false }), TODAS: '*' }))
vi.mock('../../../context/CatalogContext', () => ({ useCatalog: () => ({ clientes: [] }) }))
vi.mock('../../../hooks/usePerfilesEquipo', () => ({ default: () => [] }))
vi.mock('./useAsistente', () => ({
  default: () => ({ motor: { idDeshacer: () => null }, mensajes: [], trabajando: false, tarjeta: conversacion.tarjeta }),
}))

function ventana() {
  const tienda = crearTienda()
  tienda.abrir()
  tienda.ponerReparto({ idEmpresa: 'emp' })
  return renderToStaticMarkup(<Contexto.Provider value={tienda}><Asistente movil={false} /></Contexto.Provider>)
}

describe('la ventana en Reparto del día', () => {
  it('sin tarjeta, los botones rápidos están a la vista', () => {
    conversacion.tarjeta = null
    expect(ventana()).toContain('Los de prioridad')
    expect(ventana()).toContain('Enviar')
  })

  it('con una tarjeta abierta no se dibujan: no quedan pegados a los de confirmar', () => {
    conversacion.tarjeta = cuadroDemo(2, 6000, HOY).tarjeta
    const salida = ventana()
    expect(salida).not.toContain('Los de prioridad')
    expect(salida).not.toContain('Pedidos frecuentes')
    expect(salida).toContain('>Cancelar<')
    expect(salida).toContain('Enviar')
  })
})
