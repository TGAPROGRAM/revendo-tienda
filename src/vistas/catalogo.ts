import { categorias, costoEnvio, type Producto } from "../catalogo";
import { mpActivo, type Config } from "../config";
import type { Envio } from "../tipos";
import { fecha, html, jsonHtml, pesos, textoHtml } from "../util";
import { estrellas, foto, ic, medios, pagina, type C } from "./marco";

const sinFoto = html`<span class="sinfoto">${ic("foto", 44)}</span>`;
/** "Desde" cuando las variantes tienen precios distintos. */
const desde = (p: Producto) => p.variantes.reduce((a, b) => (b.precio < a.precio ? b : a), p.variantes[0]);
const varias = (p: Producto) => new Set(p.variantes.map((v) => v.precio)).size > 1;

function precio(p: Producto) {
  const v = desde(p);
  return html`<div class="precio">${p.oferta > 0 && html`<s>${pesos(v.precio_lista)}</s>`}<p>${varias(p) && html`<small>Desde</small> `}<b>${pesos(v.precio)}</b>${p.oferta > 0 && html` <span class="oferta">${p.oferta}% de descuento</span>`}</p></div>`;
}
const calif = (p: Producto) => p.opiniones > 0 && html`<p class="calif">${estrellas(p.puntaje)} <span>(${p.opiniones})</span></p>`;

/** Primer párrafo de la descripción. */
function intro(p: Producto) {
  const t = p.descripcion.split(/\n\s*\n/)[0].replace(/^(## |- )/gm, "");
  return t.length > 260 ? t.slice(0, 259).trimEnd() + "…" : t;
}

function tarjeta(p: Producto, grande: boolean, i: number) {
  const img = p.imagenes[0];
  const unica = p.variantes.length === 1;
  return html`<article class="tarj ${grande && "tarj--g"} ${!p.stock && "agotado"}">
  <a class="tarj__f" href="/producto/${p.slug}" tabindex="-1" aria-hidden="true">${img
    ? html`<img src="${foto(img.id, !grande)}" ${!grande && html`srcset="${foto(img.id, true)} 480w, ${foto(img.id)} 1200w" sizes="(max-width:700px) 50vw, 280px"`} alt="" width="${img.ancho || 800}" height="${img.alto || 800}" ${i < 2 ? html`fetchpriority="high"` : html`loading="lazy"`}>`
    : sinFoto}${!p.stock && html`<span class="sello">Agotado</span>`}</a>
  <div class="tarj__c"><h2><a href="/producto/${p.slug}">${p.nombre}</a></h2>${calif(p)}
  ${grande && p.descripcion && html`<p class="tarj__d">${intro(p)}</p>`}
  ${precio(p)}
  ${p.stock ? html`<p class="dispo">${ic("escudo", 16)} Disponible</p>` : html`<p class="nodispo">Sin stock por el momento</p>`}
  ${p.stock > 0 && html`<div class="tarj__b">${unica
    ? html`${grande && html`<a class="btn btn--compra" href="/checkout?v=${p.variantes[0].id}&c=1">Comprar ahora</a>`}<button type="button" class="btn ${grande ? "btn--linea" : "btn--compra"}" data-agregar="${p.variantes[0].id}">Agregar al carrito</button>`
    : html`<a class="btn btn--compra" href="/producto/${p.slug}">Elegir opciones</a>`}</div>`}
  </div></article>`;
}

/** Con uno o dos productos las tarjetas ocupan todo el ancho; desde tres, grilla. */
const grilla = (l: Producto[]) => html`<div class="grilla ${l.length <= 2 && `grilla--${l.length}`}">${l.map((p, i) => tarjeta(p, l.length <= 2, i))}</div>`;

export function inicio(c: C, cfg: Config, l: Producto[]) {
  const o = new URL(c.req.url).origin;
  return pagina(c, cfg, {
    titulo: "NEXO", canonico: "/", categorias: categorias(l),
    datos: { "@context": "https://schema.org", "@type": "OnlineStore", name: "NEXO", url: o, logo: `${o}/img/icono-512.png`, ...(cfg.contacto.email ? { email: cfg.contacto.email } : {}) },
    cuerpo: html`<div class="ancho seccion">${l.length
      ? html`<h1 class="${l.length <= 2 ? "oculto" : "tit"}">Nuestros productos</h1>${grilla(l)}`
      : html`<div class="panel vacio"><h1>Estamos preparando el catálogo</h1><p>Volvé en unos días para ver los productos.</p></div>`}
      ${l.length > 0 && html`<div class="info2">
        <section class="panel"><h2>${ic("tarjeta")} Cómo pagar</h2>${medios(cfg, mpActivo(c.env))}</section>
        <section class="panel"><h2>${ic("caja")} Cómo seguís tu compra</h2><ol class="pasos"><li>Confirmás el pedido sin crear una cuenta.</li><li>Te llega un correo con el resumen y tu enlace personal.</li><li>Te avisamos cada vez que cambia el estado de la entrega.</li></ol><a class="mas" href="/envios">Ver opciones de entrega</a></section>
      </div>`}</div>`,
  });
}

export function resultados(c: C, cfg: Config, todos: Producto[], l: Producto[], q: string, cat: string) {
  return pagina(c, cfg, {
    titulo: cat || (q ? `Resultados de “${q}”` : "Productos"), noindex: !!q, q, categorias: categorias(todos),
    canonico: cat ? `/buscar?categoria=${encodeURIComponent(cat)}` : "/buscar",
    cuerpo: html`<div class="ancho seccion"><h1 class="tit">${cat || (q ? `Resultados de “${q}”` : "Productos")}</h1>
      ${l.length ? grilla(l) : html`<div class="panel vacio"><p>No encontramos productos con esa búsqueda. Probá con otra palabra.</p><a class="btn btn--linea" href="/">Ver todos los productos</a></div>`}</div>`,
  });
}

export interface Opinion { autor: string; puntaje: number; texto: string; creado: number }

export function producto(c: C, cfg: Config, p: Producto, envios: Envio[], ops: Opinion[]) {
  // Con varias zonas alcanza con el costo más bajo de cada modalidad; el detalle está en /envios.
  const modos = ([["domicilio", "Envío a domicilio"], ["sucursal", "Envío a sucursal"]] as const).map(([tipo, t]) => ({ tipo, t, l: envios.filter((e) => e.tipo === tipo) })).filter((m) => m.l.length > 1);
  const o = new URL(c.req.url).origin;
  const sel = p.variantes.find((v) => v.stock > 0) ?? p.variantes[0];
  const multi = p.variantes.length > 1;
  const resumen = p.descripcion.replace(/^(## |- )/gm, "").replace(/\s+/g, " ").slice(0, 155) || `Comprá ${p.nombre} en NEXO.`;
  const n = p.imagenes.length;
  return pagina(c, cfg, {
    titulo: p.nombre, desc: resumen, tipo: "product", imagen: p.imagenes[0] && foto(p.imagenes[0].id), js: ["producto"],
    datos: {
      "@context": "https://schema.org", "@type": "Product", name: p.nombre, description: resumen, image: p.imagenes.map((i) => o + foto(i.id)),
      offers: p.variantes.map((v) => ({ "@type": "Offer", ...(v.nombre ? { name: v.nombre } : {}), price: (v.precio / 100).toFixed(2), priceCurrency: "ARS", availability: `https://schema.org/${v.stock ? "InStock" : "OutOfStock"}`, url: `${o}/producto/${p.slug}` })),
      ...(p.opiniones ? { aggregateRating: { "@type": "AggregateRating", ratingValue: p.puntaje.toFixed(1), reviewCount: p.opiniones } } : {}),
    },
    cuerpo: html`<div class="ancho seccion">
    <nav class="migas" aria-label="Estás en"><a href="/">Inicio</a>${p.categoria && html` <span>/</span> <a href="/buscar?categoria=${encodeURIComponent(p.categoria)}">${p.categoria}</a>`}</nav>
    <div class="ficha panel">
      <section class="gal" aria-label="Fotos del producto">
        ${n ? html`<div class="gal__v" data-visor tabindex="0">${p.imagenes.map((i, k) => html`<button type="button" class="gal__i" data-ampliar="${k}" aria-label="Ampliar foto ${k + 1} de ${n}"><img src="${foto(i.id)}" alt="${p.nombre}${n > 1 && `, foto ${k + 1}`}" width="${i.ancho || 800}" height="${i.alto || 800}" ${k ? html`loading="lazy"` : html`fetchpriority="high"`}></button>`)}</div>
        ${n > 1 && html`<div class="gal__m">${p.imagenes.map((i, k) => html`<button type="button" data-ir="${k}" aria-label="Ver foto ${k + 1}" ${!k && html`aria-current="true"`}><img src="${foto(i.id, true)}" alt="" width="72" height="72"></button>`)}</div>`}`
        : html`<div class="gal__v">${sinFoto}</div>`}
      </section>
      <section class="compra">
        <h1>${p.nombre}</h1>
        ${p.opiniones > 0 && html`<a class="calif" href="#opiniones">${estrellas(p.puntaje)} <span>${p.puntaje.toLocaleString("es-AR", { maximumFractionDigits: 1 })} (${p.opiniones} ${p.opiniones === 1 ? "opinión" : "opiniones"})</span></a>`}
        <div class="precio precio--g">${p.oferta > 0 && html`<s data-lista>${pesos(sel.precio_lista)}</s>`}<p><b data-precio>${pesos(sel.precio)}</b>${p.oferta > 0 && html` <span class="oferta">${p.oferta}% de descuento</span>`}</p></div>
        ${p.oferta > 0 && p.descuento_hasta && html`<p class="chico">Descuento válido hasta el ${fecha(p.descuento_hasta)}.</p>`}
        ${multi && html`<fieldset class="vars"><legend>Elegí una opción</legend>${p.variantes.map((v) => html`<label><input type="radio" name="v" value="${v.id}" ${v.id === sel.id && html`checked`}><span>${v.nombre}${!v.stock && html` <small>(agotado)</small>`}</span></label>`)}</fieldset>`}
        <p data-stock class="${sel.stock ? "dispo" : "nodispo"}">${sel.stock ? `Stock disponible: ${sel.stock} ${sel.stock === 1 ? "unidad" : "unidades"}` : "Agotado"}</p>
        <div data-comprar ${!sel.stock && html`hidden`}>
          <div class="cant"><span id="cant-t">Cantidad</span><div class="paso" role="group" aria-labelledby="cant-t"><button type="button" data-menos aria-label="Quitar una unidad">−</button><input data-cant inputmode="numeric" value="1" aria-labelledby="cant-t" maxlength="2"><button type="button" data-mas aria-label="Sumar una unidad">+</button></div></div>
          <button type="button" class="btn btn--compra btn--ancho" data-ya>Comprar ahora</button>
          <button type="button" class="btn btn--linea btn--ancho" data-al-carrito>Agregar al carrito</button>
          <p class="segura">${ic("escudo", 22)} <b>Compra segura</b></p>
        </div>
        <div class="compra__i"><h2>${ic("camion", 20)} Entrega</h2>${envios.length
          ? html`<ul>${modos.map((m) => html`<li><b>${m.t}</b>: ${m.l.some((e) => costoEnvio(e, 0)) ? `desde ${pesos(Math.min(...m.l.map((e) => costoEnvio(e, 0))))}, según tu provincia` : "sin costo"}</li>`)}${modos.length > 0 && html`<li><a href="/envios">Ver costos por provincia</a></li>`}${envios.filter((e) => !modos.some((m) => m.tipo === e.tipo)).map((e) => html`<li><b>${e.nombre}</b>: ${costoEnvio(e, 0) ? pesos(e.costo) : "sin costo"}${e.gratis_desde !== null && e.costo > 0 && `, gratis desde ${pesos(e.gratis_desde)}`}${e.provincias.length > 0 && `. Llega a ${e.provincias.join(", ")}`}</li>`)}</ul>`
          : html`<p>Estamos terminando de configurar las opciones de entrega.</p>`}</div>
        <div class="compra__i"><h2>${ic("tarjeta", 20)} Medios de pago</h2>${medios(cfg, mpActivo(c.env))}</div>
      </section>
    </div>
    ${p.descripcion && html`<section class="panel texto"><h2>Descripción</h2>${textoHtml(p.descripcion)}</section>`}
    ${p.specs.length > 0 && html`<section class="panel"><h2>Características</h2><table class="specs">${p.specs.map(([a, b]) => html`<tr><th scope="row">${a}</th><td>${b}</td></tr>`)}</table></section>`}
    <section class="panel" id="opiniones"><h2>Opiniones de compradores</h2>${ops.length
      ? html`<ul class="ops">${ops.map((x) => html`<li>${estrellas(x.puntaje)}<p>${x.texto}</p><small>${x.autor} · ${fecha(x.creado).slice(0, 10)} · Compra verificada</small></li>`)}</ul>`
      : html`<p class="suave">Este producto todavía no tiene opiniones. Solo pueden opinar quienes lo compraron y recibieron.</p>`}</section>
    </div>
    <script type="application/json" id="variantes">${jsonHtml(p.variantes.map((v) => ({ id: v.id, precio: pesos(v.precio), lista: pesos(v.precio_lista), stock: v.stock })))}</script>
    ${n > 0 && html`<dialog class="lupa" aria-label="Fotos ampliadas"><button type="button" class="redondo lupa__x" data-cerrar aria-label="Cerrar">${ic("cerrar")}</button><img alt="">
      ${n > 1 && html`<button type="button" class="redondo lupa__a" data-paso="-1" aria-label="Foto anterior">${ic("izq")}</button><button type="button" class="redondo lupa__s" data-paso="1" aria-label="Foto siguiente">${ic("der")}</button>`}</dialog>`}`,
  });
}
