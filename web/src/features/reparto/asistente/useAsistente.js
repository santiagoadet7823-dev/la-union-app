import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { crearMotor } from './motor'

/**
 * El motor de la conversación enganchado a la pantalla. `pantalla` se renueva en cada dibujo; el
 * motor la lee recién cuando la necesita. `puertos` se toma al montar.
 */
export default function useAsistente(pantalla, puertos) {
  const actual = useRef(pantalla)
  actual.current = pantalla
  const [motor] = useState(() => crearMotor({ ...puertos, pantalla: () => actual.current }))
  const estado = useSyncExternalStore(motor.suscribir, motor.leer)

  useEffect(() => { motor.precargar() }, [motor])
  useEffect(() => { motor.alCambiarPantalla() }, [pantalla.vista, pantalla.dia, pantalla.filas, pantalla.error])
  useEffect(() => {
    if (pantalla.abierto && pantalla.quitados.cargado) motor.recordar()
  }, [pantalla.abierto, pantalla.quitados.cargado])

  return { motor, mensajes: estado.mensajes, trabajando: estado.trabajando, tarjeta: motor.tarjetaVista() }
}
