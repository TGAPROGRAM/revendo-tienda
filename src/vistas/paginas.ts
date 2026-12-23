import { mpActivo, type Config } from "../config";
import type { Envio } from "../tipos";
import { Crudo, html, pesos, secciones, textoHtml } from "../util";
import { trampa, turnstile } from "./compra";
import { medios, pagina, wsp, type C } from "./marco";

const simple = (c: C, cfg: Config, titulo: string, cuerpo: unknown, extra: object = {}) =>
  pagina(c, cfg, { titulo, ...extra, cuerpo: html`<div class="ancho seccion angosto"><article class="panel texto"><h1>${titulo}</h1>${cuerpo}</article></div>` });

export const faq = (c: C, cfg: Config) => {
  const l = secciones(cfg.textos.faq);
  return simple(c, cfg, "Preguntas frecuentes", l.map((s) => html`<details class="faq"><summary>${s.t}</summary>${textoHtml(s.c)}</details>`), {
    datos: { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: l.map((s) => ({ "@type": "Question", name: s.t, acceptedAnswer: { "@type": "Answer", text: s.c } })) },
  });
};
export const pagos = (c: C, cfg: Config) => simple(c, cfg, "Medios de pago", medios(cfg, mpActivo(c.env)));
export const envios = (c: C, cfg: Config, l: Envio[]) => simple(c, cfg, "Envíos", html`${l.length
  ? html`<table class="specs">${l.map((e) => html`<tr><th scope="row">${e.nombre}</th><td>${e.costo ? pesos(e.costo) : "Sin costo"}${e.gratis_desde !== null && e.costo > 0 && `. Gratis desde ${pesos(e.gratis_desde)}`}${e.provincias.length > 0 && html`<br>Disponible en ${e.provincias.join(", ")}`}${e.detalle && html`<br>${e.detalle}`}</td></tr>`)}</table>`
  : html`<p>Estamos terminando de configurar las opciones de entrega.</p>`}${textoHtml(cfg.textos.envios)}`);
export const legal = (c: C, cfg: Config, t: string, texto: string) => simple(c, cfg, t, textoHtml(texto));

export function contacto(c: C, cfg: Config) {
  const k = cfg.contacto;
  const f = (t: string, v: unknown) => v && html`<tr><th scope="row">${t}</th><td>${v}</td></tr>`;
  return simple(c, cfg, "Contacto", html`<p>Escribinos si tenés dudas sobre un producto o sobre tu pedido.</p><table class="specs">
    ${f("WhatsApp", k.whatsapp && html`<a href="${wsp(cfg, "Hola, tengo una consulta.")}" target="_blank" rel="noopener">+${k.whatsapp}</a>`)}
    ${f("Correo", k.email && html`<a href="mailto:${k.email}">${k.email}</a>`)}${f("Teléfono", k.telefono)}
    ${f("Instagram", k.instagram && html`<a href="${k.instagram}" target="_blank" rel="noopener">${k.instagram.replace(/^https?:\/\/(www\.)?/, "")}</a>`)}
    ${f("Dirección", [k.direccion, k.ciudad].filter(Boolean).join(", "))}${f("Horario", k.horario)}${f("Razón social", cfg.legal.razon_social)}${f("CUIT", cfg.legal.cuit)}</table>`);
}

const formulario = (c: C, destino: string, campos: Crudo, boton: string) => html`<form class="simple" data-enviar="${destino}">${campos}${trampa}${turnstile(c)}<p class="error" role="alert" data-error hidden></p><button class="btn btn--compra">${boton}</button></form>`;

export const seguimiento = (c: C, cfg: Config) => simple(c, cfg, "Seguí tu pedido", html`<p>Para cuidar tus datos, el estado se consulta con el enlace personal que te enviamos por correo. Si no lo encontrás, te lo mandamos de nuevo.</p>
  ${formulario(c, "/api/enlace", html`<label class="campo"><span>Número de pedido</span><input name="numero" required placeholder="#0001" maxlength="12"></label><label class="campo"><span>Correo que usaste en la compra</span><input name="email" type="email" autocomplete="email" required maxlength="160"></label>`, "Enviarme el enlace")}`);

export const arrepentimiento = (c: C, cfg: Config) => simple(c, cfg, "Botón de arrepentimiento", html`<p>Tenés 10 días corridos desde que recibís el producto para cancelar la compra, sin explicaciones y sin costo. Completá estos datos y en el momento te damos un código de trámite.</p>
  ${formulario(c, "/api/arrepentimiento", html`<label class="campo"><span>Nombre y apellido</span><input name="nombre" autocomplete="name" required maxlength="120"></label><label class="campo"><span>Correo electrónico</span><input name="email" type="email" autocomplete="email" required maxlength="160"></label><label class="campo"><span>Número de pedido <small>(si lo tenés)</small></span><input name="pedido" maxlength="20"></label><label class="campo"><span>Comentario <small>(opcional)</small></span><textarea name="motivo" rows="2" maxlength="500"></textarea></label>`, "Enviar solicitud")}`);

export const mensaje = (c: C, cfg: Config, t: string, d: string) => simple(c, cfg, t, html`<p>${d}</p><p><a class="btn btn--linea" href="/">Volver a la tienda</a></p>`, { noindex: true });
