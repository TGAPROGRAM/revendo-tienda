import assert from "node:assert/strict";
import { test } from "node:test";
import { iniciar } from "./entorno.mjs";

test("Resend: envía con remitente propio y clave de idempotencia", async () => {
  const t = await iniciar({ puerto: 8795, simulado: 8796, resend: true });
  try {
    await t.preparar();
    assert.equal((await t.adm("/probar/correo", {})).s, 200);
    assert.equal(t.sim.correos[0].de, "NEXO <tienda@example.com>");
    assert.ok(t.sim.correos[0].idem);
  } finally { await t.fin(); }
});
