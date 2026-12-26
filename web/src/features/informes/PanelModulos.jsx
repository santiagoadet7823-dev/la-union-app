import { useCallback, useEffect, useState } from 'react'
import { sx } from '../../lib/sx'
import { hoyStr } from '../../lib/format'
import { supabase } from '../../services/supabase'
import { PildoraEstado } from '../../components/ui'
import { fechaCorta } from './periodos'

/**
 * MÓDULOS PAGOS POR EMPRESA (plan 56, db/118). Solo superadmin, dentro de Empresas.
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
 * Antes de aplicar db/118 la tabla no existe: el panel lo dice en vez de romper Empresas.
 */
const panel = sx('background:var(--surface);border:1px solid var(--line);border-radius:16px;box-shadow:var(--shadow);padding:16px')
const inp = sx('padding:9px 11px;border:1px solid var(--line2);border-radius:10px;background:var(--surface);color:var(--text);font-size:max(14px, var(--piso-entrada));font-family:var(--font-mono)')
const btn = (color = 'var(--text)', borde = 'var(--line2)') => ({ ...sx('padding:8px 13px;border-radius:9px;font-size:12px;font-weight:600;cursor:pointer;background:transparent'), border: `1px solid ${borde}`, color })

const sumarDias = (s, n) => { const [a, m, d] = s.split('-').map(Number); const x = new Date(a, m - 1, d + n); return hoyStr(x) }

const ESTADO = {
  activa: { tipo: 'ok', texto: 'Activo' },
  prueba: { tipo: 'info', texto: 'Prueba' },
}

export default function PanelModulos({ empresas = [], onToast }) {
  const [subs, setSubs] = useState(null) // null = cargando; 'sin-tabla' = falta db/118
  const [ocupado, setOcupado] = useState(null)
  const [wa, setWa] = useState('')
  const [waOk, setWaOk] = useState(true)
  const [guardandoWa, setGuardandoWa] = useState(false)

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

  async function guardarWa() {
    const limpio = wa.replace(/\D/g, '')
    if (limpio && limpio.length < 10) { onToast?.('El número va con país y característica, p. ej. 5493871234567'); return }
    setGuardandoWa(true)
    const { error } = await supabase.from('app_config').update({ whatsapp_ventas: limpio || null, updated_at: new Date().toISOString() }).eq('id', true)
    setGuardandoWa(false)
    if (!error) setWa(limpio)
    onToast?.(error ? 'Error: ' + (error.message === 'requiere-aal2' ? error.hint : error.message) : 'WhatsApp de ventas guardado')
  }

  async function activar(emp, prueba) {
    setOcupado(emp.id)
    const hoy = hoyStr()
    const { error } = await supabase.from('suscripciones').insert({
      id_empresa: emp.id, modulo: 'informes', estado: prueba ? 'prueba' : 'activa', desde: hoy,
      hasta: prueba ? sumarDias(hoy, 30) : null, notas: prueba ? 'Prueba de 30 días' : 'Activado desde Empresas',
    })
    setOcupado(null)
    onToast?.(error ? 'Error: ' + error.message : `Informes ${prueba ? 'en prueba por 30 días' : 'activado'} para ${emp.nombre}`)
    cargar()
  }

  async function vencer(emp, s) {
    if (!window.confirm(`¿Vencer el servicio de Informes de ${emp.nombre}? Dejan de ver y bajar sus informes desde hoy.`)) return
    setOcupado(emp.id)
    const hoy = hoyStr()
    const { error } = await supabase.from('suscripciones')
      .update({ estado: 'vencida', hasta: s.desde > hoy ? s.desde : hoy, updated_at: new Date().toISOString() })
      .eq('id', s.id)
    setOcupado(null)
    onToast?.(error ? 'Error: ' + error.message : `Informes vencido para ${emp.nombre}`)
    cargar()
  }

  return (
    <div style={panel}>
      <div style={sx('font-family:var(--font-display);font-weight:600;font-size:17px')}>Módulos pagos</div>
      <div style={sx('font-size:12px;color:var(--muted);margin:2px 0 14px')}>
        Informes quincenales y mensuales por empresa. Se cobra por fuera; acá se activa o se vence. Sin el
        módulo, admin y encargado ven un cartel con el botón de WhatsApp de abajo.
      </div>

      {subs === 'sin-tabla' ? (
        <div style={sx('font-size:12px;color:var(--warning);background:var(--warning-tint);border-radius:10px;padding:10px 12px')}>
          Falta aplicar la migración db/118 (informes y módulos) en la base.
        </div>
      ) : (
        <>
          <div style={sx('display:flex;flex-wrap:wrap;align-items:flex-end;gap:10px;margin-bottom:14px')}>
            <div>
              <div style={sx('font-size:11px;color:var(--faint);margin-bottom:4px')}>WhatsApp de ventas de DisT-At</div>
              <input type="tel" value={wa} disabled={!waOk} placeholder="5493871234567" onChange={(e) => setWa(e.target.value)} style={{ ...inp, width: 200 }} className="lu-input" />
            </div>
            <button type="button" disabled={guardandoWa || !waOk} onClick={guardarWa} style={btn()}>
              {guardandoWa ? 'Guardando…' : 'Guardar número'}
            </button>
            <span style={sx('font-size:11px;color:var(--muted);flex:1;min-width:180px')}>Solo dígitos, con país. Vacío = el teléfono de soporte global.</span>
          </div>

          {subs === null ? (
            <div style={sx('padding:16px;text-align:center;color:var(--faint);font-family:var(--font-mono);font-size:12px')}>Cargando…</div>
          ) : (
            <div style={sx('display:flex;flex-direction:column')}>
              {empresas.map((emp) => {
                const s = subs.find((x) => x.id_empresa === emp.id && x.modulo === 'informes')
                const addon = subs.filter((x) => x.id_empresa === emp.id && x.modulo === 'analisis_vendedor' && x.vigente).length
                const vigente = s?.vigente
                const est = vigente ? ESTADO[s.estado] : null
                return (
                  <div key={emp.id} style={sx('display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:10px 4px;border-top:1px solid var(--line)')}>
                    <span style={sx('font-weight:600;font-size:13px;flex:1;min-width:140px')}>{emp.nombre}</span>
                    <span style={sx('display:flex;flex-direction:column;align-items:flex-start;gap:2px;min-width:160px')}>
                      {est
                        ? <PildoraEstado tipo={est.tipo}>Informes · {est.texto}</PildoraEstado>
                        : <PildoraEstado tipo="neutro">Informes · {s ? 'Vencido' : 'Sin servicio'}</PildoraEstado>}
                      {s && (
                        <span style={sx('font-size:11px;color:var(--muted);font-family:var(--font-mono)')}>
                          desde {fechaCorta(s.desde)}{s.hasta ? ` · hasta ${fechaCorta(s.hasta)}` : ''}
                        </span>
                      )}
                    </span>
                    {addon > 0 && <span style={sx('font-size:11px;color:var(--muted)')}>Análisis por vendedor: {addon}</span>}
                    <span style={sx('display:flex;gap:6px;flex-wrap:wrap')}>
                      {s ? (
                        <button type="button" disabled={ocupado === emp.id} onClick={() => vencer(emp, s)} style={btn('var(--danger)', 'var(--danger)')}>Vencer</button>
                      ) : (
                        <>
                          <button type="button" disabled={ocupado === emp.id} onClick={() => activar(emp, false)} style={btn('var(--success)', 'var(--success)')}>Activar</button>
                          <button type="button" disabled={ocupado === emp.id} onClick={() => activar(emp, true)} style={btn()}>Prueba 30 días</button>
                        </>
                      )}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}
    </div>
  )
}
