// Comisiones del esquema anterior (septiembre y octubre de 2026).
import assert from "node:assert";
import { test } from "node:test";

import { TARIFAS_POR_DEFECTO, calcularComisiones, tarifasDe, tipoDeVenta, tramoDe, usaComisionesAntiguas } from "../src/lib/comisiones.ts";

const ids = (n: number, p: string) => Array.from({ length: n }, (_, i) => `${p}${i}`);

test("tipo de venta: se reconocen las formas de la planilla", () => {
  assert.equal(tipoDeVenta("Promoción 1"), "PROMOCION 1");
  assert.equal(tipoDeVenta("PROMO 3"), "PROMOCION 3");
  assert.equal(tipoDeVenta("promocion2"), "PROMOCION 2");
  assert.equal(tipoDeVenta("RECUPERAVENTAS"), "RECUPERAVENTAS");
  assert.equal(tipoDeVenta("Recupera ventas"), "RECUPERAVENTAS");
  assert.equal(tipoDeVenta(""), "SIN TIPO");
  assert.equal(tipoDeVenta("otro"), "SIN TIPO");
});

test("comisiones: efectividad con todo (también IA), comisión sólo de lo cerrado por asesor", () => {
  const r = calcularComisiones(
    {
      alias: "YAHAIRA",
      confirmados: 354,
      grupos: [
        { tipo_venta: "Promoción 1", destino: "LIMA", cerrado: "ASESOR", ids: ids(34, "a"), ventas: 2206.6, comision_planilla: 51 },
        { tipo_venta: "Promoción 2", destino: "LIMA", cerrado: "ASESOR", ids: ids(100, "b"), ventas: 8996, comision_planilla: 300 },
        { tipo_venta: "Promoción 3", destino: "LIMA", cerrado: "ASESOR", ids: ids(16, "c"), ventas: 10918, comision_planilla: 64 },
        { tipo_venta: "RECUPERAVENTAS", destino: "LIMA", cerrado: "ASESOR", ids: ids(16, "d"), ventas: 677.7, comision_planilla: 0 },
        { tipo_venta: "Promoción 2", destino: "PROVINCIA", cerrado: "ASESOR", ids: ids(20, "e"), ventas: 1798, comision_planilla: 100 },
        { tipo_venta: "Promoción 2", destino: "LIMA", cerrado: "IA", ids: ids(5, "f"), ventas: 449.5, comision_planilla: 15 },
        { tipo_venta: "", destino: "LIMA", cerrado: "", ids: ids(2, "g"), ventas: 179.8, comision_planilla: 0 },
      ],
    },
    TARIFAS_POR_DEFECTO,
  );
  // 193 entregados de 354 confirmados = 54.5% → tarifas de 50% a 75%.
  assert.equal(r.efectividad, 54.5);
  assert.equal(r.tramo, "MEDIA");
  assert.equal(r.lima.comision, 415); // 34×1.50 + 100×3 + 16×4 + 16×0, igual que la planilla
  assert.equal(r.provincia.comision, 100);
  assert.equal(r.total.comision, 515);
  assert.equal(r.total.entregas, 186);
  assert.equal(r.noAsesor.ia.length, 5);
  assert.equal(r.noAsesor.sinDato.length, 2);
  assert.equal(r.entregadosTodos, 193);
  assert.equal(r.comisionPlanilla, 515);
  assert.deepEqual(r.detalle.map((d) => d.tipo), ["RECUPERAVENTAS", "PROMOCION 1", "PROMOCION 2", "PROMOCION 3", "SIN TIPO"]);
});

test("comisiones: el rango de efectividad cambia la tarifa", () => {
  const grupos = [
    { tipo_venta: "Promoción 3", destino: "PROVINCIA" as const, cerrado: "ASESOR", ids: ids(4, "p"), ventas: 460, comision_planilla: 0 },
    { tipo_venta: "Promoción 1", destino: "LIMA" as const, cerrado: "IA", ids: ids(4, "q"), ventas: 259.6, comision_planilla: 0 },
  ];
  // 8 entregados (contando los 4 de la IA) de 20 confirmados = 40% → menor a 50%: 4 × S/ 5.50.
  assert.equal(calcularComisiones({ alias: "N", confirmados: 20, grupos }, TARIFAS_POR_DEFECTO).total.comision, 22);
  // 8 de 10 = 80% → 75% o más: 4 × S/ 12.
  assert.equal(calcularComisiones({ alias: "N", confirmados: 10, grupos }, TARIFAS_POR_DEFECTO).total.comision, 48);
  assert.equal(tramoDe(49.9), "BAJA");
  assert.equal(tramoDe(50), "MEDIA");
  assert.equal(tramoDe(74.9), "MEDIA");
  assert.equal(tramoDe(75), "ALTA");
  assert.equal(tramoDe(null), "BAJA");
});

test("tarifas guardadas y meses del esquema anterior", () => {
  assert.equal(tarifasDe({ BAJA: { LIMA: { "PROMOCION 1": "2" } } }).BAJA.LIMA["PROMOCION 1"], 2);
  assert.equal(tarifasDe({ BAJA: { LIMA: { "PROMOCION 1": -1 } } }).BAJA.LIMA["PROMOCION 1"], 1);
  assert.equal(TARIFAS_POR_DEFECTO.ALTA.PROVINCIA["PROMOCION 3"], 12);
  assert.equal(usaComisionesAntiguas("2026-09"), true);
  assert.equal(usaComisionesAntiguas("2026-10"), true);
  assert.equal(usaComisionesAntiguas("2026-11"), false);
});

test("comisiones: los pedidos de Shopify cuentan en la efectividad pero no suman comisión", () => {
  const r = calcularComisiones(
    {
      alias: "Y",
      confirmados: 4,
      grupos: [
        { tipo_venta: "Promoción 2", destino: "LIMA", cerrado: "SHOPIFY", ids: ["s1", "s2"], ventas: 179.8, comision_planilla: 0 },
        { tipo_venta: "Promoción 2", destino: "LIMA", cerrado: "IA", ids: ["i1"], ventas: 89.9, comision_planilla: 0 },
      ],
    },
    TARIFAS_POR_DEFECTO,
  );
  // 3 de 4 = 75% de efectividad (cuentan Shopify e IA), pero ninguna la cerró la asesora.
  assert.equal(r.efectividad, 75);
  assert.equal(r.total.comision, 0);
  assert.equal(r.total.entregas, 0);
  assert.deepEqual(r.shopify, ["s1", "s2"]);
  assert.deepEqual(r.noAsesor.ia, ["i1"]);
});

test("comisiones: lo que suma pero Flujos dice IA o se cambió a ASESOR queda a revisar", () => {
  const r = calcularComisiones(
    {
      alias: "Y",
      confirmados: 10,
      grupos: [
        { tipo_venta: "Promoción 2", destino: "LIMA", cerrado: "ASESOR", ids: ["a", "b", "c"], flujos_ia: ["a"], cambiados: ["a", "b"], ventas: 269.7, comision_planilla: 0 },
      ],
    },
    TARIFAS_POR_DEFECTO,
  );
  // 3 de 10 = 30% → tarifa baja de Promoción 2 Lima: S/ 2. A revisar: a y b → S/ 4.
  assert.deepEqual(r.revisar.ids, ["a", "b"]);
  assert.equal(r.revisar.comision, 4);
  assert.equal(r.total.comision, 6);
});
