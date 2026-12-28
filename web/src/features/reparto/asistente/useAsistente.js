import { useEffect, useSyncExternalStore } from 'react'

/**
 * El motor de la conversación enganchado a Reparto del día. `pantalla` se renueva en cada dibujo; el
 * motor la lee recién cuando la necesita. Con `pantalla.presente` en false la persona está en otra
 * pantalla: se muestra la charla y no se lee ni se arma nada.
 */
export default function useAsistente(motor, pantalla) {
  const estado = useSyncExternalStore(motor.suscribir, motor.leer, motor.leer)
  const { presente, abierto, vista, dia, filas, error, quitados } = pantalla

  useEffect(() => { if (presente) motor.precargar() }, [motor, presente])
  useEffect(() => { if (presente) motor.alCambiarPantalla() }, [presente, vista, dia, filas, error])
  useEffect(() => {
    if (presente && abierto && quitados.cargado) motor.recordar()
  }, [presente, abierto, quitados?.cargado])

  return { motor, mensajes: estado.mensajes, trabajando: estado.trabajando, buscando: estado.buscando, tarjeta: presente ? motor.tarjetaVista() : null }
}
