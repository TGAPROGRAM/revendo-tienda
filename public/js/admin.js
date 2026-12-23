/* Panel de administración. Todo dato que viene del servidor pasa por h`` y se escapa. */
(() => {
  const app = document.getElementById("app");
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  class Crudo { constructor(s) { this.s = s; } }
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const parte = (v) => (v === null || v === undefined || v === true || v === false ? "" : v instanceof Crudo ? v.s : Array.isArray(v) ? v.map(parte).join("") : esc(v));
  const h = (t, ...v) => new Crudo(t.reduce((a, s, i) => a + s + (i < v.length ? parte(v[i]) : ""), ""));
  const pesos = (c) => "$ " + (c / 100).toLocaleString("es-AR", c % 100 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 });
  const ZONA = "America/Argentina/Buenos_Aires";
  const fecha = (ms) => new Date(ms).toLocaleString("es-AR", { timeZone: ZONA, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const num = (id) => "#" + String(id).padStart(4, "0");
  // Los campos de fecha usan siempre la hora de Argentina (UTC-3), sin importar dónde esté la computadora.
  const aLocal = (ms, corte = 16) => (ms ? new Date(ms - 108e5).toISOString().slice(0, corte) : "");
  const deLocal = (s) => (s ? Date.parse(s + (s.length === 10 ? "T00:00" : "") + ":00-03:00") : null);
  const PAGO = { pendiente: "Pendiente", pendiente_verificacion: "Pendiente de verificación", aprobado: "Aprobado", rechazado: "Rechazado", reembolsado: "Reembolsado" };
  const ESTADO = { recibido: "Recibido", en_preparacion: "En preparación", listo_para_retirar: "Listo para retirar", enviado: "Enviado", entregado: "Entregado", cancelado: "Cancelado" };
  const chapa = (t, k) => h`<span class="chapa chapa--${k}">${t}</span>`;
  const colorPago = { aprobado: "ok", rechazado: "mal", pendiente: "espera", pendiente_verificacion: "espera", reembolsado: "gris" };
  const colorEstado = { entregado: "ok", cancelado: "gris", enviado: "azul", listo_para_retirar: "azul", en_preparacion: "azul", recibido: "espera" };

  /** "12.500,50" o "12500" a centavos. */
  function centavos(t) {
    t = String(t).replace(/[$\s]/g, "");
    if (!t) return "";
    t = /,/.test(t) ? t.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "") : t;
    const n = Math.round(Number(t) * 100);
    if (!Number.isFinite(n)) throw new Error("Escribí el importe solo con números. Ejemplo: 12500 o 12.500,50.");
    return n;
  }
  const aTexto = (c) => (c === null || c === undefined ? "" : (c / 100).toLocaleString("es-AR", { maximumFractionDigits: 2, minimumFractionDigits: c % 100 ? 2 : 0 }));

  async function api(ruta, cuerpo, metodo) {
    let r;
    const blob = cuerpo instanceof Blob;
    try {
      r = await fetch("/api/admin" + ruta, { method: metodo ?? (cuerpo === undefined ? "GET" : "POST"), headers: cuerpo === undefined ? {} : { "content-type": blob ? cuerpo.type : "application/json" }, body: cuerpo === undefined ? undefined : blob ? cuerpo : JSON.stringify(cuerpo) });
    } catch { throw new Error("No hay conexión. Revisá tu internet."); }
    const d = await r.json().catch(() => ({}));
    if (r.status === 401 && ruta !== "/ingresar") { ingreso(d.error); throw Object.assign(new Error(""), { callado: true }); }
    if (!r.ok) throw new Error(d.error || "Algo falló. Probá de nuevo.");
    return d;
  }
  let reloj;
  function avisar(t, mal) {
    let e = $("#aviso");
    if (!e) { e = document.createElement("div"); e.id = "aviso"; e.setAttribute("role", "status"); document.body.append(e); }
    e.textContent = t; e.className = "ver" + (mal ? " mal" : "");
    clearTimeout(reloj); reloj = setTimeout(() => (e.className = ""), mal ? 7000 : 3000);
  }
  const falla = (x) => { if (!x.callado) { console.error(x); avisar(x.message, true); } };
  /** Ejecuta una acción con el botón bloqueado para que no salga dos veces. */
  async function hacer(b, f, ok) {
    if (b?.disabled) return;
    if (b) b.disabled = true;
    try { const r = await f(); if (ok) avisar(ok); return r ?? true; } catch (x) { falla(x); return false; } finally { if (b) b.disabled = false; }
  }

  /* ---------- Marco ---------- */
  function ingreso(m) {
    app.innerHTML = h`<form class="ingreso caja"><img src="/img/logo-azul.svg" alt="NEXO" width="132" height="36"><h1>Panel de administración</h1>
      <input type="text" name="usuario" value="admin" autocomplete="username" hidden><label>Contraseña<input type="password" name="clave" autocomplete="current-password" required autofocus></label>
      <p class="mal" role="alert">${m && m !== "Tu sesión terminó. Ingresá de nuevo." ? m : ""}</p><button class="b b--p">Ingresar</button></form>`.s;
    $("form").onsubmit = async (e) => {
      e.preventDefault();
      const b = $("button"); b.disabled = true;
      try { await api("/ingresar", { clave: e.target.clave.value }); ruta(); } catch (x) { $("[role=alert]").textContent = x.message; b.disabled = false; }
    };
  }
  const MENU = [["inicio", "Inicio"], ["pedidos", "Pedidos"], ["productos", "Productos"], ["opiniones", "Opiniones"], ["arrepentimientos", "Arrepentimientos"], ["correos", "Correos"], ["config", "Configuración"]];
  function marco(act, cuerpo) {
    app.innerHTML = h`<header class="top"><a href="#inicio"><img src="/img/logo-correo.svg" alt="NEXO" width="110" height="30"></a><nav>${MENU.map(([k, t]) => h`<a href="#${k}" ${act === k && h`aria-current="page"`}>${t}</a>`)}</nav><a href="/" target="_blank">Ver tienda</a><button class="b b--t" id="salir">Salir</button></header><main>${cuerpo}</main>`.s;
    $("#salir").onclick = async () => { await api("/salir", {}).catch(() => {}); ingreso(); };
    $("nav [aria-current]")?.scrollIntoView({ inline: "center", block: "nearest" });
  }

  /* ---------- Inicio ---------- */
  const PERIODOS = { hoy: "Hoy", 7: "Últimos 7 días", 30: "Últimos 30 días", 365: "Último año", todo: "Todo" };
  async function inicio(_, per = "30") {
    const hoy = deLocal(aLocal(Date.now(), 10));
    const desde = per === "todo" ? 0 : per === "hoy" ? hoy : hoy - (per - 1) * 864e5;
    const r = await api(`/resumen?desde=${desde}`), l = r.listo, a = r.avisos;
    const paso = (ok, t, d, a) => h`<li class="${ok ? "ok" : "no"}"><b>${t}</b>${!ok && h`<span>${d}</span>${a && h` <a href="${a}">Completar</a>`}`}</li>`;
    const pasos = [
      [l.producto, "Un producto activo con stock", "Agregá tu primer producto.", "#productos"], [l.envio, "Una forma de entrega activa", "Activá retiro o envío y su costo.", "#config/envios"],
      [l.mp || l.banco, "Un medio de pago", "Cargá tus datos bancarios o configurá Mercado Pago.", "#config/banco"],
      [l.mp, "Mercado Pago", `Faltan en Cloudflare: ${l.mp_faltan.join(", ")}.`], [l.banco, "Transferencia bancaria", "Cargá titular, banco y CBU.", "#config/banco"],
      [l.correo, "Servicio de correo", "Falta BREVO_API_KEY o RESEND_API_KEY en Cloudflare."], [l.email, "Tu correo para recibir avisos", "Escribí tu Gmail.", "#config/avisos"],
      [l.legal, "Datos del vendedor", "La ley pide mostrar razón social y CUIT.", "#config/legal"], [l.contacto, "Datos de contacto", "Cargá al menos uno.", "#config/contacto"],
      [l.turnstile, "Protección extra contra robots (opcional)", "Faltan TURNSTILE_SITE_KEY y TURNSTILE_SECRET en Cloudflare."],
    ];
    const faltan = pasos.filter((p) => !p[0]).length;
    marco("inicio", h`
      ${l.mp_prueba && h`<p class="nota">Mercado Pago está con credenciales de prueba: los pagos no son reales.</p>`}
      <div class="tareas">${[[a.verificar, "transferencias por verificar", "#pedidos?pago=pendiente_verificacion"], [a.preparar, "pedidos pagados por preparar", "#pedidos?pago=aprobado"], [a.alertas, "pedidos con alertas", "#pedidos?alerta=1"], [a.arrepentimientos, "arrepentimientos sin responder", "#arrepentimientos"], [a.correos, "correos sin enviar", "#correos"]].filter((x) => x[0]).map(([n, t, u]) => h`<a class="caja" href="${u}"><b>${n}</b> ${t}</a>`)}</div>
      ${faltan > 0 && h`<section class="caja"><h2>Puesta en marcha</h2><ul class="lista">${pasos.map((p) => paso(...p))}</ul></section>`}
      <section class="caja"><div class="fila"><h2>Ventas e ingresos</h2><select id="per" aria-label="Período">${Object.entries(PERIODOS).map(([k, t]) => h`<option value="${k}" ${k === per && h`selected`}>${t}</option>`)}</select></div>
        <div class="cifras"><div><b>${pesos(r.total.ingresos)}</b>Ingresos aprobados</div><div><b>${r.total.ventas}</b>Ventas</div><div><b>${pesos(r.total.ventas ? Math.round(r.total.ingresos / r.total.ventas) : 0)}</b>Promedio por venta</div><div><b>${pesos(r.total.envios)}</b>Cobrado por envíos</div></div>
        <p class="ayuda">Cuenta los pagos aprobados, sin descontar comisiones de Mercado Pago.</p></section>
      <div class="dos"><section class="caja"><h2>Más vendidos</h2>${r.vendidos.length ? h`<table><tr><th>Producto</th><th class="n">Unidades</th><th class="n">Importe</th></tr>${r.vendidos.map((v) => h`<tr><td>${v.nombre} ${v.variante}</td><td class="n">${v.unidades}</td><td class="n">${pesos(v.importe)}</td></tr>`)}</table>` : h`<p class="ayuda">Todavía no hay ventas en este período.</p>`}</section>
      <section class="caja"><h2>Por mes</h2>${r.meses.length ? h`<table><tr><th>Mes</th><th class="n">Ventas</th><th class="n">Ingresos</th></tr>${r.meses.map((m) => h`<tr><td>${m.mes.split("-").reverse().join("/")}</td><td class="n">${m.ventas}</td><td class="n">${pesos(m.ingresos)}</td></tr>`)}</table>` : h`<p class="ayuda">Todavía no hay ventas.</p>`}</section></div>
      ${r.poco_stock.length > 0 && h`<section class="caja"><h2>Poco stock</h2><table>${r.poco_stock.map((s) => h`<tr><td>${s.nombre} ${s.variante}</td><td class="n">${s.stock ? `${s.stock} u.` : "Agotado"}</td></tr>`)}</table></section>`}
      <section class="caja"><h2>Copia de seguridad</h2><p class="ayuda">Descarga productos, pedidos y configuración. Contiene datos personales de tus compradores: guardala en un lugar privado.</p><a class="b" href="/api/admin/respaldo" download>Descargar copia</a></section>`);
    $("#per").onchange = (e) => inicio(_, e.target.value).catch(falla);
  }

  /* ---------- Pedidos ---------- */
  async function pedidos(_, q) {
    const f = Object.fromEntries(q), pag = Number(f.pagina) || 0;
    const p = new URLSearchParams();
    for (const k of ["pago", "estado", "q", "alerta", "pagina"]) if (f[k]) p.set(k, f[k]);
    if (f.desde) p.set("desde", deLocal(f.desde));
    if (f.hasta) p.set("hasta", deLocal(f.hasta) + 864e5);
    const r = await api("/pedidos?" + p);
    const op = (o, s, t) => h`<option value="">${t}</option>${Object.entries(o).map(([k, v]) => h`<option value="${k}" ${k === s && h`selected`}>${v}</option>`)}`;
    const otra = (n) => "#pedidos?" + new URLSearchParams({ ...f, pagina: n });
    marco("pedidos", h`<h1>Pedidos</h1><form class="caja filtros"><input type="search" name="q" value="${f.q ?? ""}" placeholder="Número, nombre, correo o teléfono" aria-label="Buscar">
      <select name="pago" aria-label="Estado del pago">${op(PAGO, f.pago, "Todos los pagos")}</select><select name="estado" aria-label="Estado del pedido">${op(ESTADO, f.estado, "Todos los estados")}</select>
      <label>Desde <input type="date" name="desde" value="${f.desde ?? ""}"></label><label>Hasta <input type="date" name="hasta" value="${f.hasta ?? ""}"></label><button class="b b--p">Filtrar</button>${[...q].length > 0 && h`<a href="#pedidos">Limpiar</a>`}</form>
      ${r.pedidos.length ? h`<div class="caja tabla"><table><tr><th>Pedido</th><th>Fecha</th><th>Comprador</th><th class="n">Total</th><th>Pago</th><th>Estado</th></tr>${r.pedidos.map((x) => h`<tr><td><a href="#pedido/${x.id}"><b>${num(x.id)}</b></a>${x.alerta && chapa("Revisar", "mal")}</td><td>${fecha(x.creado)}</td><td>${x.nombre}</td><td class="n">${pesos(x.total)}</td><td>${chapa(PAGO[x.pago_estado], colorPago[x.pago_estado])}${x.comprobante && x.pago_estado === "pendiente_verificacion" ? h` <small>con comprobante</small>` : ""}</td><td>${chapa(ESTADO[x.estado], colorEstado[x.estado])}</td></tr>`)}</table></div>` : h`<p class="caja">No hay pedidos con estos filtros.</p>`}
      <p class="fila">${pag > 0 && h`<a class="b" href="${otra(pag - 1)}">Más nuevos</a>`}${r.mas && h`<a class="b" href="${otra(pag + 1)}">Más antiguos</a>`}</p>`);
    $(".filtros").onsubmit = (e) => { e.preventDefault(); location.hash = "pedidos?" + new URLSearchParams([...new FormData(e.target)].filter(([, v]) => v)); };
  }

  async function pedido(id) {
    const p = await api("/pedidos/" + id);
    const dato = (t, v) => v && h`<div><dt>${t}</dt><dd>${v}</dd></div>`;
    const transf = p.metodo === "transferencia";
    const accion = { pendiente_verificacion: [["aprobado", "Confirmar que recibí el dinero", "b--p"], ["rechazado", "No llegó el dinero", ""]], rechazado: [["aprobado", "Confirmar que recibí el dinero", "b--p"]], aprobado: [["reembolsado", "Ya devolví el dinero", ""]] }[p.pago_estado] ?? [];
    const tel = p.telefono.replace(/\D/g, "").replace(/^(54)?9?0?/, "");
    marco("pedidos", h`<p><a href="#pedidos">Volver a pedidos</a></p><div class="fila"><h1>Pedido ${num(p.id)}</h1><span>${fecha(p.creado)}</span>${chapa(PAGO[p.pago_estado], colorPago[p.pago_estado])}${chapa(ESTADO[p.estado], colorEstado[p.estado])}</div>
      ${p.alerta && h`<div class="caja alerta"><b>Para revisar</b><p style="white-space:pre-line">${p.alerta}</p><button class="b" id="alerta">Ya lo resolví</button></div>`}
      ${p.pagos.some((x) => x.prueba) && h`<p class="nota">Este pedido tiene pagos de prueba de Mercado Pago. No es dinero real.</p>`}
      <div class="dos"><section class="caja"><h2>Pago</h2><dl>${dato("Método", transf ? "Transferencia bancaria" : "Mercado Pago")}${dato("Estado", PAGO[p.pago_estado])}${p.stock_estado === "reservado" && !p.comprobante && dato("Reserva hasta", fecha(p.reserva_vence))}
          ${p.pagos.map((x) => dato(`Pago ${x.id}`, `${pesos(x.monto)} · ${x.medio} · ${x.estado}${x.detalle ? ` (${x.detalle})` : ""}`))}</dl>
          ${p.comprobante && h`<p><a class="b" href="/api/admin/pedidos/${p.id}/comprobante" target="_blank">Ver comprobante</a></p>`}
          ${transf ? h`<p class="fila">${accion.map(([e, t, c]) => h`<button class="b ${c}" data-pago="${e}">${t}</button>`)}</p>${p.pago_estado === "pendiente_verificacion" && h`<p class="ayuda">Confirmá solo después de ver el dinero en tu cuenta. El comprobante no alcanza.</p>`}` : h`<button class="b" id="conciliar">Consultar a Mercado Pago</button>`}</section>
        <section class="caja"><h2>Preparación y entrega</h2><form id="estado"><label>Estado<select name="estado">${Object.entries(ESTADO).map(([k, t]) => h`<option value="${k}" ${k === p.estado && h`selected`}>${t}</option>`)}</select></label>
          <label>Código de seguimiento<input name="seguimiento" value="${p.seguimiento}" maxlength="120"></label><label>Enlace para seguir el envío<input name="seguimiento_url" type="url" value="${p.seguimiento_url}" placeholder="https://"></label>
          <button class="b b--p">Guardar</button><p class="ayuda">Si cambiás el estado, le avisamos al comprador por correo. Al cancelar, las unidades vuelven al stock salvo que ya se hayan enviado.</p></form></section></div>
      <section class="caja tabla"><h2>Productos</h2><table>${p.items.map((i) => h`<tr><td>${i.imagen && h`<img src="/foto/${i.imagen}?m" alt="" width="44" height="44">`}</td><td>${i.nombre} ${i.variante && `(${i.variante})`}</td><td class="n">${i.cantidad} × ${pesos(i.precio)}</td><td class="n">${pesos(i.cantidad * i.precio)}</td></tr>`)}
        <tr><td></td><td>Envío</td><td></td><td class="n">${pesos(p.envio)}</td></tr><tr><td></td><td><b>Total</b></td><td></td><td class="n"><b>${pesos(p.total)}</b></td></tr></table></section>
      <div class="dos"><section class="caja"><h2>Comprador</h2><dl>${dato("Nombre", p.nombre)}${dato("Correo", h`<a href="mailto:${p.email}">${p.email}</a>`)}${dato("Teléfono", h`${p.telefono} ${tel.length === 10 && h`· <a href="https://wa.me/549${tel}" target="_blank" rel="noopener">WhatsApp</a>`}`)}</dl></section>
        <section class="caja"><h2>Entrega</h2><dl>${dato("Forma", p.envio_nombre)}${p.envio_tipo !== "retiro" && h`${dato(p.envio_tipo === "sucursal" ? "Sucursal preferida" : "Dirección", `${p.calle}${p.piso && `, ${p.piso}`}`)}${dato("Localidad", `${p.localidad} (${p.cp}), ${p.provincia}`)}`}${dato("Observaciones", p.observaciones)}</dl></section></div>
      <div class="dos"><section class="caja"><h2>Nota privada</h2><form id="nota"><textarea name="nota" rows="3" maxlength="1000" aria-label="Nota privada">${p.nota}</textarea><button class="b">Guardar nota</button></form></section>
        <section class="caja"><h2>Movimientos</h2><ul class="mov">${p.historial.map((x) => h`<li><small>${fecha(x.fecha)}</small> ${x.texto}</li>`)}${p.correos.map((x) => h`<li><small>Correo a ${x.para === "admin" ? "vos" : x.para}</small> ${x.estado === "enviado" ? `Enviado el ${fecha(x.enviado)}` : `Sin enviar. ${x.error}`}</li>`)}</ul></section></div>`);
    const seguir = (r) => r && pedido(id).catch(falla);
    $$("[data-pago]").forEach((b) => (b.onclick = async () => { if (confirm(`Pedido ${num(p.id)}, ${pesos(p.total)}: ¿${b.textContent.toLowerCase()}?`)) seguir(await hacer(b, () => api(`/pedidos/${id}/pago`, { estado: b.dataset.pago }), "Pago actualizado")); }));
    if ($("#alerta")) $("#alerta").onclick = async (e) => seguir(await hacer(e.target, () => api(`/pedidos/${id}/alerta`, {})));
    if ($("#conciliar")) $("#conciliar").onclick = async (e) => seguir(await hacer(e.target, () => api(`/pedidos/${id}/conciliar`, {}), "Estado actualizado"));
    $("#estado").onsubmit = async (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.target));
      if (d.estado === "cancelado" && p.estado !== "cancelado" && !confirm("¿Cancelar este pedido? Le vamos a avisar al comprador.")) return;
      seguir(await hacer(e.submitter, () => api(`/pedidos/${id}/estado`, d), "Pedido actualizado"));
    };
    $("#nota").onsubmit = (e) => { e.preventDefault(); hacer(e.submitter, () => api(`/pedidos/${id}/nota`, { nota: e.target.nota.value, seguimiento: p.seguimiento, seguimiento_url: p.seguimiento_url }), "Nota guardada"); };
  }

  /* ---------- Productos ---------- */
  async function productos() {
    const l = await api("/productos");
    marco("productos", h`<div class="fila"><h1>Productos</h1><a class="b b--p" href="#producto/nuevo">Agregar producto</a></div>
      ${l.length ? h`<div class="caja tabla tabla--prod"><table><tr><th></th><th>Producto</th><th class="n">Precio</th><th class="n">Stock</th><th>En la tienda</th></tr>${l.map((p) => h`<tr><td>${p.imagenes[0] && h`<img src="/foto/${p.imagenes[0].id}?m" alt="" width="52" height="52">`}</td><td><a href="#producto/${p.id}"><b>${p.nombre}</b></a><br><small>${p.categoria}${p.oferta > 0 && ` · ${p.oferta}% de descuento`}</small></td><td class="n">${pesos(p.precio_base)}</td><td class="n">${p.stock || "Agotado"}</td><td><label class="llave"><input type="checkbox" data-activo="${p.id}" ${p.activo && h`checked`} aria-label="Mostrar ${p.nombre}"><span></span></label></td></tr>`)}</table></div>` : h`<p class="caja">Todavía no hay productos.</p>`}`);
    $$("[data-activo]").forEach((c) => (c.onchange = async () => { if (!(await hacer(c, () => api(`/productos/${c.dataset.activo}/activo`, { activo: c.checked }), c.checked ? "Ahora se ve en la tienda" : "Oculto en la tienda"))) c.checked = !c.checked; }));
  }

  /** Reduce la foto en el navegador: la tienda queda rápida y no se sube el original pesado. */
  async function achicar(archivo, lado, calidad) {
    const img = await createImageBitmap(archivo, { imageOrientation: "from-image" }).catch(() => { throw new Error(`No pudimos abrir “${archivo.name}”. Usá una foto JPG, PNG o WebP.`); });
    const e = Math.min(1, lado / Math.max(img.width, img.height)), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.width * e)); c.height = Math.max(1, Math.round(img.height * e));
    const x = c.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = "high"; x.drawImage(img, 0, 0, c.width, c.height);
    const a = (t) => new Promise((r) => c.toBlob(r, t, calidad));
    let b = await a("image/webp");
    if (b?.type !== "image/webp") b = await a("image/jpeg"); // Safari no crea WebP
    return { b, ancho: c.width, alto: c.height };
  }

  async function producto(id) {
    const nuevo = id === "nuevo", todos = await api("/productos");
    const p = nuevo ? { nombre: "", descripcion: "", categoria: "", specs: [], variantes: [{ nombre: "", stock: 1, precio_propio: null }], imagenes: [], activo: true, descuento: 0 } : await api("/productos/" + id);
    const cats = [...new Set(todos.map((x) => x.categoria).filter(Boolean))];
    const filaV = (v) => h`<div class="var" data-id="${v.id ?? ""}" data-antes="${v.id ? v.stock : 0}"><label class="solo-varias">Nombre<input data-k="nombre" value="${v.nombre}" placeholder="Ej: Negro, talle M" maxlength="80"></label><label>Stock<input data-k="stock" type="number" min="0" max="100000" step="1" value="${v.stock}" required></label><label class="solo-varias">Precio propio<input data-k="precio" inputmode="decimal" value="${aTexto(v.precio_propio)}" placeholder="Igual al producto"></label><button type="button" class="b b--t solo-varias" data-quitar>Quitar</button></div>`;
    const filaS = ([a, b] = ["", ""]) => h`<div class="spec"><input value="${a}" placeholder="Ej: Material" aria-label="Característica" maxlength="80"><input value="${b}" placeholder="Ej: Algodón" aria-label="Valor" maxlength="300"><button type="button" class="b b--t" data-quitar>Quitar</button></div>`;
    marco("productos", h`<p><a href="#productos">Volver a productos</a></p><h1>${nuevo ? "Agregar producto" : p.nombre}</h1><form id="prod">
      <section class="caja"><label>Nombre<input name="nombre" value="${p.nombre}" required maxlength="120"></label><label>Descripción<textarea name="descripcion" rows="6" maxlength="8000">${p.descripcion}</textarea><small>Dejá una línea en blanco entre párrafos. Empezá una línea con “- ” para hacer una lista.</small></label>
        <label>Categoría (opcional)<input name="categoria" value="${p.categoria}" list="cats" maxlength="60"><datalist id="cats">${cats.map((c) => h`<option value="${c}">`)}</datalist><small>Las categorías aparecen en la tienda cuando hay al menos dos con productos.</small></label></section>
      <section class="caja"><h2>Fotos</h2><div class="fotos" id="fotos"></div><label class="b">Agregar fotos<input type="file" id="subir" accept="image/*" multiple hidden></label><p class="ayuda">La primera es la principal. Mejor cuadradas y con fondo claro. Las achicamos solas para que la tienda cargue rápido.</p></section>
      <section class="caja"><h2>Precio</h2><div class="tres"><label>Precio en pesos<input name="precio" inputmode="decimal" value="${aTexto(p.precio_base)}" placeholder="12500" required></label><label>Descuento (%)<input name="descuento" type="number" min="0" max="90" step="1" value="${p.descuento}"></label></div>
        <div class="tres"><label>Empieza (opcional)<input type="datetime-local" name="descuento_desde" value="${aLocal(p.descuento_desde)}"></label><label>Termina (opcional)<input type="datetime-local" name="descuento_hasta" value="${aLocal(p.descuento_hasta)}"></label></div><p class="ayuda">La tienda muestra tachado el precio normal. Poné como precio el que realmente cobrás sin descuento.</p></section>
      <section class="caja"><h2>Stock y variantes</h2><div id="vars">${p.variantes.map(filaV)}</div><button type="button" class="b" id="masv">Agregar variante</button><p class="ayuda">Usá variantes si el producto viene en colores, talles o modelos. Las unidades de pedidos sin pagar ya están descontadas.</p></section>
      <section class="caja"><h2>Características técnicas</h2><div id="specs">${p.specs.map(filaS)}</div><button type="button" class="b" id="mass">Agregar característica</button></section>
      <div class="caja guardar"><label class="llave"><input type="checkbox" name="activo" ${p.activo && h`checked`}><span></span> Mostrar en la tienda</label><button class="b b--p">Guardar producto</button>${!nuevo && h`<a class="b" href="/producto/${p.slug}" target="_blank">Ver en la tienda</a><button type="button" class="b b--t mal" id="borrar">Eliminar</button>`}</div></form>`);

    /* Fotos: { id } si ya está subida, { b, chica, url } si espera a que se guarde el producto */
    let fotos = p.imagenes.map((i) => ({ id: i.id, url: `/foto/${i.id}?m` }));
    const pintar = () => {
      $("#fotos").innerHTML = fotos.map((f, i) => h`<figure><img src="${f.url}" alt="Foto ${i + 1}">${i === 0 && h`<figcaption>Principal</figcaption>`}<div><button type="button" data-izq="${i}" ${i === 0 && h`disabled`} aria-label="Mover foto ${i + 1} antes">←</button><button type="button" data-der="${i}" ${i === fotos.length - 1 && h`disabled`} aria-label="Mover foto ${i + 1} después">→</button><button type="button" data-fuera="${i}" aria-label="Quitar foto ${i + 1}">Quitar</button></div></figure>`.s).join("");
    };
    const borradas = [];
    $("#fotos").onclick = (e) => {
      const d = e.target.dataset, i = +(d.izq ?? d.der ?? d.fuera);
      if (Number.isNaN(i)) return;
      if (d.fuera) { const [f] = fotos.splice(i, 1); if (f.id) borradas.push(f.id); } else { const j = d.izq ? i - 1 : i + 1; [fotos[i], fotos[j]] = [fotos[j], fotos[i]]; }
      pintar();
    };
    $("#subir").onchange = async (e) => {
      const l = [...e.target.files].slice(0, 12 - fotos.length);
      for (const a of l) try { const g = await achicar(a, 1400, 0.84), m = await achicar(a, 480, 0.8); fotos.push({ ...g, chica: m.b, url: URL.createObjectURL(m.b) }); } catch (x) { falla(x); }
      e.target.value = ""; pintar();
    };
    pintar();

    const varias = () => $("#vars").classList.toggle("una", $$(".var").length === 1);
    const agregarFila = (donde, f) => { $(donde).insertAdjacentHTML("beforeend", f.s); varias(); $("input", $(donde).lastElementChild).focus(); };
    $("#masv").onclick = () => agregarFila("#vars", filaV({ nombre: "", stock: 1, precio_propio: null }));
    $("#mass").onclick = () => agregarFila("#specs", filaS());
    $("#prod").addEventListener("click", (e) => { if (e.target.matches("[data-quitar]")) { if (e.target.closest(".var") && $$(".var").length === 1) return; e.target.parentElement.remove(); varias(); } });
    varias();

    let idReal = nuevo ? "nuevo" : id;
    $("#prod").onsubmit = (e) => {
      e.preventDefault();
      const f = e.target;
      hacer(e.submitter, async () => {
        const una = $$(".var").length === 1;
        const d = {
          nombre: f.nombre.value, descripcion: f.descripcion.value, categoria: f.categoria.value, precio: centavos(f.precio.value), descuento: Number(f.descuento.value) || 0,
          descuento_desde: deLocal(f.descuento_desde.value), descuento_hasta: deLocal(f.descuento_hasta.value), activo: f.activo.checked,
          specs: $$(".spec").map((s) => $$("input", s).map((i) => i.value)), imagenes: fotos.filter((x) => x.id).map((x) => x.id),
          variantes: $$(".var").map((v) => { const k = (n) => $(`[data-k=${n}]`, v).value; return { id: v.dataset.id || null, antes: +v.dataset.antes, nombre: una ? "" : k("nombre"), stock: k("stock"), precio: una ? null : centavos(k("precio")) }; }),
        };
        idReal = (await api("/productos/" + idReal, d)).id;
        for (const b of borradas.splice(0)) await api("/fotos/" + b, undefined, "DELETE");
        const nuevas = fotos.filter((x) => !x.id);
        for (const [i, x] of nuevas.entries()) {
          avisar(`Subiendo foto ${i + 1} de ${nuevas.length}…`);
          x.id = (await api(`/productos/${idReal}/fotos?ancho=${x.ancho}&alto=${x.alto}`, x.b)).id;
          await api(`/fotos/${x.id}/chica`, x.chica);
        }
        if (nuevas.length) {
          // Segunda pasada con las variantes ya guardadas, solo para fijar el orden de las fotos.
          const g = await api("/productos/" + idReal);
          await api("/productos/" + idReal, { ...d, imagenes: fotos.map((x) => x.id), variantes: g.variantes.map((v) => ({ id: v.id, nombre: v.nombre, precio: v.precio_propio, stock: v.stock, antes: v.stock })) });
        }
        if (nuevo) location.hash = "producto/" + idReal; else await producto(id);
      }, "Producto guardado");
    };
    if ($("#borrar")) $("#borrar").onclick = async (e) => { if (confirm(`¿Eliminar “${p.nombre}”? Los pedidos anteriores no se modifican.`) && (await hacer(e.target, () => api("/productos/" + id, undefined, "DELETE"), "Producto eliminado"))) location.hash = "productos"; };
  }

  /* ---------- Listados simples ---------- */
  async function opiniones() {
    const l = await api("/opiniones");
    marco("opiniones", h`<h1>Opiniones</h1><p class="ayuda">Las escriben compradores con el pedido entregado y se publican solas. Ocultá únicamente las que tengan insultos o datos personales.</p>${l.length ? l.map((o) => h`<article class="caja"><b>${"★".repeat(o.puntaje)}${"☆".repeat(5 - o.puntaje)}</b> ${o.producto} · <a href="#pedido/${o.pedido_id}">${num(o.pedido_id)}</a><p style="white-space:pre-line">${o.texto}</p><p class="ayuda">${o.autor}, ${fecha(o.creado)}</p><button class="b" data-op="${o.id}" data-v="${o.visible ? 0 : 1}">${o.visible ? "Ocultar" : "Volver a mostrar"}</button></article>`) : h`<p class="caja">Todavía no hay opiniones.</p>`}`);
    $$("[data-op]").forEach((b) => (b.onclick = async () => (await hacer(b, () => api("/opiniones/" + b.dataset.op, { visible: b.dataset.v === "1" }))) && opiniones()));
  }
  async function arrepentimientos() {
    const l = await api("/arrepentimientos");
    marco("arrepentimientos", h`<h1>Arrepentimientos de compra</h1><p class="ayuda">Tenés 24 horas para confirmarle la gestión al comprador.</p>${l.length ? l.map((a) => h`<article class="caja"><b>${a.codigo}</b> · ${fecha(a.creado)} ${a.resuelto ? chapa("Resuelto", "ok") : chapa("Pendiente", "espera")}<p>${a.nombre}, <a href="mailto:${a.email}?subject=${encodeURIComponent("Arrepentimiento " + a.codigo)}">${a.email}</a>${a.pedido && ` · pedido ${a.pedido}`}</p><p>${a.motivo}</p>${!a.resuelto && h`<button class="b" data-arr="${a.id}">Marcar como resuelto</button>`}</article>`) : h`<p class="caja">No hay solicitudes.</p>`}`);
    $$("[data-arr]").forEach((b) => (b.onclick = async () => (await hacer(b, () => api("/arrepentimientos/" + b.dataset.arr, {}))) && arrepentimientos()));
  }
  async function correos() {
    const l = await api("/correos");
    const T = { pedido_admin: "Nuevo pedido", pedido_cliente: "Confirmación de compra", comprobante_admin: "Comprobante recibido", acreditado_admin: "Pago acreditado", acreditado_cliente: "Pago aprobado", rechazado_cliente: "Pago no verificado", reembolso_cliente: "Reintegro", estado_cliente: "Cambio de estado", alerta_admin: "Alerta", prueba: "Prueba", enlace_cliente: "Enlace del pedido", arrepentimiento_admin: "Arrepentimiento", arrepentimiento_cliente: "Arrepentimiento" };
    marco("correos", h`<h1>Correos</h1><p class="ayuda">Si un envío falla, se reintenta solo durante unas 34 horas.</p>${l.length ? h`<div class="caja tabla"><table><tr><th>Fecha</th><th>Correo</th><th>Para</th><th>Estado</th><th></th></tr>${l.map((c) => h`<tr><td>${fecha(c.creado)}</td><td>${T[c.tipo] ?? c.tipo} ${c.pedido_id && h`<a href="#pedido/${c.pedido_id}">${num(c.pedido_id)}</a>`}</td><td>${c.para === "admin" ? "Vos" : c.para}</td><td>${chapa({ enviado: "Enviado", fallido: "Falló", pendiente: "En espera", enviando: "Enviando" }[c.estado], { enviado: "ok", fallido: "mal" }[c.estado] ?? "espera")}${c.error && h`<br><small>${c.error}</small>`}</td><td>${["fallido", "pendiente"].includes(c.estado) && h`<button class="b" data-re="${c.id}">Reintentar</button>`}</td></tr>`)}</table></div>` : h`<p class="caja">Todavía no se envió ningún correo.</p>`}`);
    $$("[data-re]").forEach((b) => (b.onclick = async () => (await hacer(b, () => api(`/correos/${b.dataset.re}/reintentar`, {}))) && correos()));
  }

  /* ---------- Configuración ---------- */
  async function config(sec) {
    const c = await api("/config");
    const i = (g, k, t, a = "", ay = "") => h`<label>${t}<input name="${k}" value="${c[g][k]}" ${new Crudo(a)}>${ay && h`<small>${ay}</small>`}</label>`;
    const sec_ = (k, t, cuerpo) => h`<section class="caja" id="s-${k}"><h2>${t}</h2><form data-g="${k}">${cuerpo}<button class="b b--p">Guardar</button></form></section>`;
    const filaE = (e) => h`<form class="envio" data-envio="${e.id}"><div class="tres"><label>Nombre<input name="nombre" value="${e.nombre}" required maxlength="80"></label><label>Tipo<select name="tipo"><option value="domicilio" ${e.tipo === "domicilio" && h`selected`}>Envío a domicilio</option><option value="sucursal" ${e.tipo === "sucursal" && h`selected`}>Envío a sucursal del correo</option><option value="retiro" ${e.tipo === "retiro" && h`selected`}>Retiro en persona</option></select></label><label>Costo en pesos<input name="costo" inputmode="decimal" value="${aTexto(e.costo)}" required></label><label>Gratis desde (opcional)<input name="gratis_desde" inputmode="decimal" value="${aTexto(e.gratis_desde)}"></label></div>
      <label>Detalle para el comprador<input name="detalle" value="${e.detalle}" maxlength="300" placeholder="Ej: Llega en 3 a 6 días hábiles por correo"></label>
      <details data-provs><summary>Provincias: <span data-cuantas></span></summary><p class="ayuda">Si no marcás ninguna, este costo vale para todo el país.</p><button type="button" class="b" data-faltan>Marcar las que faltan</button><div class="provs">${c.provincias.map((p) => h`<label><input type="checkbox" name="provincias" value="${p}" ${e.provincias.includes(p) && h`checked`}> ${p}</label>`)}</div></details>
      <div class="fila"><label class="llave"><input type="checkbox" name="activo" ${e.activo && h`checked`}><span></span> Activo</label><button class="b b--p">Guardar</button>${e.id !== "nuevo" && h`<button type="button" class="b b--t mal" data-borrar="${e.id}">Eliminar</button>`}</div></form>`;
    marco("config", h`<h1>Configuración</h1>
      ${sec_("banco", "Transferencia bancaria", h`<div class="tres">${i("banco", "titular", "Titular")}${i("banco", "banco", "Banco o billetera")}${i("banco", "cbu", "CBU o CVU", 'inputmode="numeric"', "22 números. Lo verificamos para evitar errores de tipeo.")}${i("banco", "alias", "Alias")}${i("banco", "cuit", "CUIT o CUIL (opcional)")}</div><label class="llave"><input type="checkbox" name="activo" ${c.banco.activo && h`checked`}><span></span> Aceptar transferencias</label>`)}
      <section class="caja" id="s-envios"><h2>Formas de entrega</h2><p class="ayuda">Para cobrar distinto según el lugar, creá una forma de entrega por zona, con su costo y sus provincias. El comprador elige su provincia, ve solo lo que llega ahí y decide si lo recibe a domicilio o en una sucursal del correo.</p><p class="nota" id="cobertura" hidden></p>${c.envios.map(filaE)}<details class="nuevo"><summary>Agregar forma de entrega</summary>${filaE({ id: "nuevo", nombre: "", tipo: "domicilio", costo: 0, gratis_desde: null, detalle: "", provincias: [], activo: 1 })}</details></section>
      ${sec_("avisos", "Correos", h`<div class="tres">${i("avisos", "email", "Tu correo para recibir avisos", 'type="email"', "Tu Gmail. Acá llegan los pedidos.")}${i("avisos", "remitente", "Correo que envía", 'type="email"', "El que verificaste en Brevo o Resend. Si lo dejás vacío usamos tu correo.")}</div><button type="button" class="b" id="pcorreo">Enviarme un correo de prueba</button>`)}
      <section class="caja" id="s-mp"><h2>Mercado Pago</h2><p>Las claves se cargan en Cloudflare para que nunca queden a la vista. Esta es la dirección para las notificaciones (Webhooks):</p><p class="codigo">${c.webhook}</p><button class="b" id="pmp">Probar conexión</button><p class="ayuda">${c.medios ? `Mercado Pago informa ${c.medios} medios de pago habilitados.` : "Al probar la conexión también traemos los medios de pago habilitados en tu cuenta y sus logos."}</p></section>
      ${sec_("contacto", "Contacto", h`<div class="tres">${i("contacto", "whatsapp", "WhatsApp", 'inputmode="tel"', "Con 549 y característica, sin signos.")}${i("contacto", "email", "Correo público", 'type="email"')}${i("contacto", "telefono", "Teléfono")}${i("contacto", "instagram", "Instagram", 'type="url" placeholder="https://instagram.com/…"')}${i("contacto", "ciudad", "Ciudad")}${i("contacto", "direccion", "Dirección")}${i("contacto", "horario", "Horario de atención")}</div>`)}
      ${sec_("legal", "Datos del vendedor", h`<div class="tres">${i("legal", "razon_social", "Nombre o razón social")}${i("legal", "cuit", "CUIT")}${i("legal", "domicilio", "Domicilio legal")}</div><p class="ayuda">Se muestran al pie de la tienda.</p>`)}
      ${sec_("tienda", "Presentación", i("tienda", "descripcion", "Descripción corta", 'maxlength="200" required', "Aparece en Google, al compartir la tienda y al pie."))}
      ${sec_("reservas", "Reserva de stock", h`<div class="tres">${i("reservas", "mp_minutos", "Minutos para pagar con tarjeta", 'type="number" min="15" max="1440"')}${i("reservas", "efectivo_dias", "Días para pagar un cupón en efectivo", 'type="number" min="1" max="15"')}${i("reservas", "transferencia_horas", "Horas para transferir", 'type="number" min="1" max="240"')}</div><p class="ayuda">Si no pagan en ese plazo, el pedido se cancela y las unidades vuelven al stock. Las transferencias con comprobante no vencen.</p>`)}
      ${sec_("textos", "Textos de las páginas", h`${Object.entries({ faq: "Preguntas frecuentes", envios: "Envíos", cambios: "Cambios y devoluciones", privacidad: "Política de privacidad", terminos: "Términos y condiciones" }).map(([k, t]) => h`<label>${t}<textarea name="${k}" rows="8">${c.textos[k]}</textarea></label>`)}<p class="ayuda">Empezá una línea con “## ” para un título y con “- ” para una lista.</p>`)}`);
    $$("form[data-g]").forEach((f) => (f.onsubmit = (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(f));
      if (f.activo) d.activo = f.activo.checked;
      hacer(e.submitter, () => api("/config/" + f.dataset.g, d), "Guardado");
    }));
    // Provincias a las que llega cada envío, según lo que se ve en pantalla.
    const elegidas = (f) => new FormData(f).getAll("provincias");
    const alcance = (f) => (f.tipo.value === "retiro" || !f.activo.checked ? [] : elegidas(f).length ? elegidas(f) : c.provincias);
    const sinEnvio = (salvo) => {
      const s = new Set($$("form[data-envio]").filter((f) => f !== salvo && f.dataset.envio !== "nuevo" && (!salvo || f.tipo.value === salvo.tipo.value)).flatMap(alcance));
      return c.provincias.filter((p) => !s.has(p));
    };
    const cobertura = () => {
      $$("form[data-envio]").forEach((f) => { $("[data-provs]", f).hidden = f.tipo.value === "retiro"; $("[data-cuantas]", f).textContent = elegidas(f).join(", ") || "todas"; });
      const l = sinEnvio(), n = $("#cobertura");
      n.hidden = !l.length || l.length === c.provincias.length;
      n.textContent = `Sin envío: ${l.join(", ")}.`;
    };
    $("#s-envios").onchange = cobertura;
    $$("[data-faltan]").forEach((b) => (b.onclick = () => {
      const f = b.closest("form"), l = sinEnvio(f);
      if (!l.length) return alert("Todas las provincias ya tienen un envío de este tipo.");
      $$("[name=provincias]", f).forEach((x) => { if (l.includes(x.value)) x.checked = true; });
      cobertura();
    }));
    cobertura();
    $$("form[data-envio]").forEach((f) => (f.onsubmit = async (e) => {
      e.preventDefault();
      const ok = await hacer(e.submitter, () => api("/envios/" + f.dataset.envio, { nombre: f.nombre.value, tipo: f.tipo.value, costo: centavos(f.costo.value) || 0, gratis_desde: f.gratis_desde.value ? centavos(f.gratis_desde.value) : null, detalle: f.detalle.value, activo: f.activo.checked, provincias: new FormData(f).getAll("provincias") }), "Guardado");
      if (ok && f.dataset.envio === "nuevo") config("envios").catch(falla);
    }));
    $$("[data-borrar]").forEach((b) => (b.onclick = async () => confirm("¿Eliminar esta forma de entrega?") && (await hacer(b, () => api("/envios/" + b.dataset.borrar, undefined, "DELETE"))) && config("envios").catch(falla)));
    $("#pcorreo").onclick = (e) => hacer(e.target, () => api("/probar/correo", {}), "Listo. Revisá tu correo, también en spam.");
    $("#pmp").onclick = (e) => hacer(e.target, async () => { const r = await api("/probar/mercadopago", {}); avisar(`Conexión correcta. Medios de pago con logo: ${r.medios}.`); });
    if (sec) $("#s-" + sec)?.scrollIntoView();
  }

  /* ---------- Navegación ---------- */
  const VISTAS = { inicio, pedidos, pedido, productos, producto, opiniones, arrepentimientos, correos, config };
  async function ruta() {
    const [camino, q = ""] = location.hash.slice(1).split("?"), [v, arg] = camino.split("/");
    try { await (VISTAS[v] ?? inicio)(arg, VISTAS[v] === pedidos ? new URLSearchParams(q) : undefined); if (v !== "config") scrollTo(0, 0); } catch (x) { falla(x); }
  }
  addEventListener("hashchange", ruta);
  ruta();
})();
