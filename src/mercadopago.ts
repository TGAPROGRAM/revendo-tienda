import { guardarConfig, leerConfig, mpActivo } from "./config";
import { ADMIN, alertar, aplicarPago, encolar, itemsDe, porNumero } from "./pedidos";
import { Aviso, type Env, type PagoEstado, type Pedido } from "./tipos";
import { DIA, hmac, igual, isoArg, MIN, numero, sha256 } from "./util";

async function api<T = any>(env: Env, ruta: string, cuerpo?: object, idem?: string): Promise<T> {
  const r = await fetch((env.MP_API ?? "https://api.mercadopago.com") + ruta, {
    method: cuerpo ? "POST" : "GET",
    headers: { authorization: `Bearer ${env.MP_ACCESS_TOKEN}`, "content-type": "application/json", ...(idem ? { "x-idempotency-key": idem } : {}) },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const j = (await r.json().catch(() => ({}))) as any;
  if (!r.ok) {
    console.error("Mercado Pago", r.status, ruta.split("?")[0], j.message, JSON.stringify(j.cause ?? ""));
    throw new ErrorMP(r.status, String(j.message ?? ""));
  }
  return j;
}
export class ErrorMP extends Error {
  constructor(public status: number, m: string) { super(`Mercado Pago ${status}: ${m}`); }
}

/** Preferencia para que el Brick ofrezca pagar con la cuenta de Mercado Pago. */
export async function preferencia(env: Env, p: Pedido) {
  if (p.mp_preferencia) return p.mp_preferencia;
  const volver = `${p.origen}/pedido/${p.token}?gracias=1`;
  const items = (await itemsDe(env, p.id)).map((i) => ({ id: String(i.variante_id), title: [i.nombre, i.variante].filter(Boolean).join(" - "), quantity: i.cantidad, unit_price: i.precio / 100, currency_id: "ARS" }));
  if (p.envio) items.push({ id: "envio", title: p.envio_nombre, quantity: 1, unit_price: p.envio / 100, currency_id: "ARS" });
  const r = await api(env, "/checkout/preferences", {
    items,
    payer: { email: p.email },
    external_reference: p.ref,
    back_urls: { success: volver, pending: volver, failure: volver },
    ...(p.origen.startsWith("https:") ? { auto_return: "approved" } : {}),
    statement_descriptor: "NEXO",
    ...(p.reserva_vence ? { expires: true, expiration_date_to: isoArg(p.reserva_vence) } : {}),
  }, `pref-${p.ref}`);
  await env.DB.prepare("UPDATE pedidos SET mp_preferencia=? WHERE id=?").bind(r.id, p.id).run();
  return r.id as string;
}

const RECHAZOS: Record<string, string> = {
  cc_rejected_insufficient_amount: "La tarjeta no tiene fondos suficientes.",
  cc_rejected_bad_filled_security_code: "Revisá el código de seguridad de la tarjeta.",
  cc_rejected_bad_filled_date: "Revisá la fecha de vencimiento de la tarjeta.",
  cc_rejected_bad_filled_card_number: "Revisá el número de la tarjeta.",
  cc_rejected_bad_filled_other: "Revisá los datos de la tarjeta.",
  cc_rejected_call_for_authorize: "Tu banco pide que autorices el pago. Llamalos y volvé a intentar.",
  cc_rejected_card_disabled: "La tarjeta no está activada. Consultá con tu banco.",
  cc_rejected_max_attempts: "Llegaste al límite de intentos con esa tarjeta. Usá otro medio de pago.",
  cc_rejected_duplicated_payment: "Ya hiciste un pago por ese importe. Si necesitás pagar de nuevo, usá otro medio.",
};
export const motivoRechazo = (d: string) => RECHAZOS[d] ?? "El pago fue rechazado. Probá con otro medio de pago.";

/** Cobra con los datos tokenizados del Brick. El importe sale siempre de la base. */
export async function pagar(env: Env, p: Pedido, f: any) {
  if (p.metodo !== "mercadopago") throw new Aviso("Este pedido no se paga con Mercado Pago.", 409);
  const s = (v: unknown, max = 100) => (typeof v === "string" || typeof v === "number" ? String(v).slice(0, max) : undefined);
  const medio = s(f?.payment_method_id, 50);
  if (!medio) throw new Aviso("Faltan datos del pago.");

  // Si un intento anterior quedó sin respuesta, primero se averigua qué pasó con él.
  if (p.intento_hasta && p.intento_hasta < Date.now()) {
    await conciliar(env, p).catch(() => { throw new Aviso("No pudimos confirmar tu intento anterior con Mercado Pago. Esperá un minuto antes de volver a pagar.", 503); });
  }
  // Un solo intento a la vez, y ninguno si ya hay un pago aprobado o en curso.
  const ahora = Date.now();
  const turno = await env.DB.prepare(
    `UPDATE pedidos SET intento_hasta=?2 WHERE id=?1 AND pago_estado IN ('pendiente','rechazado') AND estado<>'cancelado'
       AND stock_estado='reservado' AND reserva_vence>?3 AND intento_hasta<?3
       AND NOT EXISTS (SELECT 1 FROM pagos WHERE pedido_id=?1 AND estado IN ('pending','in_process','authorized','approved')) RETURNING id`,
  ).bind(p.id, ahora + MIN, ahora).first();
  if (!turno) throw new Aviso("Este pedido ya tiene un pago en curso o venció el plazo para pagarlo. Mirá el estado actualizado.", 409, { recargar: true });

  const cfg = await leerConfig(env);
  const [nombre, ...ap] = p.nombre.split(" ");
  const id = f.payer?.identification;
  const cuerpo = {
    transaction_amount: p.total / 100,
    description: `Pedido ${numero(p.id)} - NEXO`,
    external_reference: p.ref,
    statement_descriptor: "NEXO",
    payment_method_id: medio,
    token: s(f.token),
    issuer_id: s(f.issuer_id, 30),
    installments: Math.min(Math.max(Math.trunc(Number(f.installments)) || 1, 1), 48),
    payer: {
      email: s(f.payer?.email, 160) || p.email,
      first_name: nombre, last_name: ap.join(" ") || nombre,
      ...(id?.number ? { identification: { type: s(id.type, 10), number: s(id.number, 20) } } : {}),
    },
    // Sin token de tarjeta es un cupón de pago en efectivo: se le pone vencimiento.
    ...(f.token ? {} : { date_of_expiration: isoArg(ahora + cfg.reservas.efectivo_dias * DIA) }),
  };
  try {
    const pago = await api(env, "/v1/payments", cuerpo, await sha256(`${p.ref}|${f.token ?? medio + ahora}`));
    const e = await registrar(env, pago);
    await env.DB.prepare("UPDATE pedidos SET intento_hasta=0 WHERE id=?").bind(p.id).run();
    return { estado: e, mensaje: e === "rechazado" ? motivoRechazo(pago.status_detail) : "" };
  } catch (e) {
    if (e instanceof ErrorMP && e.status < 500) {
      await env.DB.prepare("UPDATE pedidos SET intento_hasta=0 WHERE id=?").bind(p.id).run();
      throw new Aviso("Mercado Pago no aceptó los datos del pago. Revisalos o probá con otro medio.", 422);
    }
    // Respuesta desconocida: pudo haberse cobrado. No se libera el turno y se consulta el estado real.
    console.error("Pago con resultado incierto", p.id, String(e));
    throw new Aviso("La respuesta de Mercado Pago está demorando. No vuelvas a pagar: en un minuto actualizá la página para ver el estado.", 504, { incierto: true });
  }
}

const ESTADOS: Record<string, PagoEstado> = {
  approved: "aprobado", authorized: "pendiente", pending: "pendiente", in_process: "pendiente", in_mediation: "aprobado",
  rejected: "rechazado", cancelled: "rechazado", refunded: "reembolsado", charged_back: "reembolsado",
};

/** Guarda un pago leído de la API y recalcula el estado del pedido. */
async function registrar(env: Env, pago: any): Promise<PagoEstado | null> {
  if (!pago?.external_reference || !ESTADOS[pago.status]) return null;
  const p = await env.DB.prepare("SELECT * FROM pedidos WHERE ref=?").bind(String(pago.external_reference)).first<Pedido>();
  if (!p) return null; // Pago de otra cosa cobrada con la misma cuenta
  const monto = Math.round(Number(pago.transaction_amount) * 100);
  const valido = monto === p.total && pago.currency_id === "ARS";
  const act = Date.parse(pago.date_last_updated ?? pago.date_created ?? "") || Date.now();
  await env.DB.prepare(
    `INSERT INTO pagos VALUES (?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET estado=excluded.estado, detalle=excluded.detalle, monto=excluded.monto, valido=excluded.valido, actualizado=excluded.actualizado
     WHERE excluded.actualizado >= pagos.actualizado`,
  ).bind(String(pago.id), p.id, pago.status, pago.status_detail ?? "", monto, pago.payment_method_id ?? "", pago.live_mode === false ? 1 : 0, valido ? 1 : 0, Date.parse(pago.date_created ?? "") || Date.now(), act).run();

  const pagos = (await env.DB.prepare("SELECT * FROM pagos WHERE pedido_id=?").bind(p.id).all<{ id: string; estado: string; valido: number }>()).results;
  const avisar = (clave: string, t: string) => env.DB.batch([alertar(env, p.id, t), encolar(env, `${clave}:${p.id}`, "alerta_admin", ADMIN, p.id, { texto: t })]);
  if (pagos.some((x) => !x.valido && x.estado === "approved")) await avisar("importe", "Mercado Pago informó un pago con un importe que no coincide con el pedido. No se marcó como pagado: revisalo en tu cuenta.");
  if (pagos.filter((x) => x.valido && x.estado === "approved").length > 1) await avisar("doble", "Este pedido tiene más de un pago aprobado. Devolvé el que sobra desde Mercado Pago.");
  if (pagos.some((x) => x.estado === "in_mediation" || x.estado === "charged_back")) await avisar("reclamo", "El comprador inició un reclamo o contracargo en Mercado Pago. Respondelo desde tu cuenta.");
  if (pago.status_detail === "partially_refunded") await alertar(env, p.id, "Mercado Pago informó una devolución parcial.").run();

  const validos = pagos.filter((x) => x.valido).map((x) => ESTADOS[x.estado]);
  const estado = (["aprobado", "pendiente", "reembolsado", "rechazado"] as const).find((e) => validos.includes(e));
  if (!estado) return "pendiente";

  if (estado === "pendiente") {
    // Efectivo o revisión: se mantiene la reserva hasta que pueda acreditarse.
    const cfg = await leerConfig(env);
    const vence = (Date.parse(pago.date_of_expiration ?? "") || Date.now() + cfg.reservas.efectivo_dias * DIA) + 2 * DIA;
    await env.DB.prepare("UPDATE pedidos SET reserva_vence=max(coalesce(reserva_vence,0),?), mp_ticket=coalesce(?,mp_ticket) WHERE id=? AND stock_estado='reservado'")
      .bind(vence, pago.transaction_details?.external_resource_url ?? null, p.id).run();
  }
  await aplicarPago(env, p, estado, "");

  // Los correos tienen clave única: aunque el aviso llegue repetido, salen una sola vez.
  if (estado === "aprobado" || estado === "pendiente") {
    await env.DB.batch([
      encolar(env, `pedido_admin:${p.id}`, "pedido_admin", ADMIN, p.id),
      encolar(env, `pedido_cliente:${p.id}`, "pedido_cliente", p.email, p.id),
    ]);
  }
  if (estado === "aprobado") {
    // Solo si el primer correo salió con el pago todavía pendiente.
    const habia = await env.DB.prepare("SELECT 1 FROM historial WHERE pedido_id=? AND texto LIKE 'Pago pendiente%'").bind(p.id).first();
    if (habia) await env.DB.batch([
      encolar(env, `acreditado_admin:${p.id}`, "acreditado_admin", ADMIN, p.id),
      encolar(env, `acreditado_cliente:${p.id}`, "acreditado_cliente", p.email, p.id),
    ]);
  } else if (estado === "pendiente") {
    await env.DB.prepare(`INSERT INTO historial (pedido_id,fecha,texto,publico) SELECT ?1,?2,'Pago pendiente de acreditación en Mercado Pago.',1
      WHERE NOT EXISTS (SELECT 1 FROM historial WHERE pedido_id=?1 AND texto LIKE 'Pago pendiente%')`).bind(p.id, Date.now()).run();
  }
  if (estado === "reembolsado") await encolar(env, `reembolso:${p.id}`, "reembolso_cliente", p.email, p.id).run();
  return estado;
}

/** Busca en Mercado Pago todos los pagos de un pedido y lo pone al día. */
export async function conciliar(env: Env, p: Pedido) {
  await env.DB.prepare("UPDATE pedidos SET mp_revisado=? WHERE id=?").bind(Date.now(), p.id).run();
  const r = await api(env, `/v1/payments/search?external_reference=${encodeURIComponent(p.ref)}&sort=date_created&criteria=desc`);
  for (const x of r.results ?? []) await registrar(env, x);
  return (await porNumero(env, p.id))!;
}

/* ---------- Webhook ---------- */
export async function webhook(env: Env, req: Request): Promise<Response> {
  if (!env.MP_WEBHOOK_SECRET || !env.MP_ACCESS_TOKEN) return new Response("Sin configurar", { status: 503 });
  const q = new URL(req.url).searchParams;
  const id = q.get("data.id") ?? "";
  const partes = Object.fromEntries((req.headers.get("x-signature") ?? "").split(",").map((x) => x.split("=").map((y) => y.trim())));
  const reqId = req.headers.get("x-request-id");
  // Mismo armado que el validador del SDK oficial: los datos ausentes se omiten.
  const manifiesto = (id ? `id:${id};` : "") + (reqId ? `request-id:${reqId};` : "") + `ts:${partes.ts};`;
  if (!partes.ts || !partes.v1 || !igual(await hmac(env.MP_WEBHOOK_SECRET, manifiesto), partes.v1)) return new Response("Firma inválida", { status: 401 });
  if ((q.get("type") ?? q.get("topic")) !== "payment" || !/^\d+$/.test(id)) return new Response("Ignorado");
  try {
    // El aviso solo dice "mirá este pago": el estado real se lee de la API.
    await registrar(env, await api(env, `/v1/payments/${id}`));
    return new Response("OK");
  } catch (e) {
    if (e instanceof ErrorMP && e.status === 404) return new Response("Pago inexistente"); // simulador del panel
    console.error("Webhook", id, String(e));
    return new Response("Reintentar", { status: 500 });
  }
}

/** Medios habilitados en la cuenta, con sus logos oficiales. Se refresca una vez por día. */
export async function actualizarMedios(env: Env, forzar = false) {
  if (!mpActivo(env)) return;
  const { mp_medios } = await leerConfig(env);
  if (!forzar && Date.now() - mp_medios.fecha < DIA) return;
  const r = await api<any[]>(env, "/v1/payment_methods");
  const lista = r.filter((m) => m.status === "active" && /^https:/.test(m.secure_thumbnail ?? ""))
    .map((m) => ({ id: m.id, nombre: m.name, tipo: m.payment_type_id, logo: m.secure_thumbnail }));
  await guardarConfig(env, "mp_medios", { fecha: Date.now(), lista });
  return lista.length;
}
