/* Checkout Bricks: el formulario es de Mercado Pago y los datos de la tarjeta van directo a ellos. */
(() => {
  const { $, api } = window.Nexo;
  const d = JSON.parse($("#pago").textContent);
  const error = (t) => { const e = $("[data-error]"); e.textContent = t; e.hidden = !t; if (t) e.scrollIntoView({ block: "center", behavior: "smooth" }); };
  const alPedido = () => location.replace(`/pedido/${d.token}?gracias=1`);

  const s = document.createElement("script");
  s.src = "https://sdk.mercadopago.com/js/v2";
  s.onerror = () => { $("[data-carga]").hidden = true; error("No pudimos cargar el formulario de Mercado Pago. Revisá tu conexión o si un bloqueador de anuncios lo está frenando, y recargá la página."); };
  s.onload = async () => {
    const mp = new window.MercadoPago(d.clave, { locale: "es-AR" });
    await mp.bricks().create("payment", "brick", {
      initialization: { amount: d.monto, payer: { email: d.email }, ...(d.preferencia ? { preferenceId: d.preferencia } : {}) },
      customization: {
        paymentMethods: { creditCard: "all", debitCard: "all", prepaidCard: "all", ticket: "all", ...(d.preferencia ? { mercadoPago: "all" } : {}) },
        visual: { style: { theme: "default", customVariables: { baseColor: "#153B73" } } },
      },
      callbacks: {
        onReady: () => { const c = $("[data-carga]"); if (c) c.hidden = true; },
        onSubmit: async ({ selectedPaymentMethod, formData }) => {
          error("");
          // Con dinero en cuenta, el propio Brick lleva a Mercado Pago y después vuelve a la tienda.
          if (selectedPaymentMethod === "wallet_purchase" || selectedPaymentMethod === "onboarding_credits" || !formData) return;
          try {
            const r = await api(`/api/pedidos/${d.token}/pago`, { body: formData });
            if (r.estado === "rechazado") throw new Error(r.mensaje);
            alPedido();
          } catch (x) {
            if (x.recargar || x.incierto) { error(x.message); setTimeout(alPedido, 4000); } else error(x.red ? "Se cortó la conexión. Antes de volver a pagar, recargá la página para ver si el pago entró." : x.message);
            throw x;
          }
        },
        onError: (e) => { console.error(e); if (e?.type === "critical") error("El formulario de Mercado Pago tuvo un problema. Recargá la página."); },
      },
    });
  };
  document.head.append(s);
})();
