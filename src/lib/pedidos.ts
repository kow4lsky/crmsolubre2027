/**
 * Pedidos: tipos, estados, roles de venta y los formatos que se copian a otras
 * planillas (despacho, etiquetas, SMS).
 *
 * Sin `server-only` ni React: lo usan la pantalla y las pruebas por igual.
 * Las reglas de verdad están en Postgres (`202611230001_pedidos.sql`); esto
 * las refleja para que la pantalla no ofrezca lo que la base va a rechazar.
 */

import { dayKeyInZone } from "./fechas.ts";

export type RolVenta = "admin" | "encargado" | "asesor" | "asesor_temp";

export const ROLES_VENTA: RolVenta[] = ["admin", "encargado", "asesor", "asesor_temp"];

export const ROL_VENTA_LABELS: Record<RolVenta, string> = {
  admin: "Administrador",
  encargado: "Encargado",
  asesor: "Asesor",
  asesor_temp: "Asesor temporal",
};

export function esRolVenta(valor: unknown): valor is RolVenta {
  return typeof valor === "string" && (ROLES_VENTA as string[]).includes(valor);
}

/* ----------------------------------------------------------------- estados */

export const ESTADOS = [
  "VOLVER A LLAMAR",
  "COORDINACIÓN",
  "CONFIRMADO",
  "EN TRÁNSITO",
  "EN OFICINA",
  "ENTREGADO",
  "RECHAZADO",
  "NC",
  "EN DEVOLUCIÓN",
  "DEPURADO",
] as const;

export type Estado = (typeof ESTADOS)[number];

/** Los que un asesor mueve sin pedir permiso. Igual que `estado_libre()` en la base. */
export const ESTADOS_LIBRES: Estado[] = [
  "VOLVER A LLAMAR",
  "COORDINACIÓN",
  "CONFIRMADO",
  "NC",
  "RECHAZADO",
];

/** Los que ya no se gestionan. Una actualización automática nunca los reabre. */
export const ESTADOS_CERRADOS: Estado[] = ["ENTREGADO", "RECHAZADO", "NC", "EN DEVOLUCIÓN", "DEPURADO"];

export function esEstado(valor: unknown): valor is Estado {
  return typeof valor === "string" && (ESTADOS as readonly string[]).includes(valor);
}

/** Colores de la etiqueta de estado, como en la planilla. */
export const ESTADO_COLORES: Record<Estado, string> = {
  "VOLVER A LLAMAR": "bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300",
  COORDINACIÓN: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300",
  CONFIRMADO: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  "EN TRÁNSITO": "bg-orange-100 text-orange-800 dark:bg-orange-500/15 dark:text-orange-300",
  "EN OFICINA": "bg-cyan-100 text-cyan-800 dark:bg-cyan-500/15 dark:text-cyan-300",
  ENTREGADO: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
  RECHAZADO: "bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300",
  NC: "bg-neutral-200 text-neutral-700 dark:bg-white/10 dark:text-neutral-300",
  "EN DEVOLUCIÓN": "bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300",
  DEPURADO: "bg-neutral-100 text-neutral-500 dark:bg-white/5 dark:text-neutral-400",
};

/**
 * Si alguien con ese rol puede pasar un pedido de un estado a otro sin pedir
 * permiso. Admin y encargado pueden todo; el asesor, sólo entre los libres.
 */
export function puedeCambiarEstado(rol: RolVenta, de: string, a: string): boolean {
  if (de === a) return true;
  if (rol === "admin" || rol === "encargado") return true;
  return (ESTADOS_LIBRES as string[]).includes(de) && (ESTADOS_LIBRES as string[]).includes(a);
}

/** Los estados con los que puede nacer un pedido según quién lo carga. */
export function estadosIniciales(rol: RolVenta): Estado[] {
  return rol === "admin" || rol === "encargado" ? [...ESTADOS] : [...ESTADOS_LIBRES];
}

/* --------------------------------------------------------------- opciones */

/** Las listas desplegables de la planilla. Se pueden ampliar sin tocar la base. */
export const OPCIONES = {
  destino: ["Lima", "Provincia"],
  canal: ["WASAP IA", "WEB", "SHOPIFY", "WASAP EMP", "REDES (Inst,Mess)"],
  envio: ["Express", "Indriver", "Prog.Normal", "Prov.Agencia"],
  courier: ["Olva", "Shalom", "Marvisur", "Swayp", "Solubre"],
  inventario: ["SOLUBRE", "SWAYP"],
  cerradoPor: ["ASESOR", "IA"],
  asesor: [
    "MILTON", "DIANA", "ESTEFANI", "XIMENA", "KATHYA", "PAMELA", "GERALDINE", "NATHALY",
    "YAHAIRA", "RENZO", "DIEGO", "SEBASTIAN",
  ],
} as const;

/** Cuántos pedidos trae cada página de la tabla. */
export const PEDIDOS_POR_PAGINA = 100;

/** Las columnas que pide la tabla y el formulario, sin las de migraciones recientes. */
export const COLUMNAS_PEDIDO_BASE =
  "id, codigo, fecha_creacion, fecha_registro, monto, pedido, cliente, direccion, dni, provincia, distrito, celular, destino, estado, asesor, canal, envio, courier, costo_envio, inventario, tracking, clave, nota, adelanto, pago_completo, prox_llamada, tipo_cliente, tipo_venta, cerrado_por, comision, creado_por, asignado_a, encargado, fecha_estado, fecha_confirmado, fecha_salida, fecha_entregado, ultima_gestion, estado_etiqueta, fecha_etiqueta, estado_shalom, es_prueba, extra";

/** Con la hora de la próxima llamada (migración 202611290001) y Swayp. */
export const COLUMNAS_PEDIDO_SIN_TIPO = `${COLUMNAS_PEDIDO_BASE}, prox_llamada_at, guia_swayp, estado_swayp`;

/** Con el tipo de pedido (migración 202612050001). */
export const COLUMNAS_PEDIDO = `${COLUMNAS_PEDIDO_SIN_TIPO}, tipo_pedido`;

/** Con el último contacto con el cliente (migración 202612150001). */
export const COLUMNAS_PEDIDO_CONTACTO = `${COLUMNAS_PEDIDO}, ultimo_contacto, ultimo_contacto_tipo, ultimo_contacto_por`;

/**
 * VENTA es lo normal. REPOSICIÓN y CAMBIO salen del almacén igual, pero no son
 * venta: no le suman a la asesora ni entran en la Analítica.
 */
export const TIPOS_DE_PEDIDO = ["VENTA", "REPOSICIÓN", "CAMBIO"] as const;
export type TipoDePedido = (typeof TIPOS_DE_PEDIDO)[number];

/* ------------------------------------------------------------------ tipos */

export type Pedido = {
  id: string;
  codigo: string;
  fecha_creacion: string;
  fecha_registro: string;
  monto: number;
  pedido: string;
  cliente: string;
  direccion: string | null;
  dni: string | null;
  provincia: string | null;
  distrito: string | null;
  celular: string | null;
  destino: string | null;
  estado: Estado;
  asesor: string | null;
  canal: string | null;
  envio: string | null;
  courier: string | null;
  costo_envio: number | null;
  inventario: string | null;
  tracking: string | null;
  clave: string | null;
  nota: string | null;
  adelanto: number | null;
  pago_completo: string | null;
  prox_llamada: string | null;
  /** Fecha y hora de la próxima llamada (el recordatorio). */
  prox_llamada_at?: string | null;
  /** La guía de Swayp y su último estado. Los escribe el sistema, nunca la pantalla. */
  guia_swayp?: string | null;
  estado_swayp?: string | null;
  tipo_cliente: string | null;
  tipo_venta: string | null;
  cerrado_por: string | null;
  comision: number | null;
  creado_por: string | null;
  asignado_a: string | null;
  encargado: string | null;
  fecha_estado: string | null;
  fecha_confirmado: string | null;
  fecha_salida: string | null;
  fecha_entregado: string | null;
  ultima_gestion: string | null;
  estado_etiqueta: string | null;
  fecha_etiqueta: string | null;
  estado_shalom: string | null;
  es_prueba: boolean;
  /** Falta si todavía no se corrió el SQL 202612050001: se trata como VENTA. */
  tipo_pedido?: TipoDePedido;
  /** Faltan si todavía no se corrió el SQL 202612150001. */
  ultimo_contacto?: string | null;
  ultimo_contacto_tipo?: string | null;
  ultimo_contacto_por?: string | null;
  extra: Record<string, unknown>;
};

export type PedidoItem = { producto: string; cantidad: number };

/* ---------------------------------------------------------------- formatos */

/** S/ 89.90 */
export function soles(valor: number | null | undefined): string {
  const numero = Number(valor ?? 0);
  return `S/ ${numero.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** "2026-11-24" → "24/11/2026". Si no es una fecha, la devuelve como vino. */
export function fechaCorta(valor: string | null | undefined): string {
  if (!valor) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(valor);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : valor;
}

const limpiar = (valor: unknown) =>
  String(valor ?? "")
    .replace(/[\t\r\n]+/g, " ")
    .trim();

export const DESPACHO_LIMA_COLUMNAS = [
  "COD", "CLIENTE", "CELULAR", "DISTRITO", "DIRECCIÓN", "MONTO", "PEDIDO", "NOTA",
];

export function filaDespachoLima(p: Pedido): string[] {
  return [p.codigo, p.cliente, p.celular, p.distrito, p.direccion, Number(p.monto ?? 0).toFixed(2), p.pedido, p.nota].map(limpiar);
}

export const DESPACHO_PROVINCIA_COLUMNAS = ["COD", "CLIENTE", "DIRECCION", "DNI", "CELULAR", "TRACKING"];

export function filaDespachoProvincia(p: Pedido): string[] {
  return [p.codigo, p.cliente, p.direccion, p.dni, p.celular, p.tracking].map(limpiar);
}

export const ETIQUETA_COLUMNAS = ["TRACKING", "CLIENTE", "DNI", "DIRECCIÓN", "PEDIDO"];

export function filaEtiqueta(p: Pedido): string[] {
  return [p.tracking, p.cliente, p.dni, p.direccion, p.pedido].map(limpiar);
}

/** Qué le falta a cada pedido para imprimir la etiqueta. */
export function faltantesDeEtiqueta(pedidos: Pedido[]): string[] {
  const nombres = ["sin tracking", "sin cliente", "sin DNI", "sin dirección", "sin pedido"];
  const cuentas = [0, 0, 0, 0, 0];
  for (const p of pedidos) {
    filaEtiqueta(p).forEach((valor, i) => {
      if (!valor) cuentas[i] += 1;
    });
  }
  return cuentas.flatMap((n, i) => (n ? [`${n} ${nombres[i]}`] : []));
}

export const SMS_COLUMNAS = ["CLIENTE", "CELULAR", "TRACKING"];

export function filaSms(p: Pedido): string[] {
  return [p.cliente, p.celular, p.tracking].map(limpiar);
}

/** Texto separado por tabulaciones: se pega directo en Google Sheets o Excel. */
export function aTabulado(filas: string[][]): string {
  return filas.map((fila) => fila.map(limpiar).join("\t")).join("\n");
}

/** CSV con punto y coma y BOM: Excel en español lo abre con acentos y columnas bien. */
export function aCsvExcel(filas: string[][]): string {
  const celda = (valor: string) => `"${valor.replace(/"/g, '""')}"`;
  return "﻿" + filas.map((fila) => fila.map(celda).join(";")).join("\r\n");
}

/* ----------------------------------------------------------------- reporte */

export type ReporteAsesor = { asesor: string; total: number; estados: [string, number][] };

export type Reporte = {
  total: number;
  monto: number;
  porAsesor: ReporteAsesor[];
  porEstado: [string, number][];
};

const ordenarConteo = (a: [string, number], b: [string, number]) => b[1] - a[1] || a[0].localeCompare(b[0], "es");

/** El resumen de "Generar reporte": cuántos tiene cada asesor y en qué estado. */
export function armarReporte(pedidos: Pedido[]): Reporte {
  const asesores = new Map<string, Map<string, number>>();
  const estados = new Map<string, number>();
  let monto = 0;

  for (const p of pedidos) {
    const asesor = limpiar(p.asesor) || "SIN ASESOR";
    const estado = limpiar(p.estado) || "SIN ESTADO";
    monto += Number(p.monto ?? 0);
    if (!asesores.has(asesor)) asesores.set(asesor, new Map());
    const delAsesor = asesores.get(asesor)!;
    delAsesor.set(estado, (delAsesor.get(estado) ?? 0) + 1);
    estados.set(estado, (estados.get(estado) ?? 0) + 1);
  }

  const porAsesor = [...asesores.entries()]
    .map(([asesor, mapa]) => ({
      asesor,
      total: [...mapa.values()].reduce((s, n) => s + n, 0),
      estados: [...mapa.entries()].sort(ordenarConteo),
    }))
    .sort((a, b) => b.total - a.total || a.asesor.localeCompare(b.asesor, "es"));

  return {
    total: pedidos.length,
    monto,
    porAsesor,
    porEstado: [...estados.entries()].sort(ordenarConteo),
  };
}

/* ------------------------------------------------------------- búsqueda */

/**
 * Lo que se escribe en la caja de búsqueda, listo para un `ilike`. Se sacan
 * los comodines de Postgres y las comas (separan condiciones en un `.or()`).
 */
export function terminoDeBusqueda(texto: string): string {
  return texto
    .toLowerCase()
    .replace(/[%_,()\\*]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/* --------------------------------------------------- productos del pedido */

/** Las cantidades rápidas del desplegable. Más que eso va por "Otro monto". */
export const CANTIDADES_RAPIDAS = ["1", "2", "3", "4", "5"] as const;

/** Un renglón del formulario: producto, cantidad elegida y, si es "otro", la escrita. */
export type LineaDeProducto = { producto: string; cantidad: string; otra: string };

export const OTRA_CANTIDAD = "otro";

/** La cantidad de un renglón, o null si todavía no es válida. */
export function cantidadDeLinea(linea: LineaDeProducto): number | null {
  const texto = linea.cantidad === OTRA_CANTIDAD ? linea.otra : linea.cantidad;
  const numero = Number(String(texto).replace(",", ".").trim());
  return Number.isFinite(numero) && numero > 0 && Number.isInteger(numero) ? numero : null;
}

/** Los renglones → productos del pedido. Si un producto se repite, se suma. */
export function juntarLineas(lineas: LineaDeProducto[]): PedidoItem[] {
  const total = new Map<string, number>();
  for (const linea of lineas) {
    const cantidad = cantidadDeLinea(linea);
    if (!linea.producto || cantidad === null) continue;
    total.set(linea.producto, (total.get(linea.producto) ?? 0) + cantidad);
  }
  return [...total.entries()].map(([producto, cantidad]) => ({ producto, cantidad }));
}

/** Lo que ya lleva un pedido → renglones del formulario. */
export function lineasDe(items: PedidoItem[]): LineaDeProducto[] {
  return items.map(({ producto, cantidad }) => {
    const texto = String(Number(cantidad));
    const rapida = (CANTIDADES_RAPIDAS as readonly string[]).includes(texto);
    return { producto, cantidad: rapida ? texto : OTRA_CANTIDAD, otra: rapida ? "" : texto };
  });
}

/** "3xSOLUBRE, 1xCEPILLO VERDE": la línea de resumen que se ve en la tabla. */
export function resumenDeProductos(items: PedidoItem[]): string {
  return items.map(({ producto, cantidad }) => `${Number(cantidad)}x${producto}`).join(", ");
}

/**
 * Si un pedido ya salió del inventario.
 *
 * Lima: recién cuando está ENTREGADO. Provincia: desde que sale a la agencia
 * (EN TRÁNSITO); sigue contando en EN OFICINA y ENTREGADO, porque el paquete
 * ya no está en el almacén. Sin destino se trata como Lima.
 */
export function saleDeInventario(destino: string | null, estado: string): boolean {
  const esProvincia = (destino ?? "").trim().toUpperCase().startsWith("PROV");
  if (esProvincia) return estado === "EN TRÁNSITO" || estado === "EN OFICINA" || estado === "ENTREGADO";
  return estado === "ENTREGADO";
}

/* ------------------------------------------------- inventario y entrega */

/**
 * Qué envíos corresponden a cada inventario:
 *   SWAYP   → Express o Prog.Normal, y el courier es siempre Swayp.
 *   SOLUBRE → Indriver (courier Solubre) o Prov.Agencia (Shalom, Olva o Marvisur).
 */
export function enviosPara(inventario: string | null | undefined): string[] {
  const clave = (inventario ?? "").trim().toUpperCase();
  if (clave === "SWAYP") return ["Express", "Prog.Normal"];
  if (clave === "SOLUBRE") return ["Indriver", "Prov.Agencia"];
  return [];
}

export type OpcionesDeCourier = {
  opciones: string[];
  /** Si el courier sale solo y no se puede cambiar. */
  fijo: string | null;
};

export function courierPara(inventario: string | null | undefined, envio: string | null | undefined): OpcionesDeCourier {
  const clave = (inventario ?? "").trim().toUpperCase();
  if (clave === "SWAYP") return { opciones: ["Swayp"], fijo: "Swayp" };
  if (clave === "SOLUBRE") {
    if (envio === "Indriver") return { opciones: ["Solubre"], fijo: "Solubre" };
    if (envio === "Prov.Agencia") return { opciones: ["Shalom", "Olva", "Marvisur"], fijo: null };
  }
  return { opciones: [], fijo: null };
}

/**
 * Deja envío y courier de acuerdo con el inventario: lo que no corresponde se
 * vacía y el courier fijo se pone solo. Se usa al cambiar inventario o envío.
 */
export function ajustarEntrega(datos: { inventario: string; envio: string; courier: string }) {
  const envio = enviosPara(datos.inventario).includes(datos.envio) ? datos.envio : "";
  const { opciones, fijo } = courierPara(datos.inventario, envio);
  const courier = fijo ?? (opciones.includes(datos.courier) ? datos.courier : "");
  return { inventario: datos.inventario, envio, courier };
}

/** Qué está mal en la entrega de un pedido, o null si está bien. */
export function errorDeEntrega(datos: { inventario: string; envio: string; courier: string }): string | null {
  if (!datos.inventario) return null;
  if (datos.envio && !enviosPara(datos.inventario).includes(datos.envio)) {
    return `El envío ${datos.envio} no corresponde al inventario ${datos.inventario}. Elige otro envío.`;
  }
  const { opciones } = courierPara(datos.inventario, datos.envio);
  if (datos.courier && opciones.length && !opciones.includes(datos.courier)) {
    return `El courier ${datos.courier} no corresponde a ${datos.inventario} con envío ${datos.envio}. Elige otro courier.`;
  }
  return null;
}

/** Los estados en los que celular, destino, inventario, envío y courier son obligatorios. */
export const ESTADOS_CON_ENTREGA_OBLIGATORIA: Estado[] = ["CONFIRMADO"];

/** Los estados que exigen programar la próxima llamada (fecha y hora). */
export const ESTADOS_CON_LLAMADA_OBLIGATORIA: Estado[] = ["VOLVER A LLAMAR", "COORDINACIÓN"];

/** Qué dato falta para poder guardar en ese estado, o null. */
export function faltaParaEstado(datos: {
  estado: string;
  celular: string;
  destino: string;
  inventario: string;
  envio: string;
  courier: string;
  /** Fecha y hora de la próxima llamada, como la da el campo ("2026-11-25T16:00"). */
  proxLlamada?: string;
}): string | null {
  if ((ESTADOS_CON_LLAMADA_OBLIGATORIA as string[]).includes(datos.estado)) {
    return momentoDeLima(datos.proxLlamada ?? "")
      ? null
      : `Para dejarlo ${datos.estado} programa la próxima llamada (fecha y hora).`;
  }
  if (!(ESTADOS_CON_ENTREGA_OBLIGATORIA as string[]).includes(datos.estado)) return null;
  const faltan = [
    !datos.celular.trim() && "Celular",
    !datos.destino && "Destino",
    !datos.inventario && "Inventario",
    !datos.envio && "Envío",
    !datos.courier && "Courier",
  ].filter(Boolean) as string[];
  if (!faltan.length) return null;
  return `Para dejarlo ${datos.estado} completa: ${faltan.join(", ")}.`;
}

/* ------------------------------------------------------- hora de Lima */

/** Perú no cambia la hora en el año: siempre UTC-5. */
const LIMA_MS = 5 * 60 * 60 * 1000;

/** Lo que devuelve un campo fecha y hora ("2026-11-24T15:30"), leído en hora de Lima. */
export function momentoDeLima(local: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(local.trim());
  return m ? `${m[1]}T${m[2]}:${m[3]}:00-05:00` : null;
}

/** Un momento guardado → el valor del campo fecha y hora, en hora de Lima. */
export function aLocalDeLima(momento: string | null | undefined): string {
  if (!momento) return "";
  const t = new Date(momento).getTime();
  if (Number.isNaN(t)) return "";
  return new Date(t - LIMA_MS).toISOString().slice(0, 16);
}

/** "24/11/2026 15:30", en hora de Lima. */
export function fechaYHoraDeLima(momento: string | null | undefined): string {
  const local = aLocalDeLima(momento);
  if (!local) return "";
  return `${fechaCorta(local.slice(0, 10))} ${local.slice(11, 16)}`;
}

/** Página pública de Swayp para seguir una guía. */
export function urlDeSeguimientoSwayp(guia: string): string {
  return `https://www.swayp.co/tracking/${encodeURIComponent(guia)}`;
}

/* ------------------------------------------------ productos de afuera */

const normalizarNombre = (valor: string) =>
  valor
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9Ñ]+/g, " ")
    .trim();

/** El producto del catálogo que nombra un título de afuera (Shopify, Flujos) ("Solubre Limpieza para Pisos" → SOLUBRE). */
export function productoDelCatalogo(titulo: string, catalogo: string[]): string | null {
  const t = ` ${normalizarNombre(titulo)} `;
  const candidatos = catalogo.filter((nombre) => t.includes(` ${normalizarNombre(nombre)} `));
  // Si coinciden varios, el más largo: "CEPILLO DOBLE NEGRO" antes que "CEPILLO".
  return candidatos.sort((a, b) => b.length - a.length)[0] ?? null;
}


/* ------------------------------------------------- estado único y bloqueo */

export type EstadoVisible = {
  /** Lo que se lee en la columna: el estado del courier tal cual, o el del CRM. */
  texto: string;
  /** De quién es ese estado: el courier o el CRM. */
  courier: "SWAYP" | "SHALOM" | "OLVA" | null;
  /** Clases de color. */
  color: string;
};

const AMARILLO = ESTADO_COLORES["EN TRÁNSITO"];

/** Estados de los couriers que piden atención: se pintan de rojo. */
const PROBLEMA_COURIER = /novedad|revisi|cancel|indemniz|devoluc|devuelto|rechaz/i;

/** Los estados de Shalom tal como se guardan (la etiqueta en mayúsculas). */
export const ESTADOS_SHALOM = ["EN ORIGEN", "EN TRÁNSITO", "EN REPARTO", "EN DESTINO", "ENTREGADO", "DEVUELTO"] as const;

/** Los estados de Olva (se guardan en la misma columna, `estado_shalom`). Igual que `ESTADOS_OLVA` de olva.ts. */
export const ESTADOS_DE_OLVA = ["EN ORIGEN", "EN TRÁNSITO", "EN REPARTO", "LISTO PARA RECOJO", "ENTREGADO", "DEVUELTO"] as const;

/** Los estados de una guía de Swayp, en el orden del recorrido. Igual que `ESTADOS_SWAYP` de swayp.ts. */
export const ESTADOS_DE_SWAYP = [
  "Generada", "Preparada", "Por recolectar", "Asignada", "Reparto", "Novedad", "Entregada",
  "Revisión", "Cancelación", "Cancelada", "Indemnizada", "Devolución confirmada",
] as const;

const C = {
  gris: "bg-slate-100 text-slate-700 dark:bg-slate-500/15 dark:text-slate-300",
  ambar: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  celeste: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300",
  azul: "bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300",
  lila: "bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300",
  naranja: "bg-orange-100 text-orange-800 dark:bg-orange-500/15 dark:text-orange-300",
  verde: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
  rojo: "bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300",
};

/** El color de cada estado del courier, parecido al de su propio panel. */
export function colorDeCourier(courier: "SWAYP" | "SHALOM" | "OLVA", texto: string): string {
  const t = texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (courier === "SHALOM" || courier === "OLVA") {
    if (t.includes("origen")) return C.ambar;
    if (t.includes("recojo")) return C.lila;
    if (t.includes("transito") || t.includes("reparto")) return C.celeste;
    if (t.includes("destino")) return C.lila;
  } else {
    if (t.includes("generada") || t.includes("preparada")) return C.gris;
    if (t.includes("recolectar")) return C.ambar;
    if (t.includes("asignada")) return C.celeste;
    if (t.includes("reparto")) return C.azul;
    if (t.includes("novedad") || t.includes("revision")) return C.naranja;
    if (t.includes("indemniz")) return C.gris;
  }
  if (/entregad/.test(t)) return C.verde;
  if (PROBLEMA_COURIER.test(t)) return C.rojo;
  return AMARILLO;
}

/** Prefijos del filtro de estado para los estados de los couriers. */
export const FILTRO_SHALOM = "Shalom · ";
export const FILTRO_SWAYP = "Swayp · ";
export const FILTRO_OLVA = "Olva · ";

/** Las opciones del filtro "Estado": las del CRM y, debajo, las de Shalom, Olva y Swayp. */
export const OPCIONES_FILTRO_ESTADO: string[] = [
  ...ESTADOS,
  ...ESTADOS_SHALOM.map((e) => `${FILTRO_SHALOM}${e}`),
  ...ESTADOS_DE_OLVA.map((e) => `${FILTRO_OLVA}${e}`),
  ...ESTADOS_DE_SWAYP.map((e) => `${FILTRO_SWAYP}${e}`),
];

export type FiltroEstado = { crm: string[]; shalom: string[]; swayp: string[]; olva?: string[] };

/** Separa lo elegido en el filtro por columna: estado del CRM, de Shalom, de Olva y de Swayp. */
export function separarFiltroEstado(valores: string[]): Required<FiltroEstado> {
  const crm: string[] = [];
  const shalom: string[] = [];
  const swayp: string[] = [];
  const olva: string[] = [];
  for (const v of valores) {
    if (v.startsWith(FILTRO_SHALOM)) shalom.push(v.slice(FILTRO_SHALOM.length));
    else if (v.startsWith(FILTRO_SWAYP)) swayp.push(v.slice(FILTRO_SWAYP.length));
    else if (v.startsWith(FILTRO_OLVA)) olva.push(v.slice(FILTRO_OLVA.length));
    else crm.push(v);
  }
  return { crm, shalom, swayp, olva };
}

/** El filtro `or` de PostgREST para esas tres columnas (los valores van entre comillas). */
export function filtroOrDeEstado(f: FiltroEstado): string {
  const lista = (vs: string[]) => vs.map((v) => `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`).join(",");
  return [
    f.crm.length ? `estado.in.(${lista(f.crm)})` : "",
    // Shalom y Olva guardan su estado en la misma columna: se separan por courier.
    f.shalom.length ? `and(estado_shalom.in.(${lista(f.shalom)}),courier.not.ilike.*olva*)` : "",
    f.olva?.length ? `and(estado_shalom.in.(${lista(f.olva)}),courier.ilike.*olva*)` : "",
    f.swayp.length ? `and(estado_swayp.in.(${lista(f.swayp)}),guia_swayp.not.is.null)` : "",
  ]
    .filter(Boolean)
    .join(",");
}

/**
 * Lo que muestra la columna ESTADO: una sola, con el estado que importa.
 * - En gestión: el estado del CRM.
 * - Ya despachado: el de Swayp (Lima) o el de Shalom (provincia), tal cual.
 * - Al final: ENTREGADO, lo haya entregado quien lo haya entregado.
 * El estado del CRM sigue por dentro para filtros, Analítica y entregados.
 */
export function estadoVisible(
  p: Pick<Pedido, "estado" | "tracking" | "estado_shalom"> & { estado_swayp?: string | null; guia_swayp?: string | null; courier?: string | null },
): EstadoVisible {
  const swayp = (p.estado_swayp ?? "").trim();
  const shalom = (p.estado_shalom ?? "").trim();
  const deProvincia = /olva/i.test(p.courier ?? "") ? "OLVA" : "SHALOM";
  const courier: EstadoVisible["courier"] = swayp && p.guia_swayp ? "SWAYP" : shalom ? deProvincia : null;
  const colorCrm = esEstado(p.estado) ? ESTADO_COLORES[p.estado] : ESTADO_COLORES.NC;

  // Los estados finales del CRM mandan: lo decidió el courier o el administrador.
  if (["ENTREGADO", "RECHAZADO", "DEPURADO"].includes(p.estado) || !courier) {
    return { texto: p.estado, courier: p.estado === "ENTREGADO" ? courier : null, color: colorCrm };
  }
  const texto = courier === "SWAYP" ? swayp : shalom;
  return { texto, courier, color: colorDeCourier(courier, texto) };
}

/**
 * Un pedido que ya salió (tiene guía de Swayp o tracking): la asesora sólo
 * puede verlo y añadir notas; para cambiar algo pide autorización. Igual que
 * `pedido_despachado()` en la base.
 */
export function pedidoDespachado(p: { tracking?: string | null; guia_swayp?: string | null } | null | undefined): boolean {
  return Boolean((p?.tracking ?? "").trim() || (p?.guia_swayp ?? "").trim());
}

export function bloqueadoPara(rol: RolVenta, p: Parameters<typeof pedidoDespachado>[0]): boolean {
  return (rol === "asesor" || rol === "asesor_temp") && pedidoDespachado(p);
}

/* ------------------------------------------------- contacto con el cliente */

export const TIPOS_DE_CONTACTO = [
  { valor: "LLAMADA", texto: "Llamada" },
  { valor: "WHATSAPP", texto: "WhatsApp" },
  { valor: "NO CONTESTA", texto: "No contesta" },
] as const;

export type Semaforo = "verde" | "amarillo" | "rojo";

/** Los estados en los que hay que llamar al cliente para que pague y recoja. */
export function pideContacto(p: { estado: string }): boolean {
  return p.estado === "EN TRÁNSITO" || p.estado === "EN OFICINA";
}

const DIA_MS = 86_400_000;

/** Días calendario (de Lima) entre el último contacto y hoy; null si nunca. */
export function diasSinContacto(ultimo: string | null | undefined, ahora: Date = new Date()): number | null {
  if (!ultimo) return null;
  const dia = dayKeyInZone(ultimo, "America/Lima");
  const hoy = dayKeyInZone(ahora, "America/Lima");
  if (!dia || !hoy) return null;
  return Math.max(0, Math.round((Date.parse(`${hoy}T00:00:00Z`) - Date.parse(`${dia}T00:00:00Z`)) / DIA_MS));
}

/** Verde: contactado hoy. Amarillo: en los últimos 3 días. Rojo: 4 o más, o nunca. */
export function semaforoDeContacto(ultimo: string | null | undefined, ahora: Date = new Date()): Semaforo {
  const dias = diasSinContacto(ultimo, ahora);
  if (dias === null || dias >= 4) return "rojo";
  return dias === 0 ? "verde" : "amarillo";
}

/** Saldo por cobrar: el monto menos el adelanto. */
export function saldoPendiente(p: { monto: number | null; adelanto: number | null }): number {
  return Math.max(0, Math.round((Number(p.monto ?? 0) - Number(p.adelanto ?? 0)) * 100) / 100);
}
