// crear-usuario — alta manual de usuarios por un admin / superadmin.
//
// Por qué una Edge Function y no una query desde el front: crear un usuario en
// auth.users requiere la SERVICE_ROLE key (auth.admin.createUser), que NUNCA puede
// vivir en el bundle del cliente. Acá corre server-side con esa key, pero antes
// valida contra el JWT del que llama que sea admin/superadmin ACTIVO — el mismo
// patrón de doble cliente (asUser + admin) que snap-recorridos.
//
// Reglas de escalada (se validan en el servidor, no se confía en el front):
//   - admin: solo crea en SU empresa y solo roles operativos (ni admin ni superadmin, G-10).
//   - superadmin: elige empresa y cualquier rol.
// El alta es SIN confirmación de mail (email_confirm:true): el gate real de esta
// app no es el mail, es la aprobación (rol + activo), que acá ya queda seteada.
//
// El trigger handle_new_user inserta el perfil (rol=null, activo=false) al crearse
// el usuario; después lo actualizamos con el rol/empresa definitivos.
//
// 🩸 CUENTAS SIN EMAIL REAL (29/09/2026, db/78). Supabase Auth exige email o teléfono; se manda
// `usuario` en vez de `email` y se arma `<usuario>@usuarios.dist-at.invalid` — mismo dominio
// reservado (RFC 2606) que ya usa el marcador "Usuario eliminado" de eliminar-usuario, así que no
// hay que confiar en que nadie escriba a esa dirección: nunca se entrega. El login hace el camino
// inverso (AuthContext.signInWithPassword): si lo que se tipeó no tiene `@`, arma el mismo email.
// `usuario` y `email` son EXCLUYENTES: una cuenta entra por una sola puerta.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

// 🩸 'propietario' VIVIÓ ACÁ ENTRE EL 29/07/2026 Y EL 08/08/2026, y se quitó junto con el rol
// entero (db/31). Historia corta: el rol se creó para el dueño de la distribuidora, se le construyó
// pantalla propia y se lo sumó a esta lista para que fuera dable de alta... y nunca lo usó nadie —
// 0 perfiles en la base al día que se borró. El dueño usa `admin`, que ya tenía exactamente los
// mismos permisos de lectura en las 8 policies donde aparecían los dos.
//
// Si alguien lo vuelve a agregar acá sin tocar el CHECK de `perfiles.rol`, el alta revienta con un
// 500 opaco: la función crea el usuario en auth.users, el UPDATE del perfil falla contra el CHECK,
// y el rollback borra la cuenta. Se vería como "no se puede crear el usuario" sin más pista.
//
// 'marketing' (12/08/2026, db/38) SÍ tiene su CHECK puesto — se aplicó contra la base viva ANTES
// de desplegar esta versión, justamente para no caer en ese 500 opaco. Va en ROLES_ADMIN y no solo
// en ROLES_SUPER porque no escala privilegios: es un rol MENOS poderoso que el de quien lo crea
// (una sola pantalla, el catálogo; ni recorridos, ni cartera, ni usuarios).
// Desde el plan 57 (G-10) a los admins los maneja solo el superadmin.
// 'deposito' (db/128), mismo criterio: solo tiene cuenta, el trabajo lo hace en el WMS. Desplegar después de db/128.
const ROLES_ADMIN = ['vendedor', 'repartidor', 'encargado', 'marketing', 'deposito']
const ROLES_SUPER = [...ROLES_ADMIN, 'admin', 'superadmin']
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
// Mismo formato que valida el CHECK de la base (db/78): minúsculas, sin espacios ni `@`.
const USUARIO_RE = /^[a-z0-9._-]{3,30}$/
const DOMINIO_USUARIO = 'usuarios.dist-at.invalid'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'metodo-no-permitido' }, 405)
  try {
    const SB_URL = Deno.env.get('SUPABASE_URL')!
    const ANON = Deno.env.get('SUPABASE_ANON_KEY')!
    const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

    // 1) Identidad y rol del que llama, con SU token (respeta RLS).
    const authHeader = req.headers.get('Authorization') || ''
    const asUser = createClient(SB_URL, ANON, { global: { headers: { Authorization: authHeader } } })
    const { data: ud } = await asUser.auth.getUser()
    const uid = ud?.user?.id
    if (!uid) return json({ error: 'no-auth' }, 401)
    const { data: perfil } = await asUser.from('perfiles').select('id_empresa, rol, activo').eq('id', uid).maybeSingle()
    if (!perfil || !perfil.activo) return json({ error: 'sin-perfil' }, 403)
    const esSuper = perfil.rol === 'superadmin'
    if (!esSuper && perfil.rol !== 'admin') return json({ error: 'sin-permiso' }, 403)

    // Segundo factor (db/124): quien lo activó (y siempre el superadmin) tiene que haberlo verificado en
    // esta sesión. Si no se puede preguntar, se rechaza.
    const { data: falta, error: errFalta } = await asUser.rpc('falta_segundo_factor')
    if (errFalta || typeof falta !== 'boolean') return json({ error: 'no-se-pudo-verificar-segundo-factor' }, 500)
    if (falta) return json({ error: 'requiere-aal2' }, 403)

    // 2) Validación del payload.
    const body = await req.json().catch(() => ({}))
    const usuarioRaw = body.usuario != null ? String(body.usuario).trim().toLowerCase() : ''
    const emailRaw = String(body.email || '').trim().toLowerCase()
    const password = String(body.password || '')
    const nombre = String(body.nombre || '').trim()
    const rol = String(body.rol || '').trim()
    const telefono = body.telefono ? String(body.telefono).trim() : null
    const numero = body.numero != null && body.numero !== '' ? Number(body.numero) : null

    // Una sola puerta de entrada: usuario (sin email real) O email, nunca las dos ni ninguna.
    if (usuarioRaw && emailRaw) return json({ error: 'usuario-o-email' }, 400)
    if (!usuarioRaw && !emailRaw) return json({ error: 'falta-usuario-o-email' }, 400)
    let usuario: string | null = null
    let email: string
    if (usuarioRaw) {
      if (!USUARIO_RE.test(usuarioRaw)) return json({ error: 'usuario-invalido' }, 400)
      usuario = usuarioRaw
      email = `${usuarioRaw}@${DOMINIO_USUARIO}`
    } else {
      if (!EMAIL_RE.test(emailRaw)) return json({ error: 'email-invalido' }, 400)
      email = emailRaw
    }

    if (password.length < 8) return json({ error: 'password-corta' }, 400)
    if (numero != null && !Number.isFinite(numero)) return json({ error: 'codigo-invalido' }, 400)

    // La empresa la MANDA el server, no el front: un admin no puede crear fuera de la suya.
    const idEmpresa = esSuper ? (body.id_empresa || perfil.id_empresa) : perfil.id_empresa
    if (!idEmpresa) return json({ error: 'sin-empresa' }, 400)

    // El rol permitido depende de quién crea: un admin NO puede fabricar otro admin ni un superadmin.
    const rolesPermitidos = esSuper ? ROLES_SUPER : ROLES_ADMIN
    if (!rolesPermitidos.includes(rol)) return json({ error: 'rol-no-permitido' }, 403)

    // 3) Alta con service_role. email_confirm:true = usable ya (sin mail de confirmación).
    // `x-actor`: la base registra quién hizo el alta (db/126). Es el uid ya verificado, no un dato del pedido.
    const admin = createClient(SB_URL, SERVICE, {
      global: { headers: { 'x-actor': uid } },
      auth: { autoRefreshToken: false, persistSession: false },
    })
    const { data: creado, error: errCrear } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: nombre || email },
    })
    if (errCrear || !creado?.user) {
      // 422 = email/dirección sintética ya registrada; se lo devolvemos claro al admin. Con
      // `usuario` el choque es de nombre de usuario, no de "email" — mismo mensaje de fondo,
      // código distinto para que la UI no diga "el email ya existe" de un usuario que no eligió.
      const yaExiste = /already|registered|exists/i.test(errCrear?.message || '')
      const codigo = yaExiste ? (usuario ? 'usuario-ya-existe' : 'email-ya-existe') : (errCrear?.message || 'error-alta')
      return json({ error: codigo }, yaExiste ? 409 : 500)
    }
    const nuevoId = creado.user.id

    // 4) Completar el perfil (el trigger ya creó la fila base). Con service_role, así
    //    no dependemos de que las policies de perfiles permitan el update cruzado.
    const { error: errPerfil } = await admin.from('perfiles').update({
      nombre: nombre || null,
      email,
      usuario,
      rol,
      activo: true,
      id_empresa: idEmpresa,
      numero,
      telefono,
    }).eq('id', nuevoId)
    if (errPerfil) {
      // Rollback: si no pudimos dejar el perfil consistente, borramos el usuario
      // recién creado para no dejar una cuenta huérfana sin rol/empresa.
      await admin.auth.admin.deleteUser(nuevoId).catch(() => {})
      return json({ error: 'error-perfil: ' + errPerfil.message }, 500)
    }

    return json({ ok: true, id: nuevoId, email, usuario, rol, id_empresa: idEmpresa })
  } catch (e) {
    return json({ error: (e as Error)?.message || 'error-inesperado' }, 500)
  }
})
