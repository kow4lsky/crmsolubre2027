import assert from "node:assert/strict";
import test from "node:test";

import {
  cruzarPagosConAvisos,
  esDeLaEmpresa,
  faltaPagar,
  leerAvisoDePago,
  leerDatosDeComprobante,
  leerFechaDePago,
  nombresParecidos,
  normalizarOperacion,
  puntajeDeCruce,
  totalPagado,
} from "../src/lib/pagos.ts";

test("el N° de operación se compara sin espacios ni guiones", () => {
  assert.equal(normalizarOperacion(" 00 123-456 "), "00123456");
  assert.equal(normalizarOperacion("ab-12"), "AB12");
});

test("lo pagado no cuenta los rechazados", () => {
  const pagos = [
    { monto: 30, estado: "VERIFICADO" as const },
    { monto: 20, estado: "PENDIENTE" as const },
    { monto: 99, estado: "RECHAZADO" as const },
  ];
  assert.equal(totalPagado(pagos), 50);
  assert.equal(faltaPagar(54.9, pagos), 4.9);
  assert.equal(faltaPagar(40, pagos), 0);
});

test("el destinatario es la empresa", () => {
  assert.equal(esDeLaEmpresa("CLEANCORP SOLUCIONES E.I.R.L."), true);
  assert.equal(esDeLaEmpresa("Clean Corp"), true);
  assert.equal(esDeLaEmpresa("*** *** 688"), true);
  assert.equal(esDeLaEmpresa("Juan Pérez"), false);
  assert.equal(esDeLaEmpresa(""), null);
});

test("lee las fechas de los comprobantes en hora de Lima", () => {
  assert.equal(leerFechaDePago("03 de diciembre de 2026 - 12:10 PM"), "2026-12-03T17:10:00.000Z");
  assert.equal(leerFechaDePago("3 dic. 2026 - 02:05 p. m."), "2026-12-03T19:05:00.000Z");
  assert.equal(leerFechaDePago("03/12/2026 09:30"), "2026-12-03T14:30:00.000Z");
  assert.equal(leerFechaDePago("2026-12-03 00:15"), "2026-12-03T05:15:00.000Z");
  assert.equal(leerFechaDePago("ayer"), null);
});

test("limpia lo que devuelve la IA", () => {
  const d = leerDatosDeComprobante({ metodo: "yape", numero_operacion: "0123 4567", monto: "S/ 54,90", fecha: "03/12/2026 12:10", titular: "Raquel Meza", destinatario: "Cleancorp" });
  assert.equal(d.metodo, "YAPE");
  assert.equal(d.numero_operacion, "01234567");
  assert.equal(d.monto, 54.9);
  assert.equal(d.fecha_pago, "2026-12-03T17:10:00.000Z");
  assert.equal(leerDatosDeComprobante({ metodo: "Transferencia interbancaria CCI" }).metodo, "INTERBANCARIA");
  assert.equal(leerDatosDeComprobante({ monto: "1,250.50" }).monto, 1250.5);
  assert.equal(leerDatosDeComprobante(null).monto, null);
});

test("lee la notificación de Yape", () => {
  const a = leerAvisoDePago("Yape", "Confirmación de Pago", "Yape! Raquel Meza te envió un pago por S/ 54.90. El cód. de seguridad es: 123");
  assert.ok(a);
  assert.equal(a.origen, "YAPE");
  assert.equal(a.monto, 54.9);
  assert.equal(a.pagador, "Raquel Meza");
});

test("lee el correo del BCP de un yapeo recibido", () => {
  const a = leerAvisoDePago("Gmail", "Constancia de recepción de Yapeo", "Recibiste un yapeo de S/ 54.90 de Raquel Meza.");
  assert.ok(a);
  assert.equal(a.monto, 54.9);
  assert.equal(a.pagador, "Raquel Meza");
  assert.equal(a.origen, "YAPE");
});

test("descarta lo que no es plata que entra", () => {
  assert.equal(leerAvisoDePago("Yape", "Yape", "Yapeaste S/ 20.00 a Juan Pérez"), null);
  assert.equal(leerAvisoDePago("Yape", "Yape", "¡Tienes una nueva promoción!"), null);
  assert.equal(leerAvisoDePago("Yape", "Yape", "Juan te envió un mensaje"), null);
});

test("nombres parecidos", () => {
  assert.equal(nombresParecidos("Raquel Meza", "RAQUEL MEZA Q."), true);
  assert.equal(nombresParecidos("Raquel M.", "Raquel Meza"), true);
  assert.equal(nombresParecidos("Raquel Soto", "Raquel Meza"), false);
  assert.equal(nombresParecidos("José Pérez", "Jose Perez"), true);
  assert.equal(nombresParecidos("", "Raquel"), null);
});

const pago = (cambios: Record<string, unknown> = {}) => ({
  id: "p1",
  monto: 54.9,
  metodo: "YAPE" as const,
  fecha_pago: "2026-12-03T17:10:00.000Z",
  created_at: "2026-12-03T17:30:00.000Z",
  titular: "Raquel Meza",
  ...cambios,
});
const aviso = (cambios: Record<string, unknown> = {}) => ({
  id: "a1",
  monto: 54.9,
  origen: "YAPE" as const,
  recibido_at: "2026-12-03T17:10:20.000Z",
  pagador: "Raquel Meza",
  ...cambios,
});

test("un pago calza con su aviso: mismo monto, hora cercana y mismo nombre", () => {
  assert.notEqual(puntajeDeCruce(pago(), aviso()), null);
  assert.equal(puntajeDeCruce(pago({ monto: 50 }), aviso()), null);
  assert.equal(puntajeDeCruce(pago(), aviso({ pagador: "Carlos Ruiz" })), null);
  assert.equal(puntajeDeCruce(pago(), aviso({ recibido_at: "2026-12-03T19:00:00.000Z" })), null);
  assert.equal(puntajeDeCruce(pago({ metodo: "BCP" }), aviso()), null);
  // Sin nombre en el aviso: la hora tiene que ser casi exacta.
  assert.notEqual(puntajeDeCruce(pago(), aviso({ pagador: null })), null);
  assert.equal(puntajeDeCruce(pago(), aviso({ pagador: null, recibido_at: "2026-12-03T17:25:00.000Z" })), null);
  // Sin hora en el comprobante: el aviso llegó antes de registrarlo y con el mismo nombre.
  assert.notEqual(puntajeDeCruce(pago({ fecha_pago: null }), aviso()), null);
  assert.equal(puntajeDeCruce(pago({ fecha_pago: null }), aviso({ pagador: null })), null);
});

test("cada aviso se usa para un solo pago", () => {
  const pares = cruzarPagosConAvisos(
    [pago({ id: "p1" }), pago({ id: "p2", numero_operacion: "2" })],
    [aviso({ id: "a1" })],
  );
  assert.equal(pares.length, 1);
  const dos = cruzarPagosConAvisos(
    [pago({ id: "p1" }), pago({ id: "p2", titular: "Ana Díaz", fecha_pago: "2026-12-03T17:12:00.000Z" })],
    [aviso({ id: "a1" }), aviso({ id: "a2", pagador: "Ana Diaz", recibido_at: "2026-12-03T17:12:30.000Z" })],
  );
  assert.deepEqual(dos.sort((a, b) => a.pagoId.localeCompare(b.pagoId)), [
    { pagoId: "p1", avisoId: "a1" },
    { pagoId: "p2", avisoId: "a2" },
  ]);
});
