import { useCallback, useEffect, useState } from 'react'
import { sx } from '../../lib/sx'
import { hoyStr } from '../../lib/format'
import { supabase } from '../../services/supabase'
import { PildoraEstado } from '../../components/ui'
import { fechaCorta } from './periodos'

/**
 * MÓDULOS PAGOS POR EMPRESA (plan 56, db/118; el reparto organizado es de db/132). Solo superadmin,
 * dentro de Empresas.
 *
 * Cobro MANUAL en el MVP: el abono se arregla por fuera y acá se prende o se vence. Cada cambio es
 * una fila de `suscripciones` (la historia queda): "Activar" y "Prueba 30 días" insertan una
 * vigente; "Vencer" pasa la vigente a `vencida`. La base no deja dos vigentes del mismo módulo
 * (índice único parcial), así que el botón de activar solo aparece cuando no hay ninguna.
 *
 * También el número de WhatsApp de VENTAS de DisT-At (`app_config.whatsapp_ventas`): es el que
 * abre el cartel de "no habilitado". Vacío = se usa el teléfono de soporte global.
 *
 * El add-on por vendedor (USD 10, `analisis_vendedor`) solo se cuenta: la pantalla es de un plan
 * aparte.
 *
 * Antes de aplicar db/118 la tabla no existe: el panel lo dice en vez de romper Empresas. Antes de
 * db/132 no existe `empresas.reparto_recorridos` y el reparto organizado no se ofrece.
 */
const panel = sx('background:var(--surface);border:1px solid var(--line);border-radius:16px;box-shadow:var(--shadow);padding:16px')
const inp = sx('min-height:2.75rem;padding:9px 11px;border:1px solid var(--line2);border-radius:10px;background:var(--surface);color:var(--text);font-size:max(14px, var(--piso-entrada));font-family:var(--font-mono)')
const btn = (color = 'var(--text)', borde = 'var(--line2)') => ({ ...sx('min-height:2.75rem;min-width:2.75rem;padding:8px 13px;border-radius:9px;font-size:12px;font-weight:600;cursor:pointer;background:transparent'), border: `1px solid ${borde}`, color })

const sumarDias = (s, n) => { const [a, m, d] = s.split('-').map(Number); const x = new Date(a, m - 1, d + n); return hoyStr(x) }

const ESTADO = {
  activa: { tipo: 'ok', texto: 'Activo' },
  prueba: { tipo: 'info', texto: 'Prueba' },
}

const INFORMES = { k: 'informes', nombre: 'Informes', alVencer: 'el servicio de Informes', consecuencia: 'Dejan de ver y bajar sus informes desde hoy.' }
const REPARTO = { k: 'reparto', nombre: 'Reparto organizado', alVencer: 'el reparto organizado', consecuencia: 'Desde hoy dejan de ver los recorridos y sus paradas.' }

/** De 1 a 12 camiones, o null. Un campo vacío es null y no un cero (regla 54). */
export function recorridosValidos(texto) {
  const t = String(texto ?? '').trim()
  const n = Number(t)
  return /^\d{1,2}$/.test(t) && n >= 1 && n <= 12 ? n : null
}

const SIN_EMPRESAS = [] // fija: de ella depende un efecto

export default function PanelModulos({ empresas = SIN_EMPRESAS, onToast }) {
  const [subs, setSubs] = useState(null) // null = cargando; 'sin-tabla' = falta db/118
  const [ocupado, setOcupado] = useState(null) // 'idEmpresa:modulo'
  const [wa, setWa] = useState('')
  const [waOk, setWaOk] = useState(true)
  const [guardandoWa, setGuardandoWa] = useState(false)
  const [recorridos, setRecorridos] = useState(null) // id → número guardado; null = falta db/132
  const [escritos, setEscritos] = useState({})       // id → lo que hay en el campo sin guardar

  const cargar = useCallback(async () => {
    const hoy = hoyStr()
    const { data, error } = await supabase.from('suscripciones')
      .select('id, id_empresa, modulo, id_perfil, estado, desde, hasta, notas')
      .in('estado', ['activa', 'prueba'])
    if (error) { setSubs('sin-tabla'); return }
    // Vigente = activa|prueba con desde <= hoy y (hasta nulo o >= hoy). La misma regla que
    // `empresa_tiene_modulo` en la base; las que vencieron por fecha se muestran como vencidas.
    setSubs((data || []).map((s) => ({ ...s, vigente: s.desde <= hoy && (!s.hasta || s.hasta >= hoy) })))
  }, [])

  useEffect(() => { cargar() }, [cargar])
  useEffect(() => {
    supabase.from('app_config').select('whatsapp_ventas').maybeSingle().then(({ data, error }) => {
      if (error) { setWaOk(false); return }
      setWa(data?.whatsapp_ventas || '')
    })
  }, [])
  // Aparte: sin la columna, el resto del panel tiene que andar igual.
  useEffect(() => {
    supabase.from('empresas').select('id, reparto_recorridos').then(({ data, error }) => {
      if (!error) setRecorridos(Object.fromEntries((data || []).map((e) => [e.id, e.reparto_recorridos])))
    })
  }, [empresas])

  async function guardarWa() {
    const limpio = wa.replace(/\D/g, '')
    if (limpio && limpio.length < 10) { onToast?.('El número va con país y característica, p. ej. 5493871234567'); return }
    setGuardandoWa(true)
    const { error } = await supabase.from('app_config').update({ whatsapp_ventas: limpio || null, updated_at: new Date().toISOString() }).eq('id', true)
    setGuardandoWa(false)
    if (!error) setWa(limpio)
    onToast?.(error ? 'Error: ' + (error.message === 'requiere-aal2' ? error.hint : error.message) : 'WhatsApp de ventas guardado')
  }

  async function activar(emp, modulo, prueba) {
    setOcupado(`${emp.id}:${modulo.k}`)
    const hoy = hoyStr()
    const { error } = await supabase.from('suscripciones').insert({
      id_empresa: emp.id, modulo: modulo.k, estado: prueba ? 'prueba' : 'activa', desde: hoy,
      hasta: prueba ? sumarDias(hoy, 30) : null, notas: prueba ? 'Prueba de 30 días' : 'Activado desde Empresas',
    })
    setOcupado(null)
    onToast?.(error ? 'Error: ' + error.message : `${modulo.nombre} ${prueba ? 'en prueba por 30 días' : 'activado'} para ${emp.nombre}`)
    cargar()
  }

  async function vencer(emp, modulo, s) {
    if (!window.confirm(`¿Vencer ${modulo.alVencer} de ${emp.nombre}? ${modulo.consecuencia}`)) return
    setOcupado(`${emp.id}:${modulo.k}`)
    const hoy = hoyStr()
    const { error } = await supabase.from('suscripciones')
      .update({ estado: 'vencida', hasta: s.desde > hoy ? s.desde : hoy, updated_at: new Date().toISOString() })
      .eq('id', s.id)
    setOcupado(null)
    onToast?.(error ? 'Error: ' + error.message : `${modulo.nombre} vencido para ${emp.nombre}`)
    cargar()
  }

  async function guardarRecorridos(emp) {
    const n = recorridosValidos(escritos[emp.id])
    if (n === null) return
    setOcupado(`${emp.id}:recorridos`)
    const { data, error } = await supabase.from('empresas').update({ reparto_recorridos: n }).eq('id', emp.id).select('id')
    setOcupado(null)
    // Sin permiso, la base no da error: no cambia ninguna fila.
    if (error || !data?.length) { onToast?.('Error: ' + (error?.message || 'no se pudo guardar')); return }
    setRecorridos((r) => ({ ...r, [emp.id]: n }))
    setEscritos((e) => ({ ...e, [emp.id]: undefined }))
    onToast?.(`${emp.nombre}: ${n === 1 ? '1 recorrido' : `${n} recorridos`} desde la próxima propuesta`)
  }

  const modulos = recorridos ? [INFORMES, REPARTO] : [INFORMES]

  return (
    <div style={panel}>
      <div style={sx('font-family:var(--font-display);font-weight:600;font-size:17px')}>Módulos pagos</div>
      <div style={sx('font-size:12px;color:var(--muted);margin:2px 0 14px')}>
        {recorridos
          ? 'Informes y reparto organizado, por empresa. Se cobran por fuera; acá se activan o se vencen. Sin el módulo, se ofrece con el botón de WhatsApp de abajo. El reparto organizado lo ven el superadmin y quien tenga el permiso.'
          : 'Informes quincenales y mensuales por empresa. Se cobra por fuera; acá se activa o se vence. Sin el módulo, admin y encargado ven un cartel con el botón de WhatsApp de abajo.'}
      </div>

      {subs === 'sin-tabla' ? (
        <div style={sx('font-size:12px;color:var(--warning);background:var(--warning-tint);border-radius:10px;padding:10px 12px')}>
          Falta aplicar la migración db/118 (informes y módulos) en la base.
        </div>
      ) : (
        <>
          <div style={sx('display:flex;flex-wrap:wrap;align-items:flex-end;gap:10px;margin-bottom:14px')}>
            <label>
              <div style={sx('font-size:11px;color:var(--faint);margin-bottom:4px')}>WhatsApp de ventas de DisT-At</div>
              <input type="tel" value={wa} disabled={!waOk} placeholder="5493871234567" onChange={(e) => setWa(e.target.value)} style={{ ...inp, width: 200, maxWidth: '100%' }} className="lu-input" />
            </label>
            <button type="button" disabled={guardandoWa || !waOk} onClick={guardarWa} style={btn()}>
              {guardandoWa ? 'Guardando…' : 'Guardar número'}
            </button>
            <span style={sx('font-size:11px;color:var(--muted);flex:1;min-width:180px')}>Solo dígitos, con país. Vacío = el teléfono de soporte global.</span>
          </div>

          {subs === null ? (
            <div style={sx('padding:16px;text-align:center;color:var(--faint);font-family:var(--font-mono);font-size:12px')}>Cargando…</div>
          ) : (
            <div style={sx('display:flex;flex-direction:column')}>
              {empresas.map((emp) => (
                <FilaEmpresa
                  key={emp.id}
                  emp={emp}
                  modulos={modulos}
                  subs={subs}
                  ocupado={ocupado}
                  onActivar={activar}
                  onVencer={vencer}
                  guardado={recorridos?.[emp.id]}
                  escrito={escritos[emp.id]}
                  onEscribir={(texto) => setEscritos((e) => ({ ...e, [emp.id]: texto }))}
                  onGuardar={() => guardarRecorridos(emp)}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

export function FilaEmpresa({ emp, modulos, subs, ocupado, onActivar, onVencer, guardado, escrito, onEscribir, onGuardar }) {
  const addon = subs.filter((x) => x.id_empresa === emp.id && x.modulo === 'analisis_vendedor' && x.vigente).length
  const texto = escrito ?? String(guardado ?? '')
  const valido = recorridosValidos(texto)
  return (
    <div role="group" aria-label={emp.nombre} style={sx('display:flex;flex-direction:column;gap:8px;padding:10px 4px;border-top:1px solid var(--line)')}>
      <span style={sx('font-weight:600;font-size:13px;overflow-wrap:anywhere')}>{emp.nombre}</span>
      {modulos.map((modulo) => {
        const s = subs.find((x) => x.id_empresa === emp.id && x.modulo === modulo.k)
        const est = s?.vigente ? ESTADO[s.estado] : null
        const trabado = ocupado === `${emp.id}:${modulo.k}`
        return (
          <div key={modulo.k} style={sx('display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px')}>
            <span style={sx('display:flex;flex-direction:column;align-items:flex-start;gap:2px;flex:1 1 12rem;min-width:0')}>
              {est
                ? <PildoraEstado tipo={est.tipo}>{modulo.nombre} · {est.texto}</PildoraEstado>
                : <PildoraEstado tipo="neutro">{modulo.nombre} · {s ? 'Vencido' : 'Sin servicio'}</PildoraEstado>}
              {s && (
                <span style={sx('font-size:11px;color:var(--muted);font-family:var(--font-mono)')}>
                  desde {fechaCorta(s.desde)}{s.hasta ? ` · hasta ${fechaCorta(s.hasta)}` : ''}
                </span>
              )}
            </span>
            {modulo.k === 'informes' && addon > 0 && <span style={sx('font-size:11px;color:var(--muted)')}>Análisis por vendedor: {addon}</span>}
            <span style={sx('display:flex;gap:6px;flex-wrap:wrap')}>
              {s ? (
                <button type="button" disabled={trabado} onClick={() => onVencer(emp, modulo, s)} style={btn('var(--danger)', 'var(--danger)')}>
                  Vencer<span className="lu-sr"> {modulo.nombre} de {emp.nombre}</span>
                </button>
              ) : (
                <>
                  <button type="button" disabled={trabado} onClick={() => onActivar(emp, modulo, false)} style={btn('var(--success)', 'var(--success)')}>
                    Activar<span className="lu-sr"> {modulo.nombre} de {emp.nombre}</span>
                  </button>
                  <button type="button" disabled={trabado} onClick={() => onActivar(emp, modulo, true)} style={btn()}>
                    Prueba 30 días<span className="lu-sr"> de {modulo.nombre} de {emp.nombre}</span>
                  </button>
                </>
              )}
            </span>
          </div>
        )
      })}
      {modulos.some((m) => m.k === 'reparto') && guardado != null && (
        <div style={sx('display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px')}>
          <label style={sx('display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:12px;color:var(--muted)')}>
            Recorridos por día (camiones)
            <input
              type="number" min="1" max="12" step="1" inputMode="numeric"
              value={texto}
              aria-invalid={valido === null}
              onChange={(e) => onEscribir(e.target.value)}
              className="lu-input" style={{ ...inp, width: '5.5rem' }}
            />
          </label>
          {valido !== guardado && (
            <>
              <button type="button" disabled={valido === null || ocupado === `${emp.id}:recorridos`} onClick={onGuardar} style={{ ...btn(), ...(valido === null ? { opacity: 0.55, cursor: 'not-allowed' } : null) }}>
                Guardar recorridos<span className="lu-sr"> de {emp.nombre}</span>
              </button>
              {valido === null && <span role="status" style={sx('font-size:11px;color:var(--warning)')}>Va un número de 1 a 12. Hasta entonces queda {guardado}.</span>}
            </>
          )}
        </div>
      )}
    </div>
  )
}
