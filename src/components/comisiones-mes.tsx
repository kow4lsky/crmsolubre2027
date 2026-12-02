"use client";

import { Download, RefreshCw, Settings2 } from "lucide-react";
import { useEffect, useState } from "react";

import { compararCierresConFlujos } from "@/app/actions";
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
  tipoDeVenta,
} from "@/lib/comisiones";
import { crearXlsx } from "@/lib/escribir-xlsx";
import { soles } from "@/lib/pedidos";
import { getSupabaseBrowser } from "@/lib/supabase/browser";

type Calculo = ReturnType<typeof calcularComisiones>;

const TH = "whitespace-nowrap px-2 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-neutral-500";
const TD = "whitespace-nowrap px-2 py-2 tabular-nums";

/** Un color por grupo de columnas: Lima, Provincia y cada total. */
const COLOR = {
  lima: "bg-sky-50 dark:bg-sky-500/10",
  provincia: "bg-violet-50 dark:bg-violet-500/10",
  entregas: "bg-amber-50 dark:bg-amber-500/10",
  ventas: "bg-emerald-50 dark:bg-emerald-500/10",
  comision: "bg-rose-50 dark:bg-rose-500/10",
} as const;

/** Las 9 columnas de montos, en orden: Lima (3), Provincia (3), total ent., total ventas, total comisión. */
const COLORES_MONTOS = [COLOR.lima, COLOR.lima, COLOR.lima, COLOR.provincia, COLOR.provincia, COLOR.provincia, COLOR.entregas, COLOR.ventas, COLOR.comision];

function FilaDeGrupos({ antes, despues, totales = true }: { antes: number; despues: number; totales?: boolean }) {
  const g = "px-2 pt-2 pb-1 text-center text-[10px] font-bold uppercase tracking-wider";
  return (
    <tr>
      {antes > 0 && <th colSpan={antes} />}
      <th colSpan={3} className={`${g} rounded-t-lg text-sky-800 dark:text-sky-200 ${COLOR.lima}`}>Lima</th>
      <th colSpan={3} className={`${g} rounded-t-lg text-violet-800 dark:text-violet-200 ${COLOR.provincia}`}>Provincia</th>
      {totales && <th colSpan={3} className={`${g} text-neutral-600 dark:text-neutral-300`}>Totales</th>}
      {despues > 0 && <th colSpan={despues} />}
    </tr>
  );
}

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
  onAbrirPedido,
}: {
  workspaceId: string;
  desde: string;
  hasta: string;
  titulo: string;
  esAdmin: boolean;
  onLista: (titulo: string, ids: string[]) => void;
  onNotice: (mensaje: string) => void;
  onAbrirPedido?: (codigo: string) => void;
}) {
  const supabase = getSupabaseBrowser();
  const [personas, setPersonas] = useState<PersonaComisiones[] | null>(null);
  const [tarifas, setTarifas] = useState<Tarifas | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [detalle, setDetalle] = useState<Calculo | null>(null);
  const [editando, setEditando] = useState(false);
  const [recarga, setRecarga] = useState(0);
  const [flujos, setFlujos] = useState<{ dias_mes: number; total_dias: number; sin_celular: number; traido_at: string | null } | null>(null);
  const [comparando, setComparando] = useState(false);

  const comparar = async () => {
    setComparando(true);
    const r = await compararCierresConFlujos(desde, hasta);
    setComparando(false);
    onNotice(r.ok ? r.mensaje : r.error);
    setRecarga((n) => n + 1);
  };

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
      const d = data as { personas: PersonaComisiones[]; tarifas: unknown; flujos?: typeof flujos };
      setPersonas(d.personas ?? []);
      setFlujos(d.flujos ?? null);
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
          {esAdmin && (
            <button type="button" onClick={() => void comparar()} disabled={comparando} className={BOTON_SECUNDARIO} title="Trae de Flujos quién cerró cada venta">
              <RefreshCw className={`size-4 ${comparando ? "animate-spin" : ""}`} /> {comparando ? "Comparando…" : "Comparar con Flujos"}
            </button>
          )}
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

      <p className={`mt-2 rounded-xl px-3 py-2 text-xs ${flujos?.dias_mes && flujos.dias_mes >= flujos.total_dias ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200" : "bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200"}`}>
        {flujos?.dias_mes
          ? `Comparado con Flujos: ${flujos.dias_mes} de ${flujos.total_dias} días del mes${flujos.traido_at ? ` (último: ${new Date(flujos.traido_at).toLocaleString("es-PE", { timeZone: "America/Lima", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })})` : ""}.${flujos.sin_celular ? ` ${flujos.sin_celular} pedidos de Flujos vinieron sin celular y no se pudieron cruzar.` : ""} "⚠ A revisar" = suman comisión pero en Flujos los cerró la IA, o alguien los cambió a ASESOR en el CRM.`
          : 'Todavía no se comparó este mes con Flujos. Toca "Comparar con Flujos" para traer quién cerró cada venta (IA o asesora) y ver las diferencias.'}
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[1100px] text-xs">
          <thead>
            <FilaDeGrupos antes={4} despues={2} />
            <tr className="border-b border-[#e7e3d6] dark:border-white/10">
              {["Asesor", "Conf.", "Ent.", "Efectividad", "Ent. Lima", "Ventas Lima", "Com. Lima", "Ent. Prov.", "Ventas Prov.", "Com. Prov.", "Total ent.", "Total ventas", "Total comisión", "⚠ A revisar", "Revisar"].map((t, i) => (
                <th key={t} className={`${TH} ${COLORES_MONTOS[i - 4] ?? ""}`}>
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
                  <td className={`${TD} ${COLORES_MONTOS[0]}`}>{f.lima.entregas}</td>
                  <td className={`${TD} ${COLORES_MONTOS[1]}`}>{soles(f.lima.ventas)}</td>
                  <td className={`${TD} ${COLORES_MONTOS[2]}`}>{soles(f.lima.comision)}</td>
                  <td className={`${TD} ${COLORES_MONTOS[3]}`}>{f.provincia.entregas}</td>
                  <td className={`${TD} ${COLORES_MONTOS[4]}`}>{soles(f.provincia.ventas)}</td>
                  <td className={`${TD} ${COLORES_MONTOS[5]}`}>{soles(f.provincia.comision)}</td>
                  <td className={`${TD} ${COLORES_MONTOS[6]}`}>{f.total.entregas}</td>
                  <td className={`${TD} ${COLORES_MONTOS[7]}`}>{soles(f.total.ventas)}</td>
                  <td className={`${TD} font-semibold ${COLORES_MONTOS[8]}`}>{soles(f.total.comision)}</td>
                  <td className={TD}>
                    <button
                      type="button"
                      disabled={!f.revisar.ids.length}
                      onClick={() => onLista(`${f.alias}: a revisar (Flujos dice IA o se cambiaron a ASESOR)`, f.revisar.ids)}
                      className="cursor-pointer rounded-full bg-orange-100 px-2 py-0.5 font-semibold text-orange-900 disabled:cursor-default disabled:bg-transparent disabled:text-neutral-400 dark:bg-orange-500/15 dark:text-orange-200"
                      title={`Flujos dice IA: ${f.revisar.flujosIa.length} · Cambiados a ASESOR en el CRM: ${f.revisar.cambiados.length}`}
                    >
                      {f.revisar.ids.length} · {soles(f.revisar.comision)}
                    </button>
                  </td>
                  <td className={TD}>
                    <span className="flex gap-1">
                      <Mini texto="Shopify" ids={f.shopify} onClick={() => onLista(`${f.alias}: pedidos de Shopify (no suman comisión)`, f.shopify)} />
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
              <td className={`${TD} ${COLORES_MONTOS[0]}`}>{total.limaE}</td>
              <td className={`${TD} ${COLORES_MONTOS[1]}`}>{soles(total.limaV)}</td>
              <td className={`${TD} ${COLORES_MONTOS[2]}`}>{soles(total.limaC)}</td>
              <td className={`${TD} ${COLORES_MONTOS[3]}`}>{total.provE}</td>
              <td className={`${TD} ${COLORES_MONTOS[4]}`}>{soles(total.provV)}</td>
              <td className={`${TD} ${COLORES_MONTOS[5]}`}>{soles(total.provC)}</td>
              <td className={`${TD} ${COLORES_MONTOS[6]}`}>{total.limaE + total.provE}</td>
              <td className={`${TD} ${COLORES_MONTOS[7]}`}>{soles(total.limaV + total.provV)}</td>
              <td className={`${TD} ${COLORES_MONTOS[8]}`}>{soles(total.limaC + total.provC)}</td>
              <td className={TD}>{soles(filas.reduce((n, f) => n + f.revisar.comision, 0))}</td>
              <td className={TD}>
                IA {total.ia} · Sin dato {total.sin}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] text-neutral-500">
        &quot;Revisar&quot;: sólo suma comisión lo <b>cerrado por la asesora</b>. <b>Shopify</b> (pedidos de la web: por canal, nota, número de Shopify o
        mismo celular), <b>IA</b> y <b>Sin dato</b> cuentan en la efectividad pero <b>no suman comisión</b>: ábrelos para revisarlos cliente por cliente y, si
        fue la asesora, corrige &quot;Cerrado por&quot; en la ficha.
      </p>

      {detalle && (
        <DetalleAsesor
          c={detalle}
          tarifas={tarifas!}
          titulo={titulo}
          workspaceId={workspaceId}
          desde={desde}
          hasta={hasta}
          onClose={() => setDetalle(null)}
          onAbrir={
            onAbrirPedido
              ? (codigo) => {
                  setDetalle(null);
                  onAbrirPedido(codigo);
                }
              : undefined
          }
        />
      )}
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

type PedidoDetalle = {
  id: string;
  codigo: string;
  fecha_registro: string;
  cliente: string;
  celular: string | null;
  pedido: string;
  monto: number;
  destino: "LIMA" | "PROVINCIA";
  tipo_venta: string;
  cerrado_por: string;
  canal: string;
  clasificacion: "ASESOR" | "SHOPIFY" | "IA" | "";
  motivo: string;
  /** "IA", "ASESORA" o "" (no se encontró en Flujos). Falta si no se corrió el SQL. */
  flujos?: string;
  flujos_como?: string;
  /** El último cambio de "Cerrado por" en el CRM: "IA → ASESOR (YAHAIRA, 12/11 10:30)". */
  cambio?: string;
};

const CLASES: Record<PedidoDetalle["clasificacion"], { texto: string; tono: string; suma: boolean }> = {
  ASESOR: { texto: "Cerrado por asesora", tono: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200", suma: true },
  SHOPIFY: { texto: "Shopify (no suma)", tono: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-200", suma: false },
  IA: { texto: "Cerrado por IA", tono: "bg-neutral-200 text-neutral-700 dark:bg-white/10 dark:text-neutral-300", suma: false },
  "": { texto: "Sin dato", tono: "bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-200", suma: false },
};

const FILTROS = [
  { valor: "todos", texto: "Todos los entregados" },
  { valor: "suman", texto: "Suman comisión" },
  { valor: "ASESOR", texto: "Cerrados por ella" },
  { valor: "SHOPIFY", texto: "Shopify" },
  { valor: "IA", texto: "Cerrados por IA" },
  { valor: "", texto: "Sin dato" },
  { valor: "flujos_ia", texto: "⚠ Suman pero Flujos dice IA" },
  { valor: "cambiados", texto: "⚠ Cambiados a ASESOR en el CRM" },
] as const;

const suma = (p: PedidoDetalle) => CLASES[p.clasificacion].suma;
const pasaFiltro = (p: PedidoDetalle, filtro: string) =>
  filtro === "todos"
    ? true
    : filtro === "suman"
      ? suma(p)
      : filtro === "flujos_ia"
        ? suma(p) && p.flujos === "IA"
        : filtro === "cambiados"
          ? /→\s*ASESOR/i.test(p.cambio ?? "")
          : p.clasificacion === filtro;

function DetalleAsesor({
  c,
  tarifas,
  titulo,
  workspaceId,
  desde,
  hasta,
  onClose,
  onAbrir,
}: {
  c: Calculo;
  tarifas: Tarifas;
  titulo: string;
  workspaceId: string;
  desde: string;
  hasta: string;
  onClose: () => void;
  onAbrir?: (codigo: string) => void;
}) {
  const [pedidos, setPedidos] = useState<PedidoDetalle[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<(typeof FILTROS)[number]["valor"]>("todos");
  const [tipo, setTipo] = useState<string | null>(null);

  useEffect(() => {
    let vigente = true;
    void (async () => {
      const { data, error: falla } = await getSupabaseBrowser().rpc("comisiones_detalle", { ws: workspaceId, desde, hasta, persona: c.alias });
      if (!vigente) return;
      if (falla) setError(/comisiones_detalle/.test(falla.message) ? "Falta correr el SQL nuevo (202612190001_comisiones_detalle.sql)." : falla.message);
      else setPedidos((data ?? []) as PedidoDetalle[]);
    })();
    return () => {
      vigente = false;
    };
  }, [workspaceId, desde, hasta, c.alias]);

  const comisionDe = (p: PedidoDetalle) => {
    if (!CLASES[p.clasificacion].suma) return 0;
    const t = tipoDeVenta(p.tipo_venta);
    return t === "SIN TIPO" ? 0 : tarifas[c.tramo][p.destino][t];
  };
  const cuenta = (v: string) => (pedidos ?? []).filter((p) => pasaFiltro(p, v)).length;
  const visibles = (pedidos ?? []).filter((p) => pasaFiltro(p, filtro) && (tipo === null || tipoDeVenta(p.tipo_venta) === tipo));

  const exportar = () => {
    const filas: string[][] = [["Cod", "F. registro", "Cliente", "Celular", "Pedido", "Monto", "Destino", "Tipo de venta", "Cerrado por (ficha)", "Canal", "Clasificación", "Motivo", "Flujos dice", "Cruce con Flujos", "Cambio en el CRM", "Comisión"]];
    for (const p of pedidos ?? []) {
      filas.push([
        p.codigo, p.fecha_registro, p.cliente, p.celular ?? "", p.pedido, Number(p.monto).toFixed(2), p.destino, p.tipo_venta, p.cerrado_por, p.canal,
        CLASES[p.clasificacion].texto, p.motivo, p.flujos === "IA" ? "IA" : p.flujos === "ASESORA" ? "Asesora" : "No encontrado", p.flujos_como ?? "", p.cambio ?? "",
        comisionDe(p).toFixed(2),
      ]);
    }
    void descargarXlsx(filas, `Comisiones_${c.alias}_${desde.slice(0, 7)}.xlsx`, c.alias);
  };

  return (
    <Modal title={`Detalle de comisiones · ${c.alias}`} onClose={onClose} ancho="max-w-6xl">
      <p className="mt-1 text-xs text-neutral-500">
        <span className="capitalize">{titulo}</span> · Efectividad <b>{c.efectividad === null ? "—" : `${c.efectividad}%`}</b> ({c.entregadosTodos} entregados de{" "}
        {c.confirmados} confirmados, incluidos IA y Shopify) → tarifas de <b>{NOMBRE_TRAMO[c.tramo].toLowerCase()}</b>. Sólo suma comisión lo cerrado por ella (no la IA ni Shopify).
      </p>

      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[900px] text-xs">
          <thead>
            <FilaDeGrupos antes={1} despues={4} totales={false} />
            <tr className="border-b border-[#e7e3d6] dark:border-white/10">
              {["Tipo de venta", "Ent. Lima", "Ventas Lima", "Com. Lima", "Ent. Prov.", "Ventas Prov.", "Com. Prov.", "Total ent.", "Total ventas", "Comisión", "Shopify", "IA", "Sin dato"].map(
                (t, i) => (
                  <th key={t} className={`${TH} ${COLORES_MONTOS[i - 1] ?? ""}`}>
                    {t}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {c.detalle.map((d) => (
              <tr key={d.tipo} className={`border-b border-[#efece2] dark:border-white/5 ${tipo === d.tipo ? "outline-2 outline-amber-400" : ""}`}>
                <td className={TD}>
                  <button
                    type="button"
                    onClick={() => setTipo(tipo === d.tipo ? null : d.tipo)}
                    className={`cursor-pointer font-semibold underline ${d.tipo === "SIN TIPO" ? "text-red-700 dark:text-red-300" : ""}`}
                    title="Filtra la lista de abajo"
                  >
                    {NOMBRE_TIPO[d.tipo]}
                  </button>
                  {d.tipo !== "SIN TIPO" && (
                    <span className="block text-[10px] text-neutral-500">
                      {soles(tarifas[c.tramo].LIMA[d.tipo])} Lima · {soles(tarifas[c.tramo].PROVINCIA[d.tipo])} prov.
                    </span>
                  )}
                </td>
                <td className={`${TD} ${COLORES_MONTOS[0]}`}>{d.lima.entregas}</td>
                <td className={`${TD} ${COLORES_MONTOS[1]}`}>{soles(d.lima.ventas)}</td>
                <td className={`${TD} ${COLORES_MONTOS[2]}`}>{soles(d.lima.comision)}</td>
                <td className={`${TD} ${COLORES_MONTOS[3]}`}>{d.provincia.entregas}</td>
                <td className={`${TD} ${COLORES_MONTOS[4]}`}>{soles(d.provincia.ventas)}</td>
                <td className={`${TD} ${COLORES_MONTOS[5]}`}>{soles(d.provincia.comision)}</td>
                <td className={`${TD} ${COLORES_MONTOS[6]}`}>{d.lima.entregas + d.provincia.entregas}</td>
                <td className={`${TD} ${COLORES_MONTOS[7]}`}>{soles(d.lima.ventas + d.provincia.ventas)}</td>
                <td className={`${TD} font-semibold ${COLORES_MONTOS[8]}`}>{soles(d.lima.comision + d.provincia.comision)}</td>
                <td className={TD}>{d.shopify.length}</td>
                <td className={TD}>{d.ia.length}</td>
                <td className={TD}>{d.sinDato.length}</td>
              </tr>
            ))}
            <tr className="font-semibold">
              <td className={TD}>Total</td>
              <td className={`${TD} ${COLORES_MONTOS[0]}`}>{c.lima.entregas}</td>
              <td className={`${TD} ${COLORES_MONTOS[1]}`}>{soles(c.lima.ventas)}</td>
              <td className={`${TD} ${COLORES_MONTOS[2]}`}>{soles(c.lima.comision)}</td>
              <td className={`${TD} ${COLORES_MONTOS[3]}`}>{c.provincia.entregas}</td>
              <td className={`${TD} ${COLORES_MONTOS[4]}`}>{soles(c.provincia.ventas)}</td>
              <td className={`${TD} ${COLORES_MONTOS[5]}`}>{soles(c.provincia.comision)}</td>
              <td className={`${TD} ${COLORES_MONTOS[6]}`}>{c.total.entregas}</td>
              <td className={`${TD} ${COLORES_MONTOS[7]}`}>{soles(c.total.ventas)}</td>
              <td className={`${TD} ${COLORES_MONTOS[8]}`}>{soles(c.total.comision)}</td>
              <td className={TD}>{c.shopify.length}</td>
              <td className={TD}>{c.noAsesor.ia.length}</td>
              <td className={TD}>{c.noAsesor.sinDato.length}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-1.5">
        <h4 className="mr-2 text-sm font-semibold">Pedidos entregados, uno por uno</h4>
        {FILTROS.map((f) => (
          <button
            key={f.valor}
            type="button"
            onClick={() => setFiltro(f.valor)}
            className={`cursor-pointer rounded-full px-2.5 py-1 text-xs font-semibold ${filtro === f.valor ? "bg-amber-500 text-neutral-950" : "bg-[#f3f1ea] text-neutral-700 dark:bg-white/10 dark:text-neutral-200"}`}
          >
            {f.texto} {pedidos ? cuenta(f.valor) : ""}
          </button>
        ))}
        {tipo && (
          <button type="button" onClick={() => setTipo(null)} className="cursor-pointer rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900">
            {NOMBRE_TIPO[tipo as keyof typeof NOMBRE_TIPO]} ✕
          </button>
        )}
        <button type="button" onClick={exportar} disabled={!pedidos?.length} className={`${BOTON_SECUNDARIO} ml-auto`}>
          <Download className="size-4" /> Excel del detalle
        </button>
      </div>
      {error && <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-500/10 dark:text-red-200">{error}</p>}
      {!pedidos && !error && <p className="mt-2 text-sm text-neutral-500">Cargando…</p>}
      {pedidos && (
        <div className="mt-2 max-h-[45vh] overflow-auto">
          <table className="w-full min-w-[1400px] text-xs">
            <thead className="sticky top-0 bg-[#fbfaf6] dark:bg-neutral-900">
              <tr className="border-b border-[#e7e3d6] dark:border-white/10">
                {["Cod", "F. reg", "Cliente", "Celular", "Pedido", "Monto", "Destino", "Tipo de venta", "Cerrado por (ficha)", "Cómo se contó", "Por qué (dato usado)", "Flujos dice", "Cambio en el CRM", "Comisión"].map((t) => (
                  <th key={t} className={TH}>
                    {t}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibles.map((p) => {
                const cl = CLASES[p.clasificacion];
                return (
                  <tr
                    key={p.id}
                    onClick={() => onAbrir?.(p.codigo)}
                    className={`border-b border-[#efece2] align-top dark:border-white/5 ${onAbrir ? "cursor-pointer hover:bg-[#f9f8f3] dark:hover:bg-white/5" : ""}`}
                    title={onAbrir ? "Abrir la ficha" : undefined}
                  >
                    <td className={`${TD} font-mono`}>{p.codigo}</td>
                    <td className={TD}>{p.fecha_registro}</td>
                    <td className="px-2 py-2 font-semibold">{p.cliente}</td>
                    <td className={`${TD} font-mono`}>{p.celular || "—"}</td>
                    <td className="max-w-[200px] px-2 py-2">{p.pedido}</td>
                    <td className={TD}>{soles(Number(p.monto))}</td>
                    <td className={`${TD} ${p.destino === "LIMA" ? COLOR.lima : COLOR.provincia}`}>{p.destino === "LIMA" ? "Lima" : "Provincia"}</td>
                    <td className={TD}>{p.tipo_venta || <span className="text-red-700 dark:text-red-300">—</span>}</td>
                    <td className={TD}>{p.cerrado_por || "—"}</td>
                    <td className={TD}>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${cl.tono}`}>{cl.texto}</span>
                    </td>
                    <td className="max-w-[280px] px-2 py-2 text-neutral-600 dark:text-neutral-300">{p.motivo}</td>
                    <td className="px-2 py-2" title={p.flujos_como || undefined}>
                      {p.flujos === "IA" ? (
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${cl.suma ? "bg-orange-100 text-orange-900 dark:bg-orange-500/15 dark:text-orange-200" : "bg-neutral-200 text-neutral-700 dark:bg-white/10 dark:text-neutral-300"}`}>
                          {cl.suma ? "⚠ IA" : "IA"}
                        </span>
                      ) : p.flujos === "ASESORA" ? (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200">Asesora</span>
                      ) : (
                        <span className="text-neutral-400">No encontrado</span>
                      )}
                      {p.flujos_como && <span className="block text-[10px] text-neutral-500">{p.flujos_como}</span>}
                    </td>
                    <td className={`max-w-[200px] px-2 py-2 ${/→\s*ASESOR/i.test(p.cambio ?? "") ? "font-semibold text-orange-800 dark:text-orange-200" : "text-neutral-500"}`}>
                      {p.cambio || "—"}
                    </td>
                    <td className={`${TD} font-semibold ${COLOR.comision}`}>{cl.suma ? soles(comisionDe(p)) : "—"}</td>
                  </tr>
                );
              })}
              {visibles.length === 0 && (
                <tr>
                  <td colSpan={14} className="px-2 py-6 text-center text-neutral-500">
                    No hay pedidos con ese filtro.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 text-[11px] text-neutral-500">
        Cómo se decide: primero se revisa si es de <b>Shopify</b> (canal SHOPIFY, creado por la tienda, la nota menciona Shopify, o el mismo celular que un pedido de
        Shopify de ±15 días); si no, vale lo que dice <b>&quot;Cerrado por&quot;</b> en la ficha. <b>&quot;Flujos dice&quot;</b> es la &quot;Venta cerrada&quot; de Flujos
        (IA o una persona), cruzada por el pedido programado desde Pendientes o por el mismo celular de 7 días antes a 3 después.{" "}
        <b>&quot;Cambio en el CRM&quot;</b> es el último cambio de &quot;Cerrado por&quot; que quedó en el historial. Toca un pedido para abrir su ficha.
      </p>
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
