// Edge Function: pasa a texto lo que la persona le habla al asistente de la app (plan 59, etapa 2).
//
// POST /functions/v1/asistente-voz   (con JWT; NO va en FUNCTIONS_NO_VERIFY_JWT)
//   cuerpo: el audio grabado (audio/webm, audio/mp4 o audio/ogg), hasta 30 s
//   responde: {"texto": "..."} (vacío si no se dijo nada) o {"error": "<código>"}:
//     sin-sesion 401 · sin-permiso 403 · largo 413 · vacio 400 · demasiados 429 · ocupado 503 · fallo 415 o 500
//   `?empresa=<uuid>`: de qué empresa sale el vocabulario. Solo vale para el superadmin.
//
// El audio va al contenedor `voz` de esta PC. No se guarda ni el audio ni el texto.
// Lo que hace está en `atender.mjs` (probado con node) y `texto.mjs`.

import { createClient } from 'jsr:@supabase/supabase-js@2'
import { leerCuerpo } from '../_compartido/cuerpo.ts'
import { crearAtencion } from './atender.mjs'

Deno.serve(crearAtencion({ crearCliente: createClient, leerCuerpo, env: (n: string) => Deno.env.get(n) }))
