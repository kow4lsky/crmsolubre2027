/**
 * Comisiones del esquema anterior (hasta octubre de 2026): una tarifa por
 * entrega según la efectividad del mes, el tipo de venta y el destino. La
 * efectividad cuenta todo lo entregado; la comisión, sólo lo que cerró la
 * asesora (ni la IA ni Shopify).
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

/** El rango de efectividad (entregados ÷ confirmados, contando también lo de la IA). */
export const TRAMOS = ["BAJA", "MEDIA", "ALTA"] as const;
export type Tramo = (typeof TRAMOS)[number];

export const NOMBRE_TRAMO: Record<Tramo, string> = {
  BAJA: "Efectividad menor a 50%",
  MEDIA: "Efectividad de 50% a menos de 75%",
  ALTA: "Efectividad de 75% o más",
};

export function tramoDe(efectividad: number | null): Tramo {
  if (efectividad === null || efectividad < 50) return "BAJA";
  return efectividad < 75 ? "MEDIA" : "ALTA";
}

export type TarifasDeTramo = Record<Destino, Record<TipoDeVenta, number>>;
export type Tarifas = Record<Tramo, TarifasDeTramo>;

/** El esquema de comisiones de Solubre (según efectividad y tipo de venta). Recuperaventas no paga. */
export const TARIFAS_POR_DEFECTO: Tarifas = {
  BAJA: {
    LIMA: { RECUPERAVENTAS: 0, "PROMOCION 1": 1, "PROMOCION 2": 2, "PROMOCION 3": 3.5 },
    PROVINCIA: { RECUPERAVENTAS: 0, "PROMOCION 1": 2, "PROMOCION 2": 4, "PROMOCION 3": 5.5 },
  },
  MEDIA: {
    LIMA: { RECUPERAVENTAS: 0, "PROMOCION 1": 1.5, "PROMOCION 2": 3, "PROMOCION 3": 4 },
    PROVINCIA: { RECUPERAVENTAS: 0, "PROMOCION 1": 3, "PROMOCION 2": 5, "PROMOCION 3": 7 },
  },
  ALTA: {
    LIMA: { RECUPERAVENTAS: 0, "PROMOCION 1": 1.5, "PROMOCION 2": 3, "PROMOCION 3": 6.5 },
    PROVINCIA: { RECUPERAVENTAS: 0, "PROMOCION 1": 3, "PROMOCION 2": 5, "PROMOCION 3": 12 },
  },
};

export function tarifasDe(guardadas: unknown): Tarifas {
  const g = (guardadas && typeof guardadas === "object" ? guardadas : {}) as Record<string, Record<string, Record<string, unknown>>>;
  const fuera = structuredClone(TARIFAS_POR_DEFECTO);
  for (const tramo of TRAMOS) {
    for (const destino of ["LIMA", "PROVINCIA"] as const) {
      for (const tipo of TIPOS_DE_VENTA) {
        const valor = g[tramo]?.[destino]?.[tipo];
        const n = Number(valor);
        if (valor !== undefined && valor !== null && valor !== "" && Number.isFinite(n) && n >= 0) fuera[tramo][destino][tipo] = n;
      }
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
  /** "ASESOR", "IA", "SHOPIFY" (pedido de la web: no suma comisión) o "" (sin dato). */
  cerrado: string;
  ids: string[];
  /** De `ids`: suman comisión, pero en Flujos la venta la cerró la IA. */
  flujos_ia?: string[];
  /** De `ids`: alguien cambió "Cerrado por" a ASESOR en el CRM. */
  cambiados?: string[];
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
  const porTipo = new Map<TipoDeVenta | "SIN TIPO", { lima: Celda; provincia: Celda; ia: string[]; shopify: string[]; sinDato: string[] }>();
  const noAsesor = { ia: [] as string[], sinDato: [] as string[], ventas: 0 };
  const sinTipo: string[] = [];
  // Shopify: el cliente compró en la web; cuenta en la efectividad pero no suma comisión.
  const shopify: string[] = [];
  // A revisar: suman comisión, pero Flujos dice IA o se cambiaron a ASESOR en el CRM.
  const revisar = { flujosIa: [] as string[], cambiados: [] as string[], comision: 0 };
  // La efectividad cuenta todo lo entregado (también lo de la IA) y define las tarifas.
  const entregadosTodos = p.grupos.reduce((n, g) => n + g.ids.length, 0);
  const efectividad = p.confirmados ? Math.round((1000 * entregadosTodos) / p.confirmados) / 10 : null;
  const tramo = tramoDe(efectividad);
  let comisionPlanilla = 0;

  for (const g of p.grupos) {
    const tipo = tipoDeVenta(g.tipo_venta);
    const fila = porTipo.get(tipo) ?? { lima: vacia(), provincia: vacia(), ia: [], shopify: [], sinDato: [] };
    porTipo.set(tipo, fila);
    // Sólo lo cerrado por la asesora suma comisión.
    if (g.cerrado !== "ASESOR") {
      if (g.cerrado === "SHOPIFY") {
        shopify.push(...g.ids);
        fila.shopify.push(...g.ids);
      } else {
        (g.cerrado === "IA" ? noAsesor.ia : noAsesor.sinDato).push(...g.ids);
        (g.cerrado === "IA" ? fila.ia : fila.sinDato).push(...g.ids);
      }
      noAsesor.ventas += Number(g.ventas);
      continue;
    }
    comisionPlanilla += Number(g.comision_planilla);
    if (tipo === "SIN TIPO") sinTipo.push(...g.ids);
    const tarifa = tipo === "SIN TIPO" ? 0 : tarifas[tramo][g.destino][tipo];
    const comision = tarifa * g.ids.length;
    const dudosos = new Set([...(g.flujos_ia ?? []), ...(g.cambiados ?? [])]);
    revisar.flujosIa.push(...(g.flujos_ia ?? []));
    revisar.cambiados.push(...(g.cambiados ?? []));
    revisar.comision += tarifa * dudosos.size;
    sumar(g.destino === "PROVINCIA" ? provincia : lima, g, comision);
    sumar(g.destino === "PROVINCIA" ? fila.provincia : fila.lima, g, comision);
  }

  const orden: (TipoDeVenta | "SIN TIPO")[] = [...TIPOS_DE_VENTA, "SIN TIPO"];
  return {
    alias: p.alias,
    confirmados: p.confirmados,
    entregadosTodos,
    efectividad,
    tramo,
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
    shopify,
    revisar: { ...revisar, ids: [...new Set([...revisar.flujosIa, ...revisar.cambiados])], comision: centimos(revisar.comision) },
    detalle: orden.filter((t) => porTipo.has(t)).map((t) => ({ tipo: t, ...porTipo.get(t)! })),
  };
}

/** El color de la efectividad, como en el CRM anterior. */
export function rangoDeEfectividad(efectividad: number | null): { texto: string; tono: string } {
  if (efectividad === null) return { texto: "—", tono: "" };
  const tramo = tramoDe(efectividad);
  if (tramo === "ALTA") return { texto: "75% o más", tono: "text-emerald-700 dark:text-emerald-300" };
  if (tramo === "MEDIA") return { texto: "50% a menos de 75%", tono: "text-amber-700 dark:text-amber-300" };
  return { texto: "Menor a 50%", tono: "text-red-700 dark:text-red-300" };
}
