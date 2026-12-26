// Lee el cuerpo de un pedido con un tope de bytes (G-15, plan 57). Devuelve null si se pasa.
//
// Mira `Content-Length` y además cuenta lo que va llegando: el encabezado puede faltar (envío en trozos) o mentir.
// Al pasarse suelta lo juntado y no guarda nada más, así que la función nunca acumula más que el tope.
//
// 🩸 Lo que resta se LEE Y SE DESCARTA, no se cancela. Probado en el edge-runtime de producción: cortar la lectura
// deja al que manda sin el 413 (conexión cortada, o sin respuesta con archivos de 6 MB o más).
export async function leerCuerpo(req: Request, maxBytes: number): Promise<Uint8Array | null> {
  if (!req.body) return new Uint8Array(0)

  let pasado = Number(req.headers.get('content-length')) > maxBytes
  const partes: Uint8Array[] = []
  let total = 0
  for await (const parte of req.body) {
    total += parte.byteLength
    if (total > maxBytes) pasado = true
    if (pasado) partes.length = 0
    else partes.push(parte)
  }
  if (pasado) return null

  const cuerpo = new Uint8Array(total)
  let desde = 0
  for (const parte of partes) {
    cuerpo.set(parte, desde)
    desde += parte.byteLength
  }
  return cuerpo
}
