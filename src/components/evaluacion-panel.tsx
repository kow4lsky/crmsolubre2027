"use client";

import { Download, Settings2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { ComisionesMes, descargarXlsx } from "@/components/comisiones-mes";
import { ListaDePedidos, type Lista } from "@/components/indicadores-pedidos";
import { BOTON_SECUNDARIO } from "@/components/pedidos-ui";
import { INPUT_CLASS, Modal, PRIMARY_BUTTON_CLASS } from "@/components/ui";
import { usaComisionesAntiguas } from "@/lib/comisiones";
import {
  BONOS_CONFIRMACION,
  type DatosConfirmacion,
  type DatosRecuperacion,
  type Esquema,
  contarSinLlamadaPorDefecto,
  evaluarConfirmacion,
  evaluarRecuperacion,
  metasConfirmacion,
  metasRecuperacion,
  rangoDelMes,
} from "@/lib/evaluacion";
import { dayKeyInZone } from "@/lib/fechas";
import { soles, type RolVenta } from "@/lib/pedidos";
import { getSupabaseBrowser } from "@/lib/supabase/browser";

type Fila =
  | ({ alias: string; esquema: "CONFIRMACION"; metas: unknown } & DatosConfirmacion)
  | ({ alias: string; esquema: "RECUPERACION"; metas: unknown } & DatosRecuperacion);

const TARJETA = "rounded-2xl border border-neutral-200 bg-white p-4 dark:border-white/10 dark:bg-white/5";
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const nombreMes = (mes: string) => {
  const [a, m] = mes.split("-").map(Number);
  return `${MESES[m - 1]} ${a}`;
};

/** Los últimos cuatro meses, del más viejo al actual. */
function mesesRecientes(hoy: string): string[] {
  const [a, m] = hoy.split("-").map(Number);
  return [3, 2, 1, 0].map((atras) => {
    const d = new Date(Date.UTC(a, m - 1 - atras, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  });
}

const porcentaje = (n: number | null) => (n === null ? "—" : `${n.toFixed(1)}%`);

/**
 * La evaluación del mes según los informes de compromiso: Yahaira por
 * confirmación (60/25/15 → bono S/ 0–300) y Nathaly por ventas recuperadas
 * (niveles → bono S/ 0–450). Cada número abre los pedidos que cuenta.
 */
export function EvaluacionPanel({
  workspaceId,
  rolVenta,
  onAbrirPedido,
  onNotice,
}: {
  workspaceId: string;
  rolVenta: RolVenta;
  onAbrirPedido?: (codigo: string) => void;
  onNotice: (mensaje: string) => void;
}) {
  const supabase = getSupabaseBrowser();
  const esAdmin = rolVenta === "admin";
  const [hoy] = useState(() => dayKeyInZone(new Date(), "America/Lima").slice(0, 7));
  const [mes, setMes] = useState(hoy);
  const [filas, setFilas] = useState<Fila[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recarga, setRecarga] = useState(0);
  const [lista, setLista] = useState<Lista | null>(null);
  const [editando, setEditando] = useState<Fila | null>(null);
  const rango = useMemo(() => rangoDelMes(mes), [mes]);
  // Contar las ventas sin llamada registrada: sí en los meses de antes de Llamadas.
  const [elegido, setElegido] = useState<{ mes: string; valor: boolean } | null>(null);
  const sinLlamada = elegido?.mes === mes ? elegido.valor : contarSinLlamadaPorDefecto(mes);
  const antiguo = usaComisionesAntiguas(mes);

  useEffect(() => {
    let vigente = true;
    void (async () => {
      setError(null);
      if (antiguo) return setFilas(null);
      const { data, error: falla } = await supabase.rpc("evaluacion_del_mes", { ws: workspaceId, desde: rango.desde, hasta: rango.hasta });
      if (!vigente) return;
      if (falla) {
        setError(/evaluacion_del_mes/.test(falla.message) ? "Falta correr el SQL nuevo en Supabase (202612160001_evaluacion.sql)." : falla.message);
        setFilas(null);
      } else setFilas((data ?? []) as Fila[]);
    })();
    return () => {
      vigente = false;
    };
  }, [supabase, workspaceId, rango, recarga, antiguo]);

  const abrir = (titulo: string, ids: string[]) => ids.length && setLista({ titulo, ids });

  const exportar = async () => {
    if (!filas) return;
    const datos: string[][] = [["Mes", "Asesora", "Esquema", "Indicador", "Valor", "Meta", "Cumplimiento", "Detalle"]];
    for (const f of filas) {
      if (f.esquema === "CONFIRMACION") {
        const r = evaluarConfirmacion(f, metasConfirmacion(f.metas));
        for (const i of r.indicadores) {
          datos.push([nombreMes(mes), f.alias, "Confirmación", `${i.nombre} (${i.peso}%)`, porcentaje(i.valor), `${i.meta}%`, porcentaje(i.cumplimiento), i.detalle]);
        }
        datos.push([nombreMes(mes), f.alias, "Confirmación", "PUNTAJE", porcentaje(r.puntaje), "", "", `Bono ${soles(r.bono)} · Ingreso ${soles(r.total)}`]);
      } else {
        const m = { ...metasRecuperacion(f.metas), contar_sin_llamada: sinLlamada };
        const r = evaluarRecuperacion(f, m);
        datos.push([nombreMes(mes), f.alias, "Recuperación", "Ventas recuperadas válidas", String(r.validas.length), String(r.meta), r.nivel, `Bono ${soles(r.bono)} · Ingreso ${soles(r.total)}`]);
        datos.push([nombreMes(mes), f.alias, "Recuperación", "Entregadas sin llamada registrada", String(f.sin_llamada.length), "", "", m.contar_sin_llamada ? "Se cuentan" : "No se cuentan"]);
        datos.push([nombreMes(mes), f.alias, "Recuperación", "Llamadas del mes", String(f.llamadas), "", "", `Conversión ${porcentaje(r.conversion)}`]);
      }
    }
    await descargarXlsx(datos, `Evaluacion_${mes}.xlsx`, "Evaluación");
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {mesesRecientes(hoy).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMes(m)}
            className={`cursor-pointer rounded-full px-3 py-1.5 text-sm font-semibold capitalize ${mes === m ? "bg-amber-500 text-neutral-950" : "bg-[#f3f1ea] text-neutral-700 hover:bg-[#e9e5d8] dark:bg-white/10 dark:text-neutral-200"}`}
          >
            {nombreMes(m)}
          </button>
        ))}
        <input type="month" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} className={`${INPUT_CLASS} h-9 w-40`} />
        {!antiguo && (
          <button type="button" onClick={() => void exportar()} disabled={!filas?.length} className={`${BOTON_SECUNDARIO} ml-auto`}>
            <Download className="size-4" /> Descargar Excel
          </button>
        )}
      </div>
      <p className="text-xs text-neutral-500">
        <b className="capitalize">{nombreMes(mes)}</b> ({rango.desde} al {rango.hasta}):{" "}
        {antiguo
          ? "se paga con el esquema anterior de comisiones por tipo de venta (hasta octubre 2026)."
          : "se evalúa con los informes de compromiso (desde noviembre 2026)."}{" "}
        Toca cualquier número para ver los pedidos que cuenta.
      </p>
      {antiguo && (
        <ComisionesMes
          workspaceId={workspaceId}
          desde={rango.desde}
          hasta={rango.hasta}
          titulo={nombreMes(mes)}
          esAdmin={esAdmin}
          onLista={abrir}
          onNotice={onNotice}
          onAbrirPedido={onAbrirPedido}
        />
      )}

      {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800 dark:bg-red-500/10 dark:text-red-200">{error}</p>}
      {filas && filas.length === 0 && <p className="text-sm text-neutral-500">No hay nadie para evaluar.</p>}

      <div className="grid gap-4 xl:grid-cols-2">
        {filas?.map((f) =>
          f.esquema === "CONFIRMACION" ? (
            <TarjetaConfirmacion key={f.alias} fila={f} esAdmin={esAdmin} onLista={abrir} onEditar={() => setEditando(f)} />
          ) : (
            <TarjetaRecuperacion
              key={f.alias}
              fila={f}
              esAdmin={esAdmin}
              sinLlamada={sinLlamada}
              onSinLlamada={(valor) => setElegido({ mes, valor })}
              onLista={abrir}
              onEditar={() => setEditando(f)}
            />
          ),
        )}
      </div>

      {lista && (
        <ListaDePedidos
          lista={lista}
          onClose={() => setLista(null)}
          onAbrir={(p) => {
            setLista(null);
            if (p.codigo) onAbrirPedido?.(p.codigo);
          }}
        />
      )}
      {editando && (
        <EditarMetas
          workspaceId={workspaceId}
          fila={editando}
          onClose={() => setEditando(null)}
          onGuardado={() => {
            setEditando(null);
            setRecarga((n) => n + 1);
            onNotice("Metas guardadas.");
          }}
        />
      )}
    </div>
  );
}

/* --------------------------------------------------------- confirmación */

function TarjetaConfirmacion({
  fila,
  esAdmin,
  onLista,
  onEditar,
}: {
  fila: Extract<Fila, { esquema: "CONFIRMACION" }>;
  esAdmin: boolean;
  onLista: (titulo: string, ids: string[]) => void;
  onEditar: () => void;
}) {
  const metas = metasConfirmacion(fila.metas);
  const r = evaluarConfirmacion(fila, metas);
  const listas: Record<string, { texto: string; ids: string[] }[]> = {
    "Entrega efectiva": [
      { texto: "Entregados", ids: fila.entregados },
      { texto: "No entregados", ids: fila.fallidos },
      { texto: "Todavía en camino (no cuentan)", ids: fila.en_camino },
    ],
    "Gestión oportuna": [{ texto: "Con gestión registrada", ids: fila.con_gestion }, { texto: "A tiempo", ids: fila.oportunos }],
    "Calidad del registro": [{ texto: "Datos incompletos", ids: fila.incompletos }],
  };
  return (
    <section className={TARJETA}>
      <Encabezado
        alias={fila.alias}
        rol="Confirmación y seguimiento de pedidos IA"
        esAdmin={esAdmin}
        onEditar={onEditar}
        grande={porcentaje(r.puntaje)}
        etiquetaGrande="Puntaje"
        bono={r.bono}
        total={r.total}
      />
      <div className="mt-4 space-y-3">
        {r.indicadores.map((i) => (
          <div key={i.nombre}>
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="font-semibold">
                {i.nombre} <span className="font-normal text-neutral-500">· peso {i.peso}%</span>
              </span>
              <span className="tabular-nums">
                <b>{porcentaje(i.valor)}</b> <span className="text-neutral-500">de meta {i.meta}%</span>
              </span>
            </div>
            <Barra valor={i.cumplimiento} />
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-neutral-500">
              <span>{i.detalle}.</span>
              <span>Cumplimiento: {porcentaje(i.cumplimiento)}</span>
              {listas[i.nombre]?.map((l) => (
                <Chip key={l.texto} texto={l.texto} ids={l.ids} onClick={() => onLista(`${fila.alias}: ${l.texto.toLowerCase()}`, l.ids)} />
              ))}
            </div>
          </div>
        ))}
      </div>
      {r.reponderado && (
        <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
          Un indicador no tiene datos este mes, así que los demás se reparten su peso.
        </p>
      )}
      <Faltantes alias={fila.alias} sinCerradoPor={fila.sin_cerrado_por} onLista={onLista} />
      <p className="mt-3 text-[11px] text-neutral-500">
        Cuenta los pedidos de la IA (cerrado por IA) con F. registro en el mes. Maduro: ya terminó o pasaron {metas.dias_maduro_lima} días (Lima) /{" "}
        {metas.dias_maduro_provincia} días (provincia) desde que salió. Bono: {BONOS_CONFIRMACION.slice(0, 4).map((b) => `${b.desde}% → ${soles(b.bono)}`).join(" · ")}.
      </p>
    </section>
  );
}

/* --------------------------------------------------------- recuperación */

function TarjetaRecuperacion({
  fila,
  esAdmin,
  sinLlamada,
  onSinLlamada,
  onLista,
  onEditar,
}: {
  fila: Extract<Fila, { esquema: "RECUPERACION" }>;
  esAdmin: boolean;
  sinLlamada: boolean;
  onSinLlamada: (valor: boolean) => void;
  onLista: (titulo: string, ids: string[]) => void;
  onEditar: () => void;
}) {
  const metas = { ...metasRecuperacion(fila.metas), contar_sin_llamada: sinLlamada };
  const r = evaluarRecuperacion(fila, metas);
  const tope = Math.max(r.niveles[0].desde, r.validas.length);
  return (
    <section className={TARJETA}>
      <Encabezado
        alias={fila.alias}
        rol="Recuperación de ventas"
        esAdmin={esAdmin}
        onEditar={onEditar}
        grande={String(r.validas.length)}
        etiquetaGrande={`Ventas recuperadas · ${r.nivel}`}
        bono={r.bono}
        total={r.total}
      />
      <div className="mt-4">
        <div className="relative h-3 rounded-full bg-neutral-100 dark:bg-white/10">
          <div className="h-3 rounded-full bg-emerald-500" style={{ width: `${Math.min(100, (100 * r.validas.length) / tope)}%` }} />
          {r.niveles.slice(0, 3).map((n) => (
            <span key={n.nivel} className="absolute -top-1 h-5 w-0.5 bg-neutral-400" style={{ left: `${(100 * n.desde) / tope}%` }} title={`${n.nivel}: ${n.desde}`} />
          ))}
        </div>
        <div className="mt-1 flex justify-between text-[11px] text-neutral-500">
          {[...r.niveles].reverse().slice(1).map((n) => (
            <span key={n.nivel}>
              {n.nivel}: {n.desde}+ → {soles(n.bono)}
            </span>
          ))}
        </div>
        <p className="mt-2 text-sm">
          {r.faltan ? (
            <>
              Le faltan <b>{r.faltan.cuantas}</b> para el <b>{r.faltan.nivel}</b>.
            </>
          ) : (
            "Llegó al nivel más alto."
          )}{" "}
          Promedio: <b>{r.promedioDiario}</b> por día (meta {metas.por_dia}, en {metas.dias} días programados).
        </p>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
        <Chip texto={sinLlamada ? "Válidas" : "Válidas (con llamada registrada)"} ids={r.validas} onClick={() => onLista(`${fila.alias}: ventas recuperadas válidas`, r.validas)} />
        <Chip
          texto={metas.contar_sin_llamada ? "Sin llamada registrada (se cuentan)" : "Sin llamada registrada (no se cuentan)"}
          ids={fila.sin_llamada}
          onClick={() => onLista(`${fila.alias}: entregadas sin llamada registrada`, fila.sin_llamada)}
        />
        <Chip texto="Posibles duplicados (no cuentan)" ids={fila.duplicados} onClick={() => onLista(`${fila.alias}: posibles duplicados`, fila.duplicados)} />
        <Chip texto="De Shopify (confirmaciones, no cuentan)" ids={fila.shopify ?? []} onClick={() => onLista(`${fila.alias}: pedidos de Shopify`, fila.shopify ?? [])} />
        <Chip texto="Cerradas por la IA (excluidas)" ids={fila.ia_excluidas} onClick={() => onLista(`${fila.alias}: cerradas por la IA`, fila.ia_excluidas)} />
        <Chip texto="Por conciliar (aún no entregadas)" ids={fila.por_conciliar} onClick={() => onLista(`${fila.alias}: por conciliar`, fila.por_conciliar)} />
      </div>
      <label className="mt-3 flex items-start gap-2 text-xs">
        <input type="checkbox" checked={sinLlamada} onChange={(e) => onSinLlamada(e.target.checked)} className="mt-0.5 size-4 accent-amber-500" />
        <span>
          Contar también las entregadas <b>sin llamada registrada</b>. Viene marcado en los meses antes de usar la sección Llamadas (hasta noviembre 2026).
        </span>
      </label>
      <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
        <Dato titulo="Llamadas del mes" valor={String(fila.llamadas)} />
        <Dato titulo="Conversión" valor={porcentaje(r.conversion)} />
        <Dato titulo="Vendido (entregado)" valor={soles(fila.monto)} />
      </div>
      <Faltantes alias={fila.alias} sinCerradoPor={fila.sin_cerrado_por} onLista={onLista} />
      <p className="mt-3 text-[11px] text-neutral-500">
        Válida: entregada en el mes, cerrada por ella (no por la IA), con llamada registrada en Llamadas (si la casilla de arriba está desmarcada) y sin otro
        pedido entregado del mismo celular en los 30 días previos. Los niveles se ajustan a los días programados.
      </p>
    </section>
  );
}

/* --------------------------------------------------------------- piezas */

function Encabezado({
  alias,
  rol,
  esAdmin,
  onEditar,
  grande,
  etiquetaGrande,
  bono,
  total,
}: {
  alias: string;
  rol: string;
  esAdmin: boolean;
  onEditar: () => void;
  grande: string;
  etiquetaGrande: string;
  bono: number;
  total: number;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 className="text-lg font-semibold">{alias}</h3>
        <p className="text-xs text-neutral-500">{rol}</p>
        {esAdmin && (
          <button type="button" onClick={onEditar} className="mt-1 inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-amber-700 hover:underline dark:text-amber-300">
            <Settings2 className="size-3.5" /> Metas
          </button>
        )}
      </div>
      <div className="flex gap-4 text-right">
        <div>
          <p className="text-[11px] uppercase tracking-wide text-neutral-500">{etiquetaGrande}</p>
          <p className="text-3xl font-semibold tabular-nums">{grande}</p>
        </div>
        <div>
          <p className="text-[11px] uppercase tracking-wide text-neutral-500">Bono</p>
          <p className={`text-3xl font-semibold tabular-nums ${bono ? "text-emerald-600 dark:text-emerald-400" : ""}`}>{soles(bono)}</p>
          <p className="text-[11px] text-neutral-500">Ingreso bruto {soles(total)}</p>
        </div>
      </div>
    </div>
  );
}

function Barra({ valor }: { valor: number | null }) {
  const color = valor === null ? "bg-neutral-300" : valor >= 95 ? "bg-emerald-500" : valor >= 80 ? "bg-lime-500" : valor >= 70 ? "bg-amber-400" : "bg-red-500";
  return (
    <div className="mt-1 h-2 rounded-full bg-neutral-100 dark:bg-white/10">
      <div className={`h-2 rounded-full ${color}`} style={{ width: `${valor ?? 0}%` }} />
    </div>
  );
}

function Chip({ texto, ids, onClick }: { texto: string; ids: string[]; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={!ids.length}
      onClick={onClick}
      className="cursor-pointer rounded-full bg-[#f3f1ea] px-2.5 py-1 font-medium text-neutral-700 hover:bg-[#e9e5d8] disabled:cursor-default disabled:opacity-50 dark:bg-white/10 dark:text-neutral-200"
    >
      {texto} <b className="tabular-nums">{ids.length}</b>
    </button>
  );
}

function Dato({ titulo, valor }: { titulo: string; valor: string }) {
  return (
    <div className="rounded-xl bg-[#f9f8f3] px-2 py-2 dark:bg-white/5">
      <p className="text-neutral-500">{titulo}</p>
      <p className="text-base font-semibold tabular-nums">{valor}</p>
    </div>
  );
}

function Faltantes({ alias, sinCerradoPor, onLista }: { alias: string; sinCerradoPor: string[]; onLista: (titulo: string, ids: string[]) => void }) {
  if (!sinCerradoPor.length) return null;
  return (
    <button
      type="button"
      onClick={() => onLista(`${alias}: sin "cerrado por"`, sinCerradoPor)}
      className="mt-3 w-full cursor-pointer rounded-xl bg-red-50 px-3 py-2 text-left text-xs text-red-800 hover:bg-red-100 dark:bg-red-500/10 dark:text-red-200"
    >
      ⚠️ {sinCerradoPor.length} pedido(s) sin &quot;cerrado por&quot;: no se sabe si fue la IA o la asesora, así que no entran en la evaluación. Toca para
      verlos y completarlos.
    </button>
  );
}

/* --------------------------------------------------------------- metas */

const CAMPOS: Record<Esquema, { clave: string; texto: string; ayuda?: string }[]> = {
  CONFIRMACION: [
    { clave: "meta_entrega", texto: "Meta de entrega efectiva (%)", ayuda: "Entregados / confirmados maduros que vale 100%." },
    { clave: "plazo_horas", texto: "Plazo de gestión (horas)", ayuda: "Tiempo para la primera gestión de un pedido de la IA." },
    { clave: "meta_oportunidad", texto: "Meta de gestión oportuna (%)" },
    { clave: "meta_calidad", texto: "Meta de calidad del registro (%)" },
    { clave: "dias_maduro_lima", texto: "Días para considerar maduro (Lima)" },
    { clave: "dias_maduro_provincia", texto: "Días para considerar maduro (provincia)" },
    { clave: "sueldo", texto: "Sueldo fijo (S/)" },
  ],
  RECUPERACION: [
    { clave: "dias", texto: "Días programados del mes", ayuda: "El informe usa 24: los niveles se ajustan a esto." },
    { clave: "por_dia", texto: "Ventas recuperadas por día (meta)" },
    { clave: "sueldo", texto: "Sueldo fijo (S/)" },
  ],
};

function EditarMetas({
  workspaceId,
  fila,
  onClose,
  onGuardado,
}: {
  workspaceId: string;
  fila: Fila;
  onClose: () => void;
  onGuardado: () => void;
}) {
  const actuales = fila.esquema === "CONFIRMACION" ? metasConfirmacion(fila.metas) : metasRecuperacion(fila.metas);
  const [valores, setValores] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(actuales).filter(([, v]) => typeof v === "number").map(([k, v]) => [k, String(v)])),
  );
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const guardar = async () => {
    setOcupado(true);
    setError(null);
    const metas = Object.fromEntries(Object.entries(valores).map(([k, v]) => [k, Number(v.replace(",", "."))]));
    const { error: falla } = await getSupabaseBrowser().rpc("guardar_evaluacion_esquema", {
      ws: workspaceId,
      persona: fila.alias,
      tipo: fila.esquema,
      valores: metas,
    });
    setOcupado(false);
    if (falla) return setError(falla.message);
    onGuardado();
  };

  return (
    <Modal title={`Metas de ${fila.alias}`} onClose={onClose}>
      <div className="mt-3 space-y-3 text-sm">
        {CAMPOS[fila.esquema].map((c) => (
          <label key={c.clave} className="block">
            <span className="font-medium">{c.texto}</span>
            <input
              inputMode="decimal"
              value={valores[c.clave] ?? ""}
              onChange={(e) => setValores((v) => ({ ...v, [c.clave]: e.target.value }))}
              className={`${INPUT_CLASS} mt-1`}
            />
            {c.ayuda && <span className="mt-0.5 block text-xs text-neutral-500">{c.ayuda}</span>}
          </label>
        ))}
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-red-800 dark:bg-red-500/10 dark:text-red-200">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={BOTON_SECUNDARIO}>
            Cancelar
          </button>
          <button type="button" disabled={ocupado} onClick={() => void guardar()} className={PRIMARY_BUTTON_CLASS}>
            {ocupado ? "Guardando…" : "Guardar metas"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
