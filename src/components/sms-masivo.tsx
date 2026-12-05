"use client";

import { ChevronDown, ChevronUp, MessageSquareText, RefreshCw, Save, Send, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { enviarSmsAPedidos, enviarSmsDePrueba, estadoDeLoteSms, type FilaLoteSms, type ResultadoSms } from "@/app/actions";
import { BOTON_SECUNDARIO } from "@/components/pedidos-ui";
import { INPUT_CLASS, PRIMARY_BUTTON_CLASS } from "@/components/ui";
import type { Pedido } from "@/lib/pedidos";
import {
  aTextoSms,
  datosDelPedido,
  esCelularValido,
  etiquetaEstadoSms,
  infoSms,
  normalizarNumero,
  PLANTILLAS_SMS_POR_DEFECTO,
  mensajeFinal,
  resumirLote,
  tiempoEstimado,
  VARIABLES_SMS,
  variablesDesconocidas,
} from "@/lib/sms";
import { getSupabaseBrowser } from "@/lib/supabase/browser";

/** El último envío masivo: si se recarga la página, el panel lo sigue mostrando. */
export const LOTE_SMS = "crm-solubre:sms-lote";

export type LoteGuardado = { lote: string; total: number; fecha: string };

export function leerLoteSms(): LoteGuardado | null {
  try {
    const valor = JSON.parse(window.localStorage.getItem(LOTE_SMS) ?? "null") as LoteGuardado | null;
    return valor?.lote ? valor : null;
  } catch {
    return null;
  }
}

function guardarLote(lote: LoteGuardado | null) {
  try {
    if (lote) window.localStorage.setItem(LOTE_SMS, JSON.stringify(lote));
    else window.localStorage.removeItem(LOTE_SMS);
  } catch {
    /* sin almacenamiento: el panel funciona igual mientras esté abierto */
  }
}

const TANDA = 10;
const AREA_CLASS =
  "w-full rounded-xl border border-[#ddd8c9] bg-[#f9f8f3] px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-amber-500 dark:border-white/10 dark:bg-white/5";

type Plantilla = { id: string | null; nombre: string; texto: string };
type Fase = "armar" | "enviando" | "seguimiento";

function Barra({ valor, total, color = "bg-amber-500" }: { valor: number; total: number; color?: string }) {
  const pct = total ? Math.min(100, Math.round((valor / total) * 100)) : 0;
  return (
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-white/10" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div className={`h-full ${color} transition-all`} style={{ width: `${pct}%` }} />
    </div>
  );
}

/**
 * El mini panel de "Enviar SMS": flota abajo a la derecha, se puede minimizar
 * y sigue mostrando el avance mientras el celular va mandando los mensajes.
 */
export function SmsMasivo({
  workspaceId,
  pedidos,
  loteInicial,
  onClose,
  onNotice,
}: {
  workspaceId: string;
  pedidos: Pedido[];
  /** Un envío que ya estaba en curso: se abre directo en el avance. */
  loteInicial: LoteGuardado | null;
  onClose: () => void;
  onNotice: (mensaje: string) => void;
}) {
  const supabase = getSupabaseBrowser();
  const [fase, setFase] = useState<Fase>(loteInicial ? "seguimiento" : "armar");
  const [minimizado, setMinimizado] = useState(Boolean(loteInicial));

  const [plantillas, setPlantillas] = useState<Plantilla[]>([]);
  const [elegida, setElegida] = useState("");
  const [texto, setTexto] = useState("");
  const [nombreNuevo, setNombreNuevo] = useState("");
  const [guardando, setGuardando] = useState(false);

  const [yaHoy, setYaHoy] = useState<Set<string>>(new Set());
  const [repetir, setRepetir] = useState(false);
  const [numeroPrueba, setNumeroPrueba] = useState("");
  const [probando, setProbando] = useState(false);
  const [confirmo, setConfirmo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [lote, setLote] = useState<LoteGuardado | null>(loteInicial);
  const [hechos, setHechos] = useState(0);
  const [resultados, setResultados] = useState<ResultadoSms[]>([]);
  const [filas, setFilas] = useState<FilaLoteSms[]>([]);
  const [actualizando, setActualizando] = useState(false);
  const [verDetalle, setVerDetalle] = useState(false);

  /* -------------------------------------------------------------- plantillas */

  const cargarPlantillas = useCallback(async () => {
    const { data } = await supabase.from("sms_plantillas").select("id, nombre, texto").eq("workspace_id", workspaceId).order("nombre");
    const lista: Plantilla[] = data?.length
      ? data.map((p) => ({ id: String(p.id), nombre: String(p.nombre), texto: String(p.texto) }))
      : PLANTILLAS_SMS_POR_DEFECTO.map((p) => ({ id: null, ...p }));
    setPlantillas(lista);
    return lista;
  }, [supabase, workspaceId]);

  useEffect(() => {
    if (fase !== "armar") return;
    void Promise.resolve().then(cargarPlantillas).then((lista) => {
      // Propone la plantilla que corresponde al estado de la mayoría.
      const enOficina = pedidos.filter((p) => p.estado === "EN OFICINA").length;
      const sugerida = lista.find((p) => p.nombre.toUpperCase().includes(enOficina > pedidos.length / 2 ? "OFICINA" : "TRANSITO")) ?? lista[0];
      if (sugerida) {
        setElegida((e) => e || sugerida.nombre);
        setTexto((t) => t || sugerida.texto);
      }
    });
  }, [cargarPlantillas, fase, pedidos]);

  // Quién ya recibió un SMS en las últimas 20 horas.
  useEffect(() => {
    if (fase !== "armar" || pedidos.length === 0) return;
    const desde = new Date(Date.now() - 20 * 3600_000).toISOString();
    void supabase
      .from("sms_envios")
      .select("pedido_id")
      .eq("workspace_id", workspaceId)
      .in("pedido_id", pedidos.map((p) => p.id).slice(0, 500))
      .neq("estado", "Failed")
      .gte("created_at", desde)
      .then(({ data }) => setYaHoy(new Set((data ?? []).map((f) => String(f.pedido_id)))));
  }, [fase, pedidos, supabase, workspaceId]);

  const elegir = (nombre: string) => {
    setElegida(nombre);
    const p = plantillas.find((x) => x.nombre === nombre);
    if (p) setTexto(p.texto);
  };

  const guardarPlantilla = async (nombre: string) => {
    const limpio = nombre.trim().toUpperCase().slice(0, 60);
    if (!limpio || !texto.trim()) return;
    setGuardando(true);
    const { error: falla } = await supabase
      .from("sms_plantillas")
      .upsert({ workspace_id: workspaceId, nombre: limpio, texto: texto.trim(), updated_at: new Date().toISOString() }, { onConflict: "workspace_id,nombre" });
    setGuardando(false);
    if (falla) {
      setError(`No se pudo guardar la plantilla: ${falla.message}`);
      return;
    }
    await cargarPlantillas();
    setElegida(limpio);
    setNombreNuevo("");
    onNotice(`Plantilla "${limpio}" guardada.`);
  };

  const borrarPlantilla = async () => {
    const p = plantillas.find((x) => x.nombre === elegida);
    if (!p?.id || !window.confirm(`¿Borrar la plantilla "${p.nombre}"?`)) return;
    const { error: falla } = await supabase.from("sms_plantillas").delete().eq("id", p.id);
    if (falla) {
      setError(`No se pudo borrar: ${falla.message}`);
      return;
    }
    setElegida("");
    await cargarPlantillas();
  };

  /* ---------------------------------------------------------- vista previa */

  const destinatarios = useMemo(
    () =>
      pedidos.map((p) => {
        const celular = normalizarNumero(p.celular);
        const mensaje = mensajeFinal(texto, datosDelPedido(p));
        const motivo = !esCelularValido(celular) ? "Celular no válido" : !repetir && yaHoy.has(p.id) ? "Ya recibió un SMS hoy" : null;
        return { pedido: p, celular, mensaje, motivo };
      }),
    [pedidos, texto, repetir, yaHoy],
  );
  const aEnviar = destinatarios.filter((d) => !d.motivo);
  const omitidos = destinatarios.length - aEnviar.length;
  const masLargo = destinatarios.reduce((largo, d) => (d.mensaje.length > largo.length ? d.mensaje : largo), aTextoSms(texto));
  const info = infoSms(masLargo);
  const desconocidas = variablesDesconocidas(texto);

  const probar = async () => {
    setError(null);
    setProbando(true);
    const r = await enviarSmsDePrueba(numeroPrueba, destinatarios[0]?.mensaje ?? aTextoSms(texto));
    setProbando(false);
    if (r.ok) onNotice(r.mensaje);
    else setError(r.error);
  };

  /* ------------------------------------------------------------------ envío */

  const enviar = async () => {
    setError(null);
    const nuevo: LoteGuardado = { lote: crypto.randomUUID(), total: aEnviar.length, fecha: new Date().toISOString() };
    setLote(nuevo);
    setFase("enviando");
    setHechos(0);
    setResultados([]);
    const ids = aEnviar.map((d) => d.pedido.id);
    const todos: ResultadoSms[] = [];
    for (let i = 0; i < ids.length; i += TANDA) {
      const r = await enviarSmsAPedidos({ lote: nuevo.lote, pedidoIds: ids.slice(i, i + TANDA), plantilla: texto, repetir });
      if (!r.ok) {
        setError(r.error);
        break;
      }
      todos.push(...r.resultados);
      setResultados([...todos]);
      setHechos(Math.min(ids.length, i + TANDA));
      // Si el usuario o la contraseña están mal, no tiene sentido seguir.
      if (r.resultados.length && r.resultados.every((x) => !x.ok && /contraseña/i.test(x.detalle))) {
        setError(r.resultados[0].detalle);
        break;
      }
    }
    const enCola = todos.filter((x) => x.ok).length;
    if (enCola) {
      const guardado = { ...nuevo, total: enCola };
      setLote(guardado);
      guardarLote(guardado);
      onNotice(`${enCola} SMS pasaron al celular. Los irá enviando de a uno.`);
      setFase("seguimiento");
    }
  };

  /* -------------------------------------------------------------- seguimiento */

  const actualizar = useCallback(async () => {
    if (!lote) return;
    setActualizando(true);
    const r = await estadoDeLoteSms(lote.lote);
    setActualizando(false);
    if (r.ok) setFilas(r.filas);
    else setError(r.error);
  }, [lote]);

  const resumen = resumirLote(filas.map((f) => f.estado));

  useEffect(() => {
    if (fase !== "seguimiento" || !lote) return;
    const t0 = window.setTimeout(() => void actualizar(), 0);
    if (resumen.terminado) return () => window.clearTimeout(t0);
    const t = window.setInterval(() => void actualizar(), 60_000);
    return () => {
      window.clearTimeout(t0);
      window.clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fase, lote, resumen.terminado]);

  const cerrar = () => {
    if (fase === "enviando") return;
    if (fase === "seguimiento" && resumen.terminado) guardarLote(null);
    onClose();
  };

  const olvidar = () => {
    guardarLote(null);
    onClose();
  };

  /* ------------------------------------------------------------------ vista */

  const titulo =
    fase === "armar"
      ? `Enviar SMS · ${pedidos.length} pedido(s)`
      : fase === "enviando"
        ? `Pasando al celular ${hechos}/${lote?.total ?? 0}`
        : resumen.terminado
          ? `SMS terminado · ${resumen.salieron}/${resumen.total}`
          : `SMS en curso · ${resumen.salieron}/${resumen.total || lote?.total || 0}`;

  const barraMini =
    fase === "enviando" ? (
      <Barra valor={hechos} total={lote?.total ?? 0} />
    ) : fase === "seguimiento" ? (
      <Barra valor={resumen.salieron + resumen.fallaron} total={resumen.total || lote?.total || 0} color={resumen.terminado ? "bg-emerald-500" : "bg-amber-500"} />
    ) : null;

  return (
    <div
      role="dialog"
      aria-label="Enviar SMS"
      className="fixed right-3 bottom-3 z-40 flex max-h-[88vh] w-[min(460px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-2xl border border-[#ddd8c9] bg-[#f9f8f3] shadow-2xl dark:border-white/10 dark:bg-[#1c1811]"
    >
      <div className="flex items-center gap-2 border-b border-[#ddd8c9] px-4 py-2.5 dark:border-white/10">
        <MessageSquareText className="size-4 shrink-0 text-amber-600" />
        <button type="button" onClick={() => setMinimizado((m) => !m)} className="min-w-0 flex-1 cursor-pointer text-left">
          <p className="truncate text-sm font-semibold">{titulo}</p>
          {minimizado && barraMini && <div className="mt-1.5">{barraMini}</div>}
        </button>
        <button type="button" aria-label={minimizado ? "Agrandar" : "Minimizar"} onClick={() => setMinimizado((m) => !m)} className="cursor-pointer rounded-lg p-1.5 hover:bg-neutral-100 dark:hover:bg-white/10">
          {minimizado ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
        </button>
        <button type="button" aria-label="Cerrar" disabled={fase === "enviando"} onClick={cerrar} className="cursor-pointer rounded-lg p-1.5 hover:bg-neutral-100 disabled:opacity-40 dark:hover:bg-white/10">
          <X className="size-4" />
        </button>
      </div>

      {!minimizado && (
        <div className="space-y-4 overflow-y-auto px-4 py-4 text-sm">
          {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-red-700 dark:bg-red-500/10 dark:text-red-300">{error}</p>}

          {fase === "armar" && (
            <>
              <div className="space-y-1.5">
                <label className="font-medium">Plantilla</label>
                <div className="flex gap-2">
                  <select value={elegida} onChange={(e) => elegir(e.target.value)} className={`${INPUT_CLASS} !py-2 !text-sm`}>
                    <option value="">— Mensaje libre —</option>
                    {plantillas.map((p) => (
                      <option key={p.nombre} value={p.nombre}>
                        {p.nombre}
                      </option>
                    ))}
                  </select>
                  {plantillas.find((p) => p.nombre === elegida)?.id && (
                    <button type="button" title="Borrar plantilla" onClick={() => void borrarPlantilla()} className={BOTON_SECUNDARIO}>
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="font-medium" htmlFor="sms-texto">
                  Mensaje
                </label>
                <textarea id="sms-texto" rows={5} value={texto} onChange={(e) => setTexto(e.target.value)} className={AREA_CLASS} />
                <div className="flex flex-wrap gap-1">
                  {VARIABLES_SMS.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setTexto((t) => `${t}{${v}}`)}
                      className="cursor-pointer rounded-lg border border-[#ddd8c9] px-1.5 py-0.5 text-xs hover:bg-white dark:border-white/10 dark:hover:bg-white/10"
                    >
                      {`{${v}}`}
                    </button>
                  ))}
                </div>
                <div className="pt-1">
                  <Barra valor={info.caracteres} total={info.limite} color={info.partes > 1 ? "bg-red-500" : "bg-emerald-500"} />
                  <p className={`mt-1 text-xs ${info.partes > 1 ? "text-red-600" : "text-neutral-600 dark:text-neutral-400"}`}>
                    {info.caracteres} / {info.limite} caracteres · {info.partes} SMS por cliente (el mensaje más largo)
                    {info.partes > 1 && `. Te pasas por ${info.caracteres - info.limite}: cada cliente recibe ${info.partes} SMS.`}
                  </p>
                  {info.unicode && (
                    <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                      El límite bajó de 160 a 70 por estos caracteres: {info.raros.slice(0, 12).join(" ")}. Quítalos (por ejemplo, los emojis) para usar los 160. Las tildes se quitan solas al enviar.
                    </p>
                  )}
                  {desconocidas.length > 0 && (
                    <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">Estas variables no existen: {desconocidas.join(", ")}.</p>
                  )}
                </div>
                <div className="flex gap-2">
                  <input
                    value={nombreNuevo}
                    onChange={(e) => setNombreNuevo(e.target.value)}
                    placeholder={elegida ? `Guardar como… (o deja vacío para "${elegida}")` : "Nombre para guardar esta plantilla"}
                    className={`${INPUT_CLASS} !py-2 !text-sm`}
                  />
                  <button
                    type="button"
                    disabled={guardando || !texto.trim() || !(nombreNuevo.trim() || elegida)}
                    onClick={() => void guardarPlantilla(nombreNuevo.trim() || elegida)}
                    className={BOTON_SECUNDARIO}
                  >
                    <Save className="size-4" /> Guardar
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="font-medium">Vista previa</p>
                <ul className="max-h-48 space-y-1.5 overflow-y-auto">
                  {destinatarios.slice(0, 30).map((d) => (
                    <li key={d.pedido.id} className={`rounded-xl border px-2.5 py-1.5 text-xs dark:border-white/10 ${d.motivo ? "border-dashed opacity-60" : "border-[#ddd8c9]"}`}>
                      <p className="font-medium">
                        {d.pedido.codigo} · {d.celular || "sin celular"}
                        {d.motivo && <span className="ml-1 text-red-600"> — {d.motivo}</span>}
                      </p>
                      <p className="whitespace-pre-wrap text-neutral-700 dark:text-neutral-300">{d.mensaje}</p>
                    </li>
                  ))}
                </ul>
                {destinatarios.length > 30 && <p className="text-xs text-neutral-500">…y {destinatarios.length - 30} más.</p>}
                {yaHoy.size > 0 && (
                  <label className="flex items-center gap-2 text-xs">
                    <input type="checkbox" checked={repetir} onChange={(e) => setRepetir(e.target.checked)} />
                    Enviar también a los {yaHoy.size} que ya recibieron un SMS hoy
                  </label>
                )}
              </div>

              <div className="space-y-1.5">
                <p className="font-medium">Prueba</p>
                <div className="flex gap-2">
                  <input value={numeroPrueba} onChange={(e) => setNumeroPrueba(e.target.value)} placeholder="Tu celular" inputMode="tel" className={`${INPUT_CLASS} !py-2 !text-sm`} />
                  <button type="button" disabled={probando || !numeroPrueba.trim() || !texto.trim()} onClick={() => void probar()} className={BOTON_SECUNDARIO}>
                    {probando ? "Enviando…" : "Enviar prueba"}
                  </button>
                </div>
              </div>

              <div className="space-y-2 rounded-xl bg-amber-50 p-3 dark:bg-amber-500/10">
                <p>
                  Se envían <b>{aEnviar.length}</b> SMS{omitidos ? ` (se omiten ${omitidos})` : ""}. El celular los manda de a uno con la pausa de la app: con 4 a 5
                  minutos entre cada uno, termina en ~<b>{tiempoEstimado(aEnviar.length)}</b>. Puedes cerrar el CRM: el envío sigue en el celular.
                </p>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={confirmo} onChange={(e) => setConfirmo(e.target.checked)} />
                  Confirmo enviar {aEnviar.length} SMS
                </label>
                <button type="button" disabled={!confirmo || aEnviar.length === 0 || !texto.trim()} onClick={() => void enviar()} className={`${PRIMARY_BUTTON_CLASS} w-full`}>
                  <Send className="size-4" /> Enviar a todos
                </button>
              </div>
            </>
          )}

          {fase === "enviando" && (
            <div className="space-y-2">
              <p>Pasando los mensajes al celular… no cierres esta pestaña hasta que termine.</p>
              <Barra valor={hechos} total={lote?.total ?? 0} />
              <p className="text-xs text-neutral-600 dark:text-neutral-400">
                {hechos} de {lote?.total ?? 0}
              </p>
              {error && (
                <button type="button" onClick={() => setFase("armar")} className={BOTON_SECUNDARIO}>
                  Volver
                </button>
              )}
            </div>
          )}

          {fase === "seguimiento" && (
            <div className="space-y-3">
              <Barra valor={resumen.salieron + resumen.fallaron} total={resumen.total || lote?.total || 0} color={resumen.terminado ? "bg-emerald-500" : "bg-amber-500"} />
              <div className="grid grid-cols-4 gap-2 text-center text-xs">
                <div className="rounded-xl bg-white p-2 dark:bg-white/5">
                  <p className="text-lg font-semibold">{resumen.enCola}</p>En cola
                </div>
                <div className="rounded-xl bg-white p-2 dark:bg-white/5">
                  <p className="text-lg font-semibold">{resumen.salieron}</p>Enviados
                </div>
                <div className="rounded-xl bg-white p-2 dark:bg-white/5">
                  <p className="text-lg font-semibold text-emerald-600">{resumen.entregados}</p>Entregados
                </div>
                <div className="rounded-xl bg-white p-2 dark:bg-white/5">
                  <p className="text-lg font-semibold text-red-600">{resumen.fallaron}</p>Fallaron
                </div>
              </div>
              <p className="text-xs text-neutral-600 dark:text-neutral-400">
                {resumen.terminado
                  ? "✅ Terminado: el celular ya procesó todos los mensajes."
                  : `El celular los va enviando de a uno. Faltan ~${tiempoEstimado(resumen.enCola + 1)}. Se actualiza solo cada minuto.`}
              </p>
              {resultados.some((r) => !r.ok) && (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  No pasaron al celular: {resultados.filter((r) => !r.ok).map((r) => `${r.codigo} (${r.detalle})`).join("; ")}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={actualizando} onClick={() => void actualizar()} className={BOTON_SECUNDARIO}>
                  <RefreshCw className={`size-4 ${actualizando ? "animate-spin" : ""}`} /> Actualizar
                </button>
                <button type="button" onClick={() => setVerDetalle((v) => !v)} className={BOTON_SECUNDARIO}>
                  {verDetalle ? "Ocultar detalle" : "Ver detalle"}
                </button>
                <button type="button" onClick={olvidar} className={BOTON_SECUNDARIO}>
                  Cerrar y olvidar
                </button>
              </div>
              {verDetalle && (
                <ul className="max-h-56 space-y-1 overflow-y-auto text-xs">
                  {filas.map((f, i) => (
                    <li key={`${f.codigo}-${i}`} className="flex justify-between gap-2 rounded-lg bg-white px-2 py-1 dark:bg-white/5">
                      <span>
                        {f.codigo} · {f.celular}
                      </span>
                      <span className={f.estado === "Failed" ? "text-red-600" : f.estado === "Delivered" ? "text-emerald-600" : ""}>
                        {etiquetaEstadoSms(f.estado)}
                        {f.detalle ? ` (${f.detalle})` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
