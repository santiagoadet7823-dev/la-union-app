import { describe, expect, it } from 'vitest'
import { completarCabeceras, hashCsp, scriptsEnLinea } from '../../vite.config.cabeceras.js'

const html = `<!-- <script>comentado()</script> -->
<script>\r\n  tema()\r\n</script>
<script type="module" crossorigin src="/a.js"></script>
<script nomodule id="x" data-src="/b.js">System.import(x)</script>
<script type="application/ld+json">{}</script>`

describe('cabeceras', () => {
  it('toma solo los scripts en línea que se ejecutan, con los saltos como los ve el navegador', () => {
    expect(scriptsEnLinea(html)).toEqual(['\n  tema()\n', 'System.import(x)'])
  })

  it('completa la política sin tocar los comentarios', () => {
    const r = completarCabeceras("# __HASHES__ lo completa el build\n/*\n  CSP: script-src 'self' __HASHES__\n", [html, html])
    expect(r).toContain('# __HASHES__ lo completa')
    expect(r).toContain(hashCsp('System.import(x)'))
    expect(r.split('\n')[2].match(/sha256-/g)).toHaveLength(2)
  })

  it('corta el build si falta la marca o la línea no entra en Cloudflare', () => {
    expect(() => completarCabeceras('# __HASHES__\n/*\n', [html])).toThrow(/marca/)
    expect(() => completarCabeceras(`  CSP: __HASHES__ ${'x'.repeat(2000)}`, [html])).toThrow(/2000/)
  })
})
