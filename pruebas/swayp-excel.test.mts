// El Excel de guías del panel de Swayp → guías para cruzar por celular.
import assert from "node:assert";
import { test } from "node:test";

import { estadoSwaypDe, leerExcelDeGuiasSwayp } from "../src/lib/swayp-excel.ts";

test("lee el Excel de Swayp aunque tenga filas arriba y otros títulos", () => {
  const r = leerExcelDeGuiasSwayp([
    ["Reporte de guías"],
    [],
    ["N° Guía", "Fecha", "Destinatario", "Teléfono destinatario", "Estado", "ID", "Valor recaudo"],
    ["300123", "2026-11-25", "Juan", "+51 987 716 555", "Entregada", "WED236202", "89.90"],
    ["300124", "2026-11-25", "Rocío", "989118190", "REPARTO", "", "89,90"],
    ["300124", "2026-11-25", "Rocío", "989118190", "REPARTO", "", "89,90"],
    ["", "", "", "", "", "", ""],
  ]);
  assert.deepEqual(r.faltan, []);
  assert.equal(r.guias.length, 2);
  assert.deepEqual(r.guias[0], { guia: "300123", codigo: "7", estado: "Entregada", idExterno: "WED236202", celular: "987716555", costo: null, recaudo: 89.9 });
  assert.equal(r.guias[1].estado, "Reparto");
  assert.equal(r.guias[1].codigo, "5");
  assert.equal(r.guias[1].recaudo, 89.9);
});

test("avisa qué columna falta y reconoce estados por código", () => {
  assert.deepEqual(leerExcelDeGuiasSwayp([["Fecha", "Monto"]]).faltan, ["guía", "teléfono"]);
  assert.deepEqual(estadoSwaypDe("12"), { codigo: "12", estado: "Devolución confirmada" });
  assert.deepEqual(estadoSwaypDe("Por recolectar"), { codigo: "3", estado: "Por recolectar" });
  assert.deepEqual(estadoSwaypDe("Otro"), { codigo: "", estado: "Otro" });
});
