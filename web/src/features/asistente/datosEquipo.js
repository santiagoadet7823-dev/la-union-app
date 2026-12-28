/**
 * LO QUE LEEN LAS CONSULTAS DEL EQUIPO (plan 59 §14, parte 3) y el historial de la ventana. Sólo
 * lectura, con las reglas de datosConsultas.js. Las funciones `asistente_*` son las de db/134.
 */
import { sumarDias } from '../../lib/comparar'
import { supabase } from '../../services/supabase'
import { inicioEnSalta } from '../reparto/etapas'
import { leer, rango, todas } from './datosConsultas'

const conPersona = (idEmpresa, { desde, hasta, persona }) => ({ ...rango(idEmpresa, desde, hasta), p_persona: persona || null })

/** El último punto de hoy de cada persona, como en la pantalla Equipo. */
export const ultimoPunto = (idEmpresa, dia) => leer(supabase.rpc('ultimo_punto_equipo', { p_empresa: idEmpresa, p_desde: inicioEnSalta(dia) }))

const DE_UN_AVISO = 'id, id_usuario, tipo, desde'
const avisosDe = (idEmpresa) => supabase.from('alertas_equipo').select(DE_UN_AVISO).eq('id_empresa', idEmpresa)

export const alertasAbiertas = (idEmpresa) => todas(() => avisosDe(idEmpresa).is('resuelta_ts', null).order('desde').order('id'))

export const alertasEntre = (idEmpresa, desde, hasta) => todas(
  () => avisosDe(idEmpresa).gte('desde', inicioEnSalta(desde)).lt('desde', inicioEnSalta(sumarDias(hasta, 1))).order('desde').order('id'),
)

export const rendimiento = (idEmpresa, pedido) => leer(supabase.rpc('asistente_rendimiento', conPersona(idEmpresa, pedido)))

export const controlVisitas = (idEmpresa, pedido) => leer(supabase.rpc('asistente_control_visitas', conPersona(idEmpresa, pedido)))

export const zonas = (idEmpresa) => leer(supabase.rpc('asistente_zonas', { p_empresa: idEmpresa }))

export const entregas = (idEmpresa, pedido) => leer(supabase.rpc('asistente_entregas', conPersona(idEmpresa, pedido)))

export const incidentes = (idEmpresa, pedido) => leer(
  supabase.rpc('asistente_incidentes', { ...conPersona(idEmpresa, pedido), p_solo_graves: !!pedido.soloGraves }),
)

/** Lo que escribió o dijo esa persona en esa empresa. La RLS deja ver más (admin, superadmin): va el filtro. */
export const historial = (idEmpresa, idUsuario, desde) => leer(
  supabase.from('asistente_registro').select('frase, creado_ts')
    .eq('id_empresa', idEmpresa).eq('id_usuario', idUsuario).in('origen', ['texto', 'voz'])
    .not('frase', 'is', null).neq('frase', '').gte('creado_ts', desde)
    .order('creado_ts', { ascending: false }).limit(300),
)
