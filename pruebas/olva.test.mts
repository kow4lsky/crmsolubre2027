import assert from "node:assert/strict";
import test from "node:test";

import { estadoCrmDesdeOlva, estadoOlva, leerMovimientosOlva, trackingOlva, ultimoMovimiento, urlDeSeguimientoOlva } from "../src/lib/olva.ts";

// Un pedazo de la página de seguimiento de Olva (tracking 3248741-26), con la forma que trae.
const pagina = `<script>var envio = {"stages": [{
  "code": "ORIGEN", "name": "Origen", "legend": "Completado", "status": "COMPLETADO", "events": [{
    "statusCode": "REGISTRADO", "title": "Envío registrado", "description": "Registrado en LIMA", "date": "02/12/2026", "time": "18:10:00", "location": "LIMA", "color": "green"
  }]}, {
  "code": "PROCESO", "name": "Proceso de envío", "legend": "Completado", "status": "COMPLETADO", "events": [{
    "statusCode": "REPARTO", "title": "En camino a tu domicilio", "description": "En camino a HUARAL", "date": "03/12/2026", "time": "01:58:26", "location": "LIMA", "color": "yellow"
  }, {
    "statusCode": "EN_RUTA", "title": "En camino a destino", "description": "Env\\u00edo recibido por HUARAL", "date": "03/12/2026", "time": "11:06:56", "location": "HUARAL", "color": "green"
  }, {
    "statusCode": "REPARTO", "title": "En camino a tu domicilio", "description": "En camino a TIENDA: TIENDA HUARAL", "date": "03/12/2026", "time": "11:06:56", "location": "HUARAL", "color": "yellow"
  }]}, {
  "code": "ENTREGADO", "name": "Entrega", "legend": "En curso", "legendColor": "yellow", "status": "EN_PROCESO", "finishedAt": "03/12/2026", "movementCount": 1, "events": [{
    "statusCode": "REPARTO", "title": "En camino a tu domicilio", "description": "Listo para recojo en TIENDA TIENDA HUARAL", "date": "03/12/2026", "time": "11:09:00", "location": "HUARAL", "color": "yellow"
  }]}]};</script>`;

test("lee los movimientos de la página de Olva", () => {
  const movimientos = leerMovimientosOlva(pagina);
  assert.equal(movimientos.length, 5);
  assert.equal(movimientos[2].descripcion, "Envío recibido por HUARAL");
  assert.equal(ultimoMovimiento(movimientos)?.descripcion, "Listo para recojo en TIENDA TIENDA HUARAL");
});

test("listo para recojo es EN OFICINA en el CRM", () => {
  const estado = estadoOlva(leerMovimientosOlva(pagina));
  assert.equal(estado, "LISTO PARA RECOJO");
  assert.equal(estadoCrmDesdeOlva("LISTO PARA RECOJO", "EN TRÁNSITO"), "EN OFICINA");
  assert.equal(estadoCrmDesdeOlva("LISTO PARA RECOJO", "EN OFICINA"), null);
});

test("los demás estados de Olva", () => {
  const mov = (statusCode: string, title: string, description: string, time = "10:00:00") =>
    JSON.stringify({ statusCode, title, description, date: "04/12/2026", time, location: "X" });
  assert.equal(estadoOlva(leerMovimientosOlva(mov("REGISTRADO", "Envío registrado", "Registrado en LIMA"))), "EN ORIGEN");
  assert.equal(estadoOlva(leerMovimientosOlva(mov("EN_RUTA", "En camino a destino", "Salió de LIMA"))), "EN TRÁNSITO");
  assert.equal(estadoOlva(leerMovimientosOlva(mov("REPARTO", "En camino a tu domicilio", "En camino a HUARAL"))), "EN REPARTO");
  assert.equal(estadoOlva(leerMovimientosOlva(pagina + mov("ENTREGADO", "Entregado", "Entregado a MARIA", "12:00:00"))), "ENTREGADO");
  assert.equal(estadoOlva(leerMovimientosOlva(mov("DEVOLUCION", "Devolución", "En devolución a LIMA"))), "DEVUELTO");
  assert.equal(estadoOlva([]), null);
  assert.equal(estadoCrmDesdeOlva("ENTREGADO", "EN OFICINA"), "ENTREGADO");
  assert.equal(estadoCrmDesdeOlva("DEVUELTO", "EN OFICINA"), "EN DEVOLUCIÓN");
  assert.equal(estadoCrmDesdeOlva("EN REPARTO", "CONFIRMADO"), "EN TRÁNSITO");
  assert.equal(estadoCrmDesdeOlva("EN ORIGEN", "EN TRÁNSITO"), null);
  assert.equal(estadoCrmDesdeOlva("ENTREGADO", "RECHAZADO"), null);
});

test("tracking de Olva", () => {
  assert.equal(trackingOlva(" 3248741-26 "), "3248741-26");
  assert.equal(trackingOlva("105149320 - 3WND"), null);
  assert.equal(trackingOlva(""), null);
  assert.equal(urlDeSeguimientoOlva("3248741-26"), "https://tracking.olvacourier.com/?q=3248741-26");
});
