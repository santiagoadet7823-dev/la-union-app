/**
 * El servidor corta por CONEXIÓN después de 30 intentos en 5 minutos (G-02, 26/12/2026): le puede tocar a
 * quien no se equivocó nunca. Auth lo manda en inglés, "Request rate limit reached".
 *
 * Acepta el error de supabase-js o solo su mensaje. No reconoce a propósito el tope de correos
 * (`over_email_send_rate_limit`): ese solo aparece si la cuenta existe, y mostrarlo la delataría.
 */
export const esLimiteDeIntentos = (error) =>
  error?.code === 'over_request_rate_limit' || /request rate limit/i.test(typeof error === 'string' ? error : error?.message || '')

export const TEXTO_LIMITE = 'Demasiados intentos desde esta conexión. Esperá unos minutos y volvé a probar.'
