import { useMemo } from 'react'
import LeafletMap from '../../../components/LeafletMap'
import { useTheme } from '../../../context/ThemeContext'
import { capasDelMapa } from './propuesta'

/** Los recorridos en el mapa: una línea y un color por cada uno, en línea recta entre paradas. */
export default function MapaPropuesta({ recorridos, salida }) {
  const { theme } = useTheme()
  // La capa de paradas se redibuja cuando cambia la referencia, no el contenido.
  const capas = useMemo(() => capasDelMapa(recorridos), [recorridos])
  return (
    <LeafletMap
      theme={theme}
      trails={capas.trails}
      markers={capas.markers}
      clients={capas.clients}
      clientRadius={5}
      depot={salida ? { lat: salida.lat, lng: salida.lng, title: 'Salida y llegada' } : null}
      height="min(24rem, 65vh)"
      radius={12}
    />
  )
}
