import { useMemo, useState } from 'react'
import { sx } from '../../lib/sx'
import { hoyStr, hace } from '../../lib/format'
import { btnPrimario, btnSecundario, apagado } from '../../lib/botones'
import { useTenant } from '../../context/TenantContext'
import Overlay from '../../components/Overlay'
import { Chip, EstadoVacio, PildoraEstado } from '../../components/ui'
import { GestIcon, Bajar, Mas, Refrescar } from '../../components/icons'
import PaywallInformes from './PaywallInformes'
import { useModulos } from './useModulos'
import { useInformes } from './useInformes'
import {
  TIPO_LABEL, RANGO_MAX_DIAS, diasEntre, fechaCorta, motivoCorto, nombrePeriodo, opcionesRecientes,
} from './periodos'

/**
 * INFORMES (plan 56, db/118). Menú de gestión para admin, encargado y superadmin.
 *
 *   - Sin el módulo pago → `PaywallInformes` (cartel + WhatsApp a ventas de DisT-At).
 *   - Con el módulo → la cola de la empresa: cada informe con su estado (pendiente / generando /
 *     listo / error), "Descargar PDF" en los listos y "Pedir informe" (quincena, mes, cierre o rango).
 *
 * Los informes los arma la PC servidor (informe-mensual\worker_informes.sh, sin LLM). La quincena y
 * el cierre del mes se encolan solos el 16 y el 1 a las 06:00; acá se pide lo que falte o un rango.
 * La pantalla no inserta ni cambia nada: pide por RPC y lee; la RLS decide qué hay adentro.
 */
const ESTADO = {
  pendiente: { tipo: 'neutro', texto: 'En cola' },
  generando: { tipo: 'info', texto: 'Generando' },
  listo: { tipo: 'ok', texto: 'Listo' },
  error: { tipo: 'error', texto: 'Error' },
}

const ORIGEN = { app: 'pedido desde la app', cli: 'pedido por soporte', cron: 'automático' }

const fmtKb = (b) => (b ? (b >= 1048576 ? `${(b / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.round(b / 1024)} kB`) : null)
const fmtFechaHora = (ts) => {
  const d = new Date(ts)
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export default function InformesView({ onToast }) {
  const { nombreActiva } = useTenant()
  const { modulos, cargando: cargandoMod, error: errorMod, elegir, recargar: recargarMod } = useModulos()
  const habilitado = !!modulos?.informes
  const { lista, cargando, error, enCurso, recargar, solicitar, descargar } = useInformes({ habilitado })
  const [pidiendo, setPidiendo] = useState(false)
  const [bajando, setBajando] = useState(null)

  const marco = sx('flex:1;width:100%;max-width:760px;margin:0 auto;box-sizing:border-box;display:flex;flex-direction:column;gap:var(--sp-3);padding:var(--sp-3) var(--sp-3) var(--sp-6)')

  if (elegir) {
    return <div style={marco}><EstadoVacio icono={<GestIcon k="empresas" size={24} />} titulo="Elegí una empresa" texto="Los informes son de cada empresa: elegí cuál mirar en el selector de arriba." /></div>
  }
  if (cargandoMod) return <div style={marco}><EstadoVacio variante="carga" filas={3} avatar={false} etiqueta="Cargando informes" /></div>
  if (errorMod && !modulos) {
    return <div style={marco}><EstadoVacio variante="error" causa={/fetch|network/i.test(String(errorMod.message)) ? 'red' : 'servidor'} onReintentar={recargarMod} /></div>
  }
  if (!habilitado) return <div style={marco}><PaywallInformes /></div>

  async function bajar(inf) {
    if (bajando) return
    setBajando(inf.id)
    const r = await descargar(inf)
    setBajando(null)
    if (!r.ok) onToast?.(r.mensaje)
  }

  return (
    <div style={marco}>
      <div style={sx('display:flex;flex-wrap:wrap;align-items:center;gap:var(--sp-2) var(--sp-3)')}>
        <div style={sx('flex:1;min-width:200px')}>
          <div style={sx('font-family:var(--font-display);font-weight:600;font-size:var(--fs-lg);color:var(--text)')}>Informes{nombreActiva ? ` · ${nombreActiva}` : ''}</div>
          <div style={sx('font-size:var(--fs-sm);color:var(--muted);line-height:1.4')}>
            La quincena sale sola el día 16 y el cierre del mes el día 1. Si necesitás otro período, pedilo acá.
          </div>
        </div>
        <button type="button" className="lu-press" onClick={recargar} aria-label="Actualizar la lista"
          style={{ ...btnSecundario, ...sx('min-width:46px;display:grid;place-items:center;padding:0') }}>
          <Refrescar size={18} />
        </button>
        <button type="button" className="lu-press" onClick={() => setPidiendo(true)}
          style={{ ...btnPrimario, ...sx('display:inline-flex;align-items:center;gap:var(--sp-2);padding:0 var(--sp-4)') }}>
          <Mas size={16} /> Pedir informe
        </button>
      </div>

      {enCurso && (
        <div role="status" style={sx('font-size:var(--fs-sm);color:var(--info);background:var(--info-tint);border-radius:var(--r-md);padding:var(--sp-2) var(--sp-3);line-height:1.4')}>
          Hay informes en preparación. Tardan unos minutos; la lista se actualiza sola.
        </div>
      )}

      {error && <EstadoVacio variante="error" causa={/fetch|network/i.test(String(error.message)) ? 'red' : 'servidor'} onReintentar={recargar} />}
      {cargando && !error && <EstadoVacio variante="carga" filas={4} avatar={false} etiqueta="Cargando informes" />}
      {!cargando && !error && lista.length === 0 && (
        <EstadoVacio icono={<GestIcon k="informes" size={24} />} titulo="Todavía no hay informes"
          texto="El primero aparece acá cuando termine la quincena. También podés pedir uno ahora."
          accion={{ etiqueta: 'Pedir informe', onClick: () => setPidiendo(true) }} />
      )}

      {lista.length > 0 && (
        <ul style={sx('list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:var(--sp-2)')}>
          {lista.map((inf) => (
            <FilaInforme key={inf.id} inf={inf} bajando={bajando === inf.id} onBajar={() => bajar(inf)} />
          ))}
        </ul>
      )}

      <PedirInforme open={pidiendo} onClose={() => setPidiendo(false)} solicitar={solicitar} onToast={onToast} />
    </div>
  )
}

function FilaInforme({ inf, bajando, onBajar }) {
  const e = ESTADO[inf.estado] || ESTADO.pendiente
  const detalle = inf.estado === 'listo'
    ? [`Listo ${fmtFechaHora(inf.terminado_en || inf.created_at)}`, fmtKb(inf.bytes)].filter(Boolean).join(' · ')
    : inf.estado === 'error'
      ? motivoCorto(inf.error)
      : inf.estado === 'generando'
        ? `Empezó ${hace(inf.iniciado_en) || 'recién'}`
        : new Date(inf.programado_para) > new Date()
          ? `Programado para el ${fmtFechaHora(inf.programado_para)}`
          : `Pedido ${hace(inf.created_at) || 'recién'}`
  return (
    <li style={sx('display:flex;flex-wrap:wrap;align-items:center;gap:var(--sp-2) var(--sp-3);background:var(--surface);border:1px solid var(--line);border-radius:var(--r-lg);padding:var(--sp-3)')}>
      <div style={sx('flex:1;min-width:190px;display:flex;flex-direction:column;gap:4px')}>
        <div style={sx('display:flex;flex-wrap:wrap;align-items:center;gap:6px var(--sp-2)')}>
          <span style={sx('font-weight:600;font-size:var(--fs-md);color:var(--text)')}>{nombrePeriodo(inf)}</span>
          <PildoraEstado tipo={e.tipo}>{e.texto}</PildoraEstado>
        </div>
        <div style={sx('font-size:var(--fs-xs);color:var(--muted);line-height:1.4')}>
          {TIPO_LABEL[inf.tipo] || inf.tipo} · {fechaCorta(inf.desde)} al {fechaCorta(inf.hasta)} · {ORIGEN[inf.origen] || inf.origen}
        </div>
        <div style={{ ...sx('font-size:var(--fs-xs);line-height:1.4'), color: inf.estado === 'error' ? 'var(--danger)' : 'var(--muted)' }}>{detalle}</div>
      </div>
      {inf.estado === 'listo' && inf.ruta_pdf && (
        <button type="button" className="lu-press" onClick={onBajar} disabled={bajando}
          style={{ ...btnPrimario, ...sx('display:inline-flex;align-items:center;justify-content:center;gap:var(--sp-2);padding:0 var(--sp-4)'), ...(bajando ? apagado : null) }}>
          <Bajar size={16} /> {bajando ? 'Bajando…' : 'Descargar PDF'}
        </button>
      )}
    </li>
  )
}

const TIPOS = [
  { k: 'quincena', label: 'Quincena', ayuda: 'Del 1 al 15 o del 16 a fin de mes.' },
  { k: 'mes', label: 'Mes', ayuda: 'El mes completo en un solo informe.' },
  { k: 'cierre', label: 'Cierre', ayuda: 'El mes con la 1.ª y la 2.ª quincena comparadas.' },
  { k: 'rango', label: 'Rango', ayuda: `Cualquier período terminado, de hasta ${RANGO_MAX_DIAS} días.` },
]

function PedirInforme({ open, onClose, solicitar, onToast }) {
  const hoy = hoyStr()
  const [tipo, setTipo] = useState('quincena')
  const [elegido, setElegido] = useState(0)
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState(null)

  const opciones = useMemo(() => (tipo === 'rango' ? [] : opcionesRecientes(tipo === 'quincena' ? 'quincena' : 'mes', 6, hoy)), [tipo, hoy])

  let rango = null
  let aviso = null
  if (tipo === 'rango') {
    if (desde && hasta) {
      if (hasta < desde) aviso = 'La fecha "hasta" tiene que ser igual o posterior a "desde".'
      else if (hasta >= hoy) aviso = 'El rango tiene que terminar antes de hoy.'
      else if (diasEntre(desde, hasta) > RANGO_MAX_DIAS) aviso = `Son ${diasEntre(desde, hasta)} días; el máximo es ${RANGO_MAX_DIAS}.`
      else rango = { desde, hasta }
    }
  } else {
    rango = opciones[elegido] || null
  }

  function cambiarTipo(k) { setTipo(k); setElegido(0); setError(null) }

  async function enviar() {
    if (!rango || enviando) return
    setEnviando(true)
    setError(null)
    const r = await solicitar(tipo, rango.desde, rango.hasta)
    setEnviando(false)
    if (!r.ok) { setError(r.mensaje); return }
    onToast?.('Informe pedido. Tarda unos minutos; te queda en la lista.')
    onClose()
  }

  const inp = sx('width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid var(--line2);border-radius:var(--r-md);background:var(--surface);color:var(--text);font-size:max(15px, var(--piso-entrada))')

  return (
    <Overlay open={open} onClose={onClose} variant="sheet" title="Pedir informe" subtitle="Se arma en el servidor y aparece en la lista"
      footer={(
        <>
          <button type="button" className="lu-press" onClick={onClose} style={{ ...btnSecundario, flex: 1 }}>Cancelar</button>
          <button type="button" className="lu-press" onClick={enviar} disabled={!rango || enviando}
            style={{ ...btnPrimario, flex: 2, ...(!rango || enviando ? apagado : null) }}>
            {enviando ? 'Pidiendo…' : 'Pedir'}
          </button>
        </>
      )}>
      <div style={sx('display:flex;flex-direction:column;gap:var(--sp-3);padding:var(--sp-1) 0 var(--sp-2)')}>
        <div className="lu-chips" role="group" aria-label="Tipo de informe" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', flex: 'none' }}>
          {TIPOS.map((t) => <Chip key={t.k} seleccionado={tipo === t.k} onClick={() => cambiarTipo(t.k)}>{t.label}</Chip>)}
        </div>
        <div style={sx('font-size:var(--fs-sm);color:var(--muted)')}>{TIPOS.find((t) => t.k === tipo)?.ayuda}</div>

        {tipo !== 'rango' && (
          <div role="radiogroup" aria-label="Período" style={sx('display:flex;flex-direction:column;gap:6px')}>
            {opciones.map((o, i) => (
              <label key={o.desde} className="lu-press"
                style={{ ...sx('display:flex;align-items:center;gap:var(--sp-2);min-height:46px;padding:0 var(--sp-3);border-radius:var(--r-md);cursor:pointer;font-size:var(--fs-md)'), border: `1px solid ${elegido === i ? 'var(--primary)' : 'var(--line)'}`, background: elegido === i ? 'var(--surface2)' : 'var(--surface)' }}>
                <input type="radio" name="periodo-informe" checked={elegido === i} onChange={() => setElegido(i)} style={{ width: 18, height: 18, accentColor: 'var(--primary)' }} />
                <span style={sx('flex:1;color:var(--text)')}>{o.etiqueta}</span>
                <span style={sx('font-size:var(--fs-xs);color:var(--muted);font-family:var(--font-mono)')}>{fechaCorta(o.desde).slice(0, 5)}–{fechaCorta(o.hasta).slice(0, 5)}</span>
              </label>
            ))}
          </div>
        )}

        {tipo === 'rango' && (
          <div style={sx('display:grid;grid-template-columns:1fr 1fr;gap:var(--sp-2)')}>
            <label style={sx('display:flex;flex-direction:column;gap:4px;font-size:var(--fs-xs);color:var(--muted)')}>
              Desde
              <input type="date" className="lu-input" value={desde} max={hoy} onChange={(e) => { setDesde(e.target.value); setError(null) }} style={inp} />
            </label>
            <label style={sx('display:flex;flex-direction:column;gap:4px;font-size:var(--fs-xs);color:var(--muted)')}>
              Hasta
              <input type="date" className="lu-input" value={hasta} min={desde || undefined} max={hoy} onChange={(e) => { setHasta(e.target.value); setError(null) }} style={inp} />
            </label>
          </div>
        )}

        {(aviso || error) && (
          <div role="alert" style={sx('font-size:var(--fs-sm);color:var(--danger);background:var(--danger-tint);border-radius:var(--r-md);padding:var(--sp-2) var(--sp-3);line-height:1.4')}>
            {aviso || error}
          </div>
        )}
      </div>
    </Overlay>
  )
}
