import { leerConfig, type Config } from "./config";
import { ADMIN, itemsDe, porNumero } from "./pedidos";
import { METODO_TEXTO, PAGO_TEXTO, PEDIDO_TEXTO, type Env, type Item, type Pedido, type PedidoEstado } from "./tipos";
import { Crudo, DIA, esc, fecha, HORA, html, MIN, numero, pesos, uuidDe } from "./util";

const ESPERAS = [1, 5, 15, 60, 180, 360, 720, 720].map((m) => m * MIN);

interface Correo { id: number; clave: string; tipo: string; para: string; pedido_id: number | null; datos: string; intentos: number; creado: number; error: string }

export const proveedor = (env: Env) => (env.RESEND_API_KEY ? "Resend" : env.BREVO_API_KEY ? "Brevo" : null);

/** Envía lo que esté en la bandeja de salida. Se llama al registrar un pedido y cada 5 minutos. */
export async function enviarPendientes(env: Env, max = 4) {
  if (!proveedor(env)) return; // quedan en espera hasta que se configure
  const cfg = await leerConfig(env);
  if (!cfg.avisos.remitente && !cfg.avisos.email) return;
  for (let i = 0; i < max; i++) {
    const ahora = Date.now();
    // Se toma de a uno y queda bloqueado 3 minutos: dos ejecuciones no envían el mismo.
    const c = await env.DB.prepare(
      `UPDATE correos SET estado='enviando', intentos=intentos+1, proximo=?2 WHERE id = (
         SELECT id FROM correos WHERE estado IN ('pendiente','enviando') AND proximo<=?1 AND (para<>'${ADMIN}' OR ?3<>'') ORDER BY proximo LIMIT 1
       ) RETURNING *`,
    ).bind(ahora, ahora + 3 * MIN, cfg.avisos.email).first<Correo>();
    if (!c) return;
    try {
      const m = await armar(env, cfg, c);
      if (m) await despachar(env, cfg, c, m);
      await env.DB.prepare("UPDATE correos SET estado='enviado', enviado=?, error='' WHERE id=?").bind(Date.now(), c.id).run();
    } catch (e) {
      const espera = ESPERAS[c.intentos - 1];
      console.error("Correo", c.clave, String(e));
      await env.DB.prepare("UPDATE correos SET estado=?, proximo=?, error=? WHERE id=?")
        .bind(espera ? "pendiente" : "fallido", ahora + (espera ?? 0), String(e).slice(0, 300), c.id).run();
    }
  }
}

async function despachar(env: Env, cfg: Config, c: Correo, m: { asunto: string; html: string }) {
  const para = c.para === ADMIN ? cfg.avisos.email : c.para;
  const de = cfg.avisos.remitente || cfg.avisos.email;
  const responder = cfg.contacto.email || cfg.avisos.email;
  const idem = await uuidDe(`nexo-${c.clave}-${c.creado}`); // Brevo solo acepta UUID
  // El proveedor descarta repetidos con la misma clave si un reintento llega después de un envío exitoso.
  const r = env.RESEND_API_KEY
    ? await fetch((env.RESEND_API ?? "https://api.resend.com") + "/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json", "idempotency-key": idem },
        body: JSON.stringify({ from: `NEXO <${de}>`, to: [para], subject: m.asunto, html: m.html, ...(responder ? { reply_to: responder } : {}) }),
        signal: AbortSignal.timeout(15_000),
      })
    : await fetch((env.BREVO_API ?? "https://api.brevo.com") + "/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": env.BREVO_API_KEY!, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ sender: { name: "NEXO", email: de }, to: [{ email: para }], subject: m.asunto, htmlContent: m.html, headers: { idempotencyKey: idem }, ...(responder ? { replyTo: { email: responder } } : {}) }),
        signal: AbortSignal.timeout(15_000),
      });
  if (r.ok) return;
  const error = await r.text();
  // Resend ya había aceptado este correo en un intento anterior (el contenido pudo cambiar desde entonces).
  if (r.status === 409 && error.includes("invalid_idempotent_request")) return;
  // Brevo ya lo recibió. Solo se da por enviado si el intento anterior quedó sin respuesta; si lo había rechazado, se reintenta.
  if (error.includes("duplicate_parameter") && !c.error.includes("respondió")) return;
  throw new Error(`${proveedor(env)} respondió ${r.status}: ${error.slice(0, 200)}`);
}

/* ---------- Contenido ---------- */
const gris = "color:#5b6472";
const fila = (a: string, b: unknown) => html`<tr><td style="padding:5px 12px 5px 0;${gris};vertical-align:top;width:38%">${a}</td><td style="padding:5px 0;vertical-align:top">${b}</td></tr>`;
const tabla = (f: unknown) => html`<table role="presentation" width="100%" style="border-collapse:collapse;font-size:15px;margin:0 0 8px">${f}</table>`;
const titulo = (t: string) => html`<h2 style="font-size:16px;margin:26px 0 8px;color:#153B73">${t}</h2>`;
const p = (t: unknown) => html`<p style="margin:0 0 14px">${t}</p>`;
const boton = (t: string, url: string) => html`<p style="margin:22px 0"><a href="${url}" style="background:#FFD600;color:#222;text-decoration:none;font-weight:700;padding:13px 24px;border-radius:8px;display:inline-block">${t}</a></p>`;
const multilinea = (t: string) => new Crudo(esc(t).replace(/\n/g, "<br>"));

function marco(origen: string, cfg: Config, cuerpo: Crudo) {
  const pie = [cfg.contacto.email, cfg.contacto.whatsapp && `WhatsApp +${cfg.contacto.whatsapp}`].filter(Boolean).join(" · ");
  return html`<!doctype html><html lang="es-AR"><body style="margin:0;background:#F5F5F5;font-family:Arial,Helvetica,sans-serif;color:#222;line-height:1.5">
<table role="presentation" width="100%" style="border-collapse:collapse"><tr><td align="center" style="padding:20px 12px">
<table role="presentation" width="100%" style="max-width:600px;border-collapse:collapse;background:#fff;border-radius:12px;overflow:hidden">
<tr><td style="background:#153B73;padding:18px 24px"><img src="${origen}/img/logo-correo.png" width="132" height="36" alt="NEXO" style="display:block;color:#fff;font-size:24px;font-weight:bold"></td></tr>
<tr><td style="padding:26px 24px">${cuerpo}</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #e6e8ec;font-size:13px;${gris}">NEXO${pie && ` · ${pie}`}</td></tr>
</table></td></tr></table></body></html>`.s;
}

const productos = (ped: Pedido, items: Item[]) => html`<table role="presentation" width="100%" style="border-collapse:collapse;font-size:15px">
${items.map((i) => html`<tr><td style="padding:9px 0;border-bottom:1px solid #e6e8ec">${i.nombre}${i.variante && ` (${i.variante})`}<br><span style="${gris};font-size:13px">${i.cantidad} × ${pesos(i.precio)}</span></td><td align="right" style="padding:9px 0;border-bottom:1px solid #e6e8ec;white-space:nowrap">${pesos(i.precio * i.cantidad)}</td></tr>`)}
<tr><td style="padding:9px 0 0">Subtotal</td><td align="right" style="padding:9px 0 0">${pesos(ped.subtotal)}</td></tr>
<tr><td style="padding:4px 0">Envío</td><td align="right">${ped.envio ? pesos(ped.envio) : "Sin costo"}</td></tr>
<tr><td style="padding:6px 0;font-size:18px;font-weight:700">Total</td><td align="right" style="font-size:18px;font-weight:700">${pesos(ped.total)}</td></tr></table>`;

export const direccion = (x: Pedido) => (x.envio_tipo === "domicilio" ? `${x.calle}${x.piso && `, ${x.piso}`}, ${x.localidad} (${x.cp}), ${x.provincia}` : x.envio_tipo === "sucursal" ? `Sucursal del correo en ${x.localidad} (${x.cp}), ${x.provincia}${x.calle && `. Preferida: ${x.calle}`}` : "Retiro en persona");

async function armar(env: Env, cfg: Config, c: Correo): Promise<{ asunto: string; html: string } | null> {
  const d = JSON.parse(c.datos);
  if (!c.pedido_id) {
    const pag = (cuerpo: Crudo) => marco(d.origen, cfg, cuerpo);
    if (c.tipo === "prueba") return { asunto: "Correo de prueba de NEXO", html: pag(html`${p("Si estás leyendo esto, los avisos de tu tienda funcionan.")}${p("Vas a recibir un correo como este con cada pedido.")}`) };
    if (c.tipo === "arrepentimiento_admin") return { asunto: `Arrepentimiento de compra ${d.codigo}`, html: pag(html`${p("Un comprador pidió cancelar su compra. Tenés 24 horas para confirmarle la gestión.")}${tabla([fila("Código", d.codigo), fila("Nombre", d.nombre), fila("Correo", d.email), fila("Pedido", d.pedido || "No lo indicó"), fila("Motivo", d.motivo || "No lo indicó")])}${boton("Abrir el panel", `${d.origen}/admin#arrepentimientos`)}`) };
    if (c.tipo === "arrepentimiento_cliente") return { asunto: `Recibimos tu solicitud de arrepentimiento ${d.codigo}`, html: pag(html`${p(`Hola, ${d.nombre}.`)}${p("Registramos tu solicitud para cancelar la compra. Te vamos a contactar para coordinar la devolución y el reintegro.")}${p(html`Tu código de trámite es <b>${d.codigo}</b>.`)}`) };
    if (c.tipo === "enlace_cliente") return { asunto: `Enlace para ver tu pedido`, html: pag(html`${p("Pediste el enlace para consultar tu pedido en NEXO.")}${boton("Ver mi pedido", d.url)}${p("Si no fuiste vos, ignorá este correo.")}`) };
    return null;
  }
  const x = await porNumero(env, c.pedido_id);
  if (!x) return null;
  const items = await itemsDe(env, x.id);
  const n = numero(x.id), url = `${x.origen}/pedido/${x.token}`, panel = `${x.origen}/admin#pedido/${x.id}`;
  const m = (asunto: string, cuerpo: Crudo) => ({ asunto, html: marco(x.origen, cfg, cuerpo) });
  const pago = PAGO_TEXTO[x.pago_estado];

  switch (c.tipo) {
    case "pedido_admin":
      return m(`Nuevo pedido ${n} por ${pesos(x.total)} (${pago.toLowerCase()})`, html`
        <h1 style="font-size:22px;margin:0 0 6px">Nuevo pedido ${n}</h1>${p(html`<span style="${gris}">${fecha(x.creado)} (Argentina)</span>`)}
        ${tabla([fila("Método de pago", METODO_TEXTO[x.metodo]), fila("Estado del pago", html`<b>${pago}</b>`)])}
        ${titulo("Productos")}${productos(x, items)}
        ${titulo("Comprador")}${tabla([fila("Nombre", x.nombre), fila("Correo", x.email), fila("Teléfono", x.telefono)])}
        ${titulo("Entrega")}${tabla([fila("Forma", x.envio_nombre), fila("Dirección", direccion(x)), x.observaciones && fila("Observaciones", multilinea(x.observaciones))])}
        ${x.metodo === "transferencia" && p(x.comprobante ? "El comprador adjuntó un comprobante. Podés verlo ingresando al panel." : "Si el comprador adjunta el comprobante, te avisamos.")}
        ${boton("Ver el pedido en el panel", panel)}`);
    case "comprobante_admin":
      return m(`Comprobante recibido del pedido ${n}`, html`${p(html`${x.nombre} adjuntó un comprobante de transferencia por el pedido <b>${n}</b>, de <b>${pesos(x.total)}</b>.`)}
        ${p("Verificá en tu cuenta que el dinero haya ingresado antes de confirmar el pago. El archivo se abre solo con tu sesión del panel iniciada.")}
        ${boton("Ver comprobante y confirmar", panel)}`);
    case "acreditado_admin":
      return m(`Pago acreditado del pedido ${n}`, html`${p(html`Mercado Pago confirmó la acreditación de <b>${pesos(x.total)}</b> por el pedido <b>${n}</b> de ${x.nombre}.`)}${p("Ya podés prepararlo.")}${boton("Ver el pedido", panel)}`);
    case "alerta_admin":
      return m(`Revisá el pedido ${n}`, html`${p(d.texto)}${boton("Ver el pedido", panel)}`);

    case "pedido_cliente": {
      const pendiente = x.pago_estado !== "aprobado";
      return m(`Recibimos tu pedido ${n}`, html`
        <h1 style="font-size:22px;margin:0 0 10px">¡Gracias por tu compra, ${x.nombre.split(" ")[0]}!</h1>
        ${p(html`Recibimos tu pedido <b>${n}</b>. Estado del pago: <b>${pago}</b>.`)}
        ${pendiente && x.metodo === "transferencia" && x.estado !== "cancelado" && html`${titulo("Datos para la transferencia")}${tabla([
          fila("Importe exacto", html`<b>${pesos(x.total)}</b>`), fila("Titular", cfg.banco.titular), fila("Banco", cfg.banco.banco),
          fila("CBU o CVU", cfg.banco.cbu), cfg.banco.alias && fila("Alias", cfg.banco.alias), cfg.banco.cuit && fila("CUIT/CUIL", cfg.banco.cuit)])}
          ${x.reserva_vence && p(`Reservamos tus productos hasta el ${fecha(x.reserva_vence)}. Podés adjuntar el comprobante desde la página de tu pedido. Lo preparamos cuando verificamos el ingreso del dinero.`)}`}
        ${pendiente && x.metodo === "mercadopago" && p("Tu pago todavía está pendiente. Te avisamos por correo apenas se acredite.")}
        ${pendiente && x.mp_ticket && boton("Ver el cupón de pago", x.mp_ticket)}
        ${titulo("Tu compra")}${productos(x, items)}
        ${titulo("Entrega")}${tabla([fila(x.envio_nombre, direccion(x)), x.envio_detalle && fila("Detalle", x.envio_detalle)])}
        ${boton("Ver el estado de mi pedido", url)}
        ${p(html`<span style="font-size:13px;${gris}">Este enlace es personal: quien lo tenga puede ver tu pedido.</span>`)}`);
    }
    case "acreditado_cliente":
      return m(`Tu pago del pedido ${n} está aprobado`, html`${p(`Hola, ${x.nombre.split(" ")[0]}.`)}${p(html`Confirmamos tu pago de <b>${pesos(x.total)}</b>. Ya empezamos a trabajar en tu pedido <b>${n}</b>.`)}${boton("Ver mi pedido", url)}`);
    case "rechazado_cliente":
      return m(`No pudimos verificar el pago del pedido ${n}`, html`${p(`Hola, ${x.nombre.split(" ")[0]}.`)}${p(html`No encontramos el ingreso de la transferencia por <b>${pesos(x.total)}</b>. Si ya la hiciste, respondé este correo con los datos y lo revisamos.`)}${boton("Ver mi pedido", url)}`);
    case "reembolso_cliente":
      return m(`Reintegro del pedido ${n}`, html`${p(`Hola, ${x.nombre.split(" ")[0]}.`)}${p(html`Registramos la devolución del pago de tu pedido <b>${n}</b>. El tiempo de acreditación depende del medio de pago.`)}${boton("Ver mi pedido", url)}`);
    case "estado_cliente": {
      const e = d.estado as PedidoEstado;
      const t: Record<PedidoEstado, string> = {
        recibido: "Recibimos tu pedido y pronto empezamos a prepararlo.",
        en_preparacion: "Estamos preparando tu pedido.",
        listo_para_retirar: "Tu pedido está listo para retirar.",
        enviado: "Tu pedido está en camino.",
        entregado: "Tu pedido figura como entregado. ¡Que lo disfrutes! Si querés, podés contar qué te pareció desde la página del pedido.",
        cancelado: "Tu pedido fue cancelado. Si ya lo habías pagado, te contactamos para devolverte el dinero.",
      };
      return m(`Pedido ${n}: ${PEDIDO_TEXTO[e].toLowerCase()}`, html`${p(`Hola, ${x.nombre.split(" ")[0]}.`)}${p(t[e])}
        ${e === "listo_para_retirar" && x.envio_detalle && p(x.envio_detalle)}
        ${e === "enviado" && x.seguimiento && p(html`Código de seguimiento: <b>${x.seguimiento}</b>${x.seguimiento_url && html`<br><a href="${x.seguimiento_url}">Seguir el envío</a>`}`)}
        ${boton("Ver mi pedido", url)}`);
    }
  }
  return null;
}

/** Limpieza de registros que ya no sirven. */
export const limpiar = (env: Env) => env.DB.batch([
  env.DB.prepare("DELETE FROM sesiones WHERE vence<?").bind(Date.now()),
  env.DB.prepare("DELETE FROM limites WHERE vence<?").bind(Date.now() - HORA),
  env.DB.prepare("DELETE FROM correos WHERE estado='enviado' AND creado<?").bind(Date.now() - 180 * DIA),
]);
