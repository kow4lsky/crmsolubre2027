"use client";

import { MessageCircle, Phone, PhoneOff } from "lucide-react";
import { useState } from "react";

import { TIPOS_DE_CONTACTO, diasSinContacto, semaforoDeContacto, type Pedido, type Semaforo } from "@/lib/pedidos";
import { getSupabaseBrowser } from "@/lib/supabase/browser";

const COLOR: Record<Semaforo, string> = {
  verde: "bg-emerald-500 border-emerald-600",
  amarillo: "bg-amber-400 border-amber-500",
  rojo: "bg-red-500 border-red-600",
};

const ICONO = { LLAMADA: Phone, WHATSAPP: MessageCircle, "NO CONTESTA": PhoneOff } as const;

type Contacto = Pick<Pedido, "ultimo_contacto" | "ultimo_contacto_tipo" | "ultimo_contacto_por">;

/** "Llamada · YAHAIRA · hace 2 días", o "Sin contacto registrado". */
export function textoDeContacto(p: Contacto): string {
  const dias = diasSinContacto(p.ultimo_contacto);
  if (dias === null) return "Sin contacto registrado";
  const tipo = TIPOS_DE_CONTACTO.find((t) => t.valor === p.ultimo_contacto_tipo)?.texto ?? "Contacto";
  const cuando = dias === 0 ? "hoy" : dias === 1 ? "ayer" : `hace ${dias} días`;
  const hora = dias === 0 && p.ultimo_contacto
    ? ` ${new Date(p.ultimo_contacto).toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit", timeZone: "America/Lima" })}`
    : "";
  return [tipo, p.ultimo_contacto_por, `${cuando}${hora}`].filter(Boolean).join(" · ");
}

/**
 * El cuadradito de color de los pedidos en tránsito o en oficina: verde si se
 * contactó hoy, amarillo en los últimos 3 días, rojo 4 o más (o nunca). Al
 * tocarlo se marca el contacto de ahora.
 */
export function CuadroDeContacto({
  pedido,
  onMarcado,
}: {
  pedido: Pick<Pedido, "id"> & Contacto;
  onMarcado: (cambios: Contacto) => void;
}) {
  const [abierto, setAbierto] = useState<{ top: number; left: number } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const semaforo = semaforoDeContacto(pedido.ultimo_contacto);
  const texto = textoDeContacto(pedido);

  const marcar = async (tipo: string) => {
    setOcupado(true);
    setError(null);
    const { data, error: falla } = await getSupabaseBrowser().rpc("marcar_contacto", { id_pedido: pedido.id, tipo });
    setOcupado(false);
    if (falla) {
      setError(/marcar_contacto/.test(falla.message) ? "Falta correr el SQL nuevo en Supabase." : falla.message);
      return;
    }
    onMarcado(data as Contacto);
    setAbierto(null);
  };

  return (
    <span onClick={(e) => e.stopPropagation()} className="inline-flex">
      <button
        type="button"
        title={`${texto}. Toca para anotar un contacto.`}
        aria-label={`Contacto: ${texto}`}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setError(null);
          setAbierto(abierto ? null : { top: r.bottom + 4, left: Math.min(r.left, window.innerWidth - 240) });
        }}
        className={`size-3.5 shrink-0 cursor-pointer rounded-[4px] border ${COLOR[semaforo]}`}
      />
      {abierto && (
        <>
          <span className="fixed inset-0 z-40" onClick={() => setAbierto(null)} />
          <span
            style={{ top: abierto.top, left: abierto.left }}
            className="fixed z-50 block w-56 rounded-xl border border-[#e7e3d6] bg-white p-2 text-xs shadow-lg dark:border-white/10 dark:bg-neutral-900"
          >
            <span className="block px-1 pb-1.5 text-neutral-500">
              Último: <b className="text-neutral-800 dark:text-neutral-100">{texto}</b>
            </span>
            {TIPOS_DE_CONTACTO.map((t) => {
              const Icono = ICONO[t.valor];
              return (
                <button
                  key={t.valor}
                  type="button"
                  disabled={ocupado}
                  onClick={() => void marcar(t.valor)}
                  className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left font-medium hover:bg-[#f3f1ea] disabled:opacity-50 dark:hover:bg-white/10"
                >
                  <Icono className="size-3.5" /> {t.texto} ahora
                </button>
              );
            })}
            {error && <span className="mt-1 block rounded-lg bg-red-50 px-2 py-1 text-red-800 dark:bg-red-500/10 dark:text-red-200">{error}</span>}
          </span>
        </>
      )}
    </span>
  );
}
