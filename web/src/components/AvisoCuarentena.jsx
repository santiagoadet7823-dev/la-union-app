import { useCallback, useEffect, useState } from 'react'
import { sx } from '../lib/sx'
import { cuarentenaMutaciones, EVENTO_ESCRITURA_PERDIDA } from '../services/sync/writeQueue'
import ReintentarEnvio from './ReintentarEnvio'

/**
 * LO QUE LA COLA NO PUDO SUBIR, DICHO EN LA PANTALLA DONDE IMPORTA.
 *
 * 🩸 POR QUÉ EXISTE (11/09/2026). `writeQueue` aísla desde agosto las mutaciones que no van a entrar
 * nunca, y su propio comentario avisa que "no alcanza con aislar: hay que **verlo**". Pero el único
 * lugar que lo mostraba era `EstadoCatalogo` — o sea el catálogo. Una anulación de pedido aislada no
 * aparecía en ningún lado.
 *
 * Y eso es exactamente lo que pasó: el 11/09 una anulación quedó trabada contra el trigger de
 * pedidos ya facturados, la cola se tapó, y **los borrados que venían detrás nunca salieron**. La
 * pantalla decía "Pedido borrado definitivamente" y en el servidor no hubo un solo DELETE. Nadie
 * tenía un número que mirar: el bug duró desde las 17:44 hasta que alguien revisó los logs.
 *
 * 🔴 LO QUE ESTE CARTEL NO HACE ES DESAPARECER SOLO. Se queda hasta que alguien mire qué pasó y
 * decida. Una cola que se cura sola y en silencio sigue siendo una cola que miente, sólo que más
 * rápido — y acá lo que quedó afuera es un pedido de alguien, no un reintento perdido.
 *
 * props: { tabla?: string }  — `tabla` acota el aviso a una sola (p. ej. 'pedidos'); sin ella, todas.
 */
// Reglas de la base con nombre propio (`raise exception`), dichas en palabras.
const EN_PALABRAS = [
  ['zona-ajena', 'Esa zona es de otro vendedor: el cliente no se cambió de zona.'],
  ['cliente-ajeno', 'Ese cliente es de otro vendedor: no se cambió de zona.'],
  ['rastreo-de-alta-no-editable', 'Quién creó el cliente y cuándo no se pueden cambiar.'],
  ['repartidor-solo-gestion', 'El repartidor lo asigna un admin o un encargado: ese cambio no se aplicó.'],
  ['entrega-solo-repartidor', 'Un pedido en reparto lo cambia o lo anula su repartidor, un admin o un encargado: ese cambio no se aplicó.'],
  ['pedido-no-nace-en-reparto', 'Un pedido nuevo entra pendiente y sin repartidor: este no se guardó.'],
  ['pedido-ya-exportado', 'El pedido ya se había descargado al sistema de gestión: esta corrección no se aplicó. Lo que faltaba va en un ticket nuevo; lo demás se corrige en el sistema de gestión.'],
]

export default function AvisoCuarentena({ tabla = null }) {
  const [items, setItems] = useState([])
  const [abierto, setAbierto] = useState(false)
  // Cambios que NO se pudieron ni anotar (almacenamiento lleno, 18/09/2026): no hay cuarentena que
  // leer porque no entraron en ningún lado; se cuentan los eventos desde que la pantalla se abrió.
  const [perdidos, setPerdidos] = useState(0)
  useEffect(() => {
    const onPerdida = () => setPerdidos((n) => n + 1)
    window.addEventListener(EVENTO_ESCRITURA_PERDIDA, onPerdida)
    return () => window.removeEventListener(EVENTO_ESCRITURA_PERDIDA, onPerdida)
  }, [])

  const releer = useCallback(() => {
    cuarentenaMutaciones()
      .then((c) => setItems((c || []).filter((m) => !tabla || m.table === tabla)))
      .catch(() => {})
  }, [tabla])

  useEffect(() => {
    // Es localStorage del dispositivo: no hay a quién suscribirse, se relee cada tanto y al volver
    // a la pestaña. Barato — es leer un array de un storage.
    releer()
    const i = setInterval(releer, 30000)
    document.addEventListener('visibilitychange', releer)
    return () => {
      clearInterval(i)
      document.removeEventListener('visibilitychange', releer)
    }
  }, [releer])

  if (!items.length && !perdidos) return null

  if (!items.length) {
    return (
      <div role="alert" style={sx('margin-bottom:12px;padding:11px 13px;border:1px solid var(--danger);border-radius:var(--r-lg);background:var(--danger-tint);font-size:12.5px;line-height:1.55')}>
        <div style={sx('color:var(--danger);font-weight:700;margin-bottom:3px')}>
          {perdidos === 1 ? 'El último cambio NO se guardó' : `Los últimos ${perdidos} cambios NO se guardaron`}
        </div>
        <div style={sx('color:var(--text)')}>
          El navegador no tiene espacio para anotarlos. Lo que se ve en pantalla <b>no está en la base</b>.
          Recargá la página (F5) y volvé a hacerlos; si vuelve a pasar, borrá los datos del sitio desde el navegador.
        </div>
      </div>
    )
  }

  return (
    <div
      style={sx('margin-bottom:12px;padding:11px 13px;border:1px solid var(--danger);border-radius:var(--r-lg);background:var(--surface);font-size:12.5px;line-height:1.55')}
    >
      <div style={sx('color:var(--danger);font-weight:700;margin-bottom:3px')}>
        {items.length === 1
          ? 'Hay 1 cambio que no se pudo guardar'
          : `Hay ${items.length} cambios que no se pudieron guardar`}
      </div>
      <div style={sx('color:var(--muted)')}>
        Quedaron apartados para que el resto siguiera subiendo. <b>No se perdieron</b>, pero
        tampoco se aplicaron: lo que se ve en pantalla es lo que hay en la base.
      </div>

      <ReintentarEnvio filtro={(m) => !tabla || m.table === tabla} alTerminar={releer} />

      <button
        onClick={() => setAbierto((v) => !v)}
        style={sx('margin-top:6px;padding:0;border:none;background:transparent;color:var(--primary);font-size:12px;font-weight:600;cursor:pointer')}
      >
        {abierto ? 'Ocultar el detalle' : 'Ver qué fue'}
      </button>

      {abierto && (
        <div style={sx('margin-top:7px;padding-top:7px;border-top:1px solid var(--line)')}>
          {items.map((m, i) => (
            <div key={m.op_uid || i} style={sx('font-family:var(--font-mono);font-size:11px;color:var(--muted);padding:3px 0')}>
              <b>{m.op}</b> en <b>{m.table}</b>
              {m.id ? ` · ${String(m.id).slice(0, 8)}…` : ''}
              {/* El motivo es el que guardó `aislar()`: código y mensaje crudos de Postgres. Se
                  muestran tal cual a propósito — quien tiene que entender esto es quien va a poder
                  arreglarlo, y traducirlo a "hubo un problema" le saca justo el dato que sirve. */}
              <div style={sx('color:var(--danger)')}>{m._motivo || 'sin motivo registrado'}</div>
              {/* Debajo del crudo, y no en su lugar: la explicación para quien está en la calle. */}
              {EN_PALABRAS.filter(([clave]) => m._motivo?.includes(clave)).map(([clave, texto]) => (
                <div key={clave} style={sx('font-family:var(--font-body);color:var(--text)')}>{texto}</div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
