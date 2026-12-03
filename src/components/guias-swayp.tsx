"use client";

import { FileSpreadsheet } from "lucide-react";
import { useState } from "react";

import { cargarGuiasDeSwayp } from "@/app/actions";
import { BOTON_SECUNDARIO } from "@/components/pedidos-ui";
import { Modal, PRIMARY_BUTTON_CLASS } from "@/components/ui";
import { leerXlsx } from "@/lib/leer-xlsx";
import { colorDeCourier } from "@/lib/pedidos";
import { leerExcelDeGuiasSwayp, type GuiaDelExcel } from "@/lib/swayp-excel";
import type { CambioDeGuia } from "@/lib/swayp-server";

/**
 * Cargar el Excel de guías que se descarga del panel de Swayp: cada guía se
 * busca en los pedidos por guía, código WED o celular, y se le pone su guía y
 * su estado. Primero se muestra lo que cambiaría; recién al aplicar se guarda.
 */
export function GuiasSwayp({ onClose, onNotice, onAplicado }: { onClose: () => void; onNotice: (m: string) => void; onAplicado: () => void }) {
  const [guias, setGuias] = useState<GuiaDelExcel[] | null>(null);
  const [vista, setVista] = useState<{ cambios: CambioDeGuia[]; encontrados: number; sinPedido: number } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const elegir = async (archivo: File | undefined) => {
    if (!archivo) return;
    setError(null);
    setVista(null);
    setOcupado(true);
    try {
      const lectura = leerExcelDeGuiasSwayp(await leerXlsx(await archivo.arrayBuffer()));
      if (lectura.faltan.length) {
        setError(`No encontré la columna de ${lectura.faltan.join(" ni de ")} en el Excel. Títulos que vi: ${lectura.titulos.filter(Boolean).join(", ") || "ninguno"}.`);
        return;
      }
      if (!lectura.guias.length) {
        setError("El Excel no trae guías.");
        return;
      }
      setGuias(lectura.guias);
      const r = await cargarGuiasDeSwayp(lectura.guias, false);
      if (!r.ok) return setError(r.error);
      setVista({ cambios: r.cambios, encontrados: r.encontrados, sinPedido: r.sinPedido });
    } catch (e) {
      setError(`No se pudo leer el archivo: ${e instanceof Error ? e.message : String(e)}. Tiene que ser el Excel (.xlsx) que descargas de Swayp.`);
    } finally {
      setOcupado(false);
    }
  };

  const aplicar = async () => {
    if (!guias) return;
    setOcupado(true);
    const r = await cargarGuiasDeSwayp(guias, true);
    setOcupado(false);
    if (!r.ok) return setError(r.error);
    onNotice(`Swayp: ${r.actualizados} pedido(s) actualizados con su guía y estado.`);
    onAplicado();
    onClose();
  };

  return (
    <Modal title="Cargar guías de Swayp (Excel)" onClose={onClose} ancho="max-w-4xl">
      <div className="mt-3 space-y-3 text-sm">
        <p className="text-neutral-600 dark:text-neutral-300">
          Descarga de tu panel de Swayp el Excel de tus guías y súbelo aquí. Cada guía se busca en los pedidos de Swayp de los últimos 90 días: primero por el
          número de guía, luego por el código WED y, si no, <b>por el celular</b>. Antes de guardar verás qué va a cambiar.
        </p>
        <label className={`${BOTON_SECUNDARIO} cursor-pointer`}>
          <FileSpreadsheet className="size-4" /> {ocupado && !vista ? "Leyendo…" : "Elegir el Excel de Swayp"}
          <input type="file" accept=".xlsx" className="hidden" onChange={(e) => void elegir(e.target.files?.[0])} />
        </label>

        {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-red-800 dark:bg-red-500/10 dark:text-red-200">{error}</p>}

        {vista && guias && (
          <>
            <p className="rounded-xl bg-[#f3f1ea] px-3 py-2 dark:bg-white/5">
              {guias.length} guías en el Excel · <b>{vista.encontrados}</b> encontradas en el CRM · <b>{vista.cambios.length}</b> pedidos cambian ·{" "}
              {vista.sinPedido} sin pedido en el CRM (otro celular, más antiguas o de otra persona).
            </p>
            {vista.cambios.length > 0 && (
              <div className="max-h-[50vh] overflow-auto">
                <table className="w-full min-w-[640px] text-xs">
                  <thead className="sticky top-0 bg-[#fbfaf6] dark:bg-neutral-900">
                    <tr className="text-left text-[11px] uppercase tracking-wide text-neutral-500">
                      <th className="px-2 py-2">Cod</th>
                      <th className="px-2 py-2">Cliente</th>
                      <th className="px-2 py-2">Guía</th>
                      <th className="px-2 py-2">Estado en Swayp</th>
                      <th className="px-2 py-2">Encontrado por</th>
                      <th className="px-2 py-2">Estado del CRM</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vista.cambios.map((c) => (
                      <tr key={c.codigo} className="border-t border-[#efece2] dark:border-white/5">
                        <td className="whitespace-nowrap px-2 py-1.5 font-mono">{c.codigo}</td>
                        <td className="px-2 py-1.5">{c.cliente}</td>
                        <td className="whitespace-nowrap px-2 py-1.5 font-mono">{c.guia}</td>
                        <td className="px-2 py-1.5">
                          {c.estado ? <span className={`rounded-full px-2 py-0.5 font-semibold ${colorDeCourier("SWAYP", c.estado)}`}>{c.estado}</span> : "—"}
                        </td>
                        <td className="px-2 py-1.5">{c.por}</td>
                        <td className="px-2 py-1.5">{c.estadoCrm ? `→ ${c.estadoCrm}` : "sin cambio"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className={BOTON_SECUNDARIO}>
                Cancelar
              </button>
              <button type="button" disabled={ocupado || !vista.cambios.length} onClick={() => void aplicar()} className={PRIMARY_BUTTON_CLASS}>
                {ocupado ? "Guardando…" : `Aplicar ${vista.cambios.length} cambio(s)`}
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
