/* Carrito, cajón lateral y formularios simples. Se carga en todas las páginas. */
(() => {
  const CLAVE = "nexo_carrito";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const pesos = (c) => "$ " + (c / 100).toLocaleString("es-AR", c % 100 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 });

  /** Llama al servidor y devuelve los datos, o lanza un error con un mensaje para mostrar. */
  async function api(url, o = {}) {
    let r;
    try {
      r = await fetch(url, o.body && !(o.body instanceof Blob) ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(o.body) } : { method: o.body ? "POST" : "GET", ...o });
    } catch { throw Object.assign(new Error("No hay conexión. Revisá tu internet y probá de nuevo."), { red: true }); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || "Tuvimos un problema. Probá de nuevo en unos minutos."), d, { status: r.status });
    return d;
  }

  let reloj;
  function avisar(t) {
    const el = $(".tostada");
    el.textContent = t;
    el.classList.add("ver");
    clearTimeout(reloj);
    reloj = setTimeout(() => el.classList.remove("ver"), 3200);
  }

  /* ---------- Datos del carrito: solo ids y cantidades ---------- */
  function leer() {
    try {
      const x = JSON.parse(localStorage.getItem(CLAVE));
      return Array.isArray(x) ? x.filter((i) => Number.isInteger(i?.v) && Number.isInteger(i?.c) && i.c > 0) : [];
    } catch { return []; }
  }
  function guardar(l) {
    try { localStorage.setItem(CLAVE, JSON.stringify(l)); } catch { avisar("Tu navegador no permite guardar el carrito."); }
    contar();
  }
  function contar() {
    const n = leer().reduce((s, i) => s + i.c, 0), el = $("[data-cuenta]");
    if (!el) return;
    el.textContent = n > 99 ? "99+" : n;
    el.hidden = !n;
    el.parentElement.setAttribute("aria-label", n ? `Abrir carrito, ${n} ${n === 1 ? "producto" : "productos"}` : "Abrir carrito");
  }
  function poner(v, c) {
    const l = leer(), i = l.find((x) => x.v === v);
    if (c <= 0) return guardar(l.filter((x) => x.v !== v));
    if (i) i.c = c; else l.push({ v, c });
    guardar(l);
  }
  const cotizar = (items) => (items.length ? api("/api/carrito", { body: { items } }).then((r) => r.lineas) : Promise.resolve([]));

  async function agregar(v, c = 1) {
    const ya = leer().find((x) => x.v === v)?.c ?? 0;
    const [l] = await cotizar([{ v, c: ya + c }]);
    if (!l || !l.stock) return avisar("Ese producto se agotó.");
    if (ya >= l.stock) avisar(`Ya tenés en el carrito las ${l.stock} unidades disponibles.`);
    poner(v, Math.min(ya + c, l.stock, 50));
    await abrir();
  }

  /* ---------- Cajón lateral ---------- */
  const caja = $("#carrito");
  async function abrir() {
    if (!caja) return;
    if (!caja.open) caja.showModal();
    await dibujar();
  }
  function cerrar(d) {
    if (!d.open) return;
    d.classList.add("saliendo");
    const fin = () => { d.classList.remove("saliendo"); d.close(); };
    matchMedia("(prefers-reduced-motion: reduce)").matches ? fin() : setTimeout(fin, 220);
  }
  let vuelta = 0;
  async function dibujar() {
    const n = ++vuelta, cont = $("[data-lineas]", caja), pie = $("[data-pie]", caja), guardados = leer();
    if (!cont.children.length) cont.innerHTML = '<p class="suave">Cargando…</p>';
    let l;
    try { l = await cotizar(guardados); } catch (e) { cont.innerHTML = `<p class="error">${esc(e.message)}</p>`; return; }
    if (n !== vuelta) return; // llegó una actualización más nueva
    // Ajusta lo guardado a lo que realmente se puede comprar.
    const avisos = [];
    for (const i of guardados) if (!l.some((x) => x.v === i.v)) { poner(i.v, 0); avisos.push("Quitamos un producto que ya no está disponible."); }
    for (const x of l) if (x.stock > 0 && x.c > x.stock) { x.c = x.stock; poner(x.v, x.stock); avisos.push(`De “${x.nombre}” quedan ${x.stock}: ajustamos la cantidad.`); }
    if (!l.length) {
      cont.innerHTML = '<div class="vacio"><p>Tu carrito está vacío.</p><button type="button" class="btn btn--linea" data-cerrar>Ver productos</button></div>';
      pie.hidden = true;
      return;
    }
    cont.innerHTML = avisos.map((a) => `<p class="nota">${esc(a)}</p>`).join("") + l.map((x) => `
      <div class="linea ${x.stock ? "" : "linea--no"}">
        ${x.imagen ? `<img src="/foto/${x.imagen}?m" alt="" width="76" height="76">` : '<span class="sinfoto"></span>'}
        <div><a href="/producto/${esc(x.slug)}">${esc(x.nombre)}</a>${x.variante ? `<small>${esc(x.variante)}</small>` : ""}
          ${x.stock ? `<small>${pesos(x.precio)} por unidad</small><div class="paso" role="group" aria-label="Cantidad de ${esc(x.nombre)}"><button type="button" data-cambiar="${x.v}" data-c="${x.c - 1}" ${x.c <= 1 ? "disabled" : ""} aria-label="Quitar una unidad">−</button><output>${x.c}</output><button type="button" data-cambiar="${x.v}" data-c="${x.c + 1}" ${x.c >= Math.min(x.stock, 50) ? "disabled" : ""} aria-label="Sumar una unidad">+</button></div>` : '<p class="nodispo">Agotado</p>'}</div>
        <div class="linea__d"><b>${x.stock ? pesos(x.precio * x.c) : ""}</b><button type="button" class="quitar" data-cambiar="${x.v}" data-c="0" aria-label="Eliminar ${esc(x.nombre)}">Eliminar</button></div>
      </div>`).join("");
    const hay = l.filter((x) => x.stock), agotado = hay.length < l.length;
    const total = hay.reduce((s, x) => s + x.precio * x.c, 0);
    pie.hidden = false;
    pie.innerHTML = `<dl class="totales"><div><dt>Subtotal</dt><dd>${pesos(total)}</dd></div><div class="chico"><dt>Envío</dt><dd>Se calcula al elegir la entrega</dd></div><div class="total"><dt>Total sin envío</dt><dd>${pesos(total)}</dd></div></dl>
      ${agotado ? '<p class="nota">Eliminá los productos agotados para seguir.</p>' : '<a class="btn btn--compra btn--ancho" href="/checkout">Finalizar compra</a>'}
      <button type="button" class="btn btn--linea btn--ancho" data-cerrar>Continuar comprando</button>`;
  }

  document.addEventListener("click", async (e) => {
    const t = e.target.closest("[data-abrir-carrito],[data-cerrar],[data-agregar],[data-cambiar]");
    if (t?.matches("[data-abrir-carrito]")) return abrir();
    if (t?.matches("[data-cerrar]")) return cerrar(t.closest("dialog"));
    if (t?.matches("[data-cambiar]")) { poner(+t.dataset.cambiar, +t.dataset.c); return dibujar(); }
    if (t?.matches("[data-agregar]")) {
      t.disabled = true;
      try { await agregar(+t.dataset.agregar); } catch (x) { avisar(x.message); } finally { t.disabled = false; }
      return;
    }
    if (e.target.matches("dialog[open]")) cerrar(e.target); // clic en el fondo
  });
  caja?.addEventListener("cancel", (e) => { e.preventDefault(); cerrar(caja); });
  addEventListener("storage", (e) => { if (e.key === CLAVE) { contar(); if (caja?.open) dibujar(); } });
  addEventListener("pageshow", contar);

  /* ---------- Formularios simples (seguimiento, arrepentimiento) ---------- */
  function mostrarError(f, x) {
    const el = $("[data-error]", f);
    if (el) { el.textContent = x.message; el.hidden = false; }
    $$("[aria-invalid]", f).forEach((c) => c.removeAttribute("aria-invalid"));
    const campo = x.campo && f.elements[x.campo];
    if (campo?.focus) { campo.setAttribute("aria-invalid", "true"); campo.focus(); } else el?.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  function datos(f) {
    const d = Object.fromEntries(new FormData(f));
    if (d["cf-turnstile-response"]) { d.turnstile = d["cf-turnstile-response"]; delete d["cf-turnstile-response"]; }
    return d;
  }
  $$("form[data-enviar]").forEach((f) => f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const b = $("button", f);
    b.disabled = true;
    try {
      const r = await api(f.dataset.enviar, { body: datos(f) });
      f.innerHTML = `<p class="exito" role="status" tabindex="-1">${esc(r.mensaje)}</p>`;
      f.firstChild.focus();
    } catch (x) { mostrarError(f, x); b.disabled = false; window.turnstile?.reset(); }
  }));

  window.Nexo = { $, $$, esc, pesos, api, avisar, leer, guardar, cotizar, agregar, datos, mostrarError, cerrar };
})();
