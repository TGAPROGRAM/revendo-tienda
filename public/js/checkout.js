(() => {
  const f = document.getElementById("chk");
  if (!f) return;
  const { $, $$, esc, pesos, api, leer, cotizar, datos, mostrarError } = window.Nexo;
  const envios = JSON.parse($("#envios").textContent);
  const q = new URLSearchParams(location.search);
  // "Comprar ahora" trae un solo producto en la dirección y no toca el carrito.
  const directo = q.has("v") ? [{ v: +q.get("v"), c: +q.get("c") || 1 }] : null;
  const items = () => directo ?? leer();
  let lineas = [], total = 0;
  const boton = $("[data-confirmar]");

  // Una clave por compra: si se envía dos veces, el servidor devuelve el mismo pedido.
  const CL = "nexo_compra";
  async function claveDe(d) {
    // Si cambió algo desde el intento anterior es otra compra y lleva otra clave.
    const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(d)));
    const huella = btoa(String.fromCharCode(...new Uint8Array(h)));
    let g = null;
    try { g = JSON.parse(sessionStorage.getItem(CL)); } catch { /* sin datos */ }
    if (g?.huella !== huella) { g = { huella, clave: crypto.randomUUID() }; sessionStorage.setItem(CL, JSON.stringify(g)); }
    return g.clave;
  }

  const envio = () => envios.find((e) => e.id === +f.elements.envio.value) ?? envios[0];
  const costo = (e, sub) => (e.gratis_desde !== null && sub >= e.gratis_desde ? 0 : e.costo);

  function pintar() {
    const e = envio(), sub = lineas.reduce((s, l) => s + l.precio * l.c, 0), dom = $("[data-domicilio]");
    dom.hidden = e.tipo !== "domicilio";
    $$("input,select", dom).forEach((x) => (x.disabled = dom.hidden));
    $$("option", f.elements.provincia).forEach((o) => (o.disabled = !!o.value && e.provincias.length > 0 && !e.provincias.includes(o.value)));
    if (f.elements.provincia.selectedOptions[0]?.disabled) f.elements.provincia.value = "";
    envios.forEach((x) => { $(`[data-costo="${x.id}"]`).textContent = costo(x, sub) ? pesos(costo(x, sub)) : "Sin costo"; });
    const r = $("[data-resumen]");
    if (!lineas.length) { r.innerHTML = '<p>Tu carrito está vacío.</p><a class="btn btn--linea" href="/">Ver productos</a>'; boton.disabled = true; return; }
    total = sub + costo(e, sub);
    r.innerHTML = `<ul class="lineas">${lineas.map((l) => `<li>${l.imagen ? `<img src="/foto/${l.imagen}?m" alt="" width="56" height="56">` : '<span class="sinfoto"></span>'}<div><b>${esc(l.nombre)}</b>${l.variante ? `<small>${esc(l.variante)}</small>` : ""}<small>${l.c} × ${pesos(l.precio)}</small>${l.stock < l.c ? `<small class="nodispo">${l.stock ? `Quedan ${l.stock}` : "Agotado"}</small>` : ""}</div><span>${pesos(l.precio * l.c)}</span></li>`).join("")}</ul>
      <dl class="totales"><div><dt>Subtotal</dt><dd>${pesos(sub)}</dd></div><div><dt>Envío</dt><dd>${costo(e, sub) ? pesos(costo(e, sub)) : "Sin costo"}</dd></div><div class="total"><dt>Total</dt><dd>${pesos(total)}</dd></div></dl>`;
    const falta = lineas.some((l) => l.stock < l.c);
    if (falta) mostrarError(f, new Error("No hay stock suficiente de un producto. Volvé a la tienda y ajustá la cantidad."));
    boton.disabled = falta;
    boton.textContent = f.elements.metodo.value === "mercadopago" ? "Confirmar y pagar" : "Confirmar compra";
  }
  async function cargar() {
    try { lineas = await cotizar(items()); pintar(); } catch (e) { mostrarError(f, e); }
  }
  f.addEventListener("change", pintar);
  f.addEventListener("input", (e) => { if (e.target.hasAttribute("aria-invalid")) { e.target.removeAttribute("aria-invalid"); $("[data-error]", f).hidden = true; } });

  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const malo = $$("input,select,textarea", f).find((x) => !x.disabled && x.name !== "sitio_web" && !x.checkValidity());
    if (malo) {
      const n = malo.closest("label")?.querySelector("span")?.firstChild?.textContent.trim() ?? "este campo";
      return mostrarError(f, Object.assign(new Error(malo.validity.valueMissing ? `Completá el campo “${n}”.` : `Revisá el campo “${n}”.`), { campo: malo.name }));
    }
    $("[data-error]", f).hidden = true;
    const d = { ...datos(f), items: lineas.map((l) => ({ v: l.v, c: l.c })), total };
    boton.disabled = true;
    boton.classList.add("cargando");
    try {
      const r = await api("/api/pedidos", { body: { ...d, clave: await claveDe({ ...d, turnstile: undefined }) } });
      sessionStorage.removeItem(CL);
      if (!directo) window.Nexo.guardar([]);
      location.replace(r.ir);
    } catch (x) {
      if (x.recargar) await cargar();
      mostrarError(f, x);
      boton.disabled = lineas.some((l) => l.stock < l.c);
      window.turnstile?.reset();
    } finally { boton.classList.remove("cargando"); }
  });
  cargar();
})();
