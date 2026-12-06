/**
 * Pagos de los pedidos: Yape, Plin, transferencias y depósitos.
 *
 * Cada pago tiene su número de operación, y un número se registra una sola
 * vez en todo el CRM. Los avisos del celular de la empresa (la notificación de
 * Yape o del banco) confirman que la plata entró. Módulo puro: lo usan el panel y el servidor, y lo prueba
 * el runner de Node.
 */

export const METODOS_PAGO = ["YAPE", "PLIN", "BCP", "INTERBANK", "BANCO DE LA NACIÓN", "BBVA", "INTERBANCARIA", "OTRO"] as const;
export type MetodoPago = (typeof METODOS_PAGO)[number];

export const ETIQUETA_METODO: Record<MetodoPago, string> = {
  YAPE: "Yape",
  PLIN: "Plin",
  BCP: "Transferencia BCP",
  INTERBANK: "Interbank",
  "BANCO DE LA NACIÓN": "Banco de la Nación",
  BBVA: "BBVA",
  INTERBANCARIA: "Interbancaria (CCI)",
  OTRO: "Otro",
};

export const ESTADOS_PAGO = ["PENDIENTE", "VERIFICADO", "RECHAZADO"] as const;
export type EstadoPago = (typeof ESTADOS_PAGO)[number];

export type Pago = {
  id: string;
  pedido_id: string | null;
  pedido_codigo: string | null;
  cliente: string | null;
  metodo: MetodoPago;
  numero_operacion: string;
  monto: number;
  fecha_pago: string | null;
  titular: string | null;
  destinatario: string | null;
  estado: EstadoPago;
  nota: string | null;
  usuario: string | null;
  revisado_por: string | null;
  revisado_at: string | null;
  created_at: string;
};

export const COLUMNAS_PAGO =
  "id, pedido_id, pedido_codigo, cliente, metodo, numero_operacion, monto, fecha_pago, titular, destinatario, estado, nota, usuario, revisado_por, revisado_at, created_at";

/** Sólo letras y números, en mayúsculas. Igual que `numero_norm` en la base. */
export function normalizarOperacion(numero: string | null | undefined): string {
  return String(numero ?? "")
    .replace(/[^0-9A-Za-z]/g, "")
    .toUpperCase();
}

export function esMetodoPago(valor: unknown): valor is MetodoPago {
  return typeof valor === "string" && (METODOS_PAGO as readonly string[]).includes(valor);
}

/** Lo pagado: los pagos que no se rechazaron. */
export function totalPagado(pagos: Pick<Pago, "monto" | "estado">[]): number {
  return Math.round(pagos.filter((p) => p.estado !== "RECHAZADO").reduce((s, p) => s + Number(p.monto || 0), 0) * 100) / 100;
}

export function faltaPagar(monto: number | null | undefined, pagos: Pick<Pago, "monto" | "estado">[]): number {
  return Math.max(0, Math.round((Number(monto || 0) - totalPagado(pagos)) * 100) / 100);
}

/** El comprobante es a la empresa: Cleancorp, Solubre o el Yape 963 280 688. */
export function esDeLaEmpresa(destinatario: string | null | undefined): boolean | null {
  const t = String(destinatario ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
  if (!t.trim()) return null;
  return /clean\s*corp|solubre|963\s*280\s*688|\*+\s*688\b/.test(t);
}

/** Lo que devuelve la IA al leer la captura, ya limpio. */
export type DatosDeComprobante = {
  metodo: MetodoPago | null;
  numero_operacion: string;
  monto: number | null;
  fecha_pago: string | null;
  titular: string;
  destinatario: string;
};

const MESES: Record<string, string> = {
  ene: "01", feb: "02", mar: "03", abr: "04", may: "05", jun: "06", jul: "07", ago: "08", set: "09", sep: "09", oct: "10", nov: "11", dic: "12",
};

/** "2026-12-03 14:05" o "03/12/2026 14:05" o "3 dic. 2026 - 02:05 p. m." → ISO en hora de Lima. */
export function leerFechaDePago(texto: string | null | undefined): string | null {
  const t = String(texto ?? "").trim().toLowerCase();
  if (!t) return null;
  let anio = "",
    mes = "",
    dia = "";
  let m = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
  if (m) [, anio, mes, dia] = m;
  else if ((m = /(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(t))) [, dia, mes, anio] = m;
  else if ((m = /(\d{1,2})\s+(?:de\s+)?([a-z]{3})[a-z.]*\s+(?:de\s+)?(\d{4})/.exec(t)) && MESES[m[2]]) {
    dia = m[1];
    mes = MESES[m[2]];
    anio = m[3];
  } else return null;
  if (anio.length === 2) anio = `20${anio}`;
  let hora = 0,
    minuto = 0;
  const h = /(\d{1,2}):(\d{2})(?::\d{2})?\s*(a\.?\s*m\.?|p\.?\s*m\.?)?/.exec(t.slice((m.index ?? 0) + m[0].length)) ?? /(\d{1,2}):(\d{2})/.exec(t);
  if (h) {
    hora = Number(h[1]);
    minuto = Number(h[2]);
    const sufijo = (h[3] ?? "").replace(/[\s.]/g, "");
    if (sufijo === "pm" && hora < 12) hora += 12;
    if (sufijo === "am" && hora === 12) hora = 0;
  }
  const n = (v: number | string) => String(v).padStart(2, "0");
  const iso = `${anio}-${n(mes)}-${n(dia)}T${n(hora)}:${n(minuto)}:00-05:00`;
  return Number.isNaN(new Date(iso).getTime()) ? null : new Date(iso).toISOString();
}

function aMetodo(valor: unknown): MetodoPago | null {
  const t = String(valor ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase();
  if (/YAPE/.test(t)) return "YAPE";
  if (/PLIN/.test(t)) return "PLIN";
  if (/INTERBANCARI|CCI/.test(t)) return "INTERBANCARIA";
  if (/INTERBANK/.test(t)) return "INTERBANK";
  if (/NACION/.test(t)) return "BANCO DE LA NACIÓN";
  if (/BBVA|CONTINENTAL/.test(t)) return "BBVA";
  if (/BCP|CREDITO/.test(t)) return "BCP";
  return t.trim() ? "OTRO" : null;
}

/** Limpia el JSON que devuelve la IA. Lo que no se entiende queda vacío. */
export function leerDatosDeComprobante(crudo: unknown): DatosDeComprobante {
  const o = (crudo && typeof crudo === "object" ? crudo : {}) as Record<string, unknown>;
  const texto = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");
  const montoTexto = texto(o.monto).replace(/[^\d.,]/g, "");
  const monto = Number(montoTexto.includes(",") && !montoTexto.includes(".") ? montoTexto.replace(",", ".") : montoTexto.replace(/,/g, ""));
  return {
    metodo: aMetodo(o.metodo),
    numero_operacion: texto(o.numero_operacion).replace(/\s+/g, ""),
    monto: Number.isFinite(monto) && monto > 0 ? Math.round(monto * 100) / 100 : null,
    fecha_pago: leerFechaDePago(texto(o.fecha)),
    titular: texto(o.titular).slice(0, 120),
    destinatario: texto(o.destinatario).slice(0, 120),
  };
}

export const COLOR_ESTADO_PAGO: Record<EstadoPago, string> = {
  PENDIENTE: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  VERIFICADO: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
  RECHAZADO: "bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300",
};

export const ETIQUETA_ESTADO_PAGO: Record<EstadoPago, string> = {
  PENDIENTE: "⏳ Por revisar",
  VERIFICADO: "✅ Verificado",
  RECHAZADO: "❌ Rechazado",
};

/** "Este número ya está registrado en el pedido WED236100 (Juan), S/ 50.00, el 03/12/2026." */
export function mensajeDeDuplicado(p: Pick<Pago, "numero_operacion" | "pedido_codigo" | "cliente" | "monto" | "created_at" | "usuario">): string {
  const fecha = new Date(p.created_at).toLocaleDateString("es-PE", { timeZone: "America/Lima" });
  return (
    `El N° de operación ${p.numero_operacion} ya está registrado` +
    (p.pedido_codigo ? ` en el pedido ${p.pedido_codigo}${p.cliente ? ` (${p.cliente})` : ""}` : "") +
    `, por S/ ${Number(p.monto).toFixed(2)}, el ${fecha}${p.usuario ? ` por ${p.usuario}` : ""}. Un comprobante no puede usarse dos veces.`
  );
}

/* ------------------------------------------- avisos del celular (Yape, BCP) */

export const ORIGENES_AVISO = ["YAPE", "BCP", "OTRO"] as const;
export type OrigenAviso = (typeof ORIGENES_AVISO)[number];

export type AvisoDePago = { origen: OrigenAviso; pagador: string | null; monto: number; texto: string };

export type PagoRecibido = {
  id: string;
  origen: OrigenAviso;
  pagador: string | null;
  monto: number;
  recibido_at: string;
  texto: string;
  pago_id: string | null;
};

export const COLUMNAS_RECIBIDO = "id, origen, pagador, monto, recibido_at, texto, pago_id";

function sinTildes(t: string): string {
  return t.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/** "1,250.50" → 1250.5; "54,90" → 54.9. */
function leerMonto(texto: string): number | null {
  let t = texto.trim();
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, "");
  else if (/^\d+,\d{1,2}$/.test(t)) t = t.replace(",", ".");
  else t = t.replace(/,/g, "");
  const n = Number(t.replace(/\.$/, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

function limpiarNombre(nombre: string): string | null {
  const t = nombre
    .replace(/^\s*(yape!?|plin!?)\s*/i, "")
    .replace(/[*]+/g, "")
    .replace(/\s+/g, " ")
    .replace(/[\s.,:;-]+$/, "")
    .trim();
  return t.length >= 2 && t.length <= 80 && /[a-záéíóúñ]/i.test(t) ? t : null;
}

/**
 * Lee la notificación que manda el celular. Sólo la plata que ENTRA: "te envió
 * un pago", "recibiste un yapeo", "te transfirió". Lo que la empresa paga o
 * cualquier otro aviso se descarta (null).
 */
export function leerAvisoDePago(app: string, titulo: string, texto: string): AvisoDePago | null {
  const completo = [titulo, texto].map((t) => String(t ?? "").trim()).filter(Boolean).join(" · ").slice(0, 1000);
  const plano = sinTildes(completo).toLowerCase();
  if (!plano) return null;
  if (/\b(enviaste|yapeaste|pagaste|realizaste|transferiste|plineaste)\b/.test(plano)) return null;
  if (!/te envio|recibiste|te yapeo|te plineo|te transfirio|te deposito|te pago|abono|deposito recibido|transferencia recibida/.test(plano)) return null;
  const m = /s\/\.?\s*([\d.,]+)/.exec(plano);
  const monto = m ? leerMonto(m[1]) : null;
  if (!monto) return null;

  // El nombre, con las mayúsculas originales.
  let pagador: string | null = null;
  const antes = /(?:^|·\s*)(?:yape!?\s*)?([^·]+?)\s+te\s+(?:envió|envio|yapeó|yapeo|plineó|plineo|transfirió|transfirio|depositó|deposito|pagó|pago)(?=[\s.,!]|$)/i.exec(completo);
  if (antes) pagador = limpiarNombre(antes[1]);
  if (!pagador) {
    const despues = /S\/\.?\s*[\d.,]+\s+de\s+([^·\d]+?)(?:\.\s|\.?$|\s·)/i.exec(completo);
    if (despues) pagador = limpiarNombre(despues[1]);
  }

  const origenTexto = sinTildes(`${app} ${completo}`).toLowerCase();
  const origen: OrigenAviso = /yape/.test(origenTexto) ? "YAPE" : /bcp|credito/.test(origenTexto) ? "BCP" : "OTRO";
  return { origen, pagador, monto, texto: completo };
}

/** "Raquel Meza" y "RAQUEL MEZA Q." o "Raquel M." son la misma persona; "Raquel Soto", no. */
export function nombresParecidos(a: string | null | undefined, b: string | null | undefined): boolean | null {
  const partes = (t: string | null | undefined) =>
    sinTildes(String(t ?? ""))
      .toLowerCase()
      .replace(/[^a-zñ\s]/g, " ")
      .split(/\s+/)
      .filter(Boolean);
  const x = partes(a);
  const y = partes(b);
  if (!x.length || !y.length) return null;
  if (x[0] !== y[0]) return false;
  if (x.length < 2 || y.length < 2) return true;
  const [p, q] = [x[1], y[1]];
  return p.startsWith(q) || q.startsWith(p);
}

const METODOS_DEL_ORIGEN: Record<OrigenAviso, MetodoPago[] | null> = {
  YAPE: ["YAPE", "PLIN"],
  // A la cuenta BCP llegan las transferencias de cualquier banco.
  BCP: ["BCP", "INTERBANK", "BANCO DE LA NACIÓN", "BBVA", "INTERBANCARIA", "OTRO"],
  OTRO: null,
};

const MINUTO = 60_000;

/**
 * Qué tan bien calza un pago registrado con un aviso del celular: menos es
 * mejor; null, no calza. Tiene que ser el mismo monto, un medio compatible y
 * una hora cercana; si los dos traen nombre, tiene que ser el mismo.
 */
export function puntajeDeCruce(
  pago: Pick<Pago, "monto" | "metodo" | "fecha_pago" | "created_at" | "titular">,
  aviso: Pick<PagoRecibido, "monto" | "origen" | "recibido_at" | "pagador">,
): number | null {
  if (Math.abs(Number(pago.monto) - Number(aviso.monto)) > 0.005) return null;
  const metodos = METODOS_DEL_ORIGEN[aviso.origen];
  if (metodos && !metodos.includes(pago.metodo)) return null;
  const nombres = nombresParecidos(pago.titular, aviso.pagador);
  if (nombres === false) return null;

  const recibido = new Date(aviso.recibido_at).getTime();
  let minutos: number;
  if (pago.fecha_pago) {
    minutos = Math.abs(recibido - new Date(pago.fecha_pago).getTime()) / MINUTO;
    // La hora del comprobante es la del pago: el aviso llega casi al mismo tiempo.
    if (minutos > (nombres ? 30 : 5)) return null;
  } else {
    // Sin hora en el comprobante: el aviso tuvo que llegar antes de registrarlo (hasta 3 días).
    const registrado = new Date(pago.created_at).getTime();
    if (recibido > registrado + 10 * MINUTO || recibido < registrado - 3 * 24 * 60 * MINUTO) return null;
    if (!nombres) return null;
    minutos = Math.abs(registrado - recibido) / MINUTO;
  }
  return minutos - (nombres ? 1000 : 0);
}

/** Empareja pagos con avisos, cada uno a lo sumo una vez, el más cercano primero. */
export function cruzarPagosConAvisos(
  pagos: Pick<Pago, "id" | "monto" | "metodo" | "fecha_pago" | "created_at" | "titular">[],
  avisos: Pick<PagoRecibido, "id" | "monto" | "origen" | "recibido_at" | "pagador">[],
): { pagoId: string; avisoId: string }[] {
  const candidatos: { pagoId: string; avisoId: string; puntaje: number }[] = [];
  for (const pago of pagos)
    for (const aviso of avisos) {
      const puntaje = puntajeDeCruce(pago, aviso);
      if (puntaje !== null) candidatos.push({ pagoId: pago.id, avisoId: aviso.id, puntaje });
    }
  candidatos.sort((a, b) => a.puntaje - b.puntaje);
  const usados = new Set<string>();
  const pares: { pagoId: string; avisoId: string }[] = [];
  for (const c of candidatos) {
    if (usados.has(c.pagoId) || usados.has(c.avisoId)) continue;
    usados.add(c.pagoId);
    usados.add(c.avisoId);
    pares.push({ pagoId: c.pagoId, avisoId: c.avisoId });
  }
  return pares;
}

export function describirAviso(a: Pick<PagoRecibido, "origen" | "pagador" | "monto" | "recibido_at">): string {
  const cuando = new Date(a.recibido_at).toLocaleString("es-PE", { timeZone: "America/Lima", dateStyle: "short", timeStyle: "short" });
  return `${a.origen === "YAPE" ? "Yape" : a.origen === "BCP" ? "BCP" : "Aviso"} de ${a.pagador ?? "(sin nombre)"} por S/ ${Number(a.monto).toFixed(2)}, ${cuando}`;
}
