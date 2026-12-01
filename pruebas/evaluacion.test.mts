// Evaluación mensual según los informes de compromiso de Yahaira y Nathaly.
import assert from "node:assert";
import { test } from "node:test";

import {
  METAS_CONFIRMACION,
  METAS_RECUPERACION,
  evaluarConfirmacion,
  evaluarRecuperacion,
  metasConfirmacion,
  nivelesRecuperacion,
  rangoDelMes,
} from "../src/lib/evaluacion.ts";

const ids = (n: number, p = "x") => Array.from({ length: n }, (_, i) => `${p}${i}`);

test("confirmación: 60/25/15 con tope de 100% y tabla de bonos", () => {
  const r = evaluarConfirmacion(
    {
      ia: ids(100), sin_cerrado_por: [], confirmados: ids(90), maduros: ids(80), entregados: ids(60),
      fallidos: ids(20), en_camino: ids(10), con_gestion: ids(95), oportunos: ids(90), completos: ids(100), incompletos: [],
    },
    METAS_CONFIRMACION,
  );
  // Entrega 75% (meta 75 → 100), oportunidad 90% (meta 90 → 100), calidad 100% (meta 95 → 100).
  assert.equal(r.puntaje, 100);
  assert.equal(r.bono, 300);
  assert.equal(r.total, 1550);

  const baja = evaluarConfirmacion(
    {
      ia: ids(100), sin_cerrado_por: [], confirmados: ids(80), maduros: ids(80), entregados: ids(40),
      fallidos: ids(40), en_camino: [], con_gestion: ids(50), oportunos: ids(45), completos: ids(95), incompletos: ids(5),
    },
    METAS_CONFIRMACION,
  );
  // Entrega 50/75 = 66.7 · oportunidad 45/90 = 50 · calidad 95/95 = 100 → 40 + 12.5 + 15 = 67.5
  assert.equal(baja.puntaje, 67.5);
  assert.equal(baja.bono, 0);
});

test("confirmación: sin historial (meses importados) se reparte el peso", () => {
  const r = evaluarConfirmacion(
    {
      ia: ids(10), sin_cerrado_por: [], confirmados: ids(10), maduros: ids(10), entregados: ids(6),
      fallidos: ids(4), en_camino: [], con_gestion: [], oportunos: [], completos: ids(10), incompletos: [],
    },
    METAS_CONFIRMACION,
  );
  assert.equal(r.indicadores[1].cumplimiento, null);
  assert.equal(r.reponderado, true);
  // (60 × 80 + 15 × 100) / 75 = 84
  assert.equal(r.puntaje, 84);
  assert.equal(r.bono, 200);
});

test("recuperación: niveles 48/61/81 y proporcionales a los días", () => {
  assert.deepEqual(nivelesRecuperacion(METAS_RECUPERACION).map((n) => n.desde), [81, 61, 48, 0]);
  assert.deepEqual(nivelesRecuperacion({ ...METAS_RECUPERACION, dias: 20 }).map((n) => n.desde), [68, 51, 40, 0]);
  const datos = {
    entregadas: ids(62), con_llamada: ids(50), sin_llamada: ids(12, "s"), duplicados: ["x0"],
    ia_excluidas: [], sin_cerrado_por: [], por_conciliar: [], llamadas: 500, monto: 0,
  };
  const r = evaluarRecuperacion(datos, METAS_RECUPERACION);
  assert.equal(r.validas.length, 49); // 50 con llamada menos 1 duplicado
  assert.equal(r.nivel, "Nivel 1");
  assert.equal(r.bono, 150);
  assert.equal(r.total, 1380);
  assert.deepEqual(r.faltan, { nivel: "Nivel 2", cuantas: 12 });
  const todas = evaluarRecuperacion(datos, { ...METAS_RECUPERACION, contar_sin_llamada: true });
  assert.equal(todas.validas.length, 61);
  assert.equal(todas.bono, 300);
});

test("metas guardadas: sólo números válidos y rango del mes", () => {
  assert.equal(metasConfirmacion({ meta_entrega: "80", plazo_horas: -3, otra: 5 }).meta_entrega, 80);
  assert.equal(metasConfirmacion({ plazo_horas: -3 }).plazo_horas, 12);
  assert.deepEqual(rangoDelMes("2026-11"), { desde: "2026-11-01", hasta: "2026-11-30" });
  assert.deepEqual(rangoDelMes("2026-02"), { desde: "2026-02-01", hasta: "2026-02-28" });
});
