import { useEffect, useMemo } from 'react'
import { sx } from '../../lib/sx'
import { TIPOS_COMPROBANTE } from './novedades'

/**
 * FOTO DEL COMPROBANTE DE LA ENTREGA (plan 55, 06/12/2026). Pedido del usuario: en cada entrega, foto
 * del comprobante de pago o del ticket de entrega, obligatoria. Controlado: `valor` =
 * { fotos: [{ tipo, file }], sinFoto, motivo }.
 *
 * Salida por si la cámara no anda: "No puedo sacar la foto" pide el motivo por escrito, y al guardar se
 * crea una novedad `sin_comprobante` (grave). Así una cámara rota no traba la entrega delante del
 * cliente, pero tampoco pasa desapercibida.
 */
export const COMPROBANTE_VACIO = { fotos: [], sinFoto: false, motivo: '' }
export const MAX_COMPROBANTES = 2
export const comprobanteListo = (v) => !!v && (v.fotos?.length > 0 || (v.sinFoto && String(v.motivo || '').trim().length >= 5))

const campo = sx('width:100%;box-sizing:border-box;min-height:44px;padding:8px 10px;border:1px solid var(--line2);border-radius:10px;background:var(--surface);color:var(--text);font-size:max(14px, var(--piso-entrada))')

export default function ComprobanteEntrega({ valor, onCambio, obligatorio = true }) {
  const v = valor || COMPROBANTE_VACIO
  const set = (k, x) => onCambio({ ...v, [k]: x })
  const previas = useMemo(() => v.fotos.map((f) => ({ ...f, url: URL.createObjectURL(f.file) })), [v.fotos])
  useEffect(() => () => previas.forEach((p) => URL.revokeObjectURL(p.url)), [previas])
  const agregar = (tipo, file) => onCambio({ ...v, sinFoto: false, fotos: [...v.fotos, { tipo, file }].slice(0, MAX_COMPROBANTES) })

  return (
    <div>
      <div style={sx('font-size:12.5px;color:var(--muted);margin-bottom:10px;line-height:1.4')}>
        Sacale una foto al comprobante de pago (transferencia, recibo) o al ticket de entrega firmado.
        {obligatorio ? ' Es obligatoria para cerrar la entrega.' : ' Es opcional.'}
      </div>

      {previas.length > 0 && (
        <div style={sx('display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px')}>
          {previas.map((p, i) => (
            <div key={p.url} style={sx('position:relative;width:96px')}>
              <div style={sx('width:96px;height:96px;border-radius:12px;overflow:hidden;border:1px solid var(--line2)')}>
                <img src={p.url} alt={`Comprobante ${i + 1}`} style={sx('width:100%;height:100%;object-fit:cover')} />
              </div>
              <div style={sx('font-size:11px;color:var(--muted);margin-top:4px;text-align:center')}>
                {TIPOS_COMPROBANTE.find(([k]) => k === p.tipo)?.[1]}
              </div>
              <button type="button" aria-label="Quitar foto" onClick={() => set('fotos', v.fotos.filter((_, j) => j !== i))}
                style={sx('position:absolute;top:4px;right:4px;width:28px;height:28px;border-radius:99px;border:none;background:rgba(0,0,0,.6);color:#fff;font-size:15px;cursor:pointer')}>×</button>
            </div>
          ))}
        </div>
      )}

      {v.fotos.length < MAX_COMPROBANTES && (
        <div style={sx('display:flex;gap:8px')}>
          {TIPOS_COMPROBANTE.map(([tipo, etiqueta]) => (
            <label key={tipo} className="lu-press"
              style={sx('flex:1;display:flex;align-items:center;justify-content:center;gap:6px;min-height:56px;padding:0 10px;border:1px solid var(--primary);border-radius:12px;background:var(--primary-tint);color:var(--deep);font-size:13px;font-weight:700;cursor:pointer;text-align:center')}>
              📷 {etiqueta}
              <input type="file" accept="image/*" capture="environment" style={sx('display:none')}
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) agregar(tipo, f) }} />
            </label>
          ))}
        </div>
      )}

      {obligatorio && v.fotos.length === 0 && (
        v.sinFoto ? (
          <div style={sx('margin-top:12px;padding:10px;border:1px solid var(--danger);border-radius:12px;background:var(--danger-tint)')}>
            <div style={sx('font-size:12.5px;font-weight:700;margin-bottom:6px')}>¿Por qué no podés sacar la foto?</div>
            <textarea value={v.motivo} onChange={(e) => set('motivo', e.target.value.slice(0, 500))} rows={2}
              placeholder="Ej.: la cámara no abre, el cliente no tiene comprobante…" style={{ ...campo, resize: 'vertical' }} />
            <div style={sx('display:flex;justify-content:space-between;align-items:center;margin-top:6px;gap:8px')}>
              <span style={sx('font-size:11px;color:var(--muted)')}>Queda registrado como novedad grave.</span>
              <button type="button" onClick={() => onCambio({ ...v, sinFoto: false, motivo: '' })}
                style={sx('border:none;background:transparent;color:var(--deep);font-size:12px;font-weight:600;cursor:pointer;min-height:36px')}>Volver a la foto</button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => set('sinFoto', true)}
            style={sx('display:block;margin:12px auto 0;border:none;background:transparent;color:var(--muted);font-size:12.5px;text-decoration:underline;cursor:pointer;min-height:40px')}>
            No puedo sacar la foto
          </button>
        )
      )}
    </div>
  )
}
