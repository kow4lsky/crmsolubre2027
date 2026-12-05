import "server-only";

import { credenciales } from "@/lib/integraciones-server";

/**
 * La API de "SMS Gateway for Android" en modo Cloud Server (api.sms-gate.app).
 * El CRM deja el mensaje en la nube; el celular lo toma y lo manda con su chip,
 * respetando la pausa entre mensajes configurada en la app.
 */

type Conexion = { ok: true; base: string; auth: string } | { ok: false; error: string };

export async function conexionSms(): Promise<Conexion> {
  const c = await credenciales("sms", ["usuario", "clave"]);
  if (!c.ok) return { ok: false, error: "Falta conectar el SMS: ve a Configuración → Conexiones → SMS masivo." };
  const base = (c.valores.base_url || "https://api.sms-gate.app/3rdparty/v1").replace(/\/+$/, "");
  const auth = "Basic " + Buffer.from(`${c.valores.usuario}:${c.valores.clave}`).toString("base64");
  return { ok: true, base, auth };
}

function motivo(status: number, cuerpo: string): string {
  if (status === 401 || status === 403) return "Usuario o contraseña del SMS incorrectos (revisa Conexiones).";
  return `Error ${status}: ${cuerpo.slice(0, 160)}`;
}

export type EnvioGateway = { ok: true; id: string | null; estado: string } | { ok: false; error: string };

export async function enviarSmsGateway(conexion: Extract<Conexion, { ok: true }>, numero: string, mensaje: string): Promise<EnvioGateway> {
  try {
    const r = await fetch(`${conexion.base}/message`, {
      method: "POST",
      headers: { Authorization: conexion.auth, "Content-Type": "application/json" },
      body: JSON.stringify({ message: mensaje, phoneNumbers: [numero], withDeliveryReport: true }),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    const cuerpo = await r.text();
    if (!r.ok) return { ok: false, error: motivo(r.status, cuerpo) };
    let datos: { id?: unknown; state?: unknown } = {};
    try {
      datos = JSON.parse(cuerpo);
    } catch {
      /* sin cuerpo: igual quedó en cola */
    }
    return { ok: true, id: typeof datos.id === "string" ? datos.id : null, estado: typeof datos.state === "string" ? datos.state : "Pending" };
  } catch (error) {
    return { ok: false, error: `No se pudo conectar con el servicio de SMS: ${error instanceof Error ? error.message : String(error)}` };
  }
}

export type EstadoGateway = { ok: true; estado: string; error: string | null } | { ok: false; error: string };

export async function estadoSmsGateway(conexion: Extract<Conexion, { ok: true }>, id: string): Promise<EstadoGateway> {
  try {
    const r = await fetch(`${conexion.base}/message/${encodeURIComponent(id)}`, {
      headers: { Authorization: conexion.auth },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    const cuerpo = await r.text();
    if (!r.ok) return { ok: false, error: motivo(r.status, cuerpo) };
    const datos = JSON.parse(cuerpo) as { state?: string; recipients?: { state?: string; error?: string | null }[] };
    const destinatario = datos.recipients?.[0];
    return { ok: true, estado: destinatario?.state ?? datos.state ?? "Pending", error: destinatario?.error ?? null };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
