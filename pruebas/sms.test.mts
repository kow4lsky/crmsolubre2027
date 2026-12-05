import assert from "node:assert/strict";
import test from "node:test";

import {
  datosDelPedido,
  esCelularValido,
  infoSms,
  normalizarNumero,
  PLANTILLAS_SMS_POR_DEFECTO,
  renderizar,
  resumirLote,
  tiempoEstimado,
  variablesDesconocidas,
  type PedidoParaSms,
} from "../src/lib/sms.ts";

const pedido: PedidoParaSms = {
  id: "1",
  codigo: "WED1500",
  cliente: "  maria lopez perez ",
  celular: "987 654 321",
  tracking: "12345678",
  clave: "1126",
  monto: 99,
  pedido: "2 galones",
  direccion: null,
  distrito: "Lince",
  provincia: "Lima",
  courier: "SHALOM",
  estado: "EN OFICINA",
};

test("arma el mensaje con {VARIABLE} o [VARIABLE], sin importar mayúsculas", () => {
  const datos = datosDelPedido(pedido);
  assert.equal(renderizar("Hola {primer_nombre}, tracking [TRACKING] clave { Clave }", datos), "Hola Maria, tracking 12345678 clave 1126");
  assert.equal(renderizar("{CLIENTE} · {DIRECCION}.", datos), "maria lopez perez · .");
  // Una variable que no existe queda a la vista.
  assert.equal(renderizar("Hola {AGENCIA}", datos), "Hola {AGENCIA}");
  assert.deepEqual(variablesDesconocidas("Hola {AGENCIA} {tracking} [otra]"), ["AGENCIA", "otra"]);
});

test("las plantillas de siempre usan sólo variables conocidas", () => {
  for (const p of PLANTILLAS_SMS_POR_DEFECTO) assert.deepEqual(variablesDesconocidas(p.texto), []);
  const texto = renderizar(PLANTILLAS_SMS_POR_DEFECTO[0].texto, datosDelPedido(pedido));
  assert.equal(infoSms(texto).partes, 1);
});

test("normaliza celulares peruanos", () => {
  assert.equal(normalizarNumero("987 654 321"), "+51987654321");
  assert.equal(normalizarNumero("51987654321"), "+51987654321");
  assert.equal(normalizarNumero("+51 987-654-321"), "+51987654321");
  assert.equal(normalizarNumero("0051987654321"), "+51987654321");
  assert.equal(normalizarNumero(""), "");
  assert.equal(normalizarNumero(null), "");
  assert.equal(esCelularValido("+51987654321"), true);
  assert.equal(esCelularValido("+5114567890"), false);
  assert.equal(esCelularValido("+5198765432"), false);
});

test("cuenta caracteres como el celular", () => {
  assert.deepEqual(
    { ...infoSms("a".repeat(160)), raros: [] },
    { caracteres: 160, limite: 160, partes: 1, unicode: false, raros: [] },
  );
  assert.equal(infoSms("a".repeat(161)).partes, 2);
  // € cuenta doble.
  assert.equal(infoSms("€").caracteres, 2);
  // Una tilde que no es GSM pasa a Unicode: 70 por SMS.
  const conTilde = infoSms("Recógelo hoy");
  assert.equal(conTilde.unicode, true);
  assert.equal(conTilde.limite, 70);
  assert.deepEqual(conTilde.raros, ["ó"]);
  assert.equal(infoSms("x".repeat(71) + "ó").partes, 2);
});

test("resume el avance de un envío", () => {
  assert.deepEqual(resumirLote(["Pending", "Sent", "Delivered", "Failed", "Processed"]), {
    total: 5,
    enCola: 2,
    salieron: 2,
    entregados: 1,
    fallaron: 1,
    terminado: false,
  });
  assert.equal(resumirLote(["Sent", "Failed"]).terminado, true);
  assert.equal(resumirLote([]).terminado, false);
});

test("estima el tiempo a 4,5 minutos por mensaje", () => {
  assert.equal(tiempoEstimado(1), "menos de 1 min");
  assert.equal(tiempoEstimado(11), "45 min");
  assert.equal(tiempoEstimado(41), "3 h");
  assert.equal(tiempoEstimado(50), "3 h 41 min");
});

test("quita las tildes que parten el SMS, deja ñ y é", async () => {
  const { aTextoSms, mensajeFinal } = await import("../src/lib/sms.ts");
  assert.equal(aTextoSms("Hola María, tu pedido está EN TRÁNSITO"), "Hola Maria, tu pedido esta EN TRANSITO");
  assert.equal(aTextoSms("Señor José Núñez"), "Señor José Nuñez");
  assert.equal(aTextoSms("“Hola” – ok…"), '"Hola" - ok...');
  // Un emoji se deja: el contador avisa.
  assert.equal(aTextoSms("Hola 😀"), "Hola 😀");
  const texto = mensajeFinal("Hola! {CLIENTE}, tu pedido ya está EN TRÁNSITO. Tracking: {TRACKING}", {
    CLIENTE: "Ramírez Gómez",
    TRACKING: "106619231 - H7K7",
  });
  assert.equal(texto, "Hola! Ramirez Gomez, tu pedido ya esta EN TRANSITO. Tracking: 106619231 - H7K7");
  assert.equal(infoSms(texto).unicode, false);
  assert.equal(infoSms(texto).partes, 1);
});
