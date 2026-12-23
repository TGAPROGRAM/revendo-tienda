import { Hono } from "hono";
import { listarEnvios, porId, todos } from "./catalogo";
import { bancoActivo, DEFECTO, guardarConfig, leerConfig, mpActivo, type Config } from "./config";
import { enviarPendientes, proveedor } from "./correos";
import { leerArchivo, servirComprobante } from "./archivos";
import { actualizarMedios, conciliar } from "./mercadopago";
import { ADMIN, anotar, aplicarPago, cambiarEstado, encolar, itemsDe, porNumero } from "./pedidos";
import { haySesion, ingresar, mismoOrigen, salir } from "./seguridad";
import { Aviso, PAGO_TEXTO, PEDIDO_TEXTO, type Env, type Pedido, type PagoEstado, type PedidoEstado } from "./tipos";
import { azar, cbuValido, correo, DIA, enlace, entero, objeto, PROVINCIAS, slug, texto } from "./util";

export const admin = new Hono<{ Bindings: Env }>();

/* Todo lo que esté por debajo exige sesión, salvo ingresar. */
admin.use("*", async (c, sigue) => {
  if (c.req.method !== "GET") mismoOrigen(c);
  if (!c.req.path.endsWith("/ingresar") && !(await haySesion(c))) throw new Aviso("Tu sesión terminó. Ingresá de nuevo.", 401);
  await sigue();
});
admin.post("/ingresar", async (c) => {
  await ingresar(c, texto(objeto(await c.req.json()), "clave", "Contraseña", { max: 200 }));
  return c.json({ ok: true });
});
admin.post("/salir", async (c) => { await salir(c); return c.json({ ok: true }); });

const dinero = (d: Record<string, unknown>, k: string, n: string) => entero(d, k, n, 0, 1e11);
const fechaOpc = (d: Record<string, unknown>, k: string, n: string) => (d[k] ? entero(d, k, n, 0, 1e14) : null);
const pedidoDe = async (env: Env, id: string) => {
  const p = await porNumero(env, Number(id));
  if (!p) throw new Aviso("Ese pedido no existe.", 404);
  return p;
};

/* ---------- Inicio: ventas y puesta en marcha ---------- */
admin.get("/resumen", async (c) => {
  const desde = Number(c.req.query("desde")) || 0, hasta = Number(c.req.query("hasta")) || Date.now() + DIA;
  const cfg = await leerConfig(c.env);
  // Los ingresos cuentan solo pagos aprobados.
  const [t, m, v, a, x, act, env] = await c.env.DB.batch<any>([
    c.env.DB.prepare("SELECT count(*) ventas, coalesce(sum(total),0) ingresos, coalesce(sum(envio),0) envios FROM pedidos WHERE pago_estado='aprobado' AND creado BETWEEN ? AND ?").bind(desde, hasta),
    c.env.DB.prepare("SELECT strftime('%Y-%m', creado/1000 - 10800, 'unixepoch') mes, count(*) ventas, sum(total) ingresos FROM pedidos WHERE pago_estado='aprobado' GROUP BY mes ORDER BY mes DESC LIMIT 12"),
    c.env.DB.prepare("SELECT i.nombre, i.variante, sum(i.cantidad) unidades, sum(i.cantidad*i.precio) importe FROM items i JOIN pedidos p ON p.id=i.pedido_id WHERE p.pago_estado='aprobado' AND p.creado BETWEEN ? AND ? GROUP BY i.producto_id, i.variante_id ORDER BY importe DESC LIMIT 10").bind(desde, hasta),
    c.env.DB.prepare(`SELECT
      (SELECT count(*) FROM pedidos WHERE pago_estado='pendiente_verificacion' AND estado<>'cancelado') verificar,
      (SELECT count(*) FROM pedidos WHERE pago_estado='aprobado' AND estado IN ('recibido','en_preparacion')) preparar,
      (SELECT count(*) FROM pedidos WHERE alerta<>'') alertas,
      (SELECT count(*) FROM arrepentimientos WHERE resuelto=0) arrepentimientos,
      (SELECT count(*) FROM correos WHERE estado<>'enviado') correos`),
    c.env.DB.prepare("SELECT p.nombre, v.nombre variante, v.stock FROM variantes v JOIN productos p ON p.id=v.producto_id WHERE p.activo=1 AND p.eliminado=0 AND v.eliminado=0 AND v.stock<=2 ORDER BY v.stock LIMIT 10"),
    c.env.DB.prepare("SELECT count(*) n FROM productos p WHERE activo=1 AND eliminado=0 AND EXISTS (SELECT 1 FROM variantes v WHERE v.producto_id=p.id AND v.eliminado=0 AND v.stock>0)"),
    c.env.DB.prepare("SELECT count(*) n FROM envios WHERE activo=1"),
  ]);
  return c.json({
    total: t.results[0], meses: m.results, vendidos: v.results, avisos: a.results[0], poco_stock: x.results,
    listo: {
      producto: act.results[0].n > 0, envio: env.results[0].n > 0,
      correo: !!proveedor(c.env), email: !!cfg.avisos.email, banco: bancoActivo(cfg), mp: mpActivo(c.env),
      mp_faltan: (["MP_ACCESS_TOKEN", "MP_PUBLIC_KEY", "MP_WEBHOOK_SECRET"] as const).filter((k) => !c.env[k]),
      mp_prueba: !!c.env.MP_ACCESS_TOKEN?.startsWith("TEST-"),
      legal: !!(cfg.legal.cuit && cfg.legal.razon_social), contacto: !!(cfg.contacto.email || cfg.contacto.whatsapp || cfg.contacto.telefono),
      turnstile: !!(c.env.TURNSTILE_SITE_KEY && c.env.TURNSTILE_SECRET), proveedor: proveedor(c.env),
    },
  });
});

/* ---------- Productos ---------- */
admin.get("/productos", async (c) => c.json(await todos(c.env)));
admin.get("/productos/:id", async (c) => {
  const p = await porId(c.env, Number(c.req.param("id")));
  if (!p) throw new Aviso("Ese producto no existe.", 404);
  return c.json(p);
});

admin.post("/productos/:id", async (c) => {
  const d = objeto(await c.req.json());
  const db = c.env.DB, ahora = Date.now();
  const esNuevo = c.req.param("id") === "nuevo";
  const previo = esNuevo ? null : await porId(c.env, Number(c.req.param("id")));
  if (!esNuevo && !previo) throw new Aviso("Ese producto no existe.", 404);

  const nombre = texto(d, "nombre", "Nombre");
  const specs = (Array.isArray(d.specs) ? d.specs : []).slice(0, 60)
    .map((s) => [String(s?.[0] ?? "").trim().slice(0, 80), String(s?.[1] ?? "").trim().slice(0, 300)]).filter(([a, b]) => a && b);
  const precio = dinero(d, "precio", "Precio");
  if (precio < 100) throw new Aviso("El precio tiene que ser de al menos $ 1.", 400, { campo: "precio" });
  const descuento = entero(d, "descuento", "Descuento", 0, 90);
  const desde = fechaOpc(d, "descuento_desde", "Inicio del descuento"), hasta = fechaOpc(d, "descuento_hasta", "Fin del descuento");
  if (desde && hasta && hasta <= desde) throw new Aviso("El descuento tiene que terminar después de empezar.");
  const vars = (Array.isArray(d.variantes) ? d.variantes : []).slice(0, 50).map((x) => {
    const v = objeto(x);
    return {
      id: v.id ? Number(v.id) : null, nombre: texto(v, "nombre", "Variante", { max: 80, opcional: true }),
      precio: v.precio === null || v.precio === "" || v.precio === undefined ? null : dinero(v, "precio", "Precio de la variante"),
      stock: entero(v, "stock", "Stock", 0, 100000), antes: v.antes === undefined ? 0 : entero(v, "antes", "Stock", 0, 100000),
    };
  });
  if (!vars.length) throw new Aviso("Cargá el stock del producto.");
  if (vars.some((v) => v.precio !== null && v.precio < 100)) throw new Aviso("El precio de cada variante tiene que ser de al menos $ 1, o quedar vacío.");
  if (vars.length > 1 && (vars.some((v) => !v.nombre) || new Set(vars.map((v) => v.nombre.toLowerCase())).size < vars.length)) throw new Aviso("Cada variante necesita un nombre distinto.");
  const conocidas = new Set(previo?.variantes.map((v) => v.id));
  if (vars.some((v) => v.id && !conocidas.has(v.id))) throw new Aviso("Las variantes cambiaron. Recargá la página.", 409);

  const campos = [nombre, texto(d, "descripcion", "Descripción", { max: 8000, opcional: true, lineas: true }), JSON.stringify(specs), texto(d, "categoria", "Categoría", { max: 60, opcional: true }), precio, descuento, desde, hasta, d.activo ? 1 : 0, ahora];
  let id: number;
  if (previo) {
    id = previo.id;
    await db.prepare("UPDATE productos SET nombre=?,descripcion=?,specs=?,categoria=?,precio=?,descuento=?,descuento_desde=?,descuento_hasta=?,activo=?,modificado=? WHERE id=?").bind(...campos, id).run();
  } else {
    const base = slug(nombre);
    const usado = await db.prepare("SELECT 1 FROM productos WHERE slug=?").bind(base).first();
    const r = await db.prepare("INSERT INTO productos (nombre,descripcion,specs,categoria,precio,descuento,descuento_desde,descuento_hasta,activo,modificado,creado,slug) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(...campos, ahora, usado ? `${base}-${azar(3)}` : base).run();
    id = r.meta.last_row_id;
  }
  const s = vars.map((v, i) => v.id
    // Se suma la diferencia en vez de pisar el valor: si hubo una venta mientras editabas, no se pierde.
    ? db.prepare("UPDATE variantes SET nombre=?,precio=?,stock=max(0,stock+?),orden=? WHERE id=? AND producto_id=?").bind(v.nombre, v.precio, v.stock - v.antes, i, v.id, id)
    : db.prepare("INSERT INTO variantes (producto_id,nombre,precio,stock,orden) VALUES (?,?,?,?,?)").bind(id, v.nombre, v.precio, v.stock, i));
  const quedan = JSON.stringify(vars.filter((v) => v.id).map((v) => v.id));
  await db.batch([db.prepare("UPDATE variantes SET eliminado=1 WHERE producto_id=? AND id NOT IN (SELECT value FROM json_each(?))").bind(id, quedan), ...s]);
  if (Array.isArray(d.imagenes)) {
    await db.prepare("UPDATE imagenes SET orden=(SELECT key FROM json_each(?1) WHERE value=imagenes.id) WHERE producto_id=?2 AND id IN (SELECT value FROM json_each(?1))").bind(JSON.stringify(d.imagenes.slice(0, 30).map(String)), id).run();
  }
  return c.json({ id });
});
admin.post("/productos/:id/activo", async (c) => {
  await c.env.DB.prepare("UPDATE productos SET activo=? WHERE id=?").bind(objeto(await c.req.json()).activo ? 1 : 0, Number(c.req.param("id"))).run();
  return c.json({ ok: true });
});
admin.delete("/productos/:id", async (c) => {
  // Se oculta en vez de borrar, para no romper el historial de pedidos.
  await c.env.DB.prepare("UPDATE productos SET eliminado=1, activo=0 WHERE id=?").bind(Number(c.req.param("id"))).run();
  return c.json({ ok: true });
});

/* Cada foto se sube en dos tamaños que prepara el navegador del panel. */
admin.post("/productos/:id/fotos", async (c) => {
  const id = Number(c.req.param("id")), q = c.req.query();
  const n = await c.env.DB.prepare("SELECT count(i.id) n FROM productos p LEFT JOIN imagenes i ON i.producto_id=p.id WHERE p.id=? AND p.eliminado=0 GROUP BY p.id").bind(id).first<{ n: number }>();
  if (!n) throw new Aviso("Guardá el producto antes de subir fotos.", 404);
  if (n.n >= 12) throw new Aviso("Cada producto puede tener hasta 12 fotos.");
  const a = await leerArchivo(c.req.raw, 4, false);
  const img = azar(16);
  await c.env.ARCHIVOS.put(`img/${img}/g`, a.datos, { metadata: { tipo: a.tipo } });
  await c.env.DB.prepare("INSERT INTO imagenes VALUES (?,?,?,?,?)").bind(img, id, n.n, Math.trunc(Number(q.ancho)) || 0, Math.trunc(Number(q.alto)) || 0).run();
  return c.json({ id: img });
});
admin.post("/fotos/:id/chica", async (c) => {
  const id = c.req.param("id");
  if (!(await c.env.DB.prepare("SELECT 1 FROM imagenes WHERE id=?").bind(id).first())) throw new Aviso("Esa foto no existe.", 404);
  const a = await leerArchivo(c.req.raw, 1, false);
  await c.env.ARCHIVOS.put(`img/${id}/m`, a.datos, { metadata: { tipo: a.tipo } });
  return c.json({ ok: true });
});
admin.delete("/fotos/:id", async (c) => {
  // El archivo queda guardado: puede estar en el detalle de un pedido.
  await c.env.DB.prepare("DELETE FROM imagenes WHERE id=?").bind(c.req.param("id")).run();
  return c.json({ ok: true });
});

/* ---------- Pedidos ---------- */
admin.get("/pedidos", async (c) => {
  const q = c.req.query(), donde: string[] = ["1"], v: unknown[] = [];
  const suma = (s: string, ...x: unknown[]) => { donde.push(s); v.push(...x); };
  if (q.pago) suma("pago_estado=?", q.pago);
  if (q.estado) suma("estado=?", q.estado);
  if (q.desde) suma("creado>=?", Number(q.desde));
  if (q.hasta) suma("creado<?", Number(q.hasta));
  if (q.alerta) donde.push("alerta<>''");
  if (q.q) {
    const t = `%${q.q.replace(/[%_]/g, "")}%`;
    suma("(id=? OR nombre LIKE ? OR email LIKE ? OR telefono LIKE ?)", Number(q.q.replace("#", "")) || 0, t, t, t);
  }
  const pag = Math.max(0, Number(q.pagina) || 0);
  const { results } = await c.env.DB.prepare(`SELECT id,creado,nombre,total,metodo,pago_estado,estado,envio_nombre,comprobante IS NOT NULL comprobante,alerta FROM pedidos WHERE ${donde.join(" AND ")} ORDER BY id DESC LIMIT 51 OFFSET ?`).bind(...v, pag * 50).all();
  return c.json({ pedidos: results.slice(0, 50), mas: results.length > 50 });
});
admin.get("/pedidos/:id", async (c) => {
  const p = await pedidoDe(c.env, c.req.param("id"));
  const [items, r] = await Promise.all([itemsDe(c.env, p.id), c.env.DB.batch([
    c.env.DB.prepare("SELECT * FROM pagos WHERE pedido_id=? ORDER BY creado DESC").bind(p.id),
    c.env.DB.prepare("SELECT fecha,texto FROM historial WHERE pedido_id=? ORDER BY id DESC").bind(p.id),
    c.env.DB.prepare("SELECT id,tipo,para,estado,intentos,error,enviado FROM correos WHERE pedido_id=? ORDER BY id DESC").bind(p.id),
  ])]);
  const { clave: _clave, ...visible } = p as Pedido & { clave: string };
  return c.json({ ...visible, items, pagos: r[0].results, historial: r[1].results, correos: r[2].results });
});
admin.post("/pedidos/:id/estado", async (c) => {
  const p = await pedidoDe(c.env, c.req.param("id")), d = objeto(await c.req.json());
  if (!Object.hasOwn(PEDIDO_TEXTO, String(d.estado))) throw new Aviso("Ese estado no existe.");
  if (d.seguimiento !== undefined) {
    await c.env.DB.prepare("UPDATE pedidos SET seguimiento=?, seguimiento_url=? WHERE id=?").bind(texto(d, "seguimiento", "Código de seguimiento", { opcional: true }), enlace(d, "seguimiento_url", "Enlace de seguimiento"), p.id).run();
  }
  await cambiarEstado(c.env, p, d.estado as PedidoEstado);
  c.executionCtx.waitUntil(enviarPendientes(c.env));
  return c.json({ ok: true });
});
admin.post("/pedidos/:id/pago", async (c) => {
  const p = await pedidoDe(c.env, c.req.param("id")), e = String(objeto(await c.req.json()).estado) as PagoEstado;
  if (!Object.hasOwn(PAGO_TEXTO, e)) throw new Aviso("Ese estado no existe.");
  // El estado de un pago con Mercado Pago lo decide Mercado Pago, no un clic.
  if (p.metodo === "mercadopago") throw new Aviso("Los pagos con Mercado Pago se actualizan solos. Para devolver dinero, hacelo desde tu cuenta de Mercado Pago.", 409);
  const permitidos: Partial<Record<PagoEstado, PagoEstado[]>> = { pendiente_verificacion: ["aprobado", "rechazado"], rechazado: ["aprobado", "pendiente_verificacion"], aprobado: ["reembolsado"] };
  if (!permitidos[p.pago_estado]?.includes(e)) throw new Aviso(`No se puede pasar de “${PAGO_TEXTO[p.pago_estado]}” a “${PAGO_TEXTO[e]}”.`, 409);
  if (await aplicarPago(c.env, p, e, "Verificado por la tienda.")) {
    const tipo = { aprobado: "acreditado_cliente", rechazado: "rechazado_cliente", reembolsado: "reembolso_cliente" }[e as string];
    if (tipo) await encolar(c.env, `${tipo}:${p.id}:${Date.now()}`, tipo, p.email, p.id).run();
  }
  c.executionCtx.waitUntil(enviarPendientes(c.env));
  return c.json({ ok: true });
});
admin.post("/pedidos/:id/nota", async (c) => {
  const p = await pedidoDe(c.env, c.req.param("id")), d = objeto(await c.req.json());
  await c.env.DB.prepare("UPDATE pedidos SET nota=?, seguimiento=?, seguimiento_url=? WHERE id=?")
    .bind(texto(d, "nota", "Nota", { max: 1000, opcional: true, lineas: true }), texto(d, "seguimiento", "Código de seguimiento", { opcional: true }), enlace(d, "seguimiento_url", "Enlace de seguimiento"), p.id).run();
  return c.json({ ok: true });
});
admin.post("/pedidos/:id/alerta", async (c) => {
  const p = await pedidoDe(c.env, c.req.param("id"));
  await c.env.DB.batch([c.env.DB.prepare("UPDATE pedidos SET alerta='' WHERE id=?").bind(p.id), anotar(c.env, p.id, `Alerta resuelta: ${p.alerta}`)]);
  return c.json({ ok: true });
});
admin.post("/pedidos/:id/conciliar", async (c) => {
  const p = await pedidoDe(c.env, c.req.param("id"));
  if (p.metodo !== "mercadopago" || !mpActivo(c.env)) throw new Aviso("Mercado Pago no está configurado para este pedido.", 409);
  await conciliar(c.env, p).catch(() => { throw new Aviso("Mercado Pago no respondió. Probá de nuevo en unos minutos.", 502); });
  c.executionCtx.waitUntil(enviarPendientes(c.env));
  return c.json({ ok: true });
});
admin.get("/pedidos/:id/comprobante", async (c) => {
  const p = await pedidoDe(c.env, c.req.param("id"));
  const r = p.comprobante && (await servirComprobante(c.env, p.comprobante));
  if (!r) throw new Aviso("Este pedido no tiene comprobante.", 404);
  return r;
});

/* ---------- Opiniones, arrepentimientos y correos ---------- */
admin.get("/opiniones", async (c) => c.json((await c.env.DB.prepare("SELECT o.*, i.nombre producto, i.pedido_id FROM opiniones o JOIN items i ON i.id=o.item_id ORDER BY o.id DESC LIMIT 200").all()).results));
admin.post("/opiniones/:id", async (c) => {
  await c.env.DB.prepare("UPDATE opiniones SET visible=? WHERE id=?").bind(objeto(await c.req.json()).visible ? 1 : 0, Number(c.req.param("id"))).run();
  return c.json({ ok: true });
});
admin.get("/arrepentimientos", async (c) => c.json((await c.env.DB.prepare("SELECT * FROM arrepentimientos ORDER BY resuelto, id DESC LIMIT 200").all()).results));
admin.post("/arrepentimientos/:id", async (c) => {
  await c.env.DB.prepare("UPDATE arrepentimientos SET resuelto=1 WHERE id=?").bind(Number(c.req.param("id"))).run();
  return c.json({ ok: true });
});
admin.get("/correos", async (c) => c.json((await c.env.DB.prepare("SELECT id,tipo,para,pedido_id,estado,intentos,error,creado,enviado FROM correos ORDER BY id DESC LIMIT 50").all()).results));
admin.post("/correos/:id/reintentar", async (c) => {
  await c.env.DB.prepare("UPDATE correos SET estado='pendiente', intentos=0, proximo=? WHERE id=? AND estado IN ('fallido','pendiente')").bind(Date.now(), Number(c.req.param("id"))).run();
  await enviarPendientes(c.env);
  return c.json({ ok: true });
});

/* ---------- Configuración ---------- */
admin.get("/config", async (c) => {
  const { mp_medios, ...cfg } = await leerConfig(c.env);
  return c.json({ ...cfg, envios: await listarEnvios(c.env, false), provincias: PROVINCIAS, medios: mp_medios.lista.length, webhook: new URL(c.req.url).origin + "/api/webhooks/mercadopago" });
});
admin.post("/config/:clave", async (c) => {
  const clave = c.req.param("clave") as keyof Config, d = objeto(await c.req.json());
  const t = (k: string, n: string, max = 160) => texto(d, k, n, { max, opcional: true });
  const digitos = (k: string, n: string) => t(k, n, 40).replace(/[\s.\-+]/g, "");
  let v: object;
  switch (clave) {
    case "tienda": v = { descripcion: texto(d, "descripcion", "Descripción", { max: 200 }) }; break;
    case "contacto": {
      const w = digitos("whatsapp", "WhatsApp");
      if (w && !/^\d{10,15}$/.test(w)) throw new Aviso("El WhatsApp va con código de país y sin signos. Ejemplo: 5491122334455.", 400, { campo: "whatsapp" });
      v = { whatsapp: w, email: correo(d, "email", "Correo", true), telefono: t("telefono", "Teléfono"), instagram: enlace(d, "instagram", "Instagram"), ciudad: t("ciudad", "Ciudad"), direccion: t("direccion", "Dirección"), horario: t("horario", "Horario") };
      break;
    }
    case "legal": v = { razon_social: t("razon_social", "Razón social"), cuit: t("cuit", "CUIT", 20), domicilio: t("domicilio", "Domicilio") }; break;
    case "banco": {
      const cbu = digitos("cbu", "CBU o CVU"), activo = !!d.activo;
      if (cbu && !cbuValido(cbu)) throw new Aviso("El CBU o CVU no es válido. Son 22 números: copialo de nuevo desde tu banco o billetera.", 400, { campo: "cbu" });
      const alias = t("alias", "Alias", 20);
      if (alias && !/^[A-Za-z0-9.-]{6,20}$/.test(alias)) throw new Aviso("El alias tiene entre 6 y 20 letras, números, puntos o guiones.", 400, { campo: "alias" });
      v = { activo, titular: t("titular", "Titular"), cuit: t("cuit", "CUIT", 20), banco: t("banco", "Banco"), cbu, alias };
      if (activo && !bancoActivo({ ...DEFECTO, banco: v as Config["banco"] })) throw new Aviso("Para activar la transferencia completá titular, banco y CBU o CVU.");
      break;
    }
    case "avisos": v = { email: correo(d, "email", "Tu correo", true), remitente: correo(d, "remitente", "Remitente", true) }; break;
    case "reservas": v = { mp_minutos: entero(d, "mp_minutos", "Minutos para pagar", 15, 1440), efectivo_dias: entero(d, "efectivo_dias", "Días para pagar en efectivo", 1, 15), transferencia_horas: entero(d, "transferencia_horas", "Horas para transferir", 1, 240) }; break;
    case "textos": v = Object.fromEntries(Object.keys(DEFECTO.textos).map((k) => [k, texto(d, k, k, { max: 20000, lineas: true })])); break;
    default: throw new Aviso("Esa configuración no existe.", 404);
  }
  await guardarConfig(c.env, clave, v);
  return c.json({ ok: true });
});
admin.post("/envios/:id", async (c) => {
  const d = objeto(await c.req.json());
  if (d.tipo !== "retiro" && d.tipo !== "domicilio" && d.tipo !== "sucursal") throw new Aviso("Elegí el tipo de entrega.");
  const prov = Array.isArray(d.provincias) ? d.provincias.filter((x) => PROVINCIAS.includes(x as string)) : [];
  const v = [texto(d, "nombre", "Nombre", { max: 80 }), d.tipo === "retiro" ? "retiro" : "domicilio", d.tipo === "sucursal" ? 1 : 0, dinero(d, "costo", "Costo"), d.gratis_desde === null || d.gratis_desde === "" ? null : dinero(d, "gratis_desde", "Gratis desde"), JSON.stringify(prov), texto(d, "detalle", "Detalle", { max: 300, opcional: true }), d.activo ? 1 : 0];
  if (c.req.param("id") === "nuevo") await c.env.DB.prepare("INSERT INTO envios (nombre,tipo,sucursal,costo,gratis_desde,provincias,detalle,activo) VALUES (?,?,?,?,?,?,?,?)").bind(...v).run();
  else await c.env.DB.prepare("UPDATE envios SET nombre=?,tipo=?,sucursal=?,costo=?,gratis_desde=?,provincias=?,detalle=?,activo=? WHERE id=?").bind(...v, Number(c.req.param("id"))).run();
  return c.json({ ok: true });
});
admin.delete("/envios/:id", async (c) => {
  await c.env.DB.prepare("DELETE FROM envios WHERE id=?").bind(Number(c.req.param("id"))).run();
  return c.json({ ok: true });
});
admin.post("/probar/correo", async (c) => {
  const cfg = await leerConfig(c.env);
  if (!proveedor(c.env)) throw new Aviso("Falta la clave del servicio de correo en Cloudflare (BREVO_API_KEY o RESEND_API_KEY).", 409);
  if (!cfg.avisos.email) throw new Aviso("Primero guardá tu correo.", 409);
  const clave = `prueba:${Date.now()}`;
  await encolar(c.env, clave, "prueba", ADMIN, null, { origen: new URL(c.req.url).origin }).run();
  await c.env.DB.prepare("UPDATE correos SET proximo=0 WHERE clave=?").bind(clave).run(); // primero en la fila
  await enviarPendientes(c.env, 1);
  const r = await c.env.DB.prepare("SELECT estado,error FROM correos WHERE clave=?").bind(clave).first<{ estado: string; error: string }>();
  if (r?.estado !== "enviado") throw new Aviso(`No se pudo enviar. ${r?.error ?? ""}`, 502);
  return c.json({ ok: true });
});
admin.post("/probar/mercadopago", async (c) => {
  if (!mpActivo(c.env)) throw new Aviso("Faltan claves de Mercado Pago en Cloudflare.", 409);
  const n = await actualizarMedios(c.env, true).catch((e) => { throw new Aviso(`Mercado Pago rechazó la conexión: ${String(e).slice(0, 200)}`, 502); });
  return c.json({ medios: n });
});

/* ---------- Copia de seguridad ---------- */
admin.get("/respaldo", async (c) => {
  // Sin sesiones ni límites. Las fotos y comprobantes quedan en Cloudflare KV.
  const tablas = ["config", "productos", "variantes", "imagenes", "envios", "pedidos", "items", "pagos", "historial", "opiniones", "arrepentimientos"];
  const r = await c.env.DB.batch(tablas.map((t) => c.env.DB.prepare(`SELECT * FROM ${t}`)));
  return c.body(JSON.stringify({ fecha: new Date().toISOString(), ...Object.fromEntries(tablas.map((t, i) => [t, r[i].results])) }), 200, {
    "content-type": "application/json", "content-disposition": `attachment; filename="nexo-respaldo-${new Date().toISOString().slice(0, 10)}.json"`,
  });
});
