"use client";

import { Download, Settings2 } from "lucide-react";
import { useEffect, useState } from "react";

import { BOTON_SECUNDARIO } from "@/components/pedidos-ui";
import { INPUT_CLASS, Modal, PRIMARY_BUTTON_CLASS } from "@/components/ui";
import {
  NOMBRE_TIPO,
  NOMBRE_TRAMO,
  TIPOS_DE_VENTA,
  TRAMOS,
  type PersonaComisiones,
  type Tarifas,
  calcularComisiones,
  rangoDeEfectividad,
  tarifasDe,
} from "@/lib/comisiones";
import { crearXlsx } from "@/lib/escribir-xlsx";
import { soles } from "@/lib/pedidos";
import { getSupabaseBrowser } from "@/lib/supabase/browser";

type Calculo = ReturnType<typeof calcularComisiones>;

const TH = "whitespace-nowrap px-2 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-neutral-500";
const TD = "whitespace-nowrap px-2 py-2 tabular-nums";

/**
 * El esquema anterior (septiembre y octubre): comisión por entrega según el
 * tipo de venta y el destino, sólo de lo cerrado por la asesora. Lo cerrado
 * por la IA o sin dato se muestra aparte para revisarlo cliente por cliente.
 */
export function ComisionesMes({
  workspaceId,
  desde,
  hasta,
  titulo,
  esAdmin,
  onLista,
  onNotice,
}: {
  workspaceId: string;
  desde: string;
  hasta: string;
  titulo: string;
  esAdmin: boolean;
  onLista: (titulo: string, ids: string[]) => void;
  onNotice: (mensaje: string) => void;
}) {
  const supabase = getSupabaseBrowser();
  const [personas, setPersonas] = useState<PersonaComisiones[] | null>(null);
  const [tarifas, setTarifas] = useState<Tarifas | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [detalle, setDetalle] = useState<Calculo | null>(null);
  const [editando, setEditando] = useState(false);
  const [recarga, setRecarga] = useState(0);

  useEffect(() => {
    let vigente = true;
    void (async () => {
      setError(null);
      const { data, error: falla } = await supabase.rpc("comisiones_del_mes", { ws: workspaceId, desde, hasta });
      if (!vigente) return;
      if (falla) {
        setError(/comisiones_del_mes/.test(falla.message) ? "Falta correr el SQL nuevo en Supabase (202612170001_comisiones_antiguas.sql)." : falla.message);
        setPersonas(null);
        return;
      }
      const d = data as { personas: PersonaComisiones[]; tarifas: unknown };
      setPersonas(d.personas ?? []);
      setTarifas(tarifasDe(d.tarifas));
    })();
    return () => {
      vigente = false;
    };
  }, [supabase, workspaceId, desde, hasta, recarga]);

  const filas = personas && tarifas ? personas.map((p) => calcularComisiones(p, tarifas)).filter((c) => c.entregadosTodos || c.confirmados) : null;

  const exportar = (filas: Calculo[]) => {
    const datos: string[][] = [
      ["Mes", "Asesor", "Tipo de venta", "Ent. Lima", "Ventas Lima", "Com. Lima", "Ent. Provincia", "Ventas Provincia", "Com. Provincia", "Total ent.", "Total ventas", "Total comisión", "Cerradas por IA", "Sin cerrado por"],
    ];
    for (const f of filas) {
      for (const d of f.detalle) {
        datos.push([
          titulo, f.alias, NOMBRE_TIPO[d.tipo],
          String(d.lima.entregas), d.lima.ventas.toFixed(2), d.lima.comision.toFixed(2),
          String(d.provincia.entregas), d.provincia.ventas.toFixed(2), d.provincia.comision.toFixed(2),
          String(d.lima.entregas + d.provincia.entregas), (d.lima.ventas + d.provincia.ventas).toFixed(2), (d.lima.comision + d.provincia.comision).toFixed(2),
          String(d.ia.length), String(d.sinDato.length),
        ]);
      }
      datos.push([
        titulo, f.alias, "TOTAL",
        String(f.lima.entregas), f.lima.ventas.toFixed(2), f.lima.comision.toFixed(2),
        String(f.provincia.entregas), f.provincia.ventas.toFixed(2), f.provincia.comision.toFixed(2),
        String(f.total.entregas), f.total.ventas.toFixed(2), f.total.comision.toFixed(2),
        String(f.noAsesor.ia.length), String(f.noAsesor.sinDato.length),
      ]);
    }
    void descargarXlsx(datos, `Comisiones_${desde.slice(0, 7)}.xlsx`, "Comisiones");
  };

  if (error) return <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800 dark:bg-red-500/10 dark:text-red-200">{error}</p>;
  if (!filas) return <p className="text-sm text-neutral-500">Cargando…</p>;

  const total = filas.reduce(
    (t, f) => ({
      limaE: t.limaE + f.lima.entregas, limaV: t.limaV + f.lima.ventas, limaC: t.limaC + f.lima.comision,
      provE: t.provE + f.provincia.entregas, provV: t.provV + f.provincia.ventas, provC: t.provC + f.provincia.comision,
      ia: t.ia + f.noAsesor.ia.length, sin: t.sin + f.noAsesor.sinDato.length,
    }),
    { limaE: 0, limaV: 0, limaC: 0, provE: 0, provV: 0, provC: 0, ia: 0, sin: 0 },
  );

  return (
    <section className="rounded-2xl border border-neutral-200 bg-white p-4 dark:border-white/10 dark:bg-white/5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-lg font-semibold">Detalle de comisiones por asesor</h3>
          <p className="text-xs text-neutral-500">
            Esquema anterior: la <b>efectividad</b> (entregados ÷ confirmados, contando también lo de la IA) define la tabla de tarifas, y la comisión se
            paga <b>sólo por lo cerrado por la asesora</b>. Entregados por F. registro. Toca el nombre para ver el detalle por tipo de venta.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-sky-100 px-3 py-1 text-xs font-semibold text-sky-900 dark:bg-sky-500/15 dark:text-sky-200">
            Total comisiones: {soles(total.limaC + total.provC)}
          </span>
          <button type="button" onClick={() => exportar(filas)} className={BOTON_SECUNDARIO}>
            <Download className="size-4" /> Excel
          </button>
          {esAdmin && (
            <button type="button" onClick={() => setEditando(true)} className={BOTON_SECUNDARIO}>
              <Settings2 className="size-4" /> Tarifas
            </button>
          )}
        </div>
      </div>

      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[1100px] text-xs">
          <thead>
            <tr className="border-b border-[#e7e3d6] dark:border-white/10">
              {["Asesor", "Conf.", "Ent.", "Efectividad", "Ent. Lima", "Ventas Lima", "Com. Lima", "Ent. Prov.", "Ventas Prov.", "Com. Prov.", "Total ent.", "Total ventas", "Total comisión", "Revisar"].map((t) => (
                <th key={t} className={TH}>
                  {t}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => {
              const e = rangoDeEfectividad(f.efectividad);
              return (
                <tr key={f.alias} className="border-b border-[#efece2] dark:border-white/5">
                  <td className={TD}>
                    <button type="button" onClick={() => setDetalle(f)} className="cursor-pointer font-semibold text-indigo-700 underline dark:text-indigo-300">
                      {f.alias}
                    </button>
                  </td>
                  <td className={TD}>{f.confirmados}</td>
                  <td className={TD}>{f.entregadosTodos}</td>
                  <td className={TD}>
                    <b>{f.efectividad === null ? "—" : `${f.efectividad}%`}</b>
                    <span className={`block text-[10px] ${e.tono}`}>{e.texto}</span>
                  </td>
                  <td className={TD}>{f.lima.entregas}</td>
                  <td className={TD}>{soles(f.lima.ventas)}</td>
                  <td className={TD}>{soles(f.lima.comision)}</td>
                  <td className={TD}>{f.provincia.entregas}</td>
                  <td className={TD}>{soles(f.provincia.ventas)}</td>
                  <td className={TD}>{soles(f.provincia.comision)}</td>
                  <td className={TD}>{f.total.entregas}</td>
                  <td className={TD}>{soles(f.total.ventas)}</td>
                  <td className={`${TD} font-semibold`}>{soles(f.total.comision)}</td>
                  <td className={TD}>
                    <span className="flex gap-1">
                      <Mini texto="Shopify ✓" ids={f.shopify} onClick={() => onLista(`${f.alias}: pedidos de Shopify (suman comisión)`, f.shopify)} />
                      <Mini texto="IA" ids={f.noAsesor.ia} onClick={() => onLista(`${f.alias}: entregados cerrados por la IA`, f.noAsesor.ia)} />
                      <Mini texto="Sin dato" ids={f.noAsesor.sinDato} rojo onClick={() => onLista(`${f.alias}: entregados sin "cerrado por"`, f.noAsesor.sinDato)} />
                    </span>
                  </td>
                </tr>
              );
            })}
            <tr className="font-semibold">
              <td className={TD}>Total</td>
              <td className={TD}>—</td>
              <td className={TD}>—</td>
              <td className={TD}>—</td>
              <td className={TD}>{total.limaE}</td>
              <td className={TD}>{soles(total.limaV)}</td>
              <td className={TD}>{soles(total.limaC)}</td>
              <td className={TD}>{total.provE}</td>
              <td className={TD}>{soles(total.provV)}</td>
              <td className={TD}>{soles(total.provC)}</td>
              <td className={TD}>{total.limaE + total.provE}</td>
              <td className={TD}>{soles(total.limaV + total.provV)}</td>
              <td className={TD}>{soles(total.limaC + total.provC)}</td>
              <td className={TD}>
                IA {total.ia} · Sin dato {total.sin}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] text-neutral-500">
        &quot;Revisar&quot;: <b>Shopify ✓</b> son pedidos de la web (por canal, nota, número de Shopify o mismo celular) que la asesora gestionó: <b>sí suman
        comisión</b>. <b>IA</b> y <b>Sin dato</b> no suman: ábrelas para revisarlas cliente por cliente y, si fue la asesora, corrige &quot;Cerrado por&quot; en la
        ficha.
      </p>

      {detalle && <DetalleAsesor c={detalle} tarifas={tarifas!} titulo={titulo} onClose={() => setDetalle(null)} onLista={onLista} />}
      {editando && tarifas && (
        <EditarTarifas
          workspaceId={workspaceId}
          tarifas={tarifas}
          onClose={() => setEditando(false)}
          onGuardado={() => {
            setEditando(false);
            setRecarga((n) => n + 1);
            onNotice("Tarifas guardadas.");
          }}
        />
      )}
    </section>
  );
}

function Mini({ texto, ids, rojo, onClick }: { texto: string; ids: string[]; rojo?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={!ids.length}
      onClick={onClick}
      className={`cursor-pointer rounded-full px-2 py-0.5 font-semibold disabled:cursor-default disabled:opacity-40 ${
        rojo && ids.length ? "bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-200" : "bg-[#f3f1ea] text-neutral-700 dark:bg-white/10 dark:text-neutral-200"
      }`}
    >
      {texto} {ids.length}
    </button>
  );
}

function DetalleAsesor({
  c,
  tarifas,
  titulo,
  onClose,
  onLista,
}: {
  c: Calculo;
  tarifas: Tarifas;
  titulo: string;
  onClose: () => void;
  onLista: (titulo: string, ids: string[]) => void;
}) {
  const ver = (t: string, ids: string[]) => {
    onClose();
    onLista(t, ids);
  };
  return (
    <Modal title={`Detalle por tipo de venta · ${c.alias}`} onClose={onClose} ancho="max-w-5xl">
      <p className="mt-1 text-xs text-neutral-500">
        <span className="capitalize">{titulo}</span> · Efectividad <b>{c.efectividad === null ? "—" : `${c.efectividad}%`}</b> ({c.entregadosTodos} entregados de{" "}
        {c.confirmados} confirmados, incluidos los de la IA) → tarifas de <b>{NOMBRE_TRAMO[c.tramo].toLowerCase()}</b>.
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[900px] text-xs">
          <thead>
            <tr className="border-b border-[#e7e3d6] dark:border-white/10">
              {["Tipo de venta", "Ent. Lima", "Ventas Lima", "Com. Lima", "Ent. Prov.", "Ventas Prov.", "Com. Prov.", "Total ent.", "Comisión", "Cerradas IA", "Sin dato"].map((t) => (
                <th key={t} className={TH}>
                  {t}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {c.detalle.map((d) => (
              <tr key={d.tipo} className="border-b border-[#efece2] dark:border-white/5">
                <td className={TD}>
                  <button
                    type="button"
                    disabled={!d.lima.ids.length && !d.provincia.ids.length}
                    onClick={() => ver(`${c.alias}: ${NOMBRE_TIPO[d.tipo]} (cerradas por asesora)`, [...d.lima.ids, ...d.provincia.ids])}
                    className={`cursor-pointer font-semibold underline disabled:cursor-default disabled:no-underline ${d.tipo === "SIN TIPO" ? "text-red-700 dark:text-red-300" : ""}`}
                  >
                    {NOMBRE_TIPO[d.tipo]}
                  </button>
                  {d.tipo !== "SIN TIPO" && (
                    <span className="block text-[10px] text-neutral-500">
                      {soles(tarifas[c.tramo].LIMA[d.tipo])} Lima · {soles(tarifas[c.tramo].PROVINCIA[d.tipo])} prov.
                    </span>
                  )}
                </td>
                <td className={TD}>{d.lima.entregas}</td>
                <td className={TD}>{soles(d.lima.ventas)}</td>
                <td className={TD}>{soles(d.lima.comision)}</td>
                <td className={TD}>{d.provincia.entregas}</td>
                <td className={TD}>{soles(d.provincia.ventas)}</td>
                <td className={TD}>{soles(d.provincia.comision)}</td>
                <td className={TD}>{d.lima.entregas + d.provincia.entregas}</td>
                <td className={`${TD} font-semibold`}>{soles(d.lima.comision + d.provincia.comision)}</td>
                <td className={TD}>
                  <Mini texto="IA" ids={d.ia} onClick={() => ver(`${c.alias}: ${NOMBRE_TIPO[d.tipo]} cerradas por la IA`, d.ia)} />
                </td>
                <td className={TD}>
                  <Mini texto="Sin dato" ids={d.sinDato} rojo onClick={() => ver(`${c.alias}: ${NOMBRE_TIPO[d.tipo]} sin "cerrado por"`, d.sinDato)} />
                </td>
              </tr>
            ))}
            <tr className="font-semibold">
              <td className={TD}>Total</td>
              <td className={TD}>{c.lima.entregas}</td>
              <td className={TD}>{soles(c.lima.ventas)}</td>
              <td className={TD}>{soles(c.lima.comision)}</td>
              <td className={TD}>{c.provincia.entregas}</td>
              <td className={TD}>{soles(c.provincia.ventas)}</td>
              <td className={TD}>{soles(c.provincia.comision)}</td>
              <td className={TD}>{c.total.entregas}</td>
              <td className={TD}>{soles(c.total.comision)}</td>
              <td className={TD}>{c.noAsesor.ia.length}</td>
              <td className={TD}>{c.noAsesor.sinDato.length}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="mt-3 space-y-1 text-xs text-neutral-500">
        {c.comisionPlanilla > 0 && Math.abs(c.comisionPlanilla - c.total.comision) >= 0.01 && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
            En tu planilla, la columna COMISIÓN de estos pedidos suma {soles(c.comisionPlanilla)}; con las tarifas da {soles(c.total.comision)}. Revisa los tipos de
            venta o las tarifas.
          </p>
        )}
        {c.sinTipo.length > 0 && <p>{c.sinTipo.length} entrega(s) cerradas por la asesora no tienen tipo de venta: no suman comisión hasta completarlo.</p>}
        <p>Ventas no cerradas por la asesora: {soles(c.noAsesor.ventas)} (no suman comisión).</p>
      </div>
    </Modal>
  );
}

function EditarTarifas({
  workspaceId,
  tarifas,
  onClose,
  onGuardado,
}: {
  workspaceId: string;
  tarifas: Tarifas;
  onClose: () => void;
  onGuardado: () => void;
}) {
  const [valores, setValores] = useState(() =>
    Object.fromEntries(
      TRAMOS.map((tr) => [
        tr,
        Object.fromEntries((["LIMA", "PROVINCIA"] as const).map((d) => [d, Object.fromEntries(TIPOS_DE_VENTA.map((t) => [t, String(tarifas[tr][d][t])]))])),
      ]),
    ) as Record<string, Record<string, Record<string, string>>>,
  );
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const guardar = async () => {
    setOcupado(true);
    setError(null);
    const numeros = Object.fromEntries(
      TRAMOS.map((tr) => [
        tr,
        Object.fromEntries(
          (["LIMA", "PROVINCIA"] as const).map((d) => [d, Object.fromEntries(TIPOS_DE_VENTA.map((t) => [t, Number(valores[tr][d][t].replace(",", "."))]))]),
        ),
      ]),
    );
    const { error: falla } = await getSupabaseBrowser().rpc("guardar_comision_tarifas", { ws: workspaceId, valores: numeros });
    setOcupado(false);
    if (falla) return setError(falla.message);
    onGuardado();
  };

  return (
    <Modal title="Tarifas de comisión (por entrega)" onClose={onClose} ancho="max-w-lg">
      <div className="mt-3 max-h-[60vh] space-y-4 overflow-y-auto">
        {TRAMOS.map((tr) => (
          <table key={tr} className="w-full text-sm">
            <caption className="pb-1 text-left text-xs font-semibold">{NOMBRE_TRAMO[tr]}</caption>
            <thead>
              <tr className="text-left text-xs text-neutral-500">
                <th className="py-1">Tipo de venta</th>
                <th className="py-1">Lima (S/)</th>
                <th className="py-1">Provincia (S/)</th>
              </tr>
            </thead>
            <tbody>
              {TIPOS_DE_VENTA.map((t) => (
                <tr key={t}>
                  <td className="py-1 pr-2 font-medium">{NOMBRE_TIPO[t]}</td>
                  {(["LIMA", "PROVINCIA"] as const).map((d) => (
                    <td key={d} className="py-1 pr-2">
                      <input
                        inputMode="decimal"
                        value={valores[tr][d][t]}
                        onChange={(e) =>
                          setValores((v) => ({ ...v, [tr]: { ...v[tr], [d]: { ...v[tr][d], [t]: e.target.value } } }))
                        }
                        className={INPUT_CLASS}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </div>
      {error && <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-500/10 dark:text-red-200">{error}</p>}
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" onClick={onClose} className={BOTON_SECUNDARIO}>
          Cancelar
        </button>
        <button type="button" disabled={ocupado} onClick={() => void guardar()} className={PRIMARY_BUTTON_CLASS}>
          {ocupado ? "Guardando…" : "Guardar tarifas"}
        </button>
      </div>
    </Modal>
  );
}

/** Descarga un Excel con las filas dadas. */
export async function descargarXlsx(filas: string[][], nombre: string, hoja: string) {
  const archivo = await crearXlsx(filas, hoja);
  const url = URL.createObjectURL(new Blob([archivo as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
