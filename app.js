/* =========================================================
   app.js — arma la página a partir de datos.js
   (no hace falta tocarlo para agregar productos)
   ========================================================= */

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const formatoPrecio = new Intl.NumberFormat("es-AR", {
  style: "currency", currency: NEGOCIO.moneda, maximumFractionDigits: 0,
});

// Link de WhatsApp con mensaje listo
const linkWsp = (mensaje) =>
  `https://wa.me/${NEGOCIO.whatsapp}?text=${encodeURIComponent(mensaje)}`;

// Imagen de reemplazo si todavía no subiste la foto
const FOTO_FALTANTE = "data:image/svg+xml," + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">
     <rect width="400" height="400" fill="#eef1f4"/>
     <g fill="none" stroke="#a7b0bb" stroke-width="10" stroke-linejoin="round">
       <rect x="120" y="140" width="160" height="120" rx="14"/>
       <circle cx="200" cy="200" r="32"/>
       <path d="M160 140l14-22h52l14 22"/>
     </g>
   </svg>`);

const escapar = (t) => String(t).replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ---------- Datos del negocio en la página ---------- */
function cargarNegocio() {
  document.title = `${NEGOCIO.nombre} · Compra y venta`;
  $$(".js-nombre").forEach((el) => (el.textContent = NEGOCIO.nombre));
  $$(".js-eslogan").forEach((el) => (el.textContent = NEGOCIO.eslogan));
  $$(".js-ciudad").forEach((el) => (el.textContent = NEGOCIO.ciudad));
  $$(".js-horario").forEach((el) => (el.textContent = NEGOCIO.horario));
  $$(".js-email").forEach((el) => { el.textContent = NEGOCIO.email; el.href = `mailto:${NEGOCIO.email}`; });
  $$(".js-instagram").forEach((el) => (el.href = NEGOCIO.instagram));
  $$(".js-ml-tienda").forEach((el) => (el.href = NEGOCIO.mercadoLibreTienda));
  $$(".js-wsp-general").forEach((el) =>
    (el.href = linkWsp(`¡Hola ${NEGOCIO.nombre}! Quería hacerles una consulta.`)));
  $("#anio").textContent = new Date().getFullYear();
}

/* ---------- Catálogo ---------- */
let categoriaActual = "Todos";
let textoBusqueda = "";

function tarjeta(p) {
  const msg = `¡Hola! Me interesa *${p.nombre}* (${formatoPrecio.format(p.precio)}). ¿Sigue disponible?`;
  const botonML = p.mercadoLibre
    ? `<a class="btn btn--ml btn--chico" href="${escapar(p.mercadoLibre)}" target="_blank" rel="noopener">Mercado Libre</a>`
    : "";
  const botonCarrito = NEGOCIO.carritoActivo && !p.vendido
    ? `<button class="btn btn--borde btn--chico" data-agregar="${p.id}">Agregar al carrito</button>`
    : "";
  const acciones = p.vendido
    ? `<a class="btn btn--borde btn--chico" href="${linkWsp(`¡Hola! Vi que vendieron ${p.nombre}. ¿Les va a entrar otro?`)}" target="_blank" rel="noopener">Avisame si entra</a>`
    : `<a class="btn btn--wsp btn--chico" href="${linkWsp(msg)}" target="_blank" rel="noopener">💬 Consultar</a>${botonML}${botonCarrito}`;

  return `
    <article class="card ${p.vendido ? "card--vendido" : ""}">
      <div class="card__foto">
        <img src="${escapar(p.imagen)}" alt="${escapar(p.nombre)}" loading="lazy" width="400" height="400"
             onerror="this.onerror=null;this.src=FOTO_FALTANTE">
        <span class="etiqueta">${escapar(p.estado)}</span>
        ${p.vendido ? '<span class="sello-vendido">VENDIDO</span>' : ""}
      </div>
      <div class="card__cuerpo">
        <h3 class="card__nombre">${escapar(p.nombre)}</h3>
        <p class="card__desc">${escapar(p.descripcion)}</p>
        <p class="card__precio">${formatoPrecio.format(p.precio)}</p>
      </div>
      <div class="card__acciones">${acciones}</div>
    </article>`;
}

function mostrarProductos() {
  const t = textoBusqueda.toLowerCase();
  const lista = PRODUCTOS
    .filter((p) => categoriaActual === "Todos" || p.categoria === categoriaActual)
    .filter((p) => (p.nombre + " " + p.descripcion).toLowerCase().includes(t))
    .sort((a, b) => a.vendido - b.vendido); // los vendidos al final

  $("#grilla").innerHTML = lista.map(tarjeta).join("");
  $("#vacio").hidden = lista.length > 0;
}

function armarCategorias() {
  const cats = ["Todos", ...new Set(PRODUCTOS.map((p) => p.categoria))];
  $("#categorias").innerHTML = cats
    .map((c) => `<button class="chip ${c === categoriaActual ? "activo" : ""}" data-cat="${escapar(c)}">${escapar(c)}</button>`)
    .join("");
}

$("#categorias").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-cat]");
  if (!btn) return;
  categoriaActual = btn.dataset.cat;
  armarCategorias();
  mostrarProductos();
});

$("#buscador").addEventListener("input", (e) => {
  textoBusqueda = e.target.value;
  mostrarProductos();
});

/* ---------- Formulario "Vendé" → WhatsApp ---------- */
$("#formVender").addEventListener("submit", (e) => {
  e.preventDefault();
  const d = new FormData(e.target);
  const msg =
    `¡Hola ${NEGOCIO.nombre}! Quiero vender algo.\n` +
    `• Nombre: ${d.get("nombre")}\n` +
    `• Producto: ${d.get("producto")}\n` +
    (d.get("detalle") ? `• Detalles: ${d.get("detalle")}\n` : "") +
    (d.get("precio") ? `• Precio pretendido: ${d.get("precio")}\n` : "");
  window.open(linkWsp(msg), "_blank");
});

/* ---------- Carrito (solo si está activado) ---------- */
function prepararCarrito() {
  if (!NEGOCIO.carritoActivo) return;
  const btn = $("#carritoBtn");
  btn.hidden = false;
  const actualizar = () => ($("#carritoCantidad").textContent = Carrito.cantidad());
  actualizar();
  document.addEventListener("carrito:cambio", actualizar);
  $("#grilla").addEventListener("click", (e) => {
    const b = e.target.closest("[data-agregar]");
    if (b) Carrito.agregar(Number(b.dataset.agregar));
  });
  btn.addEventListener("click", () => Carrito.pagar()); // FUTURO: abrir panel del carrito
}

/* ---------- Inicio ---------- */
cargarNegocio();
armarCategorias();
mostrarProductos();
prepararCarrito();
