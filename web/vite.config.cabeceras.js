/**
 * Completa `_headers` (copiado de `public/`) con el hash de cada script en línea de los HTML ya
 * compilados: el bootstrap de tema, el aviso de compatibilidad y los que agrega plugin-legacy.
 * Lo usan los dos builds (web y ARM). En el APK el archivo se saca: el WebView no lo lee.
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const MARCA = '__HASHES__'
// La marca se busca solo fuera de los comentarios.
const LINEA_CON_MARCA = /^(?!#).*__HASHES__.*$/m

/** Contenido de los `<script>` sin `src` que el navegador ejecutaría. */
export function scriptsEnLinea(html) {
  const salida = []
  // Los comentarios van en la misma expresión para saltarlos en orden: un `<script>` comentado no cuenta.
  const re = /<!--[\s\S]*?-->|<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi
  for (const [, atributos, cuerpo] of html.matchAll(re)) {
    if (cuerpo === undefined || /(^|\s)src\s*=/i.test(atributos) || /type\s*=\s*["']application\/(ld\+)?json/i.test(atributos)) continue
    // El navegador normaliza los saltos de línea antes de calcular el hash.
    salida.push(cuerpo.replace(/\r\n?/g, '\n'))
  }
  return salida
}

export const hashCsp = (texto) => `'sha256-${createHash('sha256').update(texto, 'utf8').digest('base64')}'`

export function completarCabeceras(plantilla, htmls) {
  if (!LINEA_CON_MARCA.test(plantilla)) throw new Error(`_headers no tiene la marca ${MARCA}`)
  const hashes = [...new Set(htmls.flatMap(scriptsEnLinea).map(hashCsp))].sort()
  const salida = plantilla.replace(new RegExp(LINEA_CON_MARCA, 'gm'), (l) => l.replaceAll(MARCA, hashes.join(' ')))
  // Cloudflare Pages descarta las líneas de más de 2.000 caracteres sin avisar.
  const larga = salida.split('\n').find((l) => l.length > 2000)
  if (larga) throw new Error(`_headers: línea de ${larga.length} caracteres (máximo 2000)`)
  return salida
}

export function cabeceras() {
  let salida
  return {
    name: 'cabeceras-de-seguridad',
    apply: 'build',
    configResolved(c) { salida = resolve(c.root, c.build.outDir) },
    closeBundle() {
      const ruta = join(salida, '_headers')
      if (!existsSync(ruta)) return
      if (process.env.CAP_BUILD) { rmSync(ruta); return }
      const htmls = readdirSync(salida).filter((f) => f.endsWith('.html')).map((f) => readFileSync(join(salida, f), 'utf8'))
      if (!htmls.length) return // el build falló antes de escribir
      writeFileSync(ruta, completarCabeceras(readFileSync(ruta, 'utf8').replace(/\r\n/g, '\n'), htmls))
    },
  }
}
