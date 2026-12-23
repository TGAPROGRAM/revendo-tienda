(() => {
  const { $, $$, api, avisar, datos } = window.Nexo;
  const c = $("[data-pedido]"), token = c.dataset.pedido;

  $$("[data-copiar]").forEach((b) => (b.onclick = async () => {
    const t = $("span", b);
    try { await navigator.clipboard.writeText(b.dataset.copiar); } catch {
      const i = Object.assign(document.createElement("textarea"), { value: b.dataset.copiar });
      document.body.append(i); i.select(); document.execCommand("copy"); i.remove();
    }
    t.textContent = "Copiado";
    b.classList.add("copiado");
    setTimeout(() => { t.textContent = "Copiar"; b.classList.remove("copiado"); }, 2000);
  }));

  const sub = $("[data-comprobante]");
  if (sub) $("input", sub).onchange = async (e) => {
    const a = e.target.files[0], est = $("[role=status]", sub);
    if (!a) return;
    if (a.size > 5 * 1024 * 1024) { est.textContent = "El archivo supera los 5 MB."; est.className = "error"; return; }
    est.className = "chico"; est.textContent = "Subiendo…";
    try {
      await api(`/api/pedidos/${token}/comprobante`, { body: a });
      est.className = "exito"; est.textContent = "Recibimos tu comprobante. Te avisamos cuando verifiquemos el ingreso del dinero.";
    } catch (x) { est.className = "error"; est.textContent = x.message; }
    e.target.value = "";
  };

  $$("[data-opinar]").forEach((f) => f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const b = $("button", f); b.disabled = true;
    try {
      const r = await api(`/api/pedidos/${token}/opinion`, { body: { ...datos(f), item: f.dataset.opinar } });
      f.innerHTML = '<p class="exito" role="status"></p>'; f.firstChild.textContent = r.mensaje;
    } catch (x) { avisar(x.message); b.disabled = false; }
  }));

  // Pago pendiente: consulta el estado y refresca sola la página cuando cambia.
  if ("esperar" in c.dataset) {
    let n = 0;
    const mirar = async () => {
      if (++n > 12) return;
      try { if (!document.hidden && (await api(`/api/pedidos/${token}/estado`)).estado !== c.dataset.estado) return location.reload(); } catch { /* se reintenta */ }
      setTimeout(mirar, 25000);
    };
    setTimeout(mirar, 25000);
  }
})();
