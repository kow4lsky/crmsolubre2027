/**
 * Evaluación mensual según los informes de compromiso (sin React ni red, para
 * poder probarla). Postgres (`evaluacion_del_mes`) devuelve los pedidos de
 * cada grupo; acá se aplican los pesos, las metas y la tabla de bonos.
 */

export type Esquema = "CONFIRMACION" | "RECUPERACION";

export type MetasConfirmacion = {
  /** % de entregados sobre confirmados maduros que vale 100% de cumplimiento. */
  meta_entrega: number;
  /** Horas para la primera gestión de un pedido de la IA. */
  plazo_horas: number;
  /** % de pedidos gestionados a tiempo que vale 100%. */
  meta_oportunidad: number;
  /** % de pedidos con datos completos que vale 100%. */
  meta_calidad: number;
  dias_maduro_lima: number;
  dias_maduro_provincia: number;
  sueldo: number;
};

export type MetasRecuperacion = {
  /** Días programados del mes (la referencia del informe es 24). */
  dias: number;
  /** Ventas recuperadas por día (2 en el informe). */
  por_dia: number;
  sueldo: number;
  /** Contar las entregadas sin llamada registrada (meses antes de usar Llamadas). */
  contar_sin_llamada: boolean;
};

export const METAS_CONFIRMACION: MetasConfirmacion = {
  meta_entrega: 75,
  plazo_horas: 12,
  meta_oportunidad: 90,
  meta_calidad: 95,
  dias_maduro_lima: 5,
  dias_maduro_provincia: 12,
  sueldo: 1250,
};

export const METAS_RECUPERACION: MetasRecuperacion = { dias: 24, por_dia: 2, sueldo: 1230, contar_sin_llamada: false };

export function metasConfirmacion(guardadas: unknown): MetasConfirmacion {
  return { ...METAS_CONFIRMACION, ...soloNumeros(guardadas, METAS_CONFIRMACION) };
}

export function metasRecuperacion(guardadas: unknown): MetasRecuperacion {
  const g = (guardadas && typeof guardadas === "object" ? guardadas : {}) as Record<string, unknown>;
  return {
    ...METAS_RECUPERACION,
    ...soloNumeros(guardadas, METAS_RECUPERACION),
    contar_sin_llamada: typeof g.contar_sin_llamada === "boolean" ? g.contar_sin_llamada : METAS_RECUPERACION.contar_sin_llamada,
  };
}

function soloNumeros<T extends object>(guardadas: unknown, base: T): Partial<T> {
  if (!guardadas || typeof guardadas !== "object") return {};
  const fuera: Record<string, number> = {};
  for (const [clave, valor] of Object.entries(guardadas as Record<string, unknown>)) {
    if (!(clave in base) || typeof (base as Record<string, unknown>)[clave] !== "number") continue;
    const n = Number(valor);
    if (Number.isFinite(n) && n >= 0) fuera[clave] = n;
  }
  return fuera as Partial<T>;
}

/* --------------------------------------------------- confirmación (60/25/15) */

export type DatosConfirmacion = {
  ia: string[];
  sin_cerrado_por: string[];
  confirmados: string[];
  maduros: string[];
  entregados: string[];
  fallidos: string[];
  en_camino: string[];
  con_gestion: string[];
  oportunos: string[];
  completos: string[];
  incompletos: string[];
};

export type Indicador = {
  nombre: string;
  peso: number;
  /** El valor real (0–100) o null si no hay datos para medirlo. */
  valor: number | null;
  meta: number;
  /** Cumplimiento de la meta, 0–100 (máximo 100). */
  cumplimiento: number | null;
  detalle: string;
};

export const BONOS_CONFIRMACION = [
  { desde: 95, bono: 300 },
  { desde: 90, bono: 250 },
  { desde: 80, bono: 200 },
  { desde: 70, bono: 150 },
  { desde: 0, bono: 0 },
] as const;

const pct = (parte: number, total: number) => (total > 0 ? (100 * parte) / total : null);
const tope = (valor: number | null, meta: number) => (valor === null ? null : meta <= 0 ? 100 : Math.min(100, (100 * valor) / meta));
const redondear = (n: number) => Math.round(n * 10) / 10;

export function evaluarConfirmacion(d: DatosConfirmacion, metas: MetasConfirmacion) {
  const entrega = pct(d.entregados.length, d.maduros.length);
  // Los pedidos importados de la planilla no tienen historial: sin gestión registrada no se mide.
  const oportunidad = d.con_gestion.length ? pct(d.oportunos.length, d.ia.length) : null;
  const calidad = pct(d.completos.length, d.ia.length);

  const indicadores: Indicador[] = [
    {
      nombre: "Entrega efectiva",
      peso: 60,
      valor: entrega,
      meta: metas.meta_entrega,
      cumplimiento: tope(entrega, metas.meta_entrega),
      detalle: `${d.entregados.length} entregados de ${d.maduros.length} confirmados maduros`,
    },
    {
      nombre: "Gestión oportuna",
      peso: 25,
      valor: oportunidad,
      meta: metas.meta_oportunidad,
      cumplimiento: tope(oportunidad, metas.meta_oportunidad),
      detalle: d.con_gestion.length
        ? `${d.oportunos.length} de ${d.ia.length} gestionados en ${metas.plazo_horas} h o menos`
        : "Sin historial de gestión en este mes (pedidos importados)",
    },
    {
      nombre: "Calidad del registro",
      peso: 15,
      valor: calidad,
      meta: metas.meta_calidad,
      cumplimiento: tope(calidad, metas.meta_calidad),
      detalle: `${d.completos.length} de ${d.ia.length} con datos completos`,
    },
  ];
  return { indicadores, ...puntajeYBono(indicadores, metas.sueldo) };
}

/** Puntaje ponderado. Si un indicador no se puede medir, los demás se reparten su peso. */
export function puntajeYBono(indicadores: Indicador[], sueldo: number) {
  const medibles = indicadores.filter((i) => i.cumplimiento !== null);
  const pesos = medibles.reduce((s, i) => s + i.peso, 0);
  const puntaje = pesos ? redondear(medibles.reduce((s, i) => s + i.peso * (i.cumplimiento ?? 0), 0) / pesos) : null;
  const bono = puntaje === null ? 0 : (BONOS_CONFIRMACION.find((b) => puntaje >= b.desde)?.bono ?? 0);
  return { puntaje, bono, total: sueldo + bono, reponderado: medibles.length < indicadores.length && medibles.length > 0 };
}

/* ------------------------------------------------------- recuperación (niveles) */

export type DatosRecuperacion = {
  entregadas: string[];
  con_llamada: string[];
  sin_llamada: string[];
  duplicados: string[];
  ia_excluidas: string[];
  /** Entregadas de Shopify: confirmaciones de un pedido hecho en la web, no recuperadas. */
  shopify?: string[];
  sin_cerrado_por: string[];
  por_conciliar: string[];
  llamadas: number;
  monto: number;
};

/** Los niveles del informe (48 / 61 / 81 en 24 días), proporcionales a los días programados. */
export function nivelesRecuperacion(metas: MetasRecuperacion) {
  const escala = metas.dias / 24;
  const n1 = Math.round(metas.dias * metas.por_dia);
  const n2 = Math.max(n1 + 1, Math.round(61 * escala));
  const n3 = Math.max(n2 + 1, Math.round(81 * escala));
  return [
    { nivel: "Nivel 3", desde: n3, bono: 450 },
    { nivel: "Nivel 2", desde: n2, bono: 300 },
    { nivel: "Nivel 1", desde: n1, bono: 150 },
    { nivel: "Sin nivel", desde: 0, bono: 0 },
  ];
}

export function evaluarRecuperacion(d: DatosRecuperacion, metas: MetasRecuperacion) {
  const duplicadas = new Set(d.duplicados);
  const base = metas.contar_sin_llamada ? d.entregadas : d.con_llamada;
  const validas = base.filter((id) => !duplicadas.has(id));
  const niveles = nivelesRecuperacion(metas);
  const alcanzado = niveles.find((n) => validas.length >= n.desde) ?? niveles[niveles.length - 1];
  const siguiente = [...niveles].reverse().find((n) => n.desde > validas.length) ?? null;
  return {
    validas,
    niveles,
    nivel: alcanzado.nivel,
    bono: alcanzado.bono,
    total: metas.sueldo + alcanzado.bono,
    meta: niveles[2].desde,
    faltan: siguiente ? { nivel: siguiente.nivel, cuantas: siguiente.desde - validas.length } : null,
    promedioDiario: metas.dias ? Math.round((100 * validas.length) / metas.dias) / 100 : 0,
    conversion: d.llamadas ? redondear((100 * d.con_llamada.length) / d.llamadas) : null,
  };
}

/** La sección Llamadas existe desde fines de noviembre de 2026: antes no hay registro que exigir. */
export const PRIMER_MES_CON_LLAMADAS = "2026-12";

export function contarSinLlamadaPorDefecto(mes: string): boolean {
  return mes < PRIMER_MES_CON_LLAMADAS;
}

/** "2026-11" → { desde: "2026-11-01", hasta: "2026-11-30" }. */
export function rangoDelMes(mes: string): { desde: string; hasta: string } {
  const [anio, numero] = mes.split("-").map(Number);
  const ultimo = new Date(Date.UTC(anio, numero, 0)).getUTCDate();
  return { desde: `${mes}-01`, hasta: `${mes}-${String(ultimo).padStart(2, "0")}` };
}
