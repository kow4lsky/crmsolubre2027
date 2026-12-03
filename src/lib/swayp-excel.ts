/**
 * El Excel de guías que se descarga del panel de Swayp → guías para el CRM.
 * Las columnas se reconocen por su título (guía, teléfono, estado, id…), así
 * que sirve aunque Swayp cambie el orden. Sin red ni React: lo usa la pantalla
 * y las pruebas.
 */
import { ESTADOS_DE_SWAYP } from "./pedidos.ts";

export type GuiaDelExcel = {
  guia: string;
  codigo: string;
  estado: string;
  idExterno: string;
  celular: string;
  costo: number | null;
  recaudo: number | null;
};

const normal = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Busca la columna cuyo título cumple la prueba; las preferidas primero. */
function columna(titulos: string[], pruebas: RegExp[]): number {
  for (const prueba of pruebas) {
    const i = titulos.findIndex((t) => prueba.test(t));
    if (i >= 0) return i;
  }
  return -1;
}

const numero = (t: string) => {
  const n = Number(t.replace(/[^\d.,-]/g, "").replace(",", "."));
  return t.trim() && Number.isFinite(n) ? n : null;
};

/** "Reparto", "REPARTO", "5" → { codigo: "5", estado: "Reparto" }. */
export function estadoSwaypDe(texto: string): { codigo: string; estado: string } {
  const t = texto.trim();
  if (/^\d{1,2}$/.test(t) && ESTADOS_DE_SWAYP[Number(t) - 1]) return { codigo: t, estado: ESTADOS_DE_SWAYP[Number(t) - 1] };
  const i = ESTADOS_DE_SWAYP.findIndex((e) => normal(e) === normal(t));
  return i >= 0 ? { codigo: String(i + 1), estado: ESTADOS_DE_SWAYP[i] } : { codigo: "", estado: t };
}

export type LecturaExcelSwayp = { guias: GuiaDelExcel[]; faltan: string[]; titulos: string[] };

export function leerExcelDeGuiasSwayp(filas: string[][]): LecturaExcelSwayp {
  // La fila de títulos: la primera que nombra la guía y el teléfono/celular.
  const fila = filas.findIndex((f) => {
    const ts = f.map((c) => normal(String(c ?? "")));
    return ts.some((t) => /guia|orden/.test(t)) && ts.some((t) => /telefono|celular|movil|whatsapp/.test(t));
  });
  if (fila < 0) return { guias: [], faltan: ["guía", "teléfono"], titulos: (filas[0] ?? []).map(String) };

  const titulos = filas[fila].map((c) => normal(String(c ?? "")));
  const iGuia = columna(titulos, [/^(n )?(numero de )?guia$/, /numero guia|nro guia|n guia|guia/, /orden/]);
  const iCel = columna(titulos, [/telefono destinatario|celular destinatario|telefono cliente/, /telefono|celular|movil|whatsapp/]);
  const iEstado = columna(titulos, [/^estado$/, /estado guia|estado actual/, /estado/]);
  const iId = columna(titulos, [/^id$/, /id externo|referencia|codigo pedido|id pedido|pedido/]);
  const iCosto = columna(titulos, [/flete|costo envio|costo/]);
  const iRecaudo = columna(titulos, [/recaudo|cobrar|contraentrega/]);
  const faltan = [iGuia < 0 && "guía", iCel < 0 && "teléfono"].filter(Boolean) as string[];
  if (faltan.length) return { guias: [], faltan, titulos: filas[fila].map(String) };

  const guias: GuiaDelExcel[] = [];
  const vistas = new Set<string>();
  for (const f of filas.slice(fila + 1)) {
    const celda = (i: number) => (i >= 0 ? String(f[i] ?? "").trim() : "");
    const guia = celda(iGuia).replace(/\.0+$/, "");
    if (!guia || vistas.has(guia)) continue;
    vistas.add(guia);
    const digitos = celda(iCel).replace(/\D/g, "");
    const { codigo, estado } = estadoSwaypDe(celda(iEstado));
    guias.push({
      guia,
      codigo,
      estado,
      idExterno: celda(iId).toUpperCase(),
      celular: digitos.length > 9 ? digitos.slice(-9) : digitos,
      costo: numero(celda(iCosto)),
      recaudo: numero(celda(iRecaudo)),
    });
  }
  return { guias, faltan: [], titulos: filas[fila].map(String) };
}
