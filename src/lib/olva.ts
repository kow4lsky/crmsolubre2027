/**
 * Olva Courier: el estado de un envío, leído de su página pública de
 * seguimiento (https://tracking.olvacourier.com/?q=TRACKING).
 *
 * Esa página trae el recorrido adentro, como datos: cada movimiento con
 * `statusCode`, `title`, `description`, `date` y `time`. Este módulo lo lee y
 * decide el estado. Es puro: lo prueba el runner de Node.
 */

import type { Estado } from "./pedidos";

/** Los estados de Olva tal como se guardan (en `estado_shalom`, el del courier de provincia). */
export const ESTADOS_OLVA = ["EN ORIGEN", "EN TRÁNSITO", "EN REPARTO", "LISTO PARA RECOJO", "ENTREGADO", "DEVUELTO"] as const;
export type EstadoOlva = (typeof ESTADOS_OLVA)[number];

export type MovimientoOlva = { codigo: string; titulo: string; descripcion: string; fecha: string; hora: string; lugar: string };

export function urlDeSeguimientoOlva(tracking: string): string {
  return `https://tracking.olvacourier.com/?q=${encodeURIComponent(tracking.replace(/\s+/g, ""))}`;
}

/** El tracking del CRM listo para Olva: "3248741-26". Null si no parece uno. */
export function trackingOlva(tracking: string | null | undefined): string | null {
  const limpio = (tracking ?? "").replace(/\s+/g, "");
  return /^\d{4,12}(-\d{2,4})?$/.test(limpio) ? limpio : null;
}

const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Los movimientos que trae la página, en el orden en que aparecen. */
export function leerMovimientosOlva(html: string): MovimientoOlva[] {
  const movimientos: MovimientoOlva[] = [];
  // Cada movimiento es un objeto sin otros objetos adentro y con "statusCode".
  for (const m of html.matchAll(/\{[^{}]*"statusCode"\s*:\s*"[^"]*"[^{}]*\}/g)) {
    try {
      const o = JSON.parse(m[0]) as Record<string, unknown>;
      movimientos.push({
        codigo: texto(o.statusCode).toUpperCase(),
        titulo: texto(o.title),
        descripcion: texto(o.description),
        fecha: texto(o.date),
        hora: texto(o.time),
        lugar: texto(o.location),
      });
    } catch {
      /* un pedazo que no es JSON: se salta */
    }
  }
  return movimientos;
}

/** "03/12/2026" + "11:06:56" → algo que se puede ordenar. */
function marca(m: MovimientoOlva): string {
  const [d, mes, a] = m.fecha.split("/");
  return a && mes && d ? `${a}-${mes.padStart(2, "0")}-${d.padStart(2, "0")} ${m.hora || "00:00:00"}` : "";
}

/** El último movimiento: el más nuevo por fecha y hora; si empatan, el que aparece después. */
export function ultimoMovimiento(movimientos: MovimientoOlva[]): MovimientoOlva | null {
  let ultimo: MovimientoOlva | null = null;
  for (const m of movimientos) if (!ultimo || marca(m) >= marca(ultimo)) ultimo = m;
  return ultimo;
}

const sinTildes = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** El estado del envío según su recorrido. Null si la página no trajo movimientos. */
export function estadoOlva(movimientos: MovimientoOlva[]): EstadoOlva | null {
  if (movimientos.length === 0) return null;
  const todo = (m: MovimientoOlva) => sinTildes(`${m.codigo} ${m.titulo} ${m.descripcion}`);
  const entregado = (m: MovimientoOlva) => /entregad/.test(todo(m)) && !/no entregad|en camino|listo para/.test(todo(m));
  if (movimientos.some(entregado)) return "ENTREGADO";
  const ultimo = ultimoMovimiento(movimientos);
  if (!ultimo) return null;
  const t = todo(ultimo);
  if (/devoluc|devuelt|retorno/.test(t)) return "DEVUELTO";
  if (/listo para recojo|disponible para recojo|para recoger/.test(t)) return "LISTO PARA RECOJO";
  if (/reparto/.test(t)) return "EN REPARTO";
  if (/en_ruta|en ruta|transito|camino a destino|recibido por/.test(t)) return "EN TRÁNSITO";
  return "EN ORIGEN";
}

/** Qué tan avanzado está un pedido en el CRM: nunca se lo hace retroceder. */
const AVANCE: Partial<Record<Estado, number>> = { CONFIRMADO: 1, "EN TRÁNSITO": 2, "EN OFICINA": 3, ENTREGADO: 4, "EN DEVOLUCIÓN": 4 };

/** El estado del CRM que corresponde, o null si no cambia. Igual que con Shalom. */
export function estadoCrmDesdeOlva(estado: EstadoOlva, actual: Estado): Estado | null {
  const avanceActual = AVANCE[actual];
  if (!avanceActual || actual === "ENTREGADO" || actual === "EN DEVOLUCIÓN") return null;
  const destino: Estado | null =
    estado === "EN TRÁNSITO" || estado === "EN REPARTO"
      ? "EN TRÁNSITO"
      : estado === "LISTO PARA RECOJO"
        ? "EN OFICINA"
        : estado === "ENTREGADO"
          ? "ENTREGADO"
          : estado === "DEVUELTO"
            ? "EN DEVOLUCIÓN"
            : null;
  if (!destino || destino === actual) return null;
  return (AVANCE[destino] ?? 0) > avanceActual || destino === "EN DEVOLUCIÓN" ? destino : null;
}
