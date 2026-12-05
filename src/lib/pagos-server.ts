import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { COLUMNAS_PAGO, COLUMNAS_RECIBIDO, cruzarPagosConAvisos, describirAviso, type Pago, type PagoRecibido } from "@/lib/pagos";

const DIA = 24 * 60 * 60 * 1000;

/**
 * Cruza los pagos por revisar con los avisos del celular que todavía no tienen
 * pago. Cada par queda unido y el pago pasa a VERIFICADO: la plata entró.
 * Corre cuando llega un aviso y cuando la asesora registra un pago.
 */
export async function cruzarPagos(admin: SupabaseClient, workspaceId: string): Promise<number> {
  const desde = new Date(Date.now() - 10 * DIA).toISOString();
  const [{ data: pagos }, { data: avisos }] = await Promise.all([
    admin.from("pedido_pagos").select(COLUMNAS_PAGO).eq("workspace_id", workspaceId).eq("estado", "PENDIENTE").gte("created_at", desde).limit(500),
    admin
      .from("pagos_recibidos")
      .select(COLUMNAS_RECIBIDO)
      .eq("workspace_id", workspaceId)
      .is("pago_id", null)
      .gte("recibido_at", desde)
      .limit(1000),
  ]);
  const listaPagos = (pagos ?? []) as Pago[];
  const listaAvisos = (avisos ?? []) as PagoRecibido[];
  if (!listaPagos.length || !listaAvisos.length) return 0;

  let unidos = 0;
  for (const { pagoId, avisoId } of cruzarPagosConAvisos(listaPagos, listaAvisos)) {
    // Sólo si el aviso sigue libre: dos cruces a la vez no se pisan.
    const { data: tomado } = await admin
      .from("pagos_recibidos")
      .update({ pago_id: pagoId })
      .eq("id", avisoId)
      .is("pago_id", null)
      .select("id")
      .maybeSingle();
    if (!tomado) continue;
    const aviso = listaAvisos.find((a) => a.id === avisoId) as PagoRecibido;
    const pago = listaPagos.find((p) => p.id === pagoId) as Pago;
    const { error } = await admin
      .from("pedido_pagos")
      .update({ estado: "VERIFICADO", revisado_por: "Automático (aviso del celular)", revisado_at: new Date().toISOString() })
      .eq("id", pagoId)
      .eq("estado", "PENDIENTE");
    if (error) {
      await admin.from("pagos_recibidos").update({ pago_id: null }).eq("id", avisoId);
      continue;
    }
    unidos += 1;
    if (pago.pedido_id) {
      await admin.from("pedido_historial").insert({
        pedido_id: pago.pedido_id,
        workspace_id: workspaceId,
        usuario: "Automático",
        accion: "PAGO",
        detalle: `Pago N° ${pago.numero_operacion} verificado: entró a la cuenta (${describirAviso(aviso)}).`,
      });
    }
  }
  return unidos;
}
