/** La grabadora enchufada a React: su estado, y el micrófono suelto al salir o cuando la ventana deja de verse. */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { isNative } from '../../../services/platform'
import { enviarAudio } from './enviarAudio'
import { crearGrabadora, navegadorReal } from './grabadora'

/**
 * opciones: onTexto(texto), idEmpresa, activo (con false corta), y para las pruebas navegador, transcribir y esNativo.
 * Devuelve { fase, segundos, error, disponible, tocar, cancelar }.
 */
export default function useMicrofono({
  onTexto, idEmpresa = null, activo = true, navegador, transcribir = enviarAudio, esNativo = isNative,
}) {
  // Lo último que llegó por props: la grabadora se arma una sola vez.
  const actual = useRef({ onTexto, idEmpresa })
  useEffect(() => { actual.current = { onTexto, idEmpresa } })
  const [grabadora] = useState(() => crearGrabadora({
    ...(navegador || navegadorReal()),
    esNativo,
    transcribir: (audio, opciones) => transcribir(audio, { ...opciones, idEmpresa: actual.current.idEmpresa }),
    onTexto: (texto) => actual.current.onTexto?.(texto),
  }))
  const estado = useSyncExternalStore(grabadora.suscribir, grabadora.estado, grabadora.estado)

  useEffect(() => grabadora.vigilar(), [grabadora])
  useEffect(() => { if (!activo) grabadora.cancelar() }, [grabadora, activo])

  // En la app instalada el botón se muestra aunque no se pueda grabar: al tocarlo explica qué hacer.
  return { ...estado, disponible: grabadora.disponible || esNativo(), tocar: grabadora.tocar, cancelar: grabadora.cancelar }
}
