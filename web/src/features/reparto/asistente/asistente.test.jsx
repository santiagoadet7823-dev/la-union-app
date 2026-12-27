/** El panel del asistente dibujado con y sin tarjeta abierta. */
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import Asistente from './Asistente'
import { cuadroDemo } from './demo'
import { HOY } from './datosDePrueba'

const conversacion = vi.hoisted(() => ({ tarjeta: null }))

vi.mock('../../../services/supabase', () => ({ supabase: {}, hasSupabase: false }))
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ perfil: { nombre: 'Nora' } }) }))
vi.mock('../../../hooks/usePerfilesEquipo', () => ({ default: () => [] }))
vi.mock('./useAsistente', () => ({
  default: () => ({ motor: { idDeshacer: () => null }, mensajes: [], trabajando: false, tarjeta: conversacion.tarjeta }),
}))

const panel = () => renderToStaticMarkup(<Asistente abierto cabe arriba={0} pantalla={{ idEmpresa: 'emp' }} onCerrar={() => {}} />)

describe('el panel', () => {
  it('sin tarjeta, los botones rápidos están a la vista', () => {
    conversacion.tarjeta = null
    expect(panel()).toContain('Los de prioridad')
    expect(panel()).toContain('Enviar')
  })

  it('con una tarjeta abierta no se dibujan: no quedan pegados a los de confirmar', () => {
    conversacion.tarjeta = cuadroDemo(2, 6000, HOY).tarjeta
    const salida = panel()
    expect(salida).not.toContain('Los de prioridad')
    expect(salida).not.toContain('Pedidos frecuentes')
    expect(salida).toContain('>Cancelar<')
    expect(salida).toContain('Enviar')
  })
})
