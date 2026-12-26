import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import legacy from '@vitejs/plugin-legacy'
import { cabeceras } from './vite.config.cabeceras.js'

// base './' → funciona en Capacitor (assets relativos desde el bundle nativo).
export default defineConfig({
  // La PWA se publica en la RAÍZ de https://app.dist-at.com (Cloudflare Pages, plan 10, 11/10/2026)
  // → base '/'. Hasta 1.44.2 vivía en GitHub Pages bajo /la-union-app/.
  // Para el APK (Capacitor) los assets se sirven desde la raíz del WebView, así
  // que hay que compilar con base relativa './'. Se activa exportando CAP_BUILD=1
  // (ej. `CAP_BUILD=1 npm run build`). Ver GUIA_APK_ANDROID.md.
  base: process.env.CAP_BUILD ? './' : '/',
  // Target de compilación BAJO a propósito: hay tablets Android baratas en uso (Cidea CM915)
  // con WebView Chrome 79 (2019), que NO soporta optional chaining `?.` ni `??` (llegaron en
  // Chrome 80). Con el target por defecto de Vite (Chrome 87+) el bundle NO transpila esa
  // sintaxis y esos equipos arrancan en PANTALLA NEGRA (SyntaxError al parsear). `es2015`
  // transpila `?.`/`??`/etc. y corre en WebViews viejos; el costo es un bundle un poco mayor.
  // Diagnóstico 22/07/2026 por adb logcat en la tablet. NO subir el target sin re-verificar
  // en un WebView viejo. Chrome 79 sí soporta ES modules → carga el bundle MODERNO, por eso
  // `modernPolyfills` de plugin-legacy (abajo) es lo que cubre las APIs de runtime nuevas.
  build: { target: 'es2015' },
  // mqtt.js (telemetría en vivo) espera `global` en el navegador.
  define: { global: 'globalThis' },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // 'prompt': no auto-recarga; mostramos un banner "Actualizar" (UpdatePrompt).
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png', 'oauth.html'],
      manifest: {
        name: 'DisT-At',
        short_name: 'DisT-At',
        description: 'DisT-At — plataforma logística: Vendedor, Repartidor y Administrador.',
        // El manifest es estático. `theme_color` = `--bg-app` del tema por defecto, que desde el
        // 01/10/2026 es Claro (decisión 1 del dueño; mismo hex que index.html y nativeUI.js).
        // `background_color` es el fondo de la pantalla de arranque de la PWA instalada: queda
        // OSCURO a propósito, igual que el splash nativo (decisión 13: splash oscuro siempre, es la
        // marca). Es el `--bg-app` oscuro de index.css.
        theme_color: '#F6F4EE',
        background_color: '#0E0E10',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '.',
        scope: '.',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,csv,woff2}'],
        // Solo en la web (el APK no cambia): la copia para navegadores viejos y las librerías de Excel
        // no se bajan de entrada, sino al usarlas, y quedan guardadas (V-11: eran 4,7 de 7,3 MB).
        ...(process.env.CAP_BUILD ? {} : {
          globIgnores: ['**/*-legacy-*.js', 'assets/xlsx*.js'],
          // El service worker no contesta con la app en `/oauth`: el enlace del correo vuelve al APK por
          // `/oauth.html?code=…` (Pages lo lleva a `/oauth?code=…`) y tiene que llegar la página puente.
          navigateFallbackDenylist: [/^\/oauth(\.html)?(\?|$)/],
          runtimeCaching: [{
            urlPattern: /\/assets\/(xlsx[^/]*|[^/]*-legacy-[^/]*)\.js$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'distat-a-pedido',
              // Los nombres llevan hash: el tope solo saca las versiones viejas.
              expiration: { maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 * 90 },
              cacheableResponse: { statuses: [200] },
            },
          }],
        }),
      },
    }),
    // Solución DEFINITIVA de compatibilidad con WebViews viejos (ver .browserslistrc):
    //  - transpila la sintaxis según el piso (browserslist) Y
    //  - `modernPolyfills` inyecta polyfills de core-js (structuredClone, Array.at,
    //    replaceAll, Object.hasOwn, …) también en el bundle MODERNO, que es el que carga
    //    Chrome 79. Sin esto, `build.target` transpila la sintaxis pero NO las APIs de
    //    runtime nuevas, y esas rompían igual en los equipos viejos.
    //  - genera además un bundle legacy `nomodule` para WebViews sin ES modules.
    legacy({
      modernPolyfills: true,
    }),
    cabeceras(),
  ],
})
