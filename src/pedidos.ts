import { bancoActivo, leerConfig, mpActivo } from "./config";
import { costoEnvio, cotizar, leerItems, listarEnvios } from "./catalogo";
import { Aviso, PAGO_TEXTO, PEDIDO_TEXTO, type Env, type Item, type Pedido, type PagoEstado, type PedidoEstado } from "./tipos";
import { azar, correo, entero, HORA, MIN, objeto, pesos, PROVINCIAS, texto } from "./util";

/* ---------- Lectura ---------- */
export const porToken = (env: Env, t: string) =>
  /^[a-f0-9]{64}$/.test(t) ? env.DB.prepare("SELECT * FROM pedidos WHERE token=?").bind(t).first<Pedido>() : Promise.resolve(null);
export const porNumero = (env: Env, id: number) => env.DB.prepare("SELECT * FROM pedidos WHERE id=?").bind(id).first<Pedido>();
export const itemsDe = async (env: Env, id: number) =>
  (await env.DB.prepare("SELECT * FROM items WHERE pedido_id=? ORDER BY id").bind(id).all<Item>()).results;

/* ---------- Sentencias reutilizables ---------- */
export const anotar = (env: Env, id: number, t: string, publico = false) =>
  env.DB.prepare("INSERT INTO historial (pedido_id,fecha,texto,publico) VALUES (?,?,?,?)").bind(id, Date.now(), t, publico ? 1 : 0);

/** Encola un correo. Si la clave ya existe no hace nada: así no hay duplicados. */
export const encolar = (env: Env, clave: string, tipo: string, para: string, pedido: number | null, datos: object = {}) =>
  env.DB.prepare("INSERT INTO correos (clave,tipo,para,pedido_id,datos,proximo,creado) VALUES (?1,?2,?3,?4,?5,?6,?6) ON CONFLICT(clave) DO NOTHING")
    .bind(clave, tipo, para, pedido, JSON.stringify(datos), Date.now());
export const ADMIN = "admin"; // destinatario simbólico: se resuelve al enviar

/* ---------- Stock ----------
   Crear un pedido descuenta el stock y lo deja "reservado". Cada cambio va en
   una transacción que solo actúa si el pedido sigue en el estado esperado, por
   lo que repetirla no suma ni resta dos veces. */
function moverStock(env: Env, id: number, signo: "+" | "-", desde: string) {
  return env.DB.prepare(
    `UPDATE variantes SET stock = stock ${signo} (SELECT cantidad FROM items WHERE pedido_id=?1 AND variante_id=variantes.id)
     WHERE id IN (SELECT variante_id FROM items WHERE pedido_id=?1)
       AND EXISTS (SELECT 1 FROM pedidos WHERE id=?1 AND ${desde})`,
  ).bind(id);
}
const sinStock = (e: unknown) => String(e).includes("stock_suficiente");

/** Vence reservas impagas. No toca pedidos pagados ni transferencias con comprobante. */
export async function vencer(env: Env, id: number) {
  const desde = `stock_estado='reservado' AND reserva_vence < ${Date.now()} AND intento_hasta < ${Date.now()} AND pago_estado <> 'aprobado' AND comprobante IS NULL`;
  const motivo = "Venció el plazo para pagar: el pedido se canceló y las unidades volvieron al stock.";
  await env.DB.batch([
    moverStock(env, id, "+", desde),
    env.DB.prepare(`INSERT INTO historial (pedido_id,fecha,texto,publico) SELECT id, ?2, ?3, 1 FROM pedidos WHERE id=?1 AND ${desde}`).bind(id, Date.now(), motivo),
    env.DB.prepare(`UPDATE pedidos SET stock_estado='liberado', estado='cancelado' WHERE id=? AND ${desde}`).bind(id),
  ]);
}

/* ---------- Crear ---------- */
export async function crear(env: Env, cuerpo: unknown, origen: string): Promise<{ token: string; total: number; nuevo: boolean }> {
  const d = objeto(cuerpo);
  const clave = texto(d, "clave", "clave", { min: 16, max: 64 });
  const previo = () => env.DB.prepare("SELECT token,total FROM pedidos WHERE clave=?").bind(clave).first<{ token: string; total: number }>();
  const ya = await previo();
  if (ya) return { ...ya, nuevo: false };

  const nombre = texto(d, "nombre", "Nombre y apellido", { min: 3 });
  const email = correo(d);
  const telefono = texto(d, "telefono", "Número de teléfono", { max: 30 });
  if (telefono.replace(/\D/g, "").length < 8) throw new Aviso("Revisá el número de teléfono: incluí la característica.", 400, { campo: "telefono" });
  const observaciones = texto(d, "observaciones", "Observaciones", { max: 500, opcional: true, lineas: true });

  const [cfg, envios, lineas] = await Promise.all([leerConfig(env), listarEnvios(env), cotizar(env, leerItems(d.items))]);
  if (!lineas.length) throw new Aviso("Tu carrito está vacío o los productos ya no están disponibles.", 409);
  const corto = lineas.find((l) => l.stock < l.c);
  const faltante = (l: { nombre: string; stock: number }) =>
    new Aviso(l.stock ? `De “${l.nombre}” quedan ${l.stock} unidades. Ajustá la cantidad para seguir.` : `“${l.nombre}” se agotó. Quitalo del carrito para seguir.`, 409, { recargar: true });
  if (corto) throw faltante(corto);

  const envio = envios.find((e) => e.id === Number(d.envio));
  if (!envio) throw new Aviso("Elegí cómo querés recibir tu compra.", 400, { campo: "envio" });
  let dir = { provincia: "", localidad: "", cp: "", calle: "", piso: "" };
  if (envio.tipo !== "retiro") {
    const casa = envio.tipo === "domicilio";
    dir = {
      provincia: texto(d, "provincia", "Provincia"),
      localidad: texto(d, "localidad", "Localidad"),
      cp: texto(d, "cp", "Código postal", { max: 8 }).toUpperCase(),
      // Con entrega en sucursal, acá va la sucursal que prefiere el comprador.
      calle: casa ? texto(d, "calle", "Calle y número", { min: 3, max: 160 }) : texto(d, "sucursal", "Sucursal", { max: 160, opcional: true }),
      piso: casa ? texto(d, "piso", "Piso y departamento", { max: 60, opcional: true }) : "",
    };
    if (!PROVINCIAS.includes(dir.provincia)) throw new Aviso("Elegí una provincia de la lista.", 400, { campo: "provincia" });
    if (!/^([A-Z]\d{4}[A-Z]{3}|\d{4})$/.test(dir.cp)) throw new Aviso("Revisá el código postal: son 4 números (ej: 1425).", 400, { campo: "cp" });
    if (envio.provincias.length && !envio.provincias.includes(dir.provincia)) throw new Aviso(`“${envio.nombre}” no llega a ${dir.provincia}. Elegí otra forma de entrega.`, 400, { campo: "provincia" });
  }

  const metodo = d.metodo;
  if (!((metodo === "mercadopago" && mpActivo(env)) || (metodo === "transferencia" && bancoActivo(cfg)))) throw new Aviso("Elegí un medio de pago.", 400, { campo: "metodo" });

  const subtotal = lineas.reduce((s, l) => s + l.precio * l.c, 0);
  const costo = costoEnvio(envio, subtotal);
  const total = subtotal + costo;
  // El precio lo pone el servidor. Si cambió desde que la persona lo vio, se le avisa antes de seguir.
  if (entero(d, "total", "total", 0, 1e12) !== total) throw new Aviso(`Los precios se actualizaron: el total ahora es ${pesos(total)}. Revisá el resumen y confirmá de nuevo.`, 409, { recargar: true });
  if (total < 100) throw new Aviso("El total de la compra no es válido.");

  const ahora = Date.now();
  const token = azar(), ref = "NEXO" + azar(10);
  const vence = ahora + (metodo === "mercadopago" ? cfg.reservas.mp_minutos * MIN : cfg.reservas.transferencia_horas * HORA);
  const js = JSON.stringify(lineas);
  const idDe = "(SELECT id FROM pedidos WHERE token=?1)";
  const sentencias = [
    env.DB.prepare(
      `INSERT INTO pedidos (token,ref,clave,origen,creado,nombre,email,telefono,provincia,localidad,cp,calle,piso,observaciones,
        envio_nombre,envio_tipo,envio_detalle,subtotal,envio,total,metodo,pago_estado,reserva_vence)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(token, ref, clave, origen, ahora, nombre, email, telefono, dir.provincia, dir.localidad, dir.cp, dir.calle, dir.piso, observaciones,
      envio.nombre, envio.tipo, envio.detalle, subtotal, costo, total, metodo, metodo === "mercadopago" ? "pendiente" : "pendiente_verificacion", vence),
    env.DB.prepare(
      `INSERT INTO items (pedido_id,producto_id,variante_id,nombre,variante,slug,imagen,precio,cantidad)
       SELECT ${idDe}, value->>'producto_id', value->>'v', value->>'nombre', value->>'variante', value->>'slug', value->>'imagen', value->>'precio', value->>'c' FROM json_each(?2)`,
    ).bind(token, js),
    env.DB.prepare(
      `UPDATE variantes SET stock = stock - (SELECT cantidad FROM items WHERE pedido_id=${idDe} AND variante_id=variantes.id)
       WHERE id IN (SELECT variante_id FROM items WHERE pedido_id=${idDe})`,
    ).bind(token),
    env.DB.prepare(`INSERT INTO historial (pedido_id,fecha,texto,publico) VALUES (${idDe},?2,'Recibimos tu pedido.',1)`).bind(token, ahora),
  ];
  if (metodo === "transferencia") {
    for (const [tipo, para] of [["pedido_admin", ADMIN], ["pedido_cliente", email]]) {
      sentencias.push(env.DB.prepare(`INSERT INTO correos (clave,tipo,para,pedido_id,proximo,creado) SELECT ?2||':'||id, ?2, ?3, id, ?4, ?4 FROM pedidos WHERE token=?1`).bind(token, tipo, para, ahora));
    }
  }
  try {
    await env.DB.batch(sentencias);
  } catch (e) {
    if (sinStock(e)) throw new Aviso("Alguien compró las últimas unidades recién. Revisá tu carrito.", 409, { recargar: true });
    // Doble clic o reintento de red: el otro envío ya creó el pedido.
    const otro = await previo();
    if (otro) return { ...otro, nuevo: false };
    throw e;
  }
  return { token, total, nuevo: true };
}

/* ---------- Cambios de estado ---------- */

/** Aplica un nuevo estado de pago. Es seguro llamarla varias veces con lo mismo. */
export async function aplicarPago(env: Env, p: Pedido, nuevo: PagoEstado, motivo: string) {
  const desde = `pago_estado<>'${nuevo}'`;
  const nota = env.DB.prepare(`INSERT INTO historial (pedido_id,fecha,texto,publico) SELECT id,?2,?3,1 FROM pedidos WHERE id=?1 AND ${desde}`)
    .bind(p.id, Date.now(), `Pago: ${PAGO_TEXTO[nuevo]}. ${motivo}`.trim());
  if (nuevo === "aprobado") {
    try {
      // Si la reserva había vencido, vuelve a tomar las unidades en la misma transacción.
      const r = await env.DB.batch([
        moverStock(env, p.id, "-", `stock_estado='liberado' AND ${desde}`),
        nota,
        env.DB.prepare(`UPDATE pedidos SET pago_estado='aprobado', stock_estado='confirmado', reserva_vence=NULL,
          estado=CASE estado WHEN 'cancelado' THEN 'recibido' ELSE estado END WHERE id=? AND ${desde}`).bind(p.id),
      ]);
      return r[2].meta.changes > 0;
    } catch (e) {
      if (!sinStock(e)) throw e;
      await env.DB.batch([
        alertar(env, p.id, "Pago aprobado, pero ya no hay stock suficiente. Contactá al comprador para reponer o devolver el dinero."),
        encolar(env, `sin_stock:${p.id}`, "alerta_admin", ADMIN, p.id, { texto: "Este pedido se pagó después de que venciera la reserva y ya no hay stock suficiente. Reponé unidades o devolvé el dinero." }),
      ]);
    }
  }
  const r = await env.DB.batch([nota, env.DB.prepare(`UPDATE pedidos SET pago_estado='${nuevo}' WHERE id=? AND ${desde}`).bind(p.id)]);
  return r[1].meta.changes > 0;
}
export const alertar = (env: Env, id: number, t: string) =>
  env.DB.prepare("UPDATE pedidos SET alerta = CASE WHEN instr(alerta, ?1) THEN alerta WHEN alerta='' THEN ?1 ELSE alerta || char(10) || ?1 END WHERE id=?2").bind(t, id);

export async function cambiarEstado(env: Env, p: Pedido, nuevo: PedidoEstado) {
  if (p.estado === nuevo) return;
  if (nuevo === "cancelado") {
    const desde = "stock_estado IN ('reservado','confirmado') AND estado<>'cancelado'";
    await env.DB.batch([
      // Si ya salió o se entregó, las unidades no están: no se devuelven al stock.
      ...(["enviado", "entregado"].includes(p.estado) || (p.envio_tipo === "sucursal" && p.estado === "listo_para_retirar") ? [] : [
        moverStock(env, p.id, "+", desde),
        env.DB.prepare(`UPDATE pedidos SET stock_estado='liberado' WHERE id=? AND ${desde}`).bind(p.id),
      ]),
      env.DB.prepare("UPDATE pedidos SET estado='cancelado' WHERE id=?").bind(p.id),
    ]);
  } else {
    if (p.pago_estado !== "aprobado") throw new Aviso("Primero tiene que estar aprobado el pago.", 409);
    try {
      await env.DB.batch([
        moverStock(env, p.id, "-", "stock_estado='liberado'"),
        env.DB.prepare("UPDATE pedidos SET estado=?, stock_estado='confirmado' WHERE id=?").bind(nuevo, p.id),
      ]);
    } catch (e) {
      if (sinStock(e)) throw new Aviso("No hay stock suficiente para reactivar este pedido. Cargá unidades y probá de nuevo.", 409);
      throw e;
    }
  }
  const n = await anotar(env, p.id, `Pedido: ${PEDIDO_TEXTO[nuevo]}.`, true).run();
  await encolar(env, `estado:${p.id}:${n.meta.last_row_id}`, "estado_cliente", p.email, p.id, { estado: nuevo }).run();
}
