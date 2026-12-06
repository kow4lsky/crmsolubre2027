/**
 * Las conexiones con los proveedores: qué campos pide cada uno y cómo se
 * combina lo guardado en el panel con el entorno.
 *
 * Las credenciales se cargan en Configuración → Conexiones y se guardan
 * cifradas (`cifrado.ts`), así nadie tiene que tocar las variables de Vercel ni
 * volver a desplegar para conectar un canal. El entorno sigue valiendo: lo que
 * no se cargó en el panel se toma de ahí, así que una instalación que ya
 * andaba con variables sigue andando sin tocar nada.
 *
 * Módulo puro: lo usan el servidor y el panel, y lo prueba el runner de Node.
 */

export type Integracion = "openai" | "ycloud" | "zernio" | "shopify" | "swayp" | "flujos" | "shalom" | "sms" | "pagos";

export const INTEGRACIONES: Integracion[] = ["openai", "ycloud", "zernio", "shopify", "swayp", "flujos", "shalom", "sms", "pagos"];

export type Campo = {
  clave: string;
  etiqueta: string;
  /** Un secreto nunca vuelve al navegador: el panel sólo sabe si está cargado. */
  secreto: boolean;
  requerido: boolean;
  /** La variable de entorno que lo cubre si no se cargó en el panel. */
  env: string;
  porDefecto?: string;
  placeholder?: string;
  ayuda?: string;
  /** El panel ofrece generar uno al azar: es un secreto que elegimos nosotros. */
  generable?: boolean;
  formato?: "url" | "telefono";
};

/**
 * Un paso de la conexión, con lo que se completa en él justo debajo.
 *
 * El formulario *es* la lista de pasos: cada campo aparece adentro del paso
 * que lo pide, en vez de una explicación arriba y los campos sueltos abajo.
 * Quien la conecta no suele ser quien escribió el código.
 */
export type Paso = {
  /** Una dirección https:// adentro del texto se muestra como link. */
  texto: string;
  /**
   * Lo que va debajo del texto: un campo, por su clave; `"guardar"`, el botón
   * de guardar; o `"url"`, la URL del webhook. Sin esto, el paso se hace afuera
   * del CRM.
   */
  con?: string;
};

export type DefinicionDeIntegracion = {
  integracion: Integracion;
  nombre: string;
  descripcion: string;
  /**
   * En orden. Los campos que ningún paso pide son opcionales y van plegados
   * antes del paso de guardar.
   */
  pasos: Paso[];
  campos: Campo[];
  /** Si recibe eventos, la ruta del webhook. */
  webhook?: {
    ruta: string;
    /** Dónde se pega la URL, para decirlo con su nombre: "Zernio". */
    donde?: string;
  };
};

export const DEFINICIONES: Record<Integracion, DefinicionDeIntegracion> = {
  openai: {
    integracion: "openai",
    nombre: "OpenAI",
    descripcion:
      "La key que pagan los agentes, las respuestas sugeridas, el asistente y la lectura de audios e imágenes.",
    pasos: [
      {
        texto: "Crea una key en https://platform.openai.com/api-keys con Create new secret key y pégala acá.",
        con: "api_key",
      },
      { texto: "Guarda.", con: "guardar" },
      {
        texto: "En https://platform.openai.com/settings/organization/limits pon un tope de gasto por mes: es la única protección real si la key se filtra.",
      },
    ],
    campos: [
      {
        clave: "api_key",
        etiqueta: "API key",
        secreto: true,
        requerido: true,
        env: "OPENAI_API_KEY",
        placeholder: "sk-…",
      },
    ],
  },
  ycloud: {
    integracion: "ycloud",
    nombre: "YCloud (WhatsApp oficial)",
    descripcion: "WhatsApp por la API oficial de Meta, con plantillas aprobadas.",
    pasos: [
      { texto: "Copia la API key de tu cuenta de YCloud y pégala acá.", con: "api_key" },
      {
        texto: "En YCloud, crea un webhook con esta URL y los eventos whatsapp.inbound_message.received, whatsapp.smb.message.echoes y whatsapp.smb.history (los dos últimos traen lo que contestas desde la app del celular y el historial, si el número está en modo coexistencia).",
        con: "url",
      },
      {
        texto: "YCloud te muestra el secreto del webhook, que empieza con whsec_: cópialo entero acá.",
        con: "webhook_secret",
      },
      {
        texto: "Si quieres, el número por el que se le escribe primero a un contacto nuevo, en formato internacional.",
        con: "phone_number",
      },
      { texto: "Guarda.", con: "guardar" },
    ],
    campos: [
      { clave: "api_key", etiqueta: "API key", secreto: true, requerido: true, env: "YCLOUD_API_KEY" },
      {
        clave: "webhook_secret",
        etiqueta: "Secreto del webhook",
        secreto: true,
        requerido: true,
        env: "YCLOUD_WEBHOOK_SECRET",
        placeholder: "whsec_…",
      },
      {
        clave: "phone_number",
        etiqueta: "Número de WhatsApp",
        secreto: false,
        requerido: false,
        env: "YCLOUD_PHONE_NUMBER",
        placeholder: "+5491112345678",
        formato: "telefono",
      },
      {
        clave: "base_url",
        etiqueta: "URL de la API",
        secreto: false,
        requerido: false,
        env: "YCLOUD_API_BASE_URL",
        porDefecto: "https://api.ycloud.com/v2",
        formato: "url",
      },
    ],
    webhook: { ruta: "/api/webhooks/ycloud" },
  },
  zernio: {
    integracion: "zernio",
    nombre: "Zernio (WhatsApp, Instagram y Messenger)",
    descripcion: "Los tres canales de Meta a través de la bandeja de Zernio.",
    pasos: [
      {
        texto: "Crea una API key en https://zernio.com/dashboard/api-keys, con permiso de lectura y escritura, y pégala acá.",
        con: "api_key",
      },
      { texto: "Toca Generar para crear el secreto del webhook.", con: "webhook_secret" },
      { texto: "Guarda.", con: "guardar" },
      { texto: "Copia esta URL con el botón: ya trae el secreto adentro.", con: "url" },
      {
        texto: "En https://zernio.com/dashboard ve a Settings → Webhooks, crea un webhook, pega la URL y elige el evento message.received. Necesita el addon de inbox habilitado.",
      },
    ],
    campos: [
      { clave: "api_key", etiqueta: "API key", secreto: true, requerido: true, env: "ZERNIO_API_KEY" },
      {
        clave: "webhook_secret",
        etiqueta: "Secreto del webhook",
        secreto: true,
        requerido: true,
        env: "ZERNIO_WEBHOOK_SECRET",
        generable: true,
      },
      {
        clave: "base_url",
        etiqueta: "URL de la API",
        secreto: false,
        requerido: false,
        env: "ZERNIO_API_BASE_URL",
        porDefecto: "https://zernio.com/api",
        formato: "url",
      },
    ],
    webhook: { ruta: "/api/webhooks/zernio", donde: "Zernio" },
  },
  shopify: {
    integracion: "shopify",
    nombre: "Shopify (tienda y landing)",
    descripcion:
      "Cada pedido nuevo de Shopify, de la tienda o del formulario de EasySell, entra solo a Pedidos con el canal SHOPIFY.",
    pasos: [
      { texto: "Copia esta URL con el botón.", con: "url" },
      {
        texto: "En Shopify ve a Configuración → Notificaciones → Webhooks y toca Crear webhook: evento Creación de pedido (Order creation), formato JSON, pega la URL y elige la versión más nueva de la API. Guarda.",
      },
      {
        texto: "Abajo de la lista de webhooks Shopify dice \"Tus webhooks se firmarán con…\" y un código largo: cópialo entero acá.",
        con: "webhook_secret",
      },
      { texto: "El alias de la asesora que recibe los pedidos de Shopify.", con: "asesor" },
      { texto: "Guarda.", con: "guardar" },
      {
        texto: "Para probar, en Shopify toca Enviar notificación de prueba en el webhook, o haz un pedido de prueba: tiene que aparecer en Pedidos.",
      },
    ],
    campos: [
      {
        clave: "webhook_secret",
        etiqueta: "Código de firma de los webhooks",
        secreto: true,
        requerido: true,
        env: "SHOPIFY_WEBHOOK_SECRET",
      },
      {
        clave: "asesor",
        etiqueta: "Asesora que recibe los pedidos",
        secreto: false,
        requerido: false,
        env: "SHOPIFY_ASESOR",
        porDefecto: "YAHAIRA",
        placeholder: "YAHAIRA",
      },
      {
        clave: "marca_landing",
        etiqueta: "Palabra que marca un pedido de la landing",
        secreto: false,
        requerido: false,
        env: "SHOPIFY_MARCA_LANDING",
        porDefecto: "easysell",
        ayuda: "Se busca en las etiquetas y en el origen del pedido. EasySell marca los suyos con su nombre.",
      },
    ],
    webhook: { ruta: "/api/webhooks/shopify", donde: "Shopify" },
  },
  swayp: {
    integracion: "swayp",
    nombre: "Swayp (motorizado de Lima)",
    descripcion:
      "Cada cambio de estado de una guía de Swayp actualiza el pedido (EN TRÁNSITO, ENTREGADO, EN DEVOLUCIÓN) y queda en el historial de envíos.",
    pasos: [
      { texto: "Copia esta URL con el botón.", con: "url" },
      {
        texto: "En Swayp → Maestros → Integraciones → Swayp API, en el paso 3 (Notificaciones de estado), pega la URL en URL de destino.",
      },
      {
        texto: "En esa misma pantalla toca Ver secreto, cópialo entero y pégalo acá.",
        con: "webhook_secret",
      },
      {
        texto: "Opcional: en Opciones avanzadas puedes cargar el token de Swayp API, la URL base y el correo de la cuenta. Con eso el CRM trae el detalle de cada guía y ubica por celular las que no tienen guía en el CRM. Los datos del remitente y del paquete son opcionales: si faltan, Swayp usa los de tu cuenta. Después, guarda.",
        con: "guardar",
      },
    ],
    campos: [
      {
        clave: "webhook_secret",
        etiqueta: "Secreto de las notificaciones",
        secreto: true,
        requerido: true,
        env: "SWAYP_WEBHOOK_SECRET",
      },
      { clave: "api_token", etiqueta: "Token de Swayp API", secreto: true, requerido: false, env: "SWAYP_API_TOKEN" },
      {
        clave: "base_url",
        etiqueta: "URL base de la API",
        secreto: false,
        requerido: false,
        env: "SWAYP_API_BASE_URL",
        formato: "url",
        ayuda: "Swayp la entrega junto con el token (desarrollo@swayp.co).",
      },
      {
        clave: "email",
        etiqueta: "Correo de la cuenta en Swayp",
        secreto: false,
        requerido: false,
        env: "SWAYP_EMAIL",
      },
      {
        clave: "remitente_nombre",
        etiqueta: "Remitente: nombre comercial (para crear guías)",
        secreto: false,
        requerido: false,
        env: "SWAYP_REMITENTE_NOMBRE",
        porDefecto: "SOLUBRE",
      },
      { clave: "remitente_ruc", etiqueta: "Remitente: RUC o DNI", secreto: false, requerido: false, env: "SWAYP_REMITENTE_RUC" },
      {
        clave: "remitente_direccion",
        etiqueta: "Remitente: dirección de recojo (la de la bodega de Swayp)",
        secreto: false,
        requerido: false,
        env: "SWAYP_REMITENTE_DIRECCION",
      },
      { clave: "remitente_telefono", etiqueta: "Remitente: teléfono", secreto: false, requerido: false, env: "SWAYP_REMITENTE_TELEFONO" },
      {
        clave: "remitente_email",
        etiqueta: "Remitente: correo (también va como correo del cliente)",
        secreto: false,
        requerido: false,
        env: "SWAYP_REMITENTE_EMAIL",
      },
      {
        clave: "remitente_ubigeo",
        etiqueta: "Remitente: ubigeo del distrito de recojo (ej. 150116 = Lince)",
        secreto: false,
        requerido: false,
        env: "SWAYP_REMITENTE_UBIGEO",
      },
      {
        clave: "id_bodega",
        etiqueta: "ID de tu bodega en Swayp (idWarehouse)",
        secreto: false,
        requerido: false,
        env: "SWAYP_ID_BODEGA",
        ayuda: "Te lo da Swayp. Con él las guías salen de tu bodega y descuentan su inventario.",
      },
      { clave: "paquete_peso", etiqueta: "Peso del paquete en kg", secreto: false, requerido: false, env: "SWAYP_PAQUETE_PESO", porDefecto: "1" },
      {
        clave: "paquete_medidas",
        etiqueta: "Medidas del paquete en cm (largo x ancho x alto)",
        secreto: false,
        requerido: false,
        env: "SWAYP_PAQUETE_MEDIDAS",
        porDefecto: "20x15x10",
      },
    ],
    webhook: { ruta: "/api/webhooks/swayp", donde: "Swayp" },
  },
  flujos: {
    integracion: "flujos",
    nombre: "Flujos Inteligentes (ventas de la IA)",
    descripcion:
      "Cada 5 minutos el CRM trae las ventas que cerró la IA en Flujos y las deja en Pedidos pendientes, para programarlas con un botón.",
    pasos: [
      {
        texto: "En Flujos ve a MCP → pestaña Sin Restricciones → elige cualquier opción (por ejemplo OpenCode) → Renovar token → Copiar token, y pégalo acá.",
        con: "token",
      },
      { texto: "Guarda.", con: "guardar" },
      {
        texto: "En Pedidos pendientes toca Buscar ahora: tienen que aparecer las ventas de la IA de los últimos días.",
      },
    ],
    campos: [
      { clave: "token", etiqueta: "Token sin restricciones", secreto: true, requerido: true, env: "FLUJOS_MCP_TOKEN" },
      {
        clave: "url",
        etiqueta: "URL del servidor MCP",
        secreto: false,
        requerido: false,
        env: "FLUJOS_MCP_URL",
        porDefecto: "https://api.flujosinteligentes.com/functions/v1/mcp-server/v1/unrestricted",
        formato: "url",
      },
    ],
  },
  shalom: {
    integracion: "shalom",
    nombre: "Shalom PRO (envíos a provincia)",
    descripcion:
      "Registra en Shalom los envíos que elijas desde Pedidos y trae al CRM el tracking, la clave y el costo. Cada 12 horas actualiza el estado de los envíos de Shalom. Usa tu sesión de Shalom PRO: tu contraseña nunca se guarda.",
    pasos: [
      {
        texto: "En tu computadora, con Chrome, entra a https://pro.shalom.pe con tu usuario y contraseña.",
      },
      {
        texto: "Ya adentro, aprieta F12 → pestaña Application (o Aplicación) → a la izquierda Cookies → https://pro.shalom.pe. En Filter escribe enviashalom, haz doble clic en el Value (Valor) de la fila enviashalom_session, cópialo entero y pégalo acá. Después no toques \"Cerrar sesión\" en Shalom PRO: eso apaga la sesión del CRM (cerrar la pestaña sí se puede).",
        con: "sesion",
      },
      { texto: "La clave para recoger en agencia que se pone a todos los envíos.", con: "clave" },
      { texto: "Guarda.", con: "guardar" },
      {
        texto: "Prueba en Pedidos: selecciona envíos de Shalom → Archivo para Shalom → Registrar en Shalom. El CRM mantiene viva la sesión entrando a Shalom cada 20 minutos. Si un día dice que la sesión venció, repite los pasos 1 y 2.",
      },
    ],
    campos: [
      {
        clave: "sesion",
        etiqueta: "Cookie de sesión (enviashalom_session)",
        secreto: true,
        requerido: true,
        env: "SHALOM_PRO_SESION",
        placeholder: "eyJpdiI6…",
      },
      {
        clave: "clave",
        etiqueta: "Clave de seguridad de los envíos",
        secreto: false,
        requerido: false,
        env: "SHALOM_PRO_CLAVE",
        porDefecto: "1126",
      },
    ],
  },
  sms: {
    integracion: "sms",
    nombre: "SMS masivo (SMS Gateway for Android)",
    descripcion:
      "Manda SMS desde Pedidos (por ejemplo a los EN TRÁNSITO o EN OFICINA) con el chip de tu celular. El celular los envía de a uno, con la pausa que configures en la app.",
    pasos: [
      {
        texto: "En el celular de la empresa, abre la app SMS Gateway for Android y, en HOME, activa Cloud server (Local server puede quedar apagado).",
      },
      { texto: "Copia el Username que muestra la app y pégalo acá.", con: "usuario" },
      { texto: "Copia el Password que muestra la app y pégalo acá.", con: "clave" },
      { texto: "Guarda.", con: "guardar" },
      {
        texto: "En la app, en SETTINGS → Messages, pon la pausa entre mensajes (por ejemplo, de 240 a 300 segundos para que sea al azar entre 4 y 5 minutos). Deja el celular con internet, cargando y sin ahorro de batería para la app.",
      },
    ],
    campos: [
      { clave: "usuario", etiqueta: "Username", secreto: false, requerido: true, env: "SMS_GATE_USUARIO" },
      { clave: "clave", etiqueta: "Password", secreto: true, requerido: true, env: "SMS_GATE_CLAVE" },
      {
        clave: "base_url",
        etiqueta: "URL de la API",
        secreto: false,
        requerido: false,
        env: "SMS_GATE_URL",
        porDefecto: "https://api.sms-gate.app/3rdparty/v1",
        formato: "url",
      },
    ],
  },
  pagos: {
    integracion: "pagos",
    nombre: "Avisos de Yape (celular de la empresa)",
    descripcion:
      "Cada vez que al celular de la empresa le llega la notificación de un Yape (o de la app del BCP), la manda al CRM. Así los pagos que registran las asesoras se verifican solos: si el aviso llegó, la plata entró.",
    pasos: [
      { texto: "Toca Generar para crear la clave de los avisos.", con: "webhook_secret" },
      { texto: "Guarda.", con: "guardar" },
      { texto: "Copia esta URL con el botón: ya trae la clave adentro. Mándatela por WhatsApp a ti mismo para abrirla en el celular.", con: "url" },
      {
        texto: "En el celular Android donde está el Yape de la empresa, instala MacroDroid desde Play Store y crea una macro. Disparador: Notificación → Notificación recibida → elige Yape (y la app del BCP si quieres). Acción: Conectividad → Solicitud HTTP: método POST, pega la URL, y en el cuerpo (tipo application/json) escribe {\"app\":\"[notification_app_name]\",\"titulo\":\"[notification_title]\",\"texto\":\"[notification]\"} usando el botón ... para insertar cada dato.",
      },
      {
        texto: "Dale a MacroDroid el permiso de leer notificaciones y quítale el ahorro de batería. Para probar, haz un Yape de S/ 1 a la empresa: tiene que aparecer en Pedidos → 🔎 Verificar pago → Avisos sin pedido.",
      },
    ],
    campos: [
      {
        clave: "webhook_secret",
        etiqueta: "Clave de los avisos",
        secreto: true,
        requerido: true,
        env: "PAGOS_WEBHOOK_SECRET",
        generable: true,
      },
    ],
    webhook: { ruta: "/api/webhooks/pagos", donde: "MacroDroid" },
  },
};

/**
 * La URL del webhook con el secreto adentro, como `?token=`.
 *
 * Todos los webhooks con secreto generable aceptan esa prueba además de la
 * firma, así que con esta URL alcanza: es una sola cosa para copiar y pegar en
 * el proveedor, en vez de una URL y un secreto que hay que cargar por separado
 * y que, si no coinciden byte a byte, dan 401. El secreto viaja en la URL —queda
 * escrito en el panel del proveedor—, que es lo mismo que pasaba al cargarlo en
 * su campo de secreto.
 */
export function urlConSecreto(url: string, secreto: string): string {
  const limpio = secreto.trim();
  if (!limpio) return url;
  const separador = url.includes("?") ? "&" : "?";
  return `${url}${separador}token=${encodeURIComponent(limpio)}`;
}

export type ParteDelPaso = { tipo: "texto"; texto: string } | { tipo: "link"; url: string; texto: string };

/**
 * Un paso cortado en texto y links, para que las direcciones se puedan tocar.
 *
 * El link se muestra sin el `https://`, que no le dice nada a nadie y alarga el
 * renglón. Un punto o una coma pegados al final son de la frase, no de la URL.
 */
export function partesDelPaso(paso: string): ParteDelPaso[] {
  const partes: ParteDelPaso[] = [];
  let desde = 0;
  for (const encontrado of paso.matchAll(/https:\/\/[^\s]+/g)) {
    const url = encontrado[0].replace(/[.,;:]+$/, "");
    const inicio = encontrado.index ?? 0;
    if (inicio > desde) partes.push({ tipo: "texto", texto: paso.slice(desde, inicio) });
    partes.push({ tipo: "link", url, texto: url.replace(/^https:\/\//, "") });
    desde = inicio + url.length;
  }
  if (desde < paso.length) partes.push({ tipo: "texto", texto: paso.slice(desde) });
  return partes;
}

export function esIntegracion(valor: unknown): valor is Integracion {
  return typeof valor === "string" && (INTEGRACIONES as string[]).includes(valor);
}

/** De dónde salió un valor ya combinado. */
export type Origen = "panel" | "entorno" | "por-defecto";

export type Combinadas = {
  valores: Record<string, string>;
  origen: Record<string, Origen>;
  /** Etiquetas de los campos requeridos que quedaron vacíos. */
  faltan: string[];
};

/**
 * Lo guardado en el panel, completado con el entorno.
 *
 * Campo por campo y no todo o nada: así se puede pasar una sola credencial al
 * panel —por ejemplo, rotar la key de OpenAI sin redeploy— y seguir tomando el
 * resto del entorno.
 */
export function combinar(input: {
  definicion: DefinicionDeIntegracion;
  guardados: Record<string, string>;
  entorno: Record<string, string | undefined>;
}): Combinadas {
  const valores: Record<string, string> = {};
  const origen: Record<string, Origen> = {};
  const faltan: string[] = [];

  for (const campo of input.definicion.campos) {
    const guardado = (input.guardados[campo.clave] ?? "").trim();
    const delEntorno = (input.entorno[campo.env] ?? "").trim();

    if (guardado) {
      valores[campo.clave] = guardado;
      origen[campo.clave] = "panel";
    } else if (delEntorno) {
      valores[campo.clave] = delEntorno;
      origen[campo.clave] = "entorno";
    } else if (campo.porDefecto) {
      valores[campo.clave] = campo.porDefecto;
      origen[campo.clave] = "por-defecto";
    } else if (campo.requerido) {
      faltan.push(campo.etiqueta);
    }
  }

  return { valores, origen, faltan };
}

/**
 * Lo que llega del panel, validado y separado en público y secreto.
 *
 * Un secreto que llega vacío quiere decir "dejá el que está": el panel nunca
 * lo recibe, así que no tiene cómo volver a mandarlo. Para borrarlo está
 * desconectar la integración entera.
 */
export function leerFormulario(
  definicion: DefinicionDeIntegracion,
  entrada: Record<string, unknown>,
  secretosPrevios: Record<string, string>,
): { ok: true; config: Record<string, string>; secretos: Record<string, string> } | { ok: false; error: string } {
  const config: Record<string, string> = {};
  const secretos: Record<string, string> = {};

  for (const campo of definicion.campos) {
    const crudo = entrada[campo.clave];
    const valor = typeof crudo === "string" ? crudo.trim() : "";

    if (valor.length > 4000) return { ok: false, error: `${campo.etiqueta}: es demasiado largo.` };

    if (campo.secreto) {
      const final = valor || secretosPrevios[campo.clave] || "";
      if (final) secretos[campo.clave] = final;
      continue;
    }

    if (!valor) continue;

    if (campo.formato === "url" && !/^https?:\/\/[^\s]+$/i.test(valor)) {
      return { ok: false, error: `${campo.etiqueta}: tiene que empezar con http:// o https://.` };
    }
    if (campo.formato === "telefono" && !/^\+\d{8,15}$/.test(valor.replace(/[\s-]/g, ""))) {
      return { ok: false, error: `${campo.etiqueta}: escríbelo en formato internacional, por ejemplo +5491112345678.` };
    }

    config[campo.clave] =
      campo.formato === "url"
        ? valor.replace(/\/+$/, "")
        : campo.formato === "telefono"
          ? valor.replace(/[\s-]/g, "")
          : valor;
  }

  return { ok: true, config, secretos };
}

/** Cómo se ve un campo en el panel: los secretos, sólo si están cargados. */
export type CampoVisible = {
  clave: string;
  /** Sólo para campos que no son secretos. */
  valor: string | null;
  cargado: boolean;
  origen: Origen | null;
};

export function vistaDeLosCampos(
  definicion: DefinicionDeIntegracion,
  combinadas: Combinadas,
): CampoVisible[] {
  return definicion.campos.map((campo) => {
    const origen = combinadas.origen[campo.clave] ?? null;
    return {
      clave: campo.clave,
      // El valor por defecto no se muestra como si lo hubiera escrito alguien:
      // se ve en el placeholder.
      valor: campo.secreto || origen === "por-defecto" ? null : combinadas.valores[campo.clave] ?? null,
      cargado: Boolean(combinadas.valores[campo.clave]) && origen !== "por-defecto",
      origen,
    };
  });
}
