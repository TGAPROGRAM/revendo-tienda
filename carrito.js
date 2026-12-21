/* =========================================================
   carrito.js — PREPARADO PARA EL FUTURO (hoy está apagado)
   ---------------------------------------------------------
   Guarda productos en el navegador (localStorage).
   Cuando quieras vender online:
     1) Poné carritoActivo: true en datos.js
     2) Implementamos el panel del carrito y el botón "Pagar"
        con Mercado Pago (Checkout Pro) en la función pagar().
   ========================================================= */

const Carrito = {
  CLAVE: "carrito_v1",

  items() {
    try { return JSON.parse(localStorage.getItem(this.CLAVE)) || []; }
    catch { return []; }
  },

  guardar(items) {
    localStorage.setItem(this.CLAVE, JSON.stringify(items));
    document.dispatchEvent(new CustomEvent("carrito:cambio", { detail: items }));
  },

  agregar(id, cantidad = 1) {
    const items = this.items();
    const item = items.find(i => i.id === id);
    if (item) item.cantidad += cantidad;
    else items.push({ id, cantidad });
    this.guardar(items);
  },

  quitar(id) {
    this.guardar(this.items().filter(i => i.id !== id));
  },

  vaciar() { this.guardar([]); },

  cantidad() { return this.items().reduce((n, i) => n + i.cantidad, 0); },

  total() {
    return this.items().reduce((suma, i) => {
      const p = PRODUCTOS.find(p => p.id === i.id);
      return suma + (p ? p.precio * i.cantidad : 0);
    }, 0);
  },

  // FUTURO: acá se conecta el pago online (necesita un pequeño servidor).
  pagar() {
    alert("El pago online todavía no está disponible. Escribinos por WhatsApp.");
  },
};
