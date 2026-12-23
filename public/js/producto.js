(() => {
  const { $, $$, avisar, agregar } = window.Nexo;
  const vars = JSON.parse($("#variantes").textContent);
  const cant = $("[data-cant]");
  const actual = () => vars.find((v) => v.id === +($("[name=v]:checked")?.value ?? vars[0].id));

  function fijar(n) {
    const max = Math.min(actual().stock, 50);
    n = Math.max(1, Math.min(Math.trunc(n) || 1, max || 1));
    cant.value = n;
    $("[data-menos]").disabled = n <= 1;
    $("[data-mas]").disabled = n >= max;
  }
  function pintar() {
    const v = actual(), s = $("[data-stock]"), lista = $("[data-lista]");
    $("[data-precio]").textContent = v.precio;
    if (lista) lista.textContent = v.lista;
    s.textContent = v.stock ? `Stock disponible: ${v.stock} ${v.stock === 1 ? "unidad" : "unidades"}` : "Agotado";
    s.className = v.stock ? "dispo" : "nodispo";
    $("[data-comprar]").hidden = !v.stock;
    fijar(+cant.value);
  }
  $$("[name=v]").forEach((r) => r.addEventListener("change", pintar));
  $("[data-menos]").onclick = () => fijar(+cant.value - 1);
  $("[data-mas]").onclick = () => fijar(+cant.value + 1);
  cant.onchange = () => fijar(+cant.value);
  $("[data-ya]").onclick = () => { fijar(+cant.value); location.href = `/checkout?v=${actual().id}&c=${cant.value}`; };
  $("[data-al-carrito]").onclick = async (e) => {
    fijar(+cant.value);
    e.target.disabled = true;
    try { await agregar(actual().id, +cant.value); } catch (x) { avisar(x.message); } finally { e.target.disabled = false; }
  };
  pintar();

  /* ---------- Galería: se desliza con el dedo; al tocar se amplía ---------- */
  const visor = $("[data-visor]"), fotos = $$(".gal__i"), minis = $$("[data-ir]"), lupa = $(".lupa");
  if (!visor) return;
  const suave = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  const ir = (k) => visor.scrollTo({ left: visor.clientWidth * k, behavior: suave });
  minis.forEach((m) => (m.onclick = () => ir(+m.dataset.ir)));
  visor.addEventListener("scroll", () => {
    const k = Math.round(visor.scrollLeft / visor.clientWidth);
    minis.forEach((m, i) => (i === k ? m.setAttribute("aria-current", "true") : m.removeAttribute("aria-current")));
  }, { passive: true });
  visor.addEventListener("keydown", (e) => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (d) { e.preventDefault(); ir(Math.round(visor.scrollLeft / visor.clientWidth) + d); }
  });

  let k = 0;
  const grande = $("img", lupa);
  const ver = (n) => { k = (n + fotos.length) % fotos.length; const i = $("img", fotos[k]); grande.src = i.src; grande.alt = i.alt; };
  fotos.forEach((f, i) => (f.onclick = () => { ver(i); lupa.showModal(); }));
  $$("[data-paso]", lupa).forEach((b) => (b.onclick = () => ver(k + +b.dataset.paso)));
  lupa.addEventListener("keydown", (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) ver(k + d); });
  let x0 = null;
  lupa.addEventListener("touchstart", (e) => (x0 = e.touches.length === 1 ? e.touches[0].clientX : null), { passive: true });
  lupa.addEventListener("touchend", (e) => { if (x0 === null) return; const d = e.changedTouches[0].clientX - x0; if (Math.abs(d) > 45) ver(k + (d < 0 ? 1 : -1)); }, { passive: true });
  lupa.addEventListener("close", () => ir(k));
})();
