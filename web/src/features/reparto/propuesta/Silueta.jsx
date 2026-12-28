import { sx } from '../../../lib/sx'
import { colorRecorrido } from './propuesta'

/**
 * EL DIBUJO SIN NOMBRES que la base entrega a quien no tiene el módulo (`silueta.rutas`, puntos de 0 a 100),
 * borroso. Es decorativo y tiene su propio lugar: todo lo que hay que leer va al lado o abajo, nunca encima.
 */
export default function Silueta({ rutas }) {
  return (
    <div aria-hidden="true" style={sx('position:relative;flex:1 1 12rem;min-width:0;min-height:9rem;pointer-events:none')}>
      {/* El margen alrededor es para que el borroso no se corte ni invada el texto. */}
      <svg
        focusable="false"
        viewBox="-5 -5 110 110"
        preserveAspectRatio="none"
        style={{ ...sx('position:absolute;left:1rem;top:1rem;width:calc(100% - 2rem);height:calc(100% - 2rem);overflow:visible;opacity:0.85'), filter: 'blur(5px)' }}
      >
        {(rutas || []).map((ruta, i) => (
          // El trazo no se estira con el dibujo, y un tramo de largo cero con punta redonda es un punto parejo.
          <g key={i} fill="none" stroke={colorRecorrido(i + 1)} strokeLinecap="round" strokeLinejoin="round">
            <polyline points={ruta.map((p) => p.join(',')).join(' ')} strokeWidth="3" vectorEffect="non-scaling-stroke" />
            <path d={ruta.map(([x, y]) => `M${x} ${y}h0.01`).join('')} strokeWidth="10" vectorEffect="non-scaling-stroke" />
          </g>
        ))}
      </svg>
    </div>
  )
}
