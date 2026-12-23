import type { Context } from "hono";
import { bancoActivo, type Config } from "../config";
import type { Env } from "../tipos";
import { Crudo, crudo, html, jsonHtml } from "../util";

export type C = Context<{ Bindings: Env }>;

/* ---------- Íconos de línea (24×24) ---------- */
const TRAZOS: Record<string, string> = {
  escudo: '<path d="M12 3l7.5 2.8v5.4c0 4.6-3 8.3-7.5 9.8-4.5-1.5-7.5-5.2-7.5-9.8V5.800z"/><path d="M8.6 12l2.4 2.4 4.4-4.8"/>',
  tarjeta: '<rect x="3" y="5.5" width="18" height="13" rx="2.2"/><path d="M3 10h18M7 14.800h3.5"/>',
  camion: '<path d="M3 6.500h10.500v10H3zM13.5 10h4l3.5 3.500v3h-7.5"/><circle cx="7.5" cy="17.5" r="1.9"/><circle cx="17" cy="17.5" r="1.9"/>',
  caja: '<path d="M12 3l8 4.300v9.400L12 21l-8-4.300V7.300z"/><path d="M4.2 7.400L12 11.700l7.8-4.300M12 11.700V21"/>',
  charla: '<path d="M4 5.500h16v11h-8.500L7 20.200v-3.700H4z"/><path d="M8 9.500h8M8 12.700h5"/>',
  carrito: '<path d="M2.8 4h2.600l2.3 11h10.200l2.1-8H6.3"/><circle cx="9" cy="19" r="1.5"/><circle cx="16.7" cy="19" r="1.5"/>',
  lupa: '<circle cx="10.8" cy="10.8" r="6.3"/><path d="M15.5 15.500L20.5 20.5"/>',
  cerrar: '<path d="M6 6l12 12M18 6L6 18"/>',
  izq: '<path d="M14.5 5.500L8 12l6.5 6.5"/>',
  der: '<path d="M9.5 5.500L16 12l-6.5 6.5"/>',
  copiar: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2"/><path d="M15.5 8.500V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.500a2 2 0 0 0 2 2h2.5"/>',
  banco: '<path d="M3.5 9.500L12 4.500l8.5 5zM5.5 9.500v7.500M10 9.500v7.500M14 9.500v7.500M18.5 9.500v7.500M3.5 19.500h17"/>',
  clip: '<path d="M19.5 11.500l-7.8 7.800a4.7 4.7 0 0 1-6.7-6.700l8-8a3.2 3.2 0 0 1 4.5 4.500l-7.9 7.900a1.6 1.6 0 0 1-2.3-2.300l7.2-7.2"/>',
  foto: '<rect x="3.5" y="5" width="17" height="14" rx="2.2"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4.3 3 2.5 3.7-3.7 4.3 4"/>',
};
export const ic = (n: string, t = 24) =>
  crudo(`<svg class="ic" width="${t}" height="${t}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TRAZOS[n]}</svg>`);

const logoWsp = crudo(`<svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/></svg>`);

/** Isotipo: una N hecha con dos puntos unidos por un trazo continuo. */
export const logo = crudo(`<svg class="logo" viewBox="0 0 132 36" role="img" aria-label="NEXO"><rect width="36" height="36" rx="9" fill="#FFD600"/><path d="M11 26V11.500L25 24.500V10" fill="none" stroke="#153B73" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M48 26V10.500L59 25.500V10"/><path d="M80 10H69.500V26H80M69.5 18H78"/><path d="M88 10L100 26M100 10L88 26"/><rect x="108" y="10" width="18" height="16" rx="7.5"/></g></svg>`);

export const estrellas = (n: number) => html`<span class="estrellas" role="img" aria-label="${n.toLocaleString("es-AR", { maximumFractionDigits: 1 })} de 5 estrellas" style="--n:${n}"></span>`;
export const foto = (id: string, chica = false) => `/foto/${id}${chica ? "?m" : ""}`;

export const wsp = (cfg: Config, texto = "") => `https://wa.me/${cfg.contacto.whatsapp}${texto && `?text=${encodeURIComponent(texto)}`}`;

/** Medios realmente habilitados, con los logos oficiales que informa Mercado Pago. */
export function medios(cfg: Config, mp: boolean) {
  const grupos: [string, string[]][] = [["Tarjetas de crédito", ["credit_card"]], ["Tarjetas de débito y prepagas", ["debit_card", "prepaid_card"]], ["Efectivo", ["ticket", "atm"]]];
  const banco = bancoActivo(cfg);
  if (!mp && !banco) return html`<p>Estamos terminando de configurar los medios de pago.</p>`;
  return html`${mp && html`<div class="medios"><p><b>Mercado Pago</b>: pagás dentro de la tienda con los medios habilitados.</p>
    ${grupos.map(([t, tipos]) => {
      const l = cfg.mp_medios.lista.filter((m) => tipos.includes(m.tipo));
      return l.length > 0 && html`<p class="medios__t">${t}</p><ul class="medios__l">${l.map((m) => html`<li><img src="${m.logo}" alt="${m.nombre}" title="${m.nombre}" loading="lazy" height="22"></li>`)}</ul>`;
    })}</div>`}
    ${banco && html`<div class="medios"><p>${ic("banco", 20)} <b>Transferencia bancaria</b>: te mostramos los datos al confirmar el pedido.</p></div>`}`;
}

interface Opc { titulo: string; desc?: string; imagen?: string; cuerpo: Crudo; js?: string[]; limpio?: boolean; noindex?: boolean; canonico?: string; datos?: object; categorias?: string[]; q?: string; tipo?: string }

export function pagina(c: C, cfg: Config, o: Opc) {
  const u = new URL(c.req.url);
  const v = (c.env.VERSION?.id ?? "").slice(0, 8);
  const canonico = u.origin + (o.canonico ?? u.pathname);
  const desc = o.desc ?? cfg.tienda.descripcion;
  const titulo = o.titulo === "NEXO" ? "NEXO | Tienda online" : `${o.titulo} | NEXO`;
  const ct = cfg.contacto;
  const h = html`<!doctype html>
<html lang="es-AR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${titulo}</title>
<meta name="description" content="${desc}">
${o.noindex ? html`<meta name="robots" content="noindex">` : html`<link rel="canonical" href="${canonico}">`}
<meta name="theme-color" content="#153B73">
<meta property="og:site_name" content="NEXO"><meta property="og:locale" content="es_AR">
<meta property="og:type" content="${o.tipo ?? "website"}"><meta property="og:title" content="${titulo}">
<meta property="og:description" content="${desc}">${!o.noindex && html`<meta property="og:url" content="${canonico}">`}
<meta property="og:image" content="${u.origin}${o.imagen ?? "/img/compartir.png"}"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="icon" href="/favicon.ico" sizes="32x32"><link rel="apple-touch-icon" href="/img/icono-180.png">
<link rel="preload" href="/fonts/figtree.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/css/tienda.css?v=${v}">
<script src="/js/tienda.js?v=${v}" defer></script>
${o.js?.map((j) => html`<script src="/js/${j}.js?v=${v}" defer></script>`)}
${o.datos && html`<script type="application/ld+json">${jsonHtml(o.datos)}</script>`}
</head>
<body>
<a class="saltar" href="#contenido">Ir al contenido</a>
<header class="cab"><div class="ancho cab__f">
  <a class="cab__logo" href="/">${logo}</a>
  ${o.limpio ? html`<p class="cab__seguro">${ic("escudo", 20)} Compra segura</p>` : html`
  <form class="busca" action="/buscar" role="search"><input type="search" name="q" value="${o.q ?? ""}" placeholder="Buscá en la tienda" aria-label="Buscar productos" maxlength="80"><button aria-label="Buscar">${ic("lupa", 20)}</button></form>
  <a class="cab__link" href="/seguimiento">Seguí tu pedido</a>
  <button class="cab__carro" type="button" data-abrir-carrito aria-label="Abrir carrito">${ic("carrito", 26)}<span class="cab__n" data-cuenta hidden></span></button>`}
</div>
${!!o.categorias?.length && html`<nav class="cats ancho" aria-label="Categorías">${o.categorias.map((x) => html`<a href="/buscar?categoria=${encodeURIComponent(x)}">${x}</a>`)}</nav>`}
</header>
${!o.limpio && html`<nav class="franja" aria-label="Información de compra"><ul class="ancho">
  <li><a href="/preguntas-frecuentes">${ic("escudo")}<span>Compra segura</span></a></li>
  <li><a href="/medios-de-pago">${ic("tarjeta")}<span>Medios de pago</span></a></li>
  <li><a href="/envios">${ic("camion")}<span>Información de envío</span></a></li>
  <li><a href="/seguimiento">${ic("caja")}<span>Seguimiento de pedidos</span></a></li>
  <li><a href="/contacto">${ic("charla")}<span>Atención personalizada</span></a></li>
</ul></nav>`}
<main id="contenido">${o.cuerpo}</main>
<footer class="pie"><div class="ancho pie__g">
  <div class="pie__marca">${logo}<p>${cfg.tienda.descripcion}</p></div>
  <nav aria-label="Ayuda"><h2>Ayuda</h2><a href="/preguntas-frecuentes">Preguntas frecuentes</a><a href="/seguimiento">Seguí tu pedido</a><a href="/medios-de-pago">Medios de pago</a><a href="/envios">Envíos</a><a href="/cambios-y-devoluciones">Cambios y devoluciones</a></nav>
  <nav aria-label="Legales"><h2>Legales</h2><a href="/terminos">Términos y condiciones</a><a href="/privacidad">Política de privacidad</a><a href="https://www.argentina.gob.ar/produccion/defensadelconsumidor/formulario" rel="noopener" target="_blank">Defensa del Consumidor</a></nav>
  <div><h2>Contacto</h2>${datosContacto(cfg)}</div>
</div>
<div class="ancho pie__b"><a class="arrepentimiento" href="/arrepentimiento">Botón de arrepentimiento</a>
<p>© ${new Date().getFullYear()} NEXO${cfg.legal.razon_social && ` · ${cfg.legal.razon_social}`}${cfg.legal.cuit && ` · CUIT ${cfg.legal.cuit}`}${cfg.legal.domicilio && ` · ${cfg.legal.domicilio}`}</p></div></footer>
${!o.limpio && html`<dialog class="cajon" id="carrito" aria-labelledby="carrito-t"><div class="cajon__c">
  <div class="cajon__h"><h2 id="carrito-t">Tu carrito</h2><button type="button" class="redondo" data-cerrar aria-label="Cerrar carrito">${ic("cerrar", 22)}</button></div>
  <div class="cajon__l" data-lineas></div><div class="cajon__p" data-pie hidden></div></div></dialog>`}
${!o.limpio && ct.whatsapp && html`<a class="burbuja" href="${wsp(cfg, o.tipo === "product" ? `Hola, tengo una consulta sobre ${o.titulo}.` : "Hola, tengo una consulta.")}" target="_blank" rel="noopener" aria-label="Escribinos por WhatsApp" title="Escribinos por WhatsApp">${logoWsp}</a>`}
<div class="tostada" role="status" aria-live="polite"></div>
</body></html>`;
  return c.html(h.s);

  function datosContacto(cfg: Config) {
    const l = [
      ct.whatsapp && html`<a href="${wsp(cfg)}" rel="noopener" target="_blank">WhatsApp</a>`,
      ct.email && html`<a href="mailto:${ct.email}">${ct.email}</a>`,
      ct.telefono && html`<a href="tel:${ct.telefono.replace(/[^\d+]/g, "")}">${ct.telefono}</a>`,
      ct.instagram && html`<a href="${ct.instagram}" rel="noopener" target="_blank">Instagram</a>`,
      (ct.direccion || ct.ciudad) && html`<p>${[ct.direccion, ct.ciudad].filter(Boolean).join(", ")}</p>`,
      ct.horario && html`<p>${ct.horario}</p>`,
    ];
    return l;
  }
}
