import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { iniciar } from "./entorno.mjs";

let t;
before(async () => { t = await iniciar(); await t.preparar(); });
after(() => t?.fin());
beforeEach(async () => { await t.quieto(); t.sinLimites(); t.sim.correos.length = 0; Object.assign(t.sim, { caido: false, sinRespuesta: false, fallaCorreo: 0, respuesta: { status: "approved", status_detail: "accredited" } }); });
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(200).fill(1)]);
const tarjeta = (o) => ({ token: "tok_" + randomUUID(), payment_method_id: "visa", issuer_id: "1", installments: 1, transaction_amount: 1, payer: { email: "ana@example.com", identification: { type: "DNI", number: "12345678" } }, ...o });
const correos = (n) => t.hasta(() => t.sim.correos.length >= n);
const domicilio = { envio: 2, provincia: "Córdoba", localidad: "Córdoba", cp: "5000", calle: "San Martín 100" };

test("los productos anteriores se conservan ocultos", async () => {
  const l = (await t.adm("/productos")).d;
  assert.equal(l.length, 6);
  assert.ok(l.every((p) => !p.activo && p.stock === 0));
  const inicio = (await t.api("/")).d;
  assert.ok(!/iPhone|Revendo|usado/i.test(inicio));
});

test("catálogo: ficha, búsqueda sin acentos, agotado, descuento, variantes y sitemap", async () => {
  const p = await t.producto({ nombre: "Sillón ñandú <b>", descuento: 20, variantes: [{ nombre: "Rojo", stock: 0 }, { nombre: "Azul", stock: 3, precio: 2000000 }] });
  const f = (await t.api("/producto/" + p.slug)).d;
  assert.ok(f.includes("Sillón ñandú &lt;b&gt;") && !f.includes("ñandú <b>"));
  assert.ok(f.includes("$ 16.000") && f.includes("20% de descuento"));
  assert.ok((await t.api("/buscar?q=sillon")).d.includes(p.slug));
  assert.ok((await t.api("/sitemap.xml")).d.includes(p.slug));
  const [l] = (await t.api("/api/carrito", { items: [{ v: p.variantes[0].id, c: 1 }] })).d.lineas;
  assert.equal(l.precio, 1000000); assert.equal(l.stock, 0);
  assert.equal((await t.compra(p.variantes[0].id, { total: 1000000 })).s, 409);
  // Descuento vencido: vuelve el precio normal
  t.db.prepare("UPDATE productos SET descuento_hasta=1 WHERE id=?").run(p.id);
  assert.ok(!(await t.api("/producto/" + p.slug)).d.includes("de descuento"));
  await t.adm(`/productos/${p.id}/activo`, { activo: false });
  assert.equal((await t.api("/producto/" + p.slug)).s, 404);
  assert.equal((await t.compra(p.variantes[1].id, { total: 2000000 })).s, 409);
});

test("transferencia: pedido, correos, comprobante privado y confirmación manual", async () => {
  const p = await t.producto();
  const r = await t.compra(p.v, { ...domicilio, total: 1750000, observaciones: "Timbre 2\n<script>" });
  assert.equal(r.s, 200); assert.match(r.d.ir, /gracias/);
  let f = t.fila(r.d.token);
  assert.equal(f.pago_estado, "pendiente_verificacion"); assert.equal(f.total, 1750000); assert.equal(t.stock(p.v), 4);
  await correos(2);
  const duenio = t.sim.correos.find((c) => c.para === "duenio@example.com"), cliente = t.sim.correos.find((c) => c.para === "ana@example.com");
  for (const x of ["Ana Prueba", "ana@example.com", "11 5555 5555", "San Martín 100", "Lámpara de mesa", "$ 12.500", "$ 5.000", "$ 17.500", "Transferencia bancaria", "Pendiente de verificación", "Timbre 2<br>&lt;script&gt;", "(Argentina)"]) assert.ok(duenio.html.includes(x), x);
  for (const x of ["2850590940090418135201", "nexo.prueba", "$ 17.500", r.d.token, "logo-correo.png"]) assert.ok(cliente.html.includes(x), x);
  const pag = (await t.api("/pedido/" + r.d.token + "?gracias=1")).d;
  assert.ok(pag.includes("¡Gracias por tu compra!") && pag.includes("2850590940090418135201") && pag.includes("Pendiente de verificación"));

  // Comprobante: valida contenido, no confirma el pago y solo se ve con sesión
  assert.equal((await t.api(`/api/pedidos/${r.d.token}/comprobante`, new TextEncoder().encode("<html>hola"))).s, 415);
  assert.equal((await t.api(`/api/pedidos/${r.d.token}/comprobante`, new Uint8Array(6 * 1024 * 1024))).s, 413);
  assert.equal((await t.api(`/api/pedidos/${r.d.token}/comprobante`, JPG)).s, 200);
  f = t.fila(r.d.token);
  assert.equal(f.pago_estado, "pendiente_verificacion"); assert.ok(f.comprobante);
  assert.equal((await t.api(`/api/admin/pedidos/${f.id}/comprobante`)).s, 401);
  assert.equal((await t.adm(`/pedidos/${f.id}/comprobante`)).h.get("content-type"), "image/jpeg");
  assert.equal((await t.api("/foto/" + f.comprobante)).s, 404);
  await correos(3);
  assert.match(t.sim.correos[2].asunto, /Comprobante/);

  // Con comprobante no vence
  t.db.prepare("UPDATE pedidos SET reserva_vence=1 WHERE id=?").run(f.id);
  await t.cron();
  assert.equal(t.fila(r.d.token).estado, "recibido");

  assert.equal((await t.adm(`/pedidos/${f.id}/estado`, { estado: "enviado" })).s, 409); // sin pago no se despacha
  assert.equal((await t.adm(`/pedidos/${f.id}/pago`, { estado: "aprobado" })).s, 200);
  await correos(4);
  assert.match(t.sim.correos[3].asunto, /aprobado/);
  await t.adm(`/pedidos/${f.id}/estado`, { estado: "enviado", seguimiento: "AB123", seguimiento_url: "https://correo.example/AB123" });
  await correos(5);
  assert.ok(t.sim.correos[4].html.includes("AB123"));
  assert.ok((await t.api("/pedido/" + r.d.token)).d.includes("AB123"));
  assert.equal(t.stock(p.v), 4);

  // Opinión: solo con el pedido entregado y una por producto
  const item = t.db.prepare("SELECT id FROM items WHERE pedido_id=?").get(f.id).id;
  assert.equal((await t.api(`/api/pedidos/${r.d.token}/opinion`, { item, puntaje: 5 })).s, 409);
  await t.adm(`/pedidos/${f.id}/estado`, { estado: "entregado" });
  assert.equal((await t.api(`/api/pedidos/${r.d.token}/opinion`, { item, puntaje: 5, texto: "Muy linda" })).s, 200);
  await t.api(`/api/pedidos/${r.d.token}/opinion`, { item, puntaje: 1, texto: "otra" });
  const ficha = (await t.api("/producto/" + p.slug)).d;
  assert.ok(ficha.includes("Muy linda") && !ficha.includes("otra</p>") && ficha.includes("aggregateRating"));
});

test("valida datos, precio y provincia desde el servidor", async () => {
  const p = await t.producto();
  for (const [o, campo] of [[{ email: "mal" }, "email"], [{ telefono: "123" }, "telefono"], [{ nombre: "" }, "nombre"], [{ ...domicilio, calle: "" }, "calle"], [{ ...domicilio, cp: "50" }, "cp"], [{ ...domicilio, provincia: "Salta" }, "provincia"], [{ metodo: "gratis" }, "metodo"], [{ envio: 99 }, "envio"]]) {
    const r = await t.compra(p.v, { total: 1250000, ...o }); assert.equal(r.s, 400); assert.equal(r.d.campo, campo);
  }
  const barato = await t.compra(p.v, { total: 100 }); assert.equal(barato.s, 409); assert.match(barato.d.error, /12\.500/);
  assert.equal((await t.compra(p.v, { items: [{ v: p.v, c: -1 }] })).s, 400);
  assert.equal((await t.compra(p.v, { sitio_web: "spam" })).s, 400);
  assert.equal((await t.api("/api/pedidos", {}, { headers: { origin: "https://otro.example" } })).s, 403);
  // Envío gratis desde $ 50.000
  assert.equal((await t.compra(p.v, { ...domicilio, items: [{ v: p.v, c: 4 }], total: 5000000 })).s, 200);
  assert.equal(t.stock(p.v), 1);
});

test("envío a sucursal: costo por zona, dirección opcional y stock al cancelar", async () => {
  const p = await t.producto();
  const l = (await t.adm("/config")).d.envios.filter((e) => e.activo && e.provincias.includes("Chubut"));
  assert.deepEqual(l.map((e) => e.tipo).sort(), ["domicilio", "sucursal"]);
  const s = l.find((e) => e.tipo === "sucursal"), dir = { provincia: "Chubut", localidad: "Rawson", cp: "9103" };
  const mal = await t.compra(p.v, { ...dir, envio: s.id, provincia: "Salta", total: 1250000 + s.costo }); assert.equal(mal.s, 400); assert.equal(mal.d.campo, "provincia");
  const r = await t.compra(p.v, { ...dir, envio: s.id, sucursal: "Centro", total: 1250000 + s.costo }); assert.equal(r.s, 200);
  const f = t.fila(r.d.token);
  assert.deepEqual([f.envio_tipo, f.envio, f.calle, f.provincia], ["sucursal", s.costo, "Centro", "Chubut"]);
  assert.match((await t.api("/pedido/" + r.d.token)).d, /Sucursal del correo en Rawson \(9103\), Chubut\. Preferida: Centro/);
  await t.adm(`/pedidos/${f.id}/pago`, { estado: "aprobado" });
  await t.adm(`/pedidos/${f.id}/estado`, { estado: "listo_para_retirar" }); // ya está en la sucursal: salió del stock
  await t.adm(`/pedidos/${f.id}/estado`, { estado: "cancelado" });
  assert.equal(t.stock(p.v), 4);
  // El panel conserva el tipo al guardar
  assert.equal((await t.adm("/envios/" + s.id, { ...s, activo: true })).s, 200);
  assert.equal((await t.adm("/config")).d.envios.find((e) => e.id === s.id).tipo, "sucursal");
});

test("doble clic: un solo pedido; compras simultáneas: nunca se vende de más", async () => {
  const p = await t.producto({ variantes: [{ nombre: "", stock: 3 }] });
  const clave = randomUUID();
  const dobles = await Promise.all([1, 2, 3].map(() => t.compra(p.v, { clave })));
  assert.equal(new Set(dobles.map((r) => r.d.token)).size, 1);
  assert.equal(t.stock(p.v), 2);
  const r = await Promise.all(Array.from({ length: 8 }, () => t.compra(p.v)));
  assert.equal(r.filter((x) => x.s === 200).length, 2);
  assert.ok(r.filter((x) => x.s !== 200).every((x) => x.s === 409));
  assert.equal(t.stock(p.v), 0);
  assert.ok((await t.api("/producto/" + p.slug)).d.includes("Agotado"));
});

test("la reserva vence, devuelve stock una sola vez y un pago tardío lo vuelve a tomar", async () => {
  const p = await t.producto({ variantes: [{ nombre: "", stock: 1 }] });
  const a = (await t.compra(p.v)).d.token;
  t.db.prepare("UPDATE pedidos SET reserva_vence=1 WHERE token=?").run(a);
  await t.cron(); await t.cron();
  assert.equal(t.stock(p.v), 1); assert.equal(t.fila(a).estado, "cancelado");
  const id = t.fila(a).id;
  await t.adm(`/pedidos/${id}/pago`, { estado: "aprobado" });
  assert.equal(t.stock(p.v), 0); assert.equal(t.fila(a).estado, "recibido"); assert.equal(t.fila(a).stock_estado, "confirmado");
  // Cancelar devuelve el stock; reactivar lo toma
  await t.adm(`/pedidos/${id}/estado`, { estado: "cancelado" }); await t.adm(`/pedidos/${id}/estado`, { estado: "cancelado" });
  assert.equal(t.stock(p.v), 1);
  const b = (await t.compra(p.v)).d.token; assert.ok(b);
  assert.equal((await t.adm(`/pedidos/${id}/estado`, { estado: "recibido" })).s, 409);
});

test("Mercado Pago: tarjeta aprobada, importe del servidor, sin cobro doble ni correos repetidos", async () => {
  const p = await t.producto();
  const r = await t.compra(p.v, { metodo: "mercadopago" });
  assert.match(r.d.ir, /pagar$/);
  assert.equal(t.fila(r.d.token).pago_estado, "pendiente");
  const pag = (await t.api(`/pedido/${r.d.token}/pagar`)).d;
  assert.ok(pag.includes("TEST-publica") && pag.includes("pref-1") && !pag.includes("TEST-token"));
  assert.equal(t.sim.preferencia.items[0].unit_price, 12500);
  const antes = t.sim.pedidosMP.length;
  const pagos = await Promise.all([1, 2, 3].map(() => t.api(`/api/pedidos/${r.d.token}/pago`, tarjeta())));
  assert.equal(pagos.filter((x) => x.s === 200).length, 1);
  assert.equal(t.sim.pedidosMP.length - antes, 1);
  assert.equal(t.sim.pedidosMP.at(-1).transaction_amount, 12500); // no el 1 que mandó el navegador
  const f = t.fila(r.d.token);
  assert.equal(f.pago_estado, "aprobado"); assert.equal(f.stock_estado, "confirmado");
  assert.equal((await t.api(`/api/pedidos/${r.d.token}/pago`, tarjeta())).s, 409);
  const id = [...t.sim.pagos.keys()].at(-1);
  for (let i = 0; i < 3; i++) assert.equal((await t.aviso(id)).s, 200);
  await t.cron(); await correos(2); await new Promise((x) => setTimeout(x, 500));
  assert.equal(t.sim.correos.length, 2);
  assert.ok(t.sim.correos.some((c) => c.para === "duenio@example.com" && /aprobado/.test(c.asunto)));
  // No guarda nada de la tarjeta
  assert.ok(!t.db.prepare("SELECT group_concat(sql) s FROM sqlite_master").get().s.match(/tarjeta|card/i));
  assert.equal((await t.adm(`/pedidos/${f.id}/pago`, { estado: "reembolsado" })).s, 409);
  // Reembolso hecho desde Mercado Pago
  t.sim.cambiar(t.sim.pagos.get(id), { status: "refunded" }); await t.aviso(id);
  assert.equal(t.fila(r.d.token).pago_estado, "reembolsado");
});

test("Mercado Pago: rechazo y nuevo intento", async () => {
  const p = await t.producto();
  const { token } = (await t.compra(p.v, { metodo: "mercadopago" })).d;
  t.sim.respuesta = { status: "rejected", status_detail: "cc_rejected_insufficient_amount" };
  const r = await t.api(`/api/pedidos/${token}/pago`, tarjeta());
  assert.equal(r.d.estado, "rechazado"); assert.match(r.d.mensaje, /fondos/);
  assert.equal(t.fila(token).pago_estado, "rechazado"); assert.equal(t.sim.correos.length, 0);
  assert.ok((await t.api(`/pedido/${token}?gracias=1`)).d.includes("Probar con otro medio"));
  t.sim.respuesta = { status: "approved", status_detail: "accredited" };
  assert.equal((await t.api(`/api/pedidos/${token}/pago`, tarjeta())).d.estado, "aprobado");
});

test("Mercado Pago: cupón en efectivo pendiente y después acreditado por webhook", async () => {
  const p = await t.producto();
  const { token } = (await t.compra(p.v, { metodo: "mercadopago" })).d;
  t.sim.respuesta = { status: "pending", status_detail: "pending_waiting_payment", transaction_details: { external_resource_url: "https://mp.example/cupon" } };
  assert.equal((await t.api(`/api/pedidos/${token}/pago`, { payment_method_id: "rapipago", payer: { email: "ana@example.com" } })).d.estado, "pendiente");
  assert.match(t.sim.pedidosMP.at(-1).date_of_expiration, /-03:00$/);
  await correos(2);
  assert.ok(t.sim.correos.find((c) => c.para === "ana@example.com").html.includes("https://mp.example/cupon"));
  const f = t.fila(token);
  assert.ok(f.reserva_vence > Date.now() + 4 * 864e5); // la reserva cubre el plazo del cupón
  assert.ok((await t.api(`/pedido/${token}?gracias=1`)).d.includes("pendiente"));
  assert.equal((await t.api(`/pedido/${token}/pagar`)).s, 302); // no deja pagar dos veces
  const pago = [...t.sim.pagos.values()].at(-1);
  t.sim.cambiar(pago, { status: "approved", status_detail: "accredited" });
  await t.aviso(pago.id); await t.aviso(pago.id);
  assert.equal(t.fila(token).pago_estado, "aprobado");
  await correos(4); await new Promise((x) => setTimeout(x, 400));
  assert.equal(t.sim.correos.length, 4);
  assert.ok(t.sim.correos.some((c) => /Pago acreditado/.test(c.asunto) && c.para === "duenio@example.com"));
});

test("webhook: rechaza firmas falsas e importes que no coinciden", async () => {
  const p = await t.producto();
  const { token } = (await t.compra(p.v, { metodo: "mercadopago" })).d, f = t.fila(token);
  const malo = t.sim.pago({ external_reference: f.ref, transaction_amount: 1, status: "approved" });
  assert.equal((await t.aviso(malo.id, { secreto: "otro" })).s, 401);
  assert.equal((await t.aviso(malo.id, { otroId: 1 })).s, 401);
  assert.equal((await t.api(`/api/webhooks/mercadopago?data.id=${malo.id}&type=payment`, {})).s, 401);
  assert.equal((await t.aviso(malo.id)).s, 200);
  assert.equal(t.fila(token).pago_estado, "pendiente"); assert.match(t.fila(token).alerta, /no coincide/);
  assert.equal((await t.aviso(123456)).s, 200); // simulador de Mercado Pago
  t.sim.caido = true; assert.equal((await t.aviso(malo.id)).s, 500); // pide reintento
});

test("pago con respuesta perdida: no se cobra de nuevo y se descubre solo", async () => {
  const p = await t.producto();
  const { token } = (await t.compra(p.v, { metodo: "mercadopago" })).d;
  t.sim.sinRespuesta = true;
  const r = await t.api(`/api/pedidos/${token}/pago`, tarjeta());
  assert.equal(r.s, 504); assert.ok(r.d.incierto);
  t.sim.sinRespuesta = false;
  const n = t.sim.pedidosMP.length;
  t.db.prepare("UPDATE pedidos SET intento_hasta=1 WHERE token=?").run(token); // pasó el minuto
  assert.equal((await t.api(`/api/pedidos/${token}/pago`, tarjeta())).s, 409);
  assert.equal(t.sim.pedidosMP.length, n);
  assert.equal(t.fila(token).pago_estado, "aprobado");
});

test("pago tardío sin stock: queda aprobado con alerta y stock nunca negativo", async () => {
  const p = await t.producto({ variantes: [{ nombre: "", stock: 1 }] });
  const { token } = (await t.compra(p.v, { metodo: "mercadopago" })).d;
  t.db.prepare("UPDATE pedidos SET reserva_vence=1 WHERE token=?").run(token);
  await t.cron();
  assert.equal(t.fila(token).estado, "cancelado");
  await t.compra(p.v);
  const f = t.fila(token), pago = t.sim.pago({ external_reference: f.ref, transaction_amount: 12500, status: "approved" });
  await t.aviso(pago.id);
  assert.equal(t.fila(token).pago_estado, "aprobado"); assert.match(t.fila(token).alerta, /stock/); assert.equal(t.stock(p.v), 0);
});

test("correos: reintenta si falla y no duplica", async () => {
  const p = await t.producto();
  t.sim.fallaCorreo = 2;
  const id = t.fila((await t.compra(p.v)).d.token).id;
  const mios = () => t.db.prepare("SELECT clave,estado,intentos FROM correos WHERE pedido_id=?").all(id);
  await t.hasta(() => t.sim.fallaCorreo === 0);
  assert.ok(await t.hasta(() => mios().every((c) => c.estado === "pendiente" && c.intentos === 1)));
  assert.equal(t.sim.correos.length, 0);
  t.db.exec("UPDATE correos SET proximo=0 WHERE estado='pendiente'");
  await Promise.all([t.cron(), t.cron()]);
  assert.ok(await t.hasta(() => mios().every((c) => c.estado === "enviado")));
  await t.cron();
  const claves = t.sim.correos.map((c) => c.idem);
  assert.equal(new Set(claves).size, claves.length); // ninguno repetido
  const n = "#" + String(id).padStart(4, "0"), propios = () => t.sim.correos.filter((c) => (c.asunto + c.html).includes(n)).length;
  assert.equal(propios(), 2);
  // Brevo lo recibió pero la respuesta se perdió: se da por enviado sin repetirlo.
  t.db.prepare("UPDATE correos SET estado='pendiente',proximo=0,error='' WHERE pedido_id=?").run(id);
  await t.cron();
  assert.ok(await t.hasta(() => mios().every((c) => c.estado === "enviado")));
  // Brevo lo había rechazado: no se da por enviado.
  t.db.prepare("UPDATE correos SET estado='pendiente',proximo=0,error='Error: Brevo respondió 400: x' WHERE pedido_id=?").run(id);
  await t.cron();
  assert.ok(await t.hasta(() => mios().every((c) => c.estado === "pendiente")));
  assert.equal(propios(), 2);
});

test("privacidad: pedidos ajenos, enlace por correo y límite de intentos", async () => {
  const p = await t.producto();
  const { token } = (await t.compra(p.v)).d, id = t.fila(token).id;
  await correos(2); t.sim.correos.length = 0;
  assert.equal((await t.api("/pedido/" + "0".repeat(64))).s, 404);
  assert.equal((await t.api("/pedido/" + id)).s, 404);
  const malo = await t.api("/api/enlace", { numero: String(id), email: "otra@example.com" }), bien = await t.api("/api/enlace", { numero: "#" + id, email: "ANA@example.com" });
  assert.deepEqual(malo.d, bien.d);
  await correos(1);
  assert.equal(t.sim.correos.length, 1); assert.ok(t.sim.correos[0].html.includes(token));
  for (let i = 0; i < 3; i++) await t.api("/api/enlace", { numero: "1", email: "a@example.com" });
  assert.equal((await t.api("/api/enlace", { numero: "1", email: "a@example.com" })).s, 429);
});

test("panel: exige sesión, frena la fuerza bruta y cierra bien", async () => {
  for (const r of ["/resumen", "/pedidos", "/pedidos/1", "/productos", "/config", "/respaldo", "/correos"]) assert.equal((await t.api("/api/admin" + r)).s, 401, r);
  assert.equal((await t.api("/api/admin/productos/nuevo", { nombre: "x" })).s, 401);
  const ajeno = await t.api("/api/admin/productos/nuevo", { nombre: "x" }, { admin: true, headers: { origin: "https://otro.example" } });
  assert.equal(ajeno.s, 403);
  for (let i = 0; i < 5; i++) assert.equal((await t.api("/api/admin/ingresar", { clave: "mal" })).s, 401);
  assert.equal((await t.api("/api/admin/ingresar", { clave: "clave-de-prueba-larga" })).s, 429);
  t.sinLimites();
  const r = await t.entrar();
  assert.match(r.h.get("set-cookie"), /__Host-.*HttpOnly; Secure; SameSite=Strict/);
  const c = await t.adm("/salir", {}); assert.equal(c.s, 200);
  assert.equal((await t.adm("/resumen")).s, 401);
  await t.entrar();
});

test("panel: stock por diferencia, fotos, filtros, ventas, CBU y respaldo", async () => {
  const p = await t.producto();
  await t.compra(p.v); // se vende una mientras el formulario muestra 5
  const g = await t.adm("/productos/" + p.id, { nombre: "Lámpara nueva", precio: 1250000, descuento: 0, activo: true, variantes: [{ id: p.v, stock: 10, antes: 5 }] });
  assert.equal(g.s, 200); assert.equal(t.stock(p.v), 9);
  const foto = (await t.adm(`/productos/${p.id}/fotos?ancho=800&alto=800`, JPG)).d.id;
  assert.equal((await t.adm(`/fotos/${foto}/chica`, JPG)).s, 200);
  const im = await t.api("/foto/" + foto + "?m"); assert.equal(im.s, 200); assert.match(im.h.get("cache-control"), /immutable/);
  assert.equal((await t.adm(`/productos/${p.id}/fotos`, new TextEncoder().encode("<svg onload=alert(1)>"))).s, 415);
  assert.equal((await t.adm("/config/banco", { activo: true, titular: "a", banco: "b", cbu: "2850590940090418135202" })).s, 400);
  const pend = (await t.adm("/pedidos?pago=pendiente_verificacion")).d.pedidos;
  assert.ok(pend.length && pend.every((x) => x.pago_estado === "pendiente_verificacion"));
  assert.equal((await t.adm("/pedidos?hasta=1000")).d.pedidos.length, 0);
  const suma = t.db.prepare("SELECT sum(total) s FROM pedidos WHERE pago_estado='aprobado'").get().s;
  assert.equal((await t.adm("/resumen")).d.total.ingresos, suma);
  const b = (await t.adm("/respaldo")).d; assert.ok(b.pedidos.length && b.productos.length && !b.sesiones);
  assert.equal((await t.adm("/probar/correo", {})).s, 200);
  assert.equal((await t.adm("/probar/mercadopago", {})).d.medios, 2);
  assert.ok((await t.api("/medios-de-pago")).d.includes("https://http2.mlstatic.com/visa.gif"));
  assert.equal((await t.adm("/productos/" + p.id, undefined, "DELETE")).s, 200);
  assert.equal((await t.api("/producto/" + p.slug)).s, 404);
});

test("arrepentimiento: da código en el momento y avisa a ambos", async () => {
  const r = await t.api("/api/arrepentimiento", { nombre: "Ana", email: "ana@example.com", pedido: "1" });
  const codigo = r.d.mensaje.match(/ARR-[0-9A-F]{8}/)[0];
  await correos(2);
  assert.ok(t.sim.correos.every((c) => c.html.includes(codigo)));
  assert.equal((await t.adm("/arrepentimientos")).d[0].codigo, codigo);
});

test("burbuja de WhatsApp: en la tienda, no en el checkout ni sin número cargado", async () => {
  const p = await t.producto({ nombre: "Lámpara & Cía" });
  const enlace = async (ruta) => (await t.api(ruta)).d.match(/class="burbuja" href="([^"]+)"/)?.[1];
  assert.equal(await enlace("/"), "https://wa.me/5492984603366?text=" + encodeURIComponent("Hola, tengo una consulta."));
  assert.ok((await enlace("/producto/" + p.slug)).endsWith(encodeURIComponent("sobre Lámpara & Cía.")));
  assert.equal(await enlace(`/checkout?v=${p.v}&c=1`), undefined);
  const antes = t.db.prepare("SELECT valor FROM config WHERE clave='contacto'").get().valor;
  try {
    t.db.prepare("UPDATE config SET valor='{}' WHERE clave='contacto'").run();
    assert.equal(await enlace("/"), undefined);
  } finally { t.db.prepare("UPDATE config SET valor=? WHERE clave='contacto'").run(antes); }
});

test("todas las páginas públicas responden con cabeceras de seguridad", async () => {
  for (const r of ["/", "/buscar?q=x", "/checkout", "/preguntas-frecuentes", "/medios-de-pago", "/envios", "/cambios-y-devoluciones", "/privacidad", "/terminos", "/contacto", "/seguimiento", "/arrepentimiento", "/admin", "/robots.txt"]) {
    const x = await t.api(r);
    assert.equal(x.s, 200, r); assert.ok(x.h.get("content-security-policy")); assert.equal(x.h.get("x-content-type-options"), "nosniff");
    assert.ok(!/undefined|NaN|\[object|Revendo/.test(x.d), r);
  }
  assert.equal((await t.api("/no-existe")).s, 404);
});
