"use client";

import { Check, ImagePlus, Loader2, Plus, Search, Trash2, Undo2, X } from "lucide-react";
import { type ClipboardEvent, type KeyboardEvent, useCallback, useEffect, useState } from "react";

import {
  borrarPago,
  leerComprobante,
  pagosDelPedido,
  registrarPago,
  revisarPago,
  revisionDePagos,
  verificarOperacion,
  type PagoConAviso,
} from "@/app/actions";
import { BOTON_SECUNDARIO } from "@/components/pedidos-ui";
import { INPUT_CLASS, Modal, PRIMARY_BUTTON_CLASS } from "@/components/ui";
import {
  COLOR_ESTADO_PAGO,
  ETIQUETA_ESTADO_PAGO,
  ETIQUETA_METODO,
  METODOS_PAGO,
  describirAviso,
  esDeLaEmpresa,
  faltaPagar,
  totalPagado,
  type PagoRecibido,
} from "@/lib/pagos";
import { aLocalDeLima, momentoDeLima } from "@/lib/pedidos";

const soles = (n: number) => `S/ ${Number(n).toFixed(2)}`;
const cuando = (iso: string | null, timezone = "America/Lima") =>
  iso ? new Date(iso).toLocaleString("es-PE", { timeZone: timezone, dateStyle: "short", timeStyle: "short" }) : "—";

/** Enter adentro de la ficha no tiene que guardar el pedido entero. */
const sinEnter = (e: KeyboardEvent) => {
  if (e.key === "Enter") e.preventDefault();
};

/** La captura achicada a JPEG (máx. 1600 px): viaja liviana y no se guarda en ningún lado. */
async function aBase64(archivo: Blob): Promise<{ base64: string; mime: string }> {
  const url = URL.createObjectURL(archivo);
  try {
    const img = await new Promise<HTMLImageElement>((ok, mal) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => mal(new Error("No se pudo abrir la imagen."));
      i.src = url;
    });
    const escala = Math.min(1, 1600 / Math.max(img.width, img.height));
    const lienzo = document.createElement("canvas");
    lienzo.width = Math.round(img.width * escala);
    lienzo.height = Math.round(img.height * escala);
    lienzo.getContext("2d")?.drawImage(img, 0, 0, lienzo.width, lienzo.height);
    const dataUrl = lienzo.toDataURL("image/jpeg", 0.85);
    return { base64: dataUrl.split(",")[1] ?? "", mime: "image/jpeg" };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function ChipEstado({ pago }: { pago: PagoConAviso }) {
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${COLOR_ESTADO_PAGO[pago.estado]}`}>{ETIQUETA_ESTADO_PAGO[pago.estado]}</span>;
}

/** Un pago con todo lo que se sabe de él. */
function FichaDePago({ pago, timezone, children }: { pago: PagoConAviso; timezone: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-3 text-xs dark:border-white/10 dark:bg-white/5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{soles(pago.monto)}</span>
        <span>{ETIQUETA_METODO[pago.metodo]}</span>
        <span className="font-mono">N° {pago.numero_operacion}</span>
        <ChipEstado pago={pago} />
      </div>
      <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-0.5 text-neutral-600 sm:grid-cols-2 dark:text-neutral-300">
        {pago.pedido_codigo && (
          <div>
            Pedido: <b>{pago.pedido_codigo}</b>
            {pago.cliente ? ` · ${pago.cliente}` : ""}
          </div>
        )}
        <div>Fecha del pago: {cuando(pago.fecha_pago, timezone)}</div>
        {pago.titular && <div>Pagó: {pago.titular}</div>}
        {pago.destinatario && <div>Para: {pago.destinatario}</div>}
        <div>
          Registrado: {cuando(pago.created_at, timezone)}
          {pago.usuario ? ` por ${pago.usuario}` : ""}
        </div>
        {pago.revisado_por && (
          <div>
            Revisado por {pago.revisado_por} · {cuando(pago.revisado_at, timezone)}
          </div>
        )}
      </dl>
      {pago.aviso && <p className="mt-2 rounded-lg bg-emerald-50 px-2 py-1 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">📲 Entró a la cuenta: {pago.aviso}</p>}
      {pago.nota && <p className="mt-1 text-neutral-500">Nota: {pago.nota}</p>}
      {children}
    </div>
  );
}

function BotonesDeRevision({ pago, onCambio }: { pago: PagoConAviso; onCambio: (mensaje: string | null, error?: string) => void }) {
  const [ocupado, setOcupado] = useState(false);
  const hacer = async (accion: () => Promise<{ ok: true } | { ok: false; error: string }>, listo: string) => {
    setOcupado(true);
    const r = await accion();
    setOcupado(false);
    onCambio(r.ok ? listo : null, r.ok ? undefined : r.error);
  };
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {pago.estado !== "VERIFICADO" && (
        <button type="button" disabled={ocupado} onClick={() => hacer(() => revisarPago(pago.id, "VERIFICADO"), "Pago verificado.")} className={BOTON_SECUNDARIO}>
          <Check className="size-4" /> Lo vi en el banco
        </button>
      )}
      {pago.estado !== "RECHAZADO" && (
        <button
          type="button"
          disabled={ocupado}
          onClick={() => {
            const nota = window.prompt("¿Por qué se rechaza? (opcional)") ?? "";
            void hacer(() => revisarPago(pago.id, "RECHAZADO", nota), "Pago rechazado.");
          }}
          className={BOTON_SECUNDARIO}
        >
          <X className="size-4" /> Rechazar
        </button>
      )}
      {pago.estado !== "PENDIENTE" && (
        <button type="button" disabled={ocupado} onClick={() => hacer(() => revisarPago(pago.id, "PENDIENTE"), "Vuelve a por revisar.")} className={BOTON_SECUNDARIO}>
          <Undo2 className="size-4" /> Por revisar
        </button>
      )}
      <button
        type="button"
        disabled={ocupado}
        onClick={() => {
          if (window.confirm(`¿Borrar el pago N° ${pago.numero_operacion}? El número queda libre para registrarlo otra vez.`))
            void hacer(() => borrarPago(pago.id), "Pago borrado.");
        }}
        className={BOTON_SECUNDARIO}
      >
        <Trash2 className="size-4" /> Borrar
      </button>
    </div>
  );
}

const VACIO = { metodo: "YAPE", numero: "", monto: "", fecha: "", titular: "", destinatario: "", nota: "" };

/** La sección Pagos de la ficha del pedido: los pagos, lo que falta y el formulario para agregar otro. */
export function PagosDelPedido({
  pedidoId,
  montoPedido,
  puedeRevisar,
  timezone,
}: {
  pedidoId: string;
  montoPedido: number;
  puedeRevisar: boolean;
  timezone: string;
}) {
  const [pagos, setPagos] = useState<PagoConAviso[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [abierto, setAbierto] = useState(false);
  const [campos, setCampos] = useState(VACIO);
  const [leyendo, setLeyendo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [duplicado, setDuplicado] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    const r = await pagosDelPedido(pedidoId);
    if (r.ok) setPagos(r.pagos);
    else setError(r.error);
  }, [pedidoId]);

  useEffect(() => {
    void Promise.resolve().then(cargar);
  }, [cargar]);

  const cambiar = (campo: keyof typeof VACIO, valor: string) => setCampos((c) => ({ ...c, [campo]: valor }));

  const leerImagen = async (archivo: Blob | null | undefined) => {
    if (!archivo || !archivo.type.startsWith("image/")) return;
    setLeyendo(true);
    setError(null);
    setDuplicado(null);
    try {
      const { base64, mime } = await aBase64(archivo);
      const r = await leerComprobante(base64, mime);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      const d = r.datos;
      setCampos((c) => ({
        ...c,
        metodo: d.metodo ?? c.metodo,
        numero: d.numero_operacion || c.numero,
        monto: d.monto ? String(d.monto) : c.monto,
        fecha: d.fecha_pago ? aLocalDeLima(d.fecha_pago) : c.fecha,
        titular: d.titular || c.titular,
        destinatario: d.destinatario || c.destinatario,
      }));
      setDuplicado(r.duplicado);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo leer la captura.");
    } finally {
      setLeyendo(false);
    }
  };

  const alPegar = (e: ClipboardEvent) => {
    const imagen = [...e.clipboardData.items].find((i) => i.type.startsWith("image/"));
    if (!imagen) return;
    e.preventDefault();
    void leerImagen(imagen.getAsFile());
  };

  const revisarNumero = async () => {
    if (campos.numero.trim().length < 3) return;
    const r = await verificarOperacion(campos.numero);
    if (r.ok && r.pago)
      setDuplicado(`El N° ${r.pago.numero_operacion} ya está registrado en el pedido ${r.pago.pedido_codigo ?? "—"}${r.pago.cliente ? ` (${r.pago.cliente})` : ""} por ${soles(r.pago.monto)}.`);
    else setDuplicado(null);
  };

  const guardar = async () => {
    setGuardando(true);
    setError(null);
    const r = await registrarPago({
      pedidoId,
      metodo: campos.metodo,
      numero: campos.numero,
      monto: Number(campos.monto.replace(",", ".")),
      fechaPago: campos.fecha ? momentoDeLima(campos.fecha) : null,
      titular: campos.titular,
      destinatario: campos.destinatario,
      nota: campos.nota,
    });
    setGuardando(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setMensaje(r.verificado ? "✅ Pago registrado y verificado: el aviso del celular confirma que entró." : "⏳ Pago registrado. Queda por revisar hasta que se confirme que entró.");
    setCampos(VACIO);
    setDuplicado(null);
    setAbierto(false);
    await cargar();
  };

  const lista = pagos ?? [];
  const pagado = totalPagado(lista);
  const falta = faltaPagar(montoPedido, lista);
  const empresa = esDeLaEmpresa(campos.destinatario);

  return (
    <fieldset className="space-y-3">
      <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">Pagos</legend>
      <p className="text-sm">
        Pagado: <b>{soles(pagado)}</b> · Falta: <b className={falta > 0 ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300"}>{soles(falta)}</b>
        <span className="text-neutral-500"> (de {soles(montoPedido)})</span>
      </p>
      {pagos === null && !error && <p className="text-xs text-neutral-500">Cargando pagos…</p>}
      {lista.map((p) => (
        <FichaDePago key={p.id} pago={p} timezone={timezone}>
          {puedeRevisar && (
            <BotonesDeRevision
              pago={p}
              onCambio={(m, e) => {
                setMensaje(m);
                setError(e ?? null);
                void cargar();
              }}
            />
          )}
        </FichaDePago>
      ))}
      {mensaje && <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">{mensaje}</p>}

      {!abierto ? (
        <button type="button" onClick={() => setAbierto(true)} className={BOTON_SECUNDARIO}>
          <Plus className="size-4" /> Agregar pago
        </button>
      ) : (
        <div className="space-y-3 rounded-xl border border-neutral-200 p-3 dark:border-white/10" onPaste={alPegar}>
          <div
            tabIndex={0}
            className="flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-neutral-300 p-4 text-center text-sm text-neutral-600 outline-none focus:border-emerald-500 dark:border-white/20 dark:text-neutral-300"
          >
            {leyendo ? (
              <span className="flex items-center gap-2">
                <Loader2 className="size-4 animate-spin" /> Leyendo la captura…
              </span>
            ) : (
              <>
                <span>Haz clic acá y pega la captura del comprobante (Ctrl+V), o súbela:</span>
                <label className={`${BOTON_SECUNDARIO} cursor-pointer`}>
                  <ImagePlus className="size-4" /> Subir captura
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => void leerImagen(e.target.files?.[0])} />
                </label>
                <span className="text-xs text-neutral-500">La captura no se guarda: solo se leen sus datos. Revísalos antes de guardar.</span>
              </>
            )}
          </div>

          {duplicado && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-800 dark:bg-red-500/10 dark:text-red-200">⛔ {duplicado}</p>}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block text-xs font-medium">
              <span className="mb-1 block">Medio de pago</span>
              <select value={campos.metodo} onChange={(e) => cambiar("metodo", e.target.value)} className={INPUT_CLASS}>
                {METODOS_PAGO.map((m) => (
                  <option key={m} value={m}>
                    {ETIQUETA_METODO[m]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium">
              <span className="mb-1 block">N° de operación</span>
              <input value={campos.numero} onKeyDown={sinEnter} onBlur={revisarNumero} onChange={(e) => cambiar("numero", e.target.value)} className={INPUT_CLASS} />
            </label>
            <label className="block text-xs font-medium">
              <span className="mb-1 block">Monto (S/)</span>
              <input inputMode="decimal" value={campos.monto} onKeyDown={sinEnter} onChange={(e) => cambiar("monto", e.target.value)} className={INPUT_CLASS} />
            </label>
            <label className="block text-xs font-medium">
              <span className="mb-1 block">Fecha y hora del pago</span>
              <input type="datetime-local" value={campos.fecha} onKeyDown={sinEnter} onChange={(e) => cambiar("fecha", e.target.value)} className={INPUT_CLASS} />
            </label>
            <label className="block text-xs font-medium">
              <span className="mb-1 block">Quién pagó</span>
              <input value={campos.titular} onKeyDown={sinEnter} onChange={(e) => cambiar("titular", e.target.value)} className={INPUT_CLASS} />
            </label>
            <label className="block text-xs font-medium">
              <span className="mb-1 block">A quién se pagó</span>
              <input value={campos.destinatario} onKeyDown={sinEnter} onChange={(e) => cambiar("destinatario", e.target.value)} className={INPUT_CLASS} />
            </label>
            <label className="block text-xs font-medium sm:col-span-2 lg:col-span-3">
              <span className="mb-1 block">Nota (opcional)</span>
              <input value={campos.nota} onKeyDown={sinEnter} onChange={(e) => cambiar("nota", e.target.value)} className={INPUT_CLASS} />
            </label>
          </div>
          {empresa === false && (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
              ⚠️ El comprobante no parece ser a la empresa (Cleancorp Soluciones / Yape 963 280 688). Revísalo bien.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setAbierto(false);
                setCampos(VACIO);
                setDuplicado(null);
              }}
              className={BOTON_SECUNDARIO}
            >
              Cancelar
            </button>
            <button type="button" disabled={guardando || leyendo || Boolean(duplicado)} onClick={guardar} className={PRIMARY_BUTTON_CLASS}>
              {guardando ? "Guardando…" : "Guardar pago"}
            </button>
          </div>
        </div>
      )}
      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-500/10 dark:text-red-200">{error}</p>}
    </fieldset>
  );
}

/** "🔎 Verificar pago": para todo el equipo. El admin y el encargado ven además lo que falta revisar. */
export function VerificarPago({ puedeRevisar, timezone, onClose }: { puedeRevisar: boolean; timezone: string; onClose: () => void }) {
  const [numero, setNumero] = useState("");
  const [buscando, setBuscando] = useState(false);
  const [resultado, setResultado] = useState<{ numero: string; pago: PagoConAviso | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [revision, setRevision] = useState<{ porRevisar: PagoConAviso[]; sinPedido: PagoRecibido[] } | null>(null);

  const cargarRevision = useCallback(async () => {
    if (!puedeRevisar) return;
    const r = await revisionDePagos();
    if (r.ok) setRevision({ porRevisar: r.porRevisar, sinPedido: r.sinPedido });
    else setError(r.error);
  }, [puedeRevisar]);

  useEffect(() => {
    void Promise.resolve().then(cargarRevision);
  }, [cargarRevision]);

  const buscar = async () => {
    setBuscando(true);
    setError(null);
    const r = await verificarOperacion(numero);
    setBuscando(false);
    if (!r.ok) setError(r.error);
    else setResultado({ numero: numero.trim(), pago: r.pago });
  };

  const alCambiar = (m: string | null, e?: string) => {
    setMensaje(m);
    setError(e ?? null);
    void cargarRevision();
    if (resultado) void buscar();
  };

  return (
    <Modal title="🔎 Verificar pago" onClose={onClose} ancho="max-w-2xl">
      <div className="space-y-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void buscar();
          }}
          className="flex gap-2"
        >
          <input
            autoFocus
            value={numero}
            onChange={(e) => setNumero(e.target.value)}
            placeholder="N° de operación del Yape, Plin o transferencia"
            className={INPUT_CLASS}
          />
          <button type="submit" disabled={buscando || numero.trim().length < 3} className={PRIMARY_BUTTON_CLASS}>
            {buscando ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />} Verificar
          </button>
        </form>

        {resultado &&
          (resultado.pago ? (
            <div className="space-y-2">
              <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-800 dark:bg-red-500/10 dark:text-red-200">
                ⛔ Este N° de operación YA ESTÁ REGISTRADO. No se puede usar para otro pedido.
              </p>
              <FichaDePago pago={resultado.pago} timezone={timezone}>
                {puedeRevisar && <BotonesDeRevision pago={resultado.pago} onCambio={alCambiar} />}
              </FichaDePago>
            </div>
          ) : (
            <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">
              ✅ El N° {resultado.numero} no está registrado: se puede usar. Regístralo en la ficha del pedido, en Pagos.
            </p>
          ))}

        {mensaje && <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">{mensaje}</p>}
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-500/10 dark:text-red-200">{error}</p>}

        {puedeRevisar && revision && (
          <>
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">⏳ Por revisar ({revision.porRevisar.length})</h3>
              <p className="text-xs text-neutral-500">Pagos registrados que el celular todavía no confirmó. Revísalos en el banco o en Yape.</p>
              {revision.porRevisar.length === 0 && <p className="text-xs text-neutral-500">Nada por revisar. 🎉</p>}
              <div className="max-h-80 space-y-2 overflow-auto">
                {revision.porRevisar.map((p) => (
                  <FichaDePago key={p.id} pago={p} timezone={timezone}>
                    <BotonesDeRevision pago={p} onCambio={alCambiar} />
                  </FichaDePago>
                ))}
              </div>
            </section>
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">📲 Avisos sin pedido ({revision.sinPedido.length})</h3>
              <p className="text-xs text-neutral-500">Plata que entró (según el celular, últimos 15 días) y que todavía nadie registró en un pedido.</p>
              {revision.sinPedido.length === 0 && <p className="text-xs text-neutral-500">Ninguno.</p>}
              <ul className="max-h-60 space-y-1 overflow-auto text-xs">
                {revision.sinPedido.map((a) => (
                  <li key={a.id} className="rounded-lg bg-white px-2 py-1 dark:bg-white/5" title={a.texto}>
                    {describirAviso(a)}
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>
    </Modal>
  );
}
