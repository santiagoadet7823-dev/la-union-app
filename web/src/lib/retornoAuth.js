/**
 * Qué trae la dirección que reabre el APK (`com.launion.app://auth?…`): el error del proveedor o el
 * código PKCE. Cualquier otra cosa se ignora.
 *
 * Los tokens sueltos (`#access_token=…&refresh_token=…`) NO se leen a propósito (V-08): cualquier
 * página o app podía armar ese enlace y dejar el teléfono trabajando en una cuenta ajena. El código
 * PKCE solo se canjea con el verificador que guardó esta misma instalación.
 */
export function leerRetornoAuth(url) {
  const p = new URL(url).searchParams
  return {
    error: p.get('error_description') || p.get('error') || null,
    code: p.get('code') || null,
  }
}
