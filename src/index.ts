import { Hono } from "hono";
import { admin } from "./admin";
import { leerArchivo, guardarComprobante, servirImagen } from "./archivos";
import { buscar, cotizar, leerItems, listarEnvios, porSlug, publicados } from "./catalogo";
import { leerConfig, mpActivo } from "./config";
import { enviarPendientes, limpiar } from "./correos";
import { asegurarEsquema } from "./esquema";
import { actualizarMedios, conciliar, pagar, preferencia, webhook } from "./mercadopago";
import { ADMIN, anotar, crear, encolar, itemsDe, porToken, vencer } from "./pedidos";
import { antispam, cabeceras, limitar, mismoOrigen } from "./seguridad";
import { Aviso, type Env, type Pedido } from "./tipos";
import { azar, correo, DIA, entero, esc, HORA, MIN, objeto, simple, texto } from "./util";
import * as vCatalogo from "./vistas/catalogo";
import * as vCompra from "./vistas/compra";
import type { C } from "./vistas/marco";
import * as vPaginas from "./vistas/paginas";

const app = new Hono<{ Bindings: Env }>();

app.use("*", async (c, sigue) => {
  const u = new URL(c.req.url);
  if (u.protocol === "http:" && !["localhost", "127.0.0.1"].includes(u.hostname)) {
    u.protocol = "https:";
    return c.redirect(u.href, 301);
  }
  await asegurarEsquema(c.env.DB);
  await sigue();
  // Se copia la respuesta porque las que vienen de otra parte tienen cabeceras inmutables.
  c.res = new Response(c.res.body, c.res);
  cabeceras(c.res.headers, u.pathname);
});

app.onError(async (e, c) => {
  const aviso = e instanceof Aviso ? e : e instanceof SyntaxError ? new Aviso("Los datos enviados no son válidos.") : null;
  if (!aviso) console.error(c.req.method, c.req.path, e.stack ?? String(e));
  const status = (aviso?.status ?? 500) as 400;
  const texto = aviso?.message ?? "Tuvimos un problema de nuestro lado. Probá de nuevo en unos minutos.";
  if (c.req.path.startsWith("/api/")) return c.json({ error: texto, ...aviso?.extra }, status);
  c.status(status);
  try { return await vPaginas.mensaje(c, await leerConfig(c.env), "Algo salió mal", texto); } catch { return c.text(texto, status); }
});
app.notFound(async (c) => {
  if (c.req.path.startsWith("/api/")) return c.json({ error: "No encontrado." }, 404);
  c.status(404);
  return vPaginas.mensaje(c, await leerConfig(c.env), "No encontramos esa página", "Puede que el producto ya no esté publicado o que el enlace esté mal escrito.");
});

/* ---------- Tienda ---------- */
app.get("/", async (c) => {
  const [cfg, l] = await Promise.all([leerConfig(c.env), publicados(c.env)]);
  return vCatalogo.inicio(c, cfg, l);
});
app.get("/buscar", async (c) => {
  const q = (c.req.query("q") ?? "").trim().slice(0, 80), cat = c.req.query("categoria") ?? "";
  const [cfg, todos] = await Promise.all([leerConfig(c.env), publicados(c.env)]);
  const enCat = todos.filter((p) => simple(p.categoria) === simple(cat));
  return vCatalogo.resultados(c, cfg, todos, cat ? enCat : buscar(todos, q), q, cat ? (enCat[0]?.categoria ?? "Productos") : "");
});
app.get("/producto/:slug", async (c) => {
  const p = await porSlug(c.env, c.req.param("slug"));
  if (!p) return c.notFound();
  const [cfg, envios, ops] = await Promise.all([leerConfig(c.env), listarEnvios(c.env),
    c.env.DB.prepare("SELECT autor,puntaje,texto,creado FROM opiniones WHERE producto_id=? AND visible=1 ORDER BY id DESC LIMIT 50").bind(p.id).all<vCatalogo.Opinion>()]);
  return vCatalogo.producto(c, cfg, p, envios, ops.results);
});
app.get("/foto/:id", async (c) => {
  const id = c.req.param("id");
  return (await servirImagen(c.env, id, c.req.query("m") !== undefined)) ?? (await servirImagen(c.env, id, false)) ?? c.body(null, 404);
});
const con = (f: (c: C, cfg: Awaited<ReturnType<typeof leerConfig>>) => Response | Promise<Response>) => async (c: C) => f(c, await leerConfig(c.env));
app.get("/preguntas-frecuentes", con(vPaginas.faq));
app.get("/medios-de-pago", con(vPaginas.pagos));
app.get("/envios", con(async (c, cfg) => vPaginas.envios(c, cfg, await listarEnvios(c.env))));
app.get("/cambios-y-devoluciones", con((c, cfg) => vPaginas.legal(c, cfg, "Cambios y devoluciones", cfg.textos.cambios)));
app.get("/privacidad", con((c, cfg) => vPaginas.legal(c, cfg, "Política de privacidad", cfg.textos.privacidad)));
app.get("/terminos", con((c, cfg) => vPaginas.legal(c, cfg, "Términos y condiciones", cfg.textos.terminos)));
app.get("/contacto", con(vPaginas.contacto));
app.get("/seguimiento", con(vPaginas.seguimiento));
app.get("/arrepentimiento", con(vPaginas.arrepentimiento));

app.get("/robots.txt", (c) => c.text(`User-agent: *\nDisallow: /admin\nDisallow: /api/\nDisallow: /pedido/\nDisallow: /checkout\nSitemap: ${new URL(c.req.url).origin}/sitemap.xml\n`));
app.get("/sitemap.xml", async (c) => {
  const o = new URL(c.req.url).origin;
  const urls = ["/", ...(await publicados(c.env)).map((p) => `/producto/${p.slug}`), "/preguntas-frecuentes", "/medios-de-pago", "/envios", "/cambios-y-devoluciones", "/contacto", "/privacidad", "/terminos"];
  return c.body(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${esc(o + u)}</loc></url>`).join("")}</urlset>`, 200, { "content-type": "application/xml" });
});

/* ---------- Compra ---------- */
app.get("/checkout", async (c) => {
  const [cfg, envios] = await Promise.all([leerConfig(c.env), listarEnvios(c.env)]);
  return vCompra.checkout(c, cfg, envios);
});
app.post("/api/carrito", async (c) => c.json({ lineas: await cotizar(c.env, leerItems(objeto(await c.req.json()).items)) }));

app.post("/api/pedidos", async (c) => {
  mismoOrigen(c);
  await limitar(c, "pedido", 20, HORA);
  const d = objeto(await c.req.json());
  await antispam(c, d);
  const r = await crear(c.env, d, new URL(c.req.url).origin);
  if (r.nuevo) c.executionCtx.waitUntil(enviarPendientes(c.env));
  return c.json({ token: r.token, ir: `/pedido/${r.token}${d.metodo === "mercadopago" ? "/pagar" : "?gracias=1"}` });
});

/** Busca el pedido por su enlace secreto. No hay otra forma de verlo desde afuera del panel. */
async function pedidoDe(c: C) {
  const p = await porToken(c.env, c.req.param("token") ?? "");
  if (!p) throw new Aviso("No encontramos ese pedido. Revisá que el enlace esté completo.", 404);
  return p;
}
/** Si quedó un pago sin confirmar, consulta a Mercado Pago (como mucho una vez cada 20 segundos). */
async function alDia(c: C, p: Pedido) {
  if (p.metodo !== "mercadopago" || !mpActivo(c.env) || !["pendiente", "rechazado"].includes(p.pago_estado) || Date.now() - p.mp_revisado < 20_000) return p;
  try {
    const n = await conciliar(c.env, p);
    c.executionCtx.waitUntil(enviarPendientes(c.env));
    return n;
  } catch (e) {
    console.error("Conciliar", p.id, String(e));
    return p;
  }
}
const pagoEnCurso = async (env: Env, id: number) =>
  !!(await env.DB.prepare("SELECT 1 FROM pagos WHERE pedido_id=? AND valido=1 AND estado IN ('pending','in_process','authorized')").bind(id).first());

app.get("/pedido/:token", async (c) => {
  const p = await alDia(c, await pedidoDe(c));
  const [cfg, items, h, o, curso] = await Promise.all([leerConfig(c.env), itemsDe(c.env, p.id),
    c.env.DB.prepare("SELECT fecha,texto FROM historial WHERE pedido_id=? AND publico=1 ORDER BY id DESC").bind(p.id).all<vCompra.Hist>(),
    c.env.DB.prepare("SELECT item_id FROM opiniones WHERE item_id IN (SELECT id FROM items WHERE pedido_id=?)").bind(p.id).all<{ item_id: number }>(),
    pagoEnCurso(c.env, p.id)]);
  return vCompra.pedido(c, cfg, p, items, h.results, o.results.map((x) => x.item_id), curso);
});
app.get("/pedido/:token/pagar", async (c) => {
  const p = await pedidoDe(c);
  if (p.metodo !== "mercadopago" || !mpActivo(c.env) || !["pendiente", "rechazado"].includes(p.pago_estado) || p.stock_estado !== "reservado"
    || p.estado === "cancelado" || (p.reserva_vence ?? 0) < Date.now() || (await pagoEnCurso(c.env, p.id))) return c.redirect(`/pedido/${p.token}`);
  const [cfg, items, pref] = await Promise.all([leerConfig(c.env), itemsDe(c.env, p.id),
    preferencia(c.env, p).catch((e) => { console.error(String(e)); return null; })]); // sin preferencia igual se puede pagar con tarjeta
  return vCompra.pagar(c, cfg, p, items, pref);
});
app.get("/api/pedidos/:token/estado", async (c) => {
  const p = await alDia(c, await pedidoDe(c));
  return c.json({ estado: `${p.pago_estado}/${p.estado}` });
});
app.post("/api/pedidos/:token/pago", async (c) => {
  mismoOrigen(c);
  await limitar(c, "pago", 30, HORA);
  const p = await pedidoDe(c), d = objeto(await c.req.json());
  try {
    return c.json(await pagar(c.env, p, d));
  } finally {
    // También si falla: al verificar un intento anterior pudo aparecer un pago aprobado.
    c.executionCtx.waitUntil(enviarPendientes(c.env));
  }
});
app.post("/api/pedidos/:token/comprobante", async (c) => {
  mismoOrigen(c);
  await limitar(c, "comprobante", 10, HORA);
  const p = await pedidoDe(c);
  if (p.metodo !== "transferencia" || p.pago_estado !== "pendiente_verificacion" || p.estado === "cancelado") throw new Aviso("Este pedido no necesita comprobante.", 409);
  if (p.comprobantes_subidos >= 5) throw new Aviso("Ya subiste varios comprobantes. Si necesitás cambiarlo, escribinos.", 409);
  const id = await guardarComprobante(c.env, await leerArchivo(c.req.raw, 5, true));
  // No cambia el estado del pago: solo la tienda lo confirma, después de ver el dinero en la cuenta.
  const r = await c.env.DB.prepare("UPDATE pedidos SET comprobante=?, comprobantes_subidos=comprobantes_subidos+1 WHERE id=? AND estado<>'cancelado'").bind(id, p.id).run();
  if (!r.meta.changes) throw new Aviso("Este pedido se canceló porque venció el plazo.", 409);
  await c.env.DB.batch([anotar(c.env, p.id, "Recibimos tu comprobante de transferencia.", true), encolar(c.env, `comprobante:${p.id}:${id}`, "comprobante_admin", ADMIN, p.id)]);
  c.executionCtx.waitUntil(enviarPendientes(c.env));
  return c.json({ ok: true });
});
app.post("/api/pedidos/:token/opinion", async (c) => {
  mismoOrigen(c);
  const p = await pedidoDe(c), d = objeto(await c.req.json());
  const i = (await itemsDe(c.env, p.id)).find((x) => x.id === Number(d.item));
  if (!i || p.estado !== "entregado" || p.pago_estado !== "aprobado") throw new Aviso("Vas a poder opinar cuando recibas el producto.", 409);
  await c.env.DB.prepare("INSERT INTO opiniones (item_id,producto_id,autor,puntaje,texto,creado) VALUES (?,?,?,?,?,?) ON CONFLICT(item_id) DO NOTHING")
    .bind(i.id, i.producto_id, p.nombre.split(" ")[0], entero(d, "puntaje", "Calificación", 1, 5), texto(d, "texto", "Opinión", { max: 1000, opcional: true, lineas: true }), Date.now()).run();
  return c.json({ mensaje: "¡Gracias! Tu opinión ya está publicada." });
});

app.post("/api/enlace", async (c) => {
  mismoOrigen(c);
  await limitar(c, "enlace", 5, HORA);
  const d = objeto(await c.req.json());
  await antispam(c, d);
  const n = Number(texto(d, "numero", "Número de pedido", { max: 12 }).replace(/\D/g, ""));
  const p = await c.env.DB.prepare("SELECT id,token,origen,email FROM pedidos WHERE id=? AND email=?").bind(n, correo(d)).first<Pedido>();
  if (p) {
    await encolar(c.env, `enlace:${p.id}:${Math.floor(Date.now() / (5 * MIN))}`, "enlace_cliente", p.email, null, { origen: p.origen, url: `${p.origen}/pedido/${p.token}` }).run();
    c.executionCtx.waitUntil(enviarPendientes(c.env));
  }
  // Misma respuesta exista o no, para no revelar datos de compras ajenas.
  return c.json({ mensaje: "Si los datos coinciden con una compra, en unos minutos te llega un correo con el enlace." });
});
app.post("/api/arrepentimiento", async (c) => {
  mismoOrigen(c);
  await limitar(c, "arrepentimiento", 5, HORA);
  const d = objeto(await c.req.json());
  await antispam(c, d);
  const a = { nombre: texto(d, "nombre", "Nombre y apellido"), email: correo(d), pedido: texto(d, "pedido", "Número de pedido", { max: 20, opcional: true }), motivo: texto(d, "motivo", "Comentario", { max: 500, opcional: true, lineas: true }), codigo: "ARR-" + azar(4).toUpperCase(), origen: new URL(c.req.url).origin };
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO arrepentimientos (codigo,nombre,email,pedido,motivo,creado) VALUES (?,?,?,?,?,?)").bind(a.codigo, a.nombre, a.email, a.pedido, a.motivo, Date.now()),
    encolar(c.env, `arr_a:${a.codigo}`, "arrepentimiento_admin", ADMIN, null, a),
    encolar(c.env, `arr_c:${a.codigo}`, "arrepentimiento_cliente", a.email, null, a),
  ]);
  c.executionCtx.waitUntil(enviarPendientes(c.env));
  return c.json({ mensaje: `Registramos tu solicitud. Tu código de trámite es ${a.codigo}. Guardalo: te vamos a contactar para coordinar la devolución.` });
});

app.post("/api/webhooks/mercadopago", async (c) => {
  const r = await webhook(c.env, c.req.raw);
  if (r.ok) c.executionCtx.waitUntil(enviarPendientes(c.env));
  return r;
});

/* ---------- Panel ---------- */
app.route("/api/admin", admin);
app.get("/admin", (c) => {
  const v = (c.env.VERSION?.id ?? "").slice(0, 8);
  return c.html(`<!doctype html><html lang="es-AR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Panel | NEXO</title><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="/css/admin.css?v=${v}"><script src="/js/admin.js?v=${v}" defer></script></head><body><div id="app"></div></body></html>`);
});

/* ---------- Tareas cada 5 minutos ---------- */
export async function tareas(env: Env) {
  await asegurarEsquema(env.DB);
  const ahora = Date.now();
  const intento = async (n: string, f: () => Promise<unknown>) => { try { await f(); } catch (e) { console.error("Tarea", n, String(e)); } };

  if (mpActivo(env)) {
    // Respaldo del webhook: revisa pagos pendientes y reservas por vencer.
    const { results } = await env.DB.prepare(
      `SELECT * FROM pedidos WHERE metodo='mercadopago' AND pago_estado IN ('pendiente','rechazado') AND creado>?1 AND mp_revisado<?2
         AND (stock_estado='reservado' OR creado>?3) ORDER BY mp_revisado LIMIT 5`,
    ).bind(ahora - 20 * DIA, ahora - 10 * MIN, ahora - 2 * DIA).all<Pedido>();
    for (const p of results) await intento("conciliar", () => conciliar(env, p));
    await intento("medios", () => actualizarMedios(env));
  }
  await intento("vencer", async () => {
    // Un pedido de Mercado Pago solo vence si se lo pudo consultar después del plazo.
    const { results } = await env.DB.prepare(
      `SELECT id FROM pedidos WHERE stock_estado='reservado' AND reserva_vence<?1 AND pago_estado<>'aprobado' AND comprobante IS NULL
         AND (metodo<>'mercadopago' OR mp_revisado>reserva_vence OR reserva_vence<?2) LIMIT 10`,
    ).bind(ahora, ahora - DIA).all<{ id: number }>();
    for (const p of results) await vencer(env, p.id);
  });
  await intento("correos", () => enviarPendientes(env, 5));
  if (new Date(ahora).getUTCMinutes() < 5) await intento("limpiar", () => limpiar(env));
}

export default {
  fetch: app.fetch,
  scheduled: (_e, env, ctx) => ctx.waitUntil(tareas(env)),
} satisfies ExportedHandler<Env>;
