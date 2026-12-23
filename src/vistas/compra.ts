import { bancoActivo, mpActivo, type Config } from "../config";
import { direccion } from "../correos";
import { METODO_TEXTO, PAGO_TEXTO, PEDIDO_TEXTO, type Envio, type Item, type Pedido, type PedidoEstado } from "../tipos";
import { fecha, html, jsonHtml, numero, pesos, PROVINCIAS } from "../util";
import { foto, ic, pagina, type C } from "./marco";

const campo = (n: string, t: string, a = "", o: { opc?: boolean; clase?: string; attrs?: unknown } = {}) =>
  html`<label class="campo ${o.clase}"><span>${t}${o.opc && html` <small>(opcional)</small>`}</span><input name="${n}" autocomplete="${a}" ${!o.opc && html`required`} ${o.attrs}></label>`;
export const trampa = html`<div class="trampa" aria-hidden="true"><label>No completes este campo<input name="sitio_web" tabindex="-1" autocomplete="off"></label></div>`;
export const turnstile = (c: C) => c.env.TURNSTILE_SITE_KEY && c.env.TURNSTILE_SECRET && html`<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script><div class="cf-turnstile" data-sitekey="${c.env.TURNSTILE_SITE_KEY}" data-language="es"></div>`;

export function checkout(c: C, cfg: Config, envios: Envio[]) {
  const mp = mpActivo(c.env), banco = bancoActivo(cfg);
  const domicilio = envios.some((e) => e.tipo !== "retiro"), retiro = envios.some((e) => e.tipo === "retiro");
  const listo = envios.length > 0 && (mp || banco);
  return pagina(c, cfg, {
    titulo: "Finalizar compra", limpio: true, noindex: true, js: ["checkout"],
    cuerpo: html`<div class="ancho seccion"><h1 class="tit">Finalizar compra</h1>
    ${!listo ? html`<div class="panel vacio"><p>La tienda todavía no está recibiendo pedidos: falta configurar ${envios.length ? "los medios de pago" : "las opciones de entrega"}.</p><a class="btn btn--linea" href="/">Volver a la tienda</a></div>` : html`
    <form class="chk" id="chk" novalidate>
      <div class="chk__d">
        <fieldset class="panel"><legend>1. Tus datos</legend><div class="campos">
          ${campo("nombre", "Nombre y apellido", "name", { clase: "todo", attrs: html`maxlength="120"` })}
          ${campo("email", "Correo electrónico", "email", { attrs: html`type="email" maxlength="160"` })}
          ${campo("telefono", "Teléfono con característica", "tel", { attrs: html`type="tel" maxlength="30"` })}</div>
          <p class="chico">Usamos tu correo para enviarte el resumen y el enlace de seguimiento.</p></fieldset>
        <fieldset class="panel"><legend>2. Entrega</legend>
          ${domicilio && html`<label class="campo"><span>Tu provincia</span><select name="provincia" autocomplete="address-level1"><option value="">Elegí</option>${PROVINCIAS.map((p) => html`<option>${p}</option>`)}</select><small>El costo del envío depende de la provincia.${retiro && " Si vas a retirar, no hace falta."}</small></label>
          <p class="nodispo" data-sinenvio role="status" hidden></p>`}
          ${envios.map((e) => html`<label class="opcion" data-envio="${e.id}" ${e.tipo !== "retiro" && html`hidden`}><input type="radio" name="envio" value="${e.id}" ${!domicilio && e === envios[0] && html`checked`}><span><b>${e.nombre}</b>${e.detalle && html`<small>${e.detalle}</small>`}</span><em data-costo="${e.id}"></em></label>`)}
          <div class="campos" data-domicilio hidden>
            ${campo("localidad", "Localidad", "address-level2", { attrs: html`maxlength="120"` })}
            ${campo("calle", "Calle y número", "address-line1", { attrs: html`maxlength="160"` })}
            ${campo("cp", "Código postal", "postal-code", { attrs: html`maxlength="8"` })}
            ${campo("piso", "Piso y departamento", "address-line2", { opc: true, clase: "todo", attrs: html`maxlength="60"` })}
            ${campo("sucursal", "Sucursal que preferís", "off", { opc: true, clase: "todo", attrs: html`maxlength="160" placeholder="Si no sabés cuál, dejalo vacío"` })}
          </div>
          <label class="campo"><span>Observaciones <small>(opcional)</small></span><textarea name="observaciones" rows="2" maxlength="500"></textarea></label></fieldset>
        <fieldset class="panel"><legend>3. Pago</legend>
          ${mp && html`<label class="opcion"><input type="radio" name="metodo" value="mercadopago" checked><span><b>Mercado Pago</b><small>Tarjeta, dinero en cuenta y los demás medios habilitados. Pagás en el paso siguiente, sin salir de la tienda.</small></span></label>`}
          ${banco && html`<label class="opcion"><input type="radio" name="metodo" value="transferencia" ${!mp && html`checked`}><span><b>Transferencia bancaria</b><small>Te mostramos los datos al confirmar. Tenés ${cfg.reservas.transferencia_horas} horas para transferir.</small></span></label>`}
        </fieldset>
      </div>
      <aside class="panel chk__r"><h2>Resumen de tu compra</h2><div data-resumen><p class="suave">Cargando…</p></div>
        ${trampa}${turnstile(c)}
        <p class="error" role="alert" data-error hidden></p>
        <button class="btn btn--compra btn--ancho" data-confirmar disabled>Confirmar compra</button>
        <p class="segura">${ic("escudo", 22)} <b>Compra segura</b></p>
        <p class="chico">Al confirmar aceptás los <a href="/terminos" target="_blank">términos y condiciones</a> y la <a href="/privacidad" target="_blank">política de privacidad</a>.</p>
      </aside></form>
      <script type="application/json" id="envios">${jsonHtml(envios.map((e) => ({ id: e.id, tipo: e.tipo, costo: e.costo, gratis_desde: e.gratis_desde, provincias: e.provincias })))}</script>`}</div>`,
  });
}

const resumen = (p: Pedido, items: Item[]) => html`<ul class="lineas">${items.map((i) => html`<li>${i.imagen ? html`<img src="${foto(i.imagen, true)}" alt="" width="56" height="56">` : html`<span class="sinfoto">${ic("foto", 22)}</span>`}<div><b>${i.nombre}</b>${i.variante && html`<small>${i.variante}</small>`}<small>${i.cantidad} × ${pesos(i.precio)}</small></div><span>${pesos(i.precio * i.cantidad)}</span></li>`)}</ul>
<dl class="totales"><div><dt>Subtotal</dt><dd>${pesos(p.subtotal)}</dd></div><div><dt>Envío</dt><dd>${p.envio ? pesos(p.envio) : "Sin costo"}</dd></div><div class="total"><dt>Total</dt><dd>${pesos(p.total)}</dd></div></dl>`;

export function pagar(c: C, cfg: Config, p: Pedido, items: Item[], pref: string | null) {
  return pagina(c, cfg, {
    titulo: `Pagar pedido ${numero(p.id)}`, limpio: true, noindex: true, js: ["pago"],
    cuerpo: html`<div class="ancho seccion"><h1 class="tit">Pagá tu pedido ${numero(p.id)}</h1><div class="chk">
      <div class="chk__d"><section class="panel"><p class="error" role="alert" data-error hidden></p><div id="brick"><p class="suave" data-carga>Cargando el formulario de Mercado Pago…</p></div>
      <p class="chico">${ic("escudo", 16)} Los datos de tu tarjeta los recibe Mercado Pago. NEXO no los ve ni los guarda.</p></section></div>
      <aside class="panel chk__r"><h2>Resumen</h2>${resumen(p, items)}${p.reserva_vence && html`<p class="chico">Reservamos tus productos hasta el ${fecha(p.reserva_vence)}.</p>`}</aside></div></div>
      <script type="application/json" id="pago">${jsonHtml({ clave: c.env.MP_PUBLIC_KEY, monto: p.total / 100, preferencia: pref, email: p.email, token: p.token })}</script>`,
  });
}

const tilde = html`<svg class="tilde" viewBox="0 0 80 80" width="84" height="84" aria-hidden="true"><circle cx="40" cy="40" r="36"/><path d="M25 41.500l10.5 10.500L56 30"/></svg>`;

export interface Hist { fecha: number; texto: string }

export function pedido(c: C, cfg: Config, p: Pedido, items: Item[], hist: Hist[], opinados: number[], intentado: boolean) {
  const gracias = c.req.query("gracias") !== undefined;
  const n = numero(p.id), cancelado = p.estado === "cancelado";
  const vivo = p.stock_estado === "reservado" && !cancelado && (p.reserva_vence ?? 0) > Date.now();
  const mpPendiente = p.metodo === "mercadopago" && ["pendiente", "rechazado"].includes(p.pago_estado);
  const enCurso = p.metodo === "mercadopago" && p.pago_estado === "pendiente" && intentado;
  const faltaPagar = mpPendiente && !enCurso;
  const transferir = p.metodo === "transferencia" && p.pago_estado === "pendiente_verificacion" && !cancelado;
  const color = p.pago_estado === "aprobado" ? "ok" : p.pago_estado === "rechazado" ? "mal" : "espera";

  const mensaje = cancelado ? "Este pedido está cancelado."
    : p.pago_estado === "aprobado" ? "Tu pago está aprobado."
    : p.pago_estado === "reembolsado" ? "Te devolvimos el dinero de esta compra."
    : p.pago_estado === "rechazado" ? (p.metodo === "mercadopago" ? "El pago fue rechazado. Tu pedido sigue reservado y podés probar con otro medio." : "No pudimos verificar el ingreso de la transferencia. Escribinos si ya la hiciste.")
    : transferir ? (p.comprobante ? "Recibimos tu comprobante. Te avisamos por correo cuando verifiquemos el ingreso del dinero." : "Falta que hagas la transferencia. Tu pedido queda pendiente hasta que verifiquemos el ingreso del dinero.")
    : enCurso ? "Tu pago está pendiente. Te avisamos por correo apenas Mercado Pago lo acredite."
    : "Todavía no completaste el pago.";

  const pasos: PedidoEstado[] = p.envio_tipo === "retiro" ? ["recibido", "en_preparacion", "listo_para_retirar", "entregado"] : p.envio_tipo === "sucursal" ? ["recibido", "en_preparacion", "enviado", "listo_para_retirar", "entregado"] : ["recibido", "en_preparacion", "enviado", "entregado"];
  const actual = pasos.indexOf(p.estado);
  const copiar = (t: string, v: string, val = v) => v && html`<div class="dato"><dt>${t}</dt><dd>${v}</dd><button type="button" class="copiar" data-copiar="${val}" aria-label="Copiar ${t}">${ic("copiar", 18)} <span>Copiar</span></button></div>`;

  return pagina(c, cfg, {
    titulo: `Pedido ${n}`, noindex: true, js: ["pedido"],
    cuerpo: html`<div class="ancho seccion angosto" data-pedido="${p.token}" data-estado="${p.pago_estado}/${p.estado}" ${enCurso && html`data-esperar`} ${gracias && !faltaPagar && html`data-listo`}>
    <section class="panel ped__h">
      ${gracias && !faltaPagar && !cancelado ? html`${tilde}<h1>¡Gracias por tu compra!</h1><p>Recibimos tu pedido correctamente.</p><p class="ped__n">Número de pedido: <b>${n}</b></p>` : html`<h1>Pedido ${n}</h1><p class="suave">${fecha(p.creado)}</p>`}
      <p class="estado estado--${color}">Pago: ${PAGO_TEXTO[p.pago_estado]}</p><p>${mensaje}</p>
      ${faltaPagar && vivo && html`<a class="btn btn--compra" href="/pedido/${p.token}/pagar">${p.pago_estado === "rechazado" ? "Probar con otro medio" : "Completar el pago"}</a>`}
      ${enCurso && p.mp_ticket && !cancelado && html`<a class="btn btn--compra" href="${p.mp_ticket}" target="_blank" rel="noopener">Ver el cupón de pago</a>`}
      ${(transferir || (faltaPagar && vivo)) && p.reserva_vence && !p.comprobante && html`<p class="chico">Reservamos tus productos hasta el ${fecha(p.reserva_vence)}.</p>`}
    </section>
    ${transferir && html`<section class="panel"><h2>${ic("banco")} Datos para transferir</h2><dl class="datos">
      ${copiar("Importe exacto", pesos(p.total), (p.total / 100).toFixed(p.total % 100 ? 2 : 0).replace(".", ","))}
      ${copiar("CBU o CVU", cfg.banco.cbu)}${copiar("Alias", cfg.banco.alias)}${copiar("Titular", cfg.banco.titular)}${copiar("CUIT o CUIL", cfg.banco.cuit)}${copiar("Banco", cfg.banco.banco)}</dl>
      <form class="subir" data-comprobante><label class="btn btn--linea">${ic("clip", 20)} <span>${p.comprobante ? "Reemplazar comprobante" : "Adjuntar comprobante"}</span><input type="file" accept="image/jpeg,image/png,image/webp,application/pdf"></label>
      <p class="chico" role="status">${p.comprobante ? "Comprobante recibido." : "Opcional. JPG, PNG, WebP o PDF de hasta 5 MB."}</p></form></section>`}
    ${!cancelado && !faltaPagar && html`<section class="panel"><h2>${ic("caja")} Estado del pedido</h2><ol class="avance">${pasos.map((e, i) => html`<li class="${i <= actual && "hecho"}" ${i === actual && html`aria-current="step"`}>${PEDIDO_TEXTO[e]}</li>`)}</ol>
      ${p.seguimiento && html`<p>Código de seguimiento: <b>${p.seguimiento}</b>${p.seguimiento_url && html` · <a href="${p.seguimiento_url}" target="_blank" rel="noopener">Seguir el envío</a>`}</p>`}
      ${hist.length > 0 && html`<details class="hist"><summary>Ver movimientos</summary><ul>${hist.map((h) => html`<li><small>${fecha(h.fecha)}</small> ${h.texto}</li>`)}</ul></details>`}</section>`}
    ${p.estado === "entregado" && p.pago_estado === "aprobado" && items.some((i) => !opinados.includes(i.id)) && html`<section class="panel"><h2>¿Qué te pareció tu compra?</h2>
      ${items.filter((i) => !opinados.includes(i.id)).map((i) => html`<form class="opinar" data-opinar="${i.id}"><p><b>${i.nombre}</b></p><fieldset class="puntos"><legend class="oculto">Calificación</legend>${[5, 4, 3, 2, 1].map((k) => html`<input type="radio" name="puntaje" value="${k}" id="p${i.id}-${k}" required><label for="p${i.id}-${k}"><span class="oculto">${k} de 5</span></label>`)}</fieldset>
      <label class="campo"><span>Tu opinión <small>(opcional)</small></span><textarea name="texto" rows="2" maxlength="1000"></textarea></label><button class="btn btn--linea">Publicar opinión</button><p class="chico">Se publica con tu nombre de pila.</p></form>`)}</section>`}
    <section class="panel"><h2>Resumen de la compra</h2>${resumen(p, items)}</section>
    <section class="panel"><h2>Pago y entrega</h2><dl class="datos"><div class="dato"><dt>Método de pago</dt><dd>${METODO_TEXTO[p.metodo]}</dd></div><div class="dato"><dt>Entrega</dt><dd>${p.envio_nombre}</dd></div>
      ${p.envio_tipo !== "retiro" && html`<div class="dato"><dt>Dirección</dt><dd>${direccion(p)}</dd></div>`}${p.envio_detalle && html`<div class="dato"><dt>Detalle</dt><dd>${p.envio_detalle}</dd></div>`}
      <div class="dato"><dt>A nombre de</dt><dd>${p.nombre}</dd></div></dl></section>
    <p class="botones">${gracias && html`<a class="btn btn--linea" href="/pedido/${p.token}">Consultar mi pedido</a>`}<a class="btn btn--linea" href="/">Volver a la tienda</a></p></div>`,
  });
}
