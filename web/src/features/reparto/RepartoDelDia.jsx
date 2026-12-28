import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { sx } from '../../lib/sx'
import { useAuth } from '../../context/AuthContext'
import { useTenant } from '../../context/TenantContext'
import { fmtHora, hoyStr } from '../../lib/format'
import { esFalloDeRed } from '../../lib/erroresAuth'
import usePerfilesEquipo from '../../hooks/usePerfilesEquipo'
import { useEnvioClientesErp } from '../../hooks/useCodigoClienteMin'
import { Chip, Contador, EstadoVacio } from '../../components/ui'
import { Refrescar, SinConexion } from '../../components/icons'
import AvisoCuarentena from '../../components/AvisoCuarentena'
import DetallePedido from '../pedidos/DetallePedido'
import { motivoRetencion } from '../pedidos/exportado'
import { itemsDePedido, pedidoCompleto } from '../pedidos/usePedidos'
import { asignarRepartidorMasivo } from '../repartidor/useEntregas'
import {
  agruparPorZona, cargaPorRepartidor, contarEtapas, diaCorto, elegibleReparto, etapaDe, ETAPAS, faltanAsignar,
} from './etapas'
import useRepartoDelDia from './useRepartoDelDia'
import DiasReparto from './components/DiasReparto'
import ZonaReparto from './components/ZonaReparto'
import BarraAsignar from './components/BarraAsignar'
import { accesoAsistente } from './asistente/acceso'
import Asistente from './asistente/Asistente'
import { sacadosDelDia, textoMotivo } from './asistente/cambios'
import { pasaFiltro } from './asistente/lugares'
import { PildoraFiltro } from './asistente/PanelAsistente'
import useCabeAlLado from './asistente/useCabeAlLado'
import useQuitados from './asistente/useQuitados'
import TarjetaPropuesta from './propuesta/TarjetaPropuesta'
import usePropuesta from './propuesta/usePropuesta'

const DemoAsistente = lazy(() => import('./asistente/DemoAsistente'))

/**
 * REPARTO DEL DÍA (plan 58, paso 2): qué hay que entregar, en qué etapa está y qué falta asignar.
 * No filtra por rol: qué pedidos ve cada uno lo decide `pedidos_sel` en el servidor.
 *
 * props: { onToast, onIrA? }
 */
export default function RepartoDelDia({ onToast, onIrA }) {
  const { user, rol, idEmpresa } = useAuth()
  const { idEmpresaActiva, esTodas } = useTenant()
  const [vista, setVista] = useState('hoy')
  const [fecha, setFecha] = useState(() => hoyStr())
  const [etapa, setEtapa] = useState('')
  const [soloSin, setSoloSin] = useState(false)
  const [abiertas, setAbiertas] = useState(() => new Set())
  const [seleccion, setSeleccion] = useState(() => new Set())
  const [elegido, setElegido] = useState('')
  const [asignando, setAsignando] = useState(false)
  const [detalle, setDetalle] = useState(null) // { pedido, lineas }
  const [abriendo, setAbriendo] = useState(false)
  const turno = useRef(0)
  const [panel, setPanel] = useState(false)
  const [filtroAsis, setFiltroAsis] = useState(null) // { criterios, pueblos, texto }
  const [demo, setDemo] = useState(null) // null = nunca abierta
  const botonAsistente = useRef(null)
  const [refAncho, cabeAlLado, altoArriba] = useCabeAlLado()

  // Mientras se tipea el año, el campo entrega fechas como '0020-…': hasta que sirva, se mira hoy.
  const fechaBuena = /^20\d\d-\d\d-\d\d$/.test(fecha) ? fecha : hoyStr()
  const datos = useRepartoDelDia(vista === 'fecha' ? fechaBuena : vista)
  const { hoy, dia, rango, filas, error, leidoAt } = datos
  const { activo: clientesActivo } = useEnvioClientesErp(idEmpresa)
  const repartidores = useRepartidores()
  const propuesta = usePropuesta({ vista, dia: hoy, leidoAt })

  const puedeAsignar = ['superadmin', 'admin', 'encargado'].includes(rol)
  const todas = filas || []
  const cuentas = contarEtapas(todas)
  const sinRepartidor = faltanAsignar(todas).length
  const retenidos = todas.filter((p) => etapaDe(p) === 'cargado' && ['cliente', 'vendedor'].includes(motivoRetencion(p, { clientesActivo }))).length
  const visibles = todas.filter((p) => (!etapa || etapaDe(p) === etapa) && (!soloSin || (elegibleReparto(p) && !p.id_repartidor))
    && pasaFiltro(p, filtroAsis?.criterios, filtroAsis?.pueblos))
  // Con la demostración no se monta nada del asistente de verdad: ni lee ni escribe.
  const conAsistente = puedeAsignar && !esTodas && accesoAsistente({ rol, encendido: datos.asistente }) === 'real'
  const quitados = useQuitados(idEmpresaActiva, conAsistente, datos.dia, datos.leidoAt)
  const sacados = sacadosDelDia(quitados.filas, todas, datos.dia || hoy)
  const zonas = agruparPorZona(visibles)
  const carga = cargaPorRepartidor(todas, repartidores)
  const nombres = new Map(carga.map((r) => [r.id, r.nombre]))
  // Sólo cuenta lo elegido que se ve con los filtros puestos: nunca se asigna algo escondido.
  const seleccionados = puedeAsignar ? visibles.filter((p) => seleccion.has(p.id) && elegibleReparto(p)) : []
  const cambian = elegido
    ? seleccionados.filter((p) => p.id_repartidor && p.id_repartidor !== (elegido === 'sin' ? null : elegido)).length
    : 0
  const margen = seleccionados.length ? '14rem' : undefined
  const sinSenal = !!error && esFalloDeRed(error)

  function cambiarDia(cambio) {
    cambio()
    setSeleccion(new Set())
    setElegido('')
    setFiltroAsis(null)
  }

  function ponerFiltro(filtro) {
    setFiltroAsis(filtro)
    setEtapa('')
    setSoloSin(false)
  }

  function cerrarPanel() {
    setPanel(false)
    // La hoja ya devuelve el foco sola; el panel de al lado, no.
    if (cabeAlLado) botonAsistente.current?.focus()
  }

  const alternarZona = (id) => setAbiertas((s) => {
    const n = new Set(s)
    if (n.has(id)) n.delete(id)
    else n.add(id)
    return n
  })

  const marcar = (ids, si) => setSeleccion((s) => {
    const n = new Set(s)
    for (const id of ids) {
      if (si) n.add(id)
      else n.delete(id)
    }
    return n
  })

  async function asignar() {
    if (!elegido || !seleccionados.length) return
    setAsignando(true)
    try {
      const idRepartidor = elegido === 'sin' ? null : elegido
      const hechas = await asignarRepartidorMasivo(seleccionados, idRepartidor)
      datos.aplicar(hechas)
      const uno = hechas.length === 1
      const n = `${hechas.length} pedido${uno ? '' : 's'}`
      onToast?.(idRepartidor ? `${n} asignado${uno ? '' : 's'} a ${nombres.get(idRepartidor) || 'el repartidor'}` : `${n} sin repartidor`)
      setSeleccion(new Set())
      setElegido('')
    } catch (e) {
      onToast?.('No se pudo asignar: ' + (e?.message || 'sin conexión'))
    } finally {
      setAsignando(false)
    }
  }

  async function abrir(fila) {
    const mio = ++turno.current // si se toca otro mientras tanto, vale el último
    setAbriendo(true)
    try {
      const [[pedido], lineas] = await Promise.all([
        datos.leerAlDia(async () => [await pedidoCompleto(fila.id)].filter(Boolean)),
        itemsDePedido(fila.id),
      ])
      if (mio !== turno.current) return
      if (pedido) setDetalle({ pedido, lineas })
      else onToast?.('Ese pedido ya no está.')
    } catch (e) {
      if (mio === turno.current) onToast?.('No se pudo abrir el pedido: ' + (esFalloDeRed(e) ? 'sin señal' : e?.message))
    } finally {
      if (mio === turno.current) setAbriendo(false)
    }
  }

  function alAplicado({ accion, pedido }) {
    if (!pedido?.id) return
    if (accion !== 'asignar') { datos.quitar(pedido.id); return }
    datos.aplicar([pedido])
    setDetalle((d) => (d && d.pedido.id === pedido.id ? { ...d, pedido: { ...d.pedido, id_repartidor: pedido.id_repartidor } } : d))
  }

  if (esTodas) {
    return <div style={marco}><EstadoVacio titulo="Elegí una empresa para ver su reparto." /></div>
  }

  return (
    <div ref={refAncho} style={columnas}>
      <div style={marco}>
        <AvisoCuarentena tabla="pedidos" />
        {conAsistente && <AvisoCuarentena tabla="reparto_quitados" />}

        <DiasReparto
          vista={vista}
          fecha={fecha}
          hoy={hoy}
          faltanManana={datos.faltanManana}
          atrasados={datos.atrasados}
          hayAtrasados={!!rango}
          onVista={(v) => cambiarDia(() => setVista(v))}
          onFecha={(f) => cambiarDia(() => setFecha(f))}
        />

        <div style={sx('display:flex;flex-wrap:wrap;gap:var(--sp-2);align-items:center;justify-content:space-between')}>
          <div style={sx('flex:1 1 10rem;min-width:0;font-size:var(--fs-sm);color:var(--muted);line-height:1.45')}>
            <div role="status">
              {error && filas && (
                <span style={sx('color:var(--warning);font-weight:600')}>
                  {sinSenal && <span aria-hidden="true" style={sx('display:inline-block;vertical-align:middle;margin-right:var(--sp-1)')}><SinConexion size={14} /></span>}
                  {sinSenal ? `Sin señal.${puedeAsignar ? ' Podés asignar igual: sube cuando vuelva.' : ''}` : 'No se pudo actualizar.'}
                </span>
              )}
            </div>
            {leidoAt && <div>Actualizado <span style={sx('font-family:var(--font-mono)')}>{fmtHora(leidoAt)}</span></div>}
          </div>
          {puedeAsignar && (
            <button
              ref={botonAsistente}
              type="button"
              className="lu-press"
              aria-expanded={conAsistente ? panel : undefined}
              onClick={() => (conAsistente ? setPanel((v) => !v) : setDemo(true))}
              style={botonBorde}
            >
              Asistente
              {!conAsistente && <span style={marca}>Próximamente</span>}
            </button>
          )}
          <button type="button" className="lu-press" onClick={() => { datos.recargar(); propuesta.recargar() }} style={botonBorde}>
            <span aria-hidden="true" style={sx('display:grid')}><Refrescar size={16} /></span>
            {datos.actualizando ? 'Actualizando…' : 'Actualizar'}
          </button>
        </div>

        {vista === 'atrasados' && rango && (
          <div style={sx('font-size:var(--fs-sm);color:var(--muted)')}>
            {rango.desde === rango.hasta ? `Sin entregar, del ${diaCorto(rango.desde)}.` : `Sin entregar, del ${diaCorto(rango.desde)} al ${diaCorto(rango.hasta)}.`}
          </div>
        )}

        {propuesta.datos && (
          <TarjetaPropuesta
            key={propuesta.clave}
            propuesta={propuesta.datos}
            clave={propuesta.clave}
            idUsuario={user?.id || null}
            filas={filas}
            repartidores={repartidores}
            nombres={nombres}
            aplicar={datos.aplicar}
            leerAlDia={datos.leerAlDia}
            onToast={onToast}
          />
        )}

        {!filas && !error && (
          <EstadoVacio variante="carga" filas={4} avatar={false} lento textoLento={dia ? `Buscando los pedidos del ${diaCorto(dia)}.` : 'Buscando lo que quedó sin entregar.'} />
        )}
        {!filas && error && (
          <EstadoVacio
            variante="error"
            causa={sinSenal ? 'red' : 'servidor'}
            titulo={dia ? `No se pudieron leer los pedidos del ${diaCorto(dia)}.` : 'No se pudo leer lo que quedó sin entregar.'}
            texto={sinSenal ? 'No hay señal. Cuando vuelva, tocá Reintentar.' : error.message || 'El servidor no respondió.'}
            onReintentar={datos.recargar}
          />
        )}
        {filas && !filas.length && (
          <EstadoVacio titulo={dia ? `No hay pedidos para entregar el ${diaCorto(dia)}.` : 'No quedó nada sin entregar de días anteriores.'} />
        )}

        {!!filas?.length && (
          <>
            {/* `min()` para que con letra grande quede una sola columna en vez de salirse. */}
            <div role="group" aria-label="Pedidos por etapa" style={sx('display:grid;grid-template-columns:repeat(auto-fit, minmax(min(9.5rem, 100%), 1fr));gap:var(--sp-2)')}>
              {ETAPAS.filter((e) => !e.soloSiHay || cuentas[e.k] > 0 || etapa === e.k).map((e) => (
                <Contador
                  key={e.k}
                  variante="tarjeta"
                  etiqueta={e.rotulo}
                  valor={cuentas[e.k]}
                  tono={e.tono}
                  activo={etapa === e.k}
                  onClick={() => setEtapa((actual) => (actual === e.k ? '' : e.k))}
                />
              ))}
            </div>

            {retenidos > 0 && (
              <div style={sx('display:flex;flex-wrap:wrap;gap:var(--sp-2);align-items:center;padding:var(--sp-2) var(--sp-3);background:var(--warning-tint);border:1px solid var(--warning);border-radius:var(--r-md);font-size:var(--fs-sm);line-height:1.45')}>
                <span style={sx('flex:1 1 12rem;min-width:0')}>
                  {retenidos === 1
                    ? '1 de los cargados no baja al ERP porque le falta un código.'
                    : `${retenidos} de los cargados no bajan al ERP porque les falta un código.`}
                </span>
                {onIrA && <button type="button" className="lu-press" onClick={() => onIrA('pedidos')} style={botonBorde}>Abrir Pedidos</button>}
              </div>
            )}

            {sinRepartidor > 0 || soloSin ? (
              <div style={sx('display:flex;flex-wrap:wrap;gap:var(--sp-3);align-items:center')}>
                <b style={sx('font-size:var(--fs-lg)')}>{sinRepartidor} sin repartidor</b>
                <Chip seleccionado={soloSin} onClick={() => setSoloSin((v) => !v)}>Ver solo esos</Chip>
              </div>
            ) : (
              <div style={sx('font-size:var(--fs-md);font-weight:600')}>{textoTodosAsignados(todas)}</div>
            )}

            {puedeAsignar && !repartidores.length && !error && (
              <div style={sx('font-size:var(--fs-sm);color:var(--muted)')}>No hay repartidores activos. Se dan de alta en Equipo.</div>
            )}

            {filtroAsis && <PildoraFiltro texto={filtroAsis.texto} onSacar={() => setFiltroAsis(null)} />}

            {zonas.length ? (
              <ul aria-label="Pedidos por zona" style={sx('margin:0;padding:0;list-style:none')}>
                {zonas.map((g) => (
                  <ZonaReparto
                    key={g.id}
                    grupo={g}
                    abierta={abiertas.has(g.id)}
                    onAlternar={() => alternarZona(g.id)}
                    seleccion={seleccion}
                    onMarcar={marcar}
                    onPedido={abrir}
                    nombres={nombres}
                    puedeAsignar={puedeAsignar}
                    conDia={vista === 'atrasados'}
                    margen={margen}
                    sacados={new Map([...sacados].map(([id, q]) => [id, textoMotivo(q.motivo)]))}
                  />
                ))}
              </ul>
            ) : (
              <EstadoVacio titulo="Ningún pedido coincide con los filtros." accion={{ etiqueta: 'Sacar filtros', onClick: () => { setEtapa(''); setSoloSin(false); setFiltroAsis(null) } }} />
            )}

            {seleccionados.length > 0 && (
              <BarraAsignar
                n={seleccionados.length}
                repartidores={repartidores}
                valor={elegido}
                onValor={setElegido}
                onAsignar={asignar}
                asignando={asignando}
                cambian={cambian}
              />
            )}

            {carga.length > 0 && (
              <div>
                <h3 style={sx('margin:0 0 var(--sp-2);font-size:var(--fs-md)')}>{vista === 'atrasados' ? 'Carga' : 'Carga del día'}</h3>
                <ul style={sx('display:flex;flex-wrap:wrap;gap:var(--sp-2);margin:0;padding:0;list-style:none')}>
                  {carga.map((r) => (
                    <li key={r.id} style={sx('display:flex;gap:var(--sp-2);align-items:baseline;max-width:100%;padding:var(--sp-2) var(--sp-3);background:var(--surface);border:1px solid var(--line);border-radius:var(--r-md);font-size:var(--fs-sm)')}>
                      <span style={sx('min-width:0;overflow-wrap:anywhere')}>{r.nombre}{!r.activo && repartidores.length ? ' (no está activo)' : ''}</span>
                      <b style={sx('font-family:var(--font-mono);font-size:var(--fs-md)')}>{r.n}</b>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}

        <div role="status" style={sx('text-align:center;font-size:var(--fs-sm);color:var(--muted)')}>{abriendo ? 'Abriendo…' : ''}</div>

        <DetallePedido
          detalle={detalle}
          rol={rol}
          userId={user?.id || null}
          onCerrar={() => setDetalle(null)}
          onToast={onToast}
          onAplicado={alAplicado}
        />
      </div>

      {conAsistente && (
        <Asistente
          key={idEmpresaActiva}
          abierto={panel}
          onCerrar={cerrarPanel}
          cabe={cabeAlLado}
          arriba={altoArriba}
          onToast={onToast}
          onVerDemo={() => setDemo(true)}
          pantalla={{
            idEmpresa: idEmpresaActiva,
            idUsuario: user?.id || null,
            vista,
            hoy,
            dia,
            rango,
            repartoDesde: datos.repartoDesde,
            filas,
            error,
            visibles,
            seleccionados,
            filtro: filtroAsis,
            repartidores: carga,
            nombres,
            sacados,
            quitados,
            aplicar: datos.aplicar,
            leerAlDia: datos.leerAlDia,
            ponerFiltro,
            sacarFiltros: () => ponerFiltro(null),
            abrirZonas: (ids) => setAbiertas(new Set(ids)),
            tildar: (ids) => setSeleccion(new Set(ids)),
            irADia: (cual, cuando) => cambiarDia(() => { setVista(cual); if (cual === 'fecha') setFecha(cuando) }),
            abrirPedido: abrir,
          }}
        />
      )}
      {demo !== null && (
        <Suspense fallback={null}>
          <DemoAsistente open={demo} onClose={() => setDemo(false)} disponible={conAsistente} />
        </Suspense>
      )}
    </div>
  )
}

function textoTodosAsignados(filas) {
  // Puede quedar sin repartidor algo que ya salió y no se asigna: ahí no se puede decir "todos".
  if (filas.some((p) => !p.id_repartidor)) return 'No queda ninguno por asignar.'
  return filas.length === 1 ? 'El pedido tiene repartidor.' : `Los ${filas.length} pedidos tienen repartidor.`
}

const ultimosRepartidores = new Map() // empresa → última lista que llegó

/** Los repartidores activos. Sin señal el hook del equipo devuelve vacío: se usa la última lista. */
function useRepartidores() {
  const { idEmpresaActiva } = useTenant()
  const equipo = usePerfilesEquipo()
  const activos = useMemo(() => equipo.filter((u) => u.rol === 'repartidor').sort((a, b) => a.nombre.localeCompare(b.nombre)), [equipo])
  // Sin la empresa en las dependencias: al cambiarla, la lista todavía es la de la anterior.
  useEffect(() => { if (activos.length) ultimosRepartidores.set(idEmpresaActiva, activos) }, [activos])
  return activos.length ? activos : ultimosRepartidores.get(idEmpresaActiva) || activos
}

// La lista y, si entra, el asistente al lado.
const columnas = sx('display:flex;align-items:flex-start;width:100%')
const marco = sx('flex:1 1 0;min-width:0;padding:14px;max-width:900px;margin:0 auto;display:flex;flex-direction:column;gap:var(--sp-3)')
const marca = sx('padding:1px var(--sp-2);border:1px solid var(--line);border-radius:var(--r-pill);background:var(--surface2);color:var(--muted);font-size:var(--fs-xs);font-weight:600')
const botonBorde = sx('flex:none;display:flex;align-items:center;justify-content:center;gap:var(--sp-2);min-height:2.75rem;min-width:2.75rem;padding:0 var(--sp-3);border:1px solid var(--line2);border-radius:var(--r-md);background:var(--surface);color:var(--text);font-family:inherit;font-size:var(--fs-sm);font-weight:600;cursor:pointer')
