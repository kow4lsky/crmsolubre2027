/**
 * SMS masivo: plantillas, números y contador de caracteres.
 *
 * Es lo mismo que hacía el programa del escritorio (sms_core.py), pasado al
 * CRM: los datos salen del pedido en vez de un Excel. Módulo puro: lo usan el
 * panel (vista previa) y el servidor (el texto que de verdad se envía).
 */

import type { Pedido } from "./pedidos";

/** Los datos del pedido que se pueden poner en el mensaje, como {CLIENTE}. */
export const VARIABLES_SMS = [
  "CLIENTE",
  "PRIMER_NOMBRE",
  "TRACKING",
  "CLAVE",
  "CODIGO",
  "CELULAR",
  "MONTO",
  "PEDIDO",
  "DIRECCION",
  "DISTRITO",
  "PROVINCIA",
  "COURIER",
  "ESTADO",
] as const;

export const PLANTILLAS_SMS_POR_DEFECTO: { nombre: string; texto: string }[] = [
  {
    nombre: "EN OFICINA",
    texto:
      "Hola, tu pedido esta EN OFICINA recogelo HOY. Tracking: {TRACKING}  comunicate al 963280688 para brindarte tu clave de recojo.",
  },
  {
    nombre: "EN TRANSITO",
    texto: "Hola! {CLIENTE}, tu pedido ya esta EN TRANSITO. Tracking: {TRACKING}  comunicate al 963280688 para tu clave de recojo",
  },
];

/** Lo justo del pedido para armar el mensaje. */
export type PedidoParaSms = Pick<
  Pedido,
  "id" | "codigo" | "cliente" | "celular" | "tracking" | "clave" | "monto" | "pedido" | "direccion" | "distrito" | "provincia" | "courier" | "estado"
>;

export const COLUMNAS_PEDIDO_SMS =
  "id, codigo, cliente, celular, tracking, clave, monto, pedido, direccion, distrito, provincia, courier, estado";

const texto = (valor: unknown) => (valor === null || valor === undefined ? "" : String(valor).trim());

function capitalizar(palabra: string): string {
  return palabra ? palabra.charAt(0).toUpperCase() + palabra.slice(1).toLowerCase() : "";
}

export function datosDelPedido(p: PedidoParaSms): Record<string, string> {
  const cliente = texto(p.cliente);
  return {
    CLIENTE: cliente,
    PRIMER_NOMBRE: capitalizar(cliente.split(/\s+/)[0] ?? ""),
    TRACKING: texto(p.tracking),
    CLAVE: texto(p.clave),
    CODIGO: texto(p.codigo),
    CELULAR: texto(p.celular),
    MONTO: typeof p.monto === "number" ? (Number.isInteger(p.monto) ? String(p.monto) : p.monto.toFixed(2)) : "",
    PEDIDO: texto(p.pedido),
    DIRECCION: texto(p.direccion),
    DISTRITO: texto(p.distrito),
    PROVINCIA: texto(p.provincia),
    COURIER: texto(p.courier),
    ESTADO: texto(p.estado),
  };
}

// Acepta {Nombre} o [Nombre], con o sin espacios adentro.
const VARIABLE = /[{[]\s*([^{}[\]]+?)\s*[}\]]/g;

const llave = (nombre: string) => nombre.trim().toUpperCase().replace(/\s+/g, "_");

/**
 * Cambia {VARIABLE} por el dato. No distingue mayúsculas. Si la variable no
 * existe, la deja tal cual (así se nota en la vista previa).
 */
export function renderizar(plantilla: string, datos: Record<string, string>): string {
  const porLlave = new Map(Object.entries(datos).map(([k, v]) => [llave(k), v]));
  return plantilla.replace(VARIABLE, (entera, nombre: string) => {
    const valor = porLlave.get(llave(nombre));
    return valor === undefined ? entera : valor;
  });
}

export function variablesDesconocidas(plantilla: string): string[] {
  const conocidas = new Set<string>(VARIABLES_SMS);
  const raras = new Set<string>();
  for (const m of plantilla.matchAll(VARIABLE)) if (!conocidas.has(llave(m[1]))) raras.add(m[1]);
  return [...raras].sort();
}

/** Deja sólo dígitos y agrega +51 si falta. Vacío si no hay número. */
export function normalizarNumero(valor: string | null | undefined, codigoPais = "+51"): string {
  const s = texto(valor);
  if (!s) return "";
  const digitos = s.replace(/\D/g, "");
  if (!digitos) return "";
  if (s.startsWith("+")) return "+" + digitos;
  if (s.startsWith("00")) return "+" + digitos.slice(2);
  const cc = codigoPais.replace(/\D/g, "");
  if (cc && digitos.startsWith(cc) && digitos.length > 9) return "+" + digitos;
  return (cc ? "+" + cc : "") + digitos;
}

/** Un celular peruano: +51 y 9 dígitos que empiezan en 9. */
export function esCelularValido(numero: string): boolean {
  return /^\+519\d{8}$/.test(numero);
}

// Alfabeto GSM de 7 bits (el "normal" de los SMS): permite 160 caracteres.
const GSM = new Set(
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà",
);
const GSM_DOBLE = new Set("^{}\\[~]|€");

const REEMPLAZOS: Record<string, string> = { "“": '"', "”": '"', "‘": "'", "’": "'", "–": "-", "—": "-", "…": "...", "\u00a0": " " };

/**
 * Deja el texto en el alfabeto normal de los SMS: quita las tildes que no
 * entran (Á, í, ó, ú…) y cambia comillas curvas y guiones largos. Así cada
 * mensaje entra en un solo SMS de 160: con una tilde así, el SMS pasa a
 * Unicode, se parte en dos, y algunas líneas prepago lo rechazan.
 * La ñ, la é y otras letras que sí entran se dejan igual. Los emojis también.
 */
export function aTextoSms(mensaje: string): string {
  return [...mensaje]
    .map((c) => {
      if (GSM.has(c) || GSM_DOBLE.has(c)) return c;
      if (REEMPLAZOS[c]) return REEMPLAZOS[c];
      const base = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      return base && [...base].every((b) => GSM.has(b)) ? base : c;
    })
    .join("");
}

/** El mensaje tal como sale: con los datos del pedido y sin tildes que lo partan. */
export function mensajeFinal(plantilla: string, datos: Record<string, string>): string {
  return aTextoSms(renderizar(plantilla, datos));
}

export type InfoSms = { caracteres: number; limite: number; partes: number; unicode: boolean; raros: string[] };

/** Cuántos caracteres usa, el límite por SMS y en cuántos SMS se parte. */
export function infoSms(mensaje: string): InfoSms {
  const letras = [...mensaje];
  const raros = [...new Set(letras.filter((c) => !GSM.has(c) && !GSM_DOBLE.has(c)))].sort();
  if (raros.length === 0) {
    const n = letras.reduce((suma, c) => suma + (GSM_DOBLE.has(c) ? 2 : 1), 0);
    return { caracteres: n, limite: 160, partes: n <= 160 ? 1 : Math.ceil(n / 153), unicode: false, raros };
  }
  // Con una tilde rara o un emoji, el SMS pasa a Unicode: 70 por parte.
  const n = mensaje.length; // UTF-16: un emoji cuenta doble, como en el celular.
  return { caracteres: n, limite: 70, partes: n <= 70 ? 1 : Math.ceil(n / 67), unicode: true, raros };
}

/* ------------------------------------------------------------------ estados */

export type EstadoSms = "Pending" | "Processed" | "Sent" | "Delivered" | "Failed";

export const ETIQUETA_ESTADO_SMS: Record<string, string> = {
  Pending: "En cola del celular",
  Processed: "Pasó a la SIM",
  Sent: "Enviado",
  Delivered: "Entregado",
  Failed: "Falló",
};

export function etiquetaEstadoSms(estado: string): string {
  return ETIQUETA_ESTADO_SMS[estado] ?? estado;
}

/** Ya no va a cambiar: no hace falta volver a preguntarle a la app. */
export function estadoSmsFinal(estado: string): boolean {
  return estado === "Delivered" || estado === "Failed";
}

/** Ya salió del celular (enviado o entregado). */
export function smsSalio(estado: string): boolean {
  return estado === "Sent" || estado === "Delivered";
}

export type ResumenLote = { total: number; enCola: number; salieron: number; entregados: number; fallaron: number; terminado: boolean };

export function resumirLote(estados: string[]): ResumenLote {
  const salieron = estados.filter(smsSalio).length;
  const entregados = estados.filter((e) => e === "Delivered").length;
  const fallaron = estados.filter((e) => e === "Failed").length;
  const enCola = estados.length - salieron - fallaron;
  return { total: estados.length, enCola, salieron, entregados, fallaron, terminado: estados.length > 0 && enCola === 0 };
}

/** "2 h 15 min" para N mensajes a la pausa promedio (en minutos) del celular. */
export function tiempoEstimado(mensajes: number, minutosPorMensaje = 4.5): string {
  const total = Math.round(Math.max(0, mensajes - 1) * minutosPorMensaje);
  if (total < 1) return "menos de 1 min";
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`;
}
