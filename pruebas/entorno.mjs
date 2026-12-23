/* Levanta la tienda real en local (wrangler dev) y un servidor que simula a
   Mercado Pago, Brevo y Resend. Nada sale a internet ni toca datos reales. */
import { spawn } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const CLAVE = "clave-de-prueba-larga", SECRETO = "secreto-webhook";

export async function iniciar({ puerto = 8791, simulado = 8792, resend = false } = {}) {
  const sim = { pagos: new Map(), correos: [], clavesCorreo: new Set(), pedidosMP: [], idem: new Map(), fallaCorreo: 0, respuesta: { status: "approved", status_detail: "accredited" }, caido: false, sinRespuesta: false };
  let id = 1000;
  const srv = createServer(async (req, res) => {
    let b = ""; for await (const x of req) b += x;
    const d = b ? JSON.parse(b) : {}, u = new URL(req.url, "http://x");
    const json = (s, o) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
    if (u.pathname === "/v3/smtp/email" || u.pathname === "/emails") {
      if (sim.fallaCorreo > 0) { sim.fallaCorreo--; return json(500, { message: "caído" }); }
      const clave = d.headers?.idempotencyKey;
      if (u.pathname === "/v3/smtp/email") {
        // Como Brevo: la clave tiene que ser un UUID y no se puede repetir.
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(clave)) return json(400, { code: "out_of_range", message: "Idempotency key exceeds char limit" });
        if (sim.clavesCorreo.has(clave)) return json(400, { code: "duplicate_parameter", message: "Idempotency key already used" });
        sim.clavesCorreo.add(clave);
      }
      sim.correos.push({ para: d.to[0].email ?? d.to[0], asunto: d.subject, html: d.htmlContent ?? d.html, idem: d.headers?.idempotencyKey ?? req.headers["idempotency-key"], de: d.sender?.email ?? d.from });
      return json(201, { id: "x" });
    }
    if (sim.caido) return json(500, { message: "caído" });
    if (req.headers.authorization !== "Bearer TEST-token") return json(401, { message: "token" });
    if (u.pathname === "/checkout/preferences") { sim.preferencia = d; return json(201, { id: "pref-1" }); }
    if (u.pathname === "/v1/payment_methods") return json(200, [{ id: "visa", name: "Visa", payment_type_id: "credit_card", status: "active", secure_thumbnail: "https://http2.mlstatic.com/visa.gif" }, { id: "rapipago", name: "Rapipago", payment_type_id: "ticket", status: "active", secure_thumbnail: "https://http2.mlstatic.com/rapipago.gif" }]);
    if (u.pathname === "/v1/payments" && req.method === "POST") {
      const k = req.headers["x-idempotency-key"];
      if (!sim.idem.has(k)) sim.idem.set(k, sim.pago({ ...d, ...sim.respuesta }));
      sim.pedidosMP.push(d);
      return sim.sinRespuesta ? json(500, { message: "timeout" }) : json(201, sim.idem.get(k));
    }
    if (u.pathname === "/v1/payments/search") return json(200, { results: [...sim.pagos.values()].filter((p) => p.external_reference === u.searchParams.get("external_reference")) });
    const p = sim.pagos.get(u.pathname.split("/").pop());
    return p ? json(200, p) : json(404, { message: "not found" });
  });
  sim.pago = (o) => {
    const ahora = new Date().toISOString();
    const p = { id: ++id, currency_id: "ARS", live_mode: false, date_created: ahora, date_last_updated: ahora, ...o };
    sim.pagos.set(String(p.id), p);
    return p;
  };
  sim.cambiar = (p, o) => Object.assign(p, o, { date_last_updated: new Date(Date.now() + 1000).toISOString() });
  await new Promise((r) => srv.listen(simulado, "127.0.0.1", r));

  const dir = mkdtempSync(join(tmpdir(), "nexo-"));
  const S = `http://127.0.0.1:${simulado}`;
  const vars = { ADMIN_PASSWORD: CLAVE, MP_ACCESS_TOKEN: "TEST-token", MP_PUBLIC_KEY: "TEST-publica", MP_WEBHOOK_SECRET: SECRETO, [resend ? "RESEND_API_KEY" : "BREVO_API_KEY"]: "clave", MP_API: S, BREVO_API: S, RESEND_API: S };
  const wr = spawn("node", ["node_modules/wrangler/bin/wrangler.js", "dev", "--port", String(puerto), "--ip", "127.0.0.1", "--inspector-port", String(puerto + 100), "--persist-to", dir, "--test-scheduled", "--show-interactive-dev-session=false", ...Object.entries(vars).flatMap(([k, v]) => ["--var", `${k}:${v}`])],
    { env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" }, detached: true });
  let salida = "";
  wr.stdout.on("data", (x) => (salida += x)); wr.stderr.on("data", (x) => (salida += x));

  const url = `http://127.0.0.1:${puerto}`;
  for (let i = 0; ; i++) {
    try { if ((await fetch(url)).ok) break; } catch { /* arrancando */ }
    if (i > 120) throw new Error("La tienda no arrancó:\n" + salida);
    await new Promise((r) => setTimeout(r, 500));
  }
  const base = join(dir, "v3/d1/miniflare-D1DatabaseObject");
  const db = new DatabaseSync(join(base, readdirSync(base).find((f) => f.endsWith(".sqlite") && !f.startsWith("metadata"))));
  db.exec("PRAGMA busy_timeout=5000");

  let cookie = "";
  /** Petición a la API; devuelve { s: status, d: datos }. */
  async function api(ruta, cuerpo, o = {}) {
    const bin = cuerpo instanceof Uint8Array;
    const r = await fetch(url + ruta, {
      method: o.metodo ?? (cuerpo === undefined ? "GET" : "POST"), redirect: "manual",
      headers: { origin: url, ...(o.admin ? { cookie } : {}), ...(cuerpo !== undefined && !bin ? { "content-type": "application/json" } : {}), ...o.headers },
      body: cuerpo === undefined ? undefined : bin ? cuerpo : JSON.stringify(cuerpo),
    });
    const t = await r.text();
    let d; try { d = JSON.parse(t); } catch { d = t; }
    return { s: r.status, d, h: r.headers };
  }
  const t = {
    url, sim, db, api, salida: () => salida,
    adm: (ruta, cuerpo, metodo) => api("/api/admin" + ruta, cuerpo, { admin: true, metodo }),
    async entrar() { const r = await api("/api/admin/ingresar", { clave: CLAVE }); cookie = r.h.get("set-cookie").split(";")[0]; return r; },
    cookie: () => cookie,
    /** Corre las tareas programadas y espera a que terminen. */
    async cron() { await fetch(url + "/__scheduled?cron=*/5+*+*+*+*").then((r) => r.text()); await new Promise((r) => setTimeout(r, 500)); },
    /** Espera a que no queden correos saliendo. */
    async quieto() { await t.hasta(() => !db.prepare("SELECT 1 FROM correos WHERE estado IN ('pendiente','enviando') AND proximo < ?").get(Date.now() + 2e5)); },
    sinLimites: () => db.exec("DELETE FROM limites"),
    stock: (v) => db.prepare("SELECT stock FROM variantes WHERE id=?").get(v).stock,
    fila: (token) => db.prepare("SELECT * FROM pedidos WHERE token=?").get(token),
    async hasta(f, ms = 6000) { const fin = Date.now() + ms; for (;;) { const r = await f(); if (r || Date.now() > fin) return r; await new Promise((x) => setTimeout(x, 100)); } },
    async aviso(idPago, o = {}) {
      const ts = String(Date.now()), rid = randomUUID();
      const v1 = createHmac("sha256", o.secreto ?? SECRETO).update(`id:${idPago};request-id:${rid};ts:${ts};`).digest("hex");
      return api(`/api/webhooks/mercadopago?data.id=${o.otroId ?? idPago}&type=payment`, { type: "payment", data: { id: String(idPago) } }, { headers: { "x-request-id": rid, "x-signature": `ts=${ts},v1=${v1}`, origin: "https://mp" } });
    },
    async producto(o = {}) {
      const r = await t.adm("/productos/nuevo", { nombre: "Lámpara de mesa", descripcion: "Luz cálida.", categoria: "Hogar", precio: 1250000, descuento: 0, activo: true, specs: [["Material", "Madera"]], variantes: [{ nombre: "", stock: 5 }], ...o });
      const p = (await t.adm("/productos/" + r.d.id)).d;
      return { ...p, v: p.variantes[0].id };
    },
    compra: (v, o = {}) => api("/api/pedidos", { clave: randomUUID(), items: [{ v, c: 1 }], nombre: "Ana Prueba", email: "ana@example.com", telefono: "11 5555 5555", envio: 1, metodo: "transferencia", total: 1250000, ...o }),
    async fin() { db.close(); try { process.kill(-wr.pid, "SIGTERM"); } catch { /* ya cerró */ } srv.close(); srv.closeAllConnections(); await new Promise((r) => setTimeout(r, 500)); rmSync(dir, { recursive: true, force: true }); },
    async preparar() {
      await t.entrar();
      await t.adm("/config/banco", { activo: true, titular: "Titular Prueba", banco: "Banco Prueba", cbu: "2850590940090418135201", alias: "nexo.prueba", cuit: "" });
      await t.adm("/config/avisos", { email: "duenio@example.com", remitente: "tienda@example.com" });
      await t.adm("/envios/1", { nombre: "Retiro en persona", tipo: "retiro", costo: 0, gratis_desde: null, detalle: "", activo: true, provincias: [] });
      await t.adm("/envios/2", { nombre: "Correo", tipo: "domicilio", costo: 500000, gratis_desde: 5000000, detalle: "", activo: true, provincias: ["Buenos Aires", "Córdoba"] });
    },
  };
  return t;
}
