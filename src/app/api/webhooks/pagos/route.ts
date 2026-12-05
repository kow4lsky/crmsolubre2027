import { createHash, timingSafeEqual } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { credenciales } from "@/lib/integraciones-server";
import { leerAvisoDePago } from "@/lib/pagos";
import { cruzarPagos } from "@/lib/pagos-server";
import { anotarConexion } from "@/lib/registro-conexiones";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

// node:crypto y la service-role key exigen runtime Node, no Edge.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

function mismaClave(recibida: string, esperada: string): boolean {
  const a = Buffer.from(recibida);
  const b = Buffer.from(esperada);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Lo que manda el celular: JSON, formulario o texto suelto. */
async function leerCuerpo(request: NextRequest): Promise<{ app: string; titulo: string; texto: string }> {
  const crudo = (await request.text()).slice(0, 5000);
  const campo = (o: Record<string, unknown>, ...claves: string[]) => {
    for (const c of claves) if (o[c] !== undefined && o[c] !== null) return String(o[c]);
    return "";
  };
  try {
    const o = JSON.parse(crudo) as Record<string, unknown>;
    if (o && typeof o === "object")
      return {
        app: campo(o, "app", "app_name", "package"),
        titulo: campo(o, "titulo", "title"),
        texto: campo(o, "texto", "text", "notification", "mensaje", "message"),
      };
  } catch {
    // no es JSON
  }
  const formulario = new URLSearchParams(crudo);
  if (formulario.has("texto") || formulario.has("text"))
    return {
      app: formulario.get("app") ?? "",
      titulo: formulario.get("titulo") ?? formulario.get("title") ?? "",
      texto: formulario.get("texto") ?? formulario.get("text") ?? "",
    };
  return { app: "", titulo: "", texto: crudo };
}

/**
 * El celular de la empresa avisa acá cada notificación de Yape o del banco
 * (con MacroDroid o una app parecida). La clave viaja en la URL (?token=).
 */
export async function POST(request: NextRequest) {
  const conexion = await credenciales("pagos", ["webhook_secret"]);
  if (!conexion.ok) return NextResponse.json({ error: conexion.error }, { status: 500 });
  const token = request.nextUrl.searchParams.get("token") ?? request.headers.get("x-clave") ?? "";
  if (!mismaClave(token, conexion.valores.webhook_secret)) {
    return NextResponse.json({ error: "Clave inválida: copia otra vez la URL de Configuración → Conexiones." }, { status: 401 });
  }

  const { app, titulo, texto } = await leerCuerpo(request);
  const aviso = leerAvisoDePago(app, titulo, texto);
  if (!aviso) return NextResponse.json({ ok: true, ignorado: "no es un pago recibido" });

  const admin = getSupabaseAdmin();
  const { data: workspace } = await admin.from("workspaces").select("id").order("created_at", { ascending: true }).limit(1).maybeSingle();
  if (!workspace) return NextResponse.json({ error: "Todavía no hay workspace." }, { status: 500 });

  // El mismo aviso repetido en los mismos 2 minutos se guarda una vez.
  const ahora = new Date();
  const huella = createHash("sha256")
    .update(`${aviso.texto}|${Math.floor(ahora.getTime() / 120_000)}`)
    .digest("hex");
  const { error } = await admin.from("pagos_recibidos").insert({
    workspace_id: workspace.id,
    origen: aviso.origen,
    pagador: aviso.pagador,
    monto: aviso.monto,
    recibido_at: ahora.toISOString(),
    texto: aviso.texto,
    huella,
  });
  if (error && error.code !== "23505") {
    console.error("[pagos]", error.message);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (error) return NextResponse.json({ ok: true, ignorado: "aviso repetido" });

  const unidos = await cruzarPagos(admin, workspace.id).catch(() => 0);
  await anotarConexion(admin, "PAGOS", `Llegó un ${aviso.origen === "YAPE" ? "Yape" : "aviso"} de ${aviso.pagador ?? "(sin nombre)"} por S/ ${aviso.monto.toFixed(2)}.${unidos ? " Se cruzó con un pago registrado." : ""}`, {
    nivel: "info",
    workspaceId: workspace.id,
  });
  return NextResponse.json({ ok: true, monto: aviso.monto, pagador: aviso.pagador, cruzados: unidos });
}
