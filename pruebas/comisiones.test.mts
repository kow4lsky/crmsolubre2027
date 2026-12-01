// Comisiones del esquema anterior (septiembre y octubre de 2026).
import assert from "node:assert";
import { test } from "node:test";

import { TARIFAS_POR_DEFECTO, calcularComisiones, tarifasDe, tipoDeVenta, usaComisionesAntiguas } from "../src/lib/comisiones.ts";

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

test("comisiones: sólo cuenta lo cerrado por asesor, con las tarifas de octubre", () => {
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
  assert.equal(r.lima.comision, 415); // 51 + 300 + 64 + 0, igual que la planilla
  assert.equal(r.provincia.comision, 100);
  assert.equal(r.total.comision, 515);
  assert.equal(r.total.entregas, 186);
  assert.equal(r.noAsesor.ia.length, 5);
  assert.equal(r.noAsesor.sinDato.length, 2);
  assert.equal(r.entregadosTodos, 193);
  assert.equal(r.comisionPlanilla, 515);
  assert.deepEqual(r.detalle.map((d) => d.tipo), ["RECUPERAVENTAS", "PROMOCION 1", "PROMOCION 2", "PROMOCION 3", "SIN TIPO"]);
});

test("tarifas guardadas y meses del esquema anterior", () => {
  assert.equal(tarifasDe({ LIMA: { "PROMOCION 1": "2" } }).LIMA["PROMOCION 1"], 2);
  assert.equal(tarifasDe({ LIMA: { "PROMOCION 1": -1 } }).LIMA["PROMOCION 1"], 1.5);
  assert.equal(usaComisionesAntiguas("2026-09"), true);
  assert.equal(usaComisionesAntiguas("2026-10"), true);
  assert.equal(usaComisionesAntiguas("2026-11"), false);
});
