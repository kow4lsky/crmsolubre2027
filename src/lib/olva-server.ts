import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { dayKeyInZone } from "@/lib/fechas";
import { estadoCrmDesdeOlva, estadoOlva, leerMovimientosOlva, trackingOlva, ultimoMovimiento, urlDeSeguimientoOlva } from "@/lib/olva";
import type { Estado } from "@/lib/pedidos";
import { anotarConexion } from "@/lib/registro-conexiones";

/** Igual que Shalom: cada 12 horas solo, o cuando se aprieta el botón. */
const CADA_MS = 12 * 60 * 60 * 1000;
const DIAS_DE_SEGUIMIENTO = 45;
const A_LA_VEZ = 5;

type PedidoOlva = { id: string; workspace_id: string; codigo: string; estado: Estado; tracking: string | null; estado_shalom: string | null };

/** Lee la página pública de seguimiento de Olva. */
async function consultar(tracking: string) {
  const r = await fetch(urlDeSeguimientoOlva(tracking), {
    headers: { "User-Agent": "Mozilla/5.0 (CRM Solubre)", Accept: "text/html" },
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!r.ok) throw new Error(`Olva respondió ${r.status}`);
  return leerMovimientosOlva(await r.text());
}

export async function actualizarEstadosOlva(
  supabase: SupabaseClient,
  forzar = false,
): Promise<{ ok: true; omitido?: string; revisados: number; actualizados: number; resumen?: string } | { ok: false; error: string }> {
  const ahora = Date.now();
  const { data: sync } = await supabase.from("sincronizaciones").select("ultima_at").eq("clave", "olva").maybeSingle();
  const ultima = sync?.ultima_at ? new Date(sync.ultima_at as string).getTime() : null;
  if (!forzar && ultima && ahora - ultima < CADA_MS) return { ok: true, omitido: "consultado hace poco", revisados: 0, actualizados: 0 };
  await supabase.from("sincronizaciones").upsert({ clave: "olva", ultima_at: new Date(ahora).toISOString(), updated_at: new Date().toISOString() });

  try {
    const { data: workspace } = await supabase.from("workspaces").select("id").order("created_at").limit(1).maybeSingle();
    if (!workspace) return { ok: false, error: "Todavía no hay workspace." };
    const desde = dayKeyInZone(new Date(ahora - DIAS_DE_SEGUIMIENTO * 24 * 60 * 60 * 1000), "America/Lima");
    const { data, error } = await supabase
      .from("pedidos")
      .select("id, workspace_id, codigo, estado, tracking, estado_shalom")
      .eq("workspace_id", workspace.id)
      .ilike("courier", "%olva%")
      .in("estado", ["CONFIRMADO", "EN TRÁNSITO", "EN OFICINA"])
      .not("tracking", "is", null)
      .gte("fecha_registro", desde)
      .limit(400);
    if (error) throw new Error(error.message);
    const pedidos = ((data ?? []) as PedidoOlva[]).filter((p) => trackingOlva(p.tracking));

    let actualizados = 0;
    const sinDatos: string[] = [];
    const porEstado = new Map<string, number>();
    for (let i = 0; i < pedidos.length; i += A_LA_VEZ) {
      await Promise.all(
        pedidos.slice(i, i + A_LA_VEZ).map(async (pedido) => {
          const tracking = trackingOlva(pedido.tracking) as string;
          let movimientos;
          try {
            movimientos = await consultar(tracking);
          } catch {
            sinDatos.push(pedido.codigo);
            return;
          }
          const estado = estadoOlva(movimientos);
          if (!estado) {
            sinDatos.push(pedido.codigo);
            return;
          }
          porEstado.set(estado, (porEstado.get(estado) ?? 0) + 1);
          const nuevo = estadoCrmDesdeOlva(estado, pedido.estado);
          if (!nuevo && pedido.estado_shalom === estado) return;

          const cambios: Record<string, unknown> = { estado_shalom: estado };
          if (nuevo) cambios.estado = nuevo;
          const { error: falla } = await supabase.from("pedidos").update(cambios).eq("id", pedido.id);
          if (falla) {
            sinDatos.push(pedido.codigo);
            return;
          }
          actualizados += 1;
          if (pedido.estado_shalom !== estado) {
            const ultimo = ultimoMovimiento(movimientos);
            const { error: errorEvento } = await supabase.from("envio_eventos").insert({
              workspace_id: pedido.workspace_id,
              pedido_id: pedido.id,
              courier: "OLVA",
              guia: tracking,
              estado_codigo: ultimo?.codigo ?? null,
              estado,
              comentario:
                [ultimo && `${ultimo.descripcion || ultimo.titulo} (${ultimo.fecha} ${ultimo.hora})`, nuevo && `En el CRM: ${pedido.estado} → ${nuevo}`]
                  .filter(Boolean)
                  .join(" · ") || null,
              entrega_id: `${tracking}:${estado}`,
              datos: { ultimo },
            });
            if (errorEvento && errorEvento.code !== "23505") console.warn("[olva] no se pudo anotar el evento:", errorEvento.message);
          }
        }),
      );
    }

    const resumen =
      `Olva: ${pedidos.length} envío(s) revisados` +
      (porEstado.size ? ` (${[...porEstado].map(([e, n]) => `${e.toLowerCase()}: ${n}`).join(", ")})` : "") +
      (sinDatos.length ? `; sin datos en Olva: ${sinDatos.slice(0, 20).join(", ")}${sinDatos.length > 20 ? "…" : ""}` : "") +
      ".";
    await supabase.from("sincronizaciones").update({ ultimo_error: null }).eq("clave", "olva");
    await anotarConexion(supabase, "OLVA", `Estados de Olva: ${actualizados} cambiaron. ${resumen}`, {
      nivel: sinDatos.length ? "aviso" : "info",
      workspaceId: workspace.id,
    });
    return { ok: true, revisados: pedidos.length, actualizados, resumen };
  } catch (error) {
    const mensaje = error instanceof Error ? error.message : String(error);
    console.error("[olva]", mensaje);
    await supabase.from("sincronizaciones").update({ ultimo_error: mensaje.slice(0, 500) }).eq("clave", "olva");
    return { ok: false, error: `No se pudo consultar Olva: ${mensaje}` };
  }
}
