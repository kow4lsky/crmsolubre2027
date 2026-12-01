/**
 * Comisiones del esquema anterior (hasta octubre de 2026): una tarifa por
 * entrega según el tipo de venta y el destino, sólo de lo que cerró la asesora.
 * Desde noviembre rige la evaluación de los informes (`evaluacion.ts`).
 */

export const ULTIMO_MES_CON_COMISIONES = "2026-10";

export function usaComisionesAntiguas(mes: string): boolean {
  return mes <= ULTIMO_MES_CON_COMISIONES;
}

export const TIPOS_DE_VENTA = ["RECUPERAVENTAS", "PROMOCION 1", "PROMOCION 2", "PROMOCION 3"] as const;
export type TipoDeVenta = (typeof TIPOS_DE_VENTA)[number];
export type Destino = "LIMA" | "PROVINCIA";

export const NOMBRE_TIPO: Record<TipoDeVenta | "SIN TIPO", string> = {
  RECUPERAVENTAS: "Recuperaventas",
  "PROMOCION 1": "Promoción 1",
  "PROMOCION 2": "Promoción 2",
  "PROMOCION 3": "Promoción 3",
  "SIN TIPO": "Sin tipo de venta",
};

export type Tarifas = Record<Destino, Record<TipoDeVenta, number>>;

/** Las de la planilla de octubre (34 entregas de Promoción 1 en Lima = S/ 51 → S/ 1.50 c/u). */
export const TARIFAS_POR_DEFECTO: Tarifas = {
  LIMA: { RECUPERAVENTAS: 0, "PROMOCION 1": 1.5, "PROMOCION 2": 3, "PROMOCION 3": 4 },
  PROVINCIA: { RECUPERAVENTAS: 0, "PROMOCION 1": 3, "PROMOCION 2": 5, "PROMOCION 3": 7 },
};

export function tarifasDe(guardadas: unknown): Tarifas {
  const g = (guardadas && typeof guardadas === "object" ? guardadas : {}) as Record<string, Record<string, unknown>>;
  const fuera = structuredClone(TARIFAS_POR_DEFECTO);
  for (const destino of ["LIMA", "PROVINCIA"] as const) {
    for (const tipo of TIPOS_DE_VENTA) {
      const n = Number(g[destino]?.[tipo]);
      if (g[destino]?.[tipo] !== undefined && Number.isFinite(n) && n >= 0) fuera[destino][tipo] = n;
    }
  }
  return fuera;
}

/** "Promoción 1", "PROMO 1", "promocion1" → "PROMOCION 1"; "Recupera ventas" → "RECUPERAVENTAS". */
export function tipoDeVenta(valor: string | null | undefined): TipoDeVenta | "SIN TIPO" {
  const t = (valor ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  if (!t) return "SIN TIPO";
  if (t.includes("RECUP")) return "RECUPERAVENTAS";
  const n = /PROMO\D*([123])/.exec(t)?.[1];
  return n ? (`PROMOCION ${n}` as TipoDeVenta) : "SIN TIPO";
}

export type Grupo = {
  tipo_venta: string;
  destino: Destino;
  /** "ASESOR", "IA" o "" (sin dato). */
  cerrado: string;
  ids: string[];
  ventas: number;
  comision_planilla: number;
};

export type PersonaComisiones = { alias: string; confirmados: number; grupos: Grupo[] };

type Celda = { entregas: number; ventas: number; comision: number; ids: string[] };
const vacia = (): Celda => ({ entregas: 0, ventas: 0, comision: 0, ids: [] });
const sumar = (c: Celda, g: Grupo, comision: number) => {
  c.entregas += g.ids.length;
  c.ventas += Number(g.ventas);
  c.comision += comision;
  c.ids.push(...g.ids);
};
const centimos = (n: number) => Math.round(n * 100) / 100;

/** Una fila de la tabla de una asesora (o el detalle por tipo de venta). */
export function calcularComisiones(p: PersonaComisiones, tarifas: Tarifas) {
  const lima = vacia();
  const provincia = vacia();
  const porTipo = new Map<TipoDeVenta | "SIN TIPO", { lima: Celda; provincia: Celda; ia: string[]; sinDato: string[] }>();
  const noAsesor = { ia: [] as string[], sinDato: [] as string[], ventas: 0 };
  const sinTipo: string[] = [];
  let entregadosTodos = 0;
  let comisionPlanilla = 0;

  for (const g of p.grupos) {
    entregadosTodos += g.ids.length;
    const tipo = tipoDeVenta(g.tipo_venta);
    const fila = porTipo.get(tipo) ?? { lima: vacia(), provincia: vacia(), ia: [], sinDato: [] };
    porTipo.set(tipo, fila);
    if (g.cerrado !== "ASESOR") {
      (g.cerrado === "IA" ? noAsesor.ia : noAsesor.sinDato).push(...g.ids);
      (g.cerrado === "IA" ? fila.ia : fila.sinDato).push(...g.ids);
      noAsesor.ventas += Number(g.ventas);
      continue;
    }
    comisionPlanilla += Number(g.comision_planilla);
    if (tipo === "SIN TIPO") sinTipo.push(...g.ids);
    const tarifa = tipo === "SIN TIPO" ? 0 : tarifas[g.destino][tipo];
    const comision = tarifa * g.ids.length;
    sumar(g.destino === "PROVINCIA" ? provincia : lima, g, comision);
    sumar(g.destino === "PROVINCIA" ? fila.provincia : fila.lima, g, comision);
  }

  const orden: (TipoDeVenta | "SIN TIPO")[] = [...TIPOS_DE_VENTA, "SIN TIPO"];
  return {
    alias: p.alias,
    confirmados: p.confirmados,
    entregadosTodos,
    efectividad: p.confirmados ? Math.round((1000 * entregadosTodos) / p.confirmados) / 10 : null,
    lima: { ...lima, ventas: centimos(lima.ventas), comision: centimos(lima.comision) },
    provincia: { ...provincia, ventas: centimos(provincia.ventas), comision: centimos(provincia.comision) },
    total: {
      entregas: lima.entregas + provincia.entregas,
      ventas: centimos(lima.ventas + provincia.ventas),
      comision: centimos(lima.comision + provincia.comision),
    },
    comisionPlanilla: centimos(comisionPlanilla),
    noAsesor: { ...noAsesor, ventas: centimos(noAsesor.ventas) },
    sinTipo,
    detalle: orden.filter((t) => porTipo.has(t)).map((t) => ({ tipo: t, ...porTipo.get(t)! })),
  };
}

/** El color de la efectividad, como en el CRM anterior. */
export function rangoDeEfectividad(efectividad: number | null): { texto: string; tono: string } {
  if (efectividad === null) return { texto: "—", tono: "" };
  if (efectividad >= 76) return { texto: "Mayor a 76%", tono: "text-emerald-700 dark:text-emerald-300" };
  if (efectividad > 50) return { texto: "51% a 75%", tono: "text-amber-700 dark:text-amber-300" };
  return { texto: "Menor o igual a 50%", tono: "text-red-700 dark:text-red-300" };
}
