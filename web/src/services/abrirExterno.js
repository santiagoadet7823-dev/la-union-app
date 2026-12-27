import { isNative } from './platform'

/**
 * Abre un enlace fuera de la app. En la APK va por `@capacitor/browser`: un `window.open` dentro del WebView no sale
 * de la app de forma confiable, y la pestaña del sistema sí le pasa `wa.me` a WhatsApp.
 */
export async function abrirExterno(url) {
  if (isNative()) {
    const { Browser } = await import('@capacitor/browser')
    await Browser.open({ url })
    return
  }
  window.open(url, '_blank', 'noopener')
}
