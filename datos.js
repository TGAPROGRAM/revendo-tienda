/* =========================================================
   datos.js — ACÁ EDITÁS TODO TU NEGOCIO (no hace falta tocar nada más)
   ========================================================= */

const NEGOCIO = {
  nombre: "Revendo",
  eslogan: "Comprá y vendé usado, con confianza.",
  // Tu número con código de país, SIN +, espacios ni guiones.
  // Argentina: 549 + característica + número  (ej: 5491122334455)
  whatsapp: "5492984603366",
  email: "hola@revendo.com.ar",
  instagram: "https://instagram.com/revendo",
  mercadoLibreTienda: "https://www.mercadolibre.com.ar/",
  ciudad: "Buenos Aires",
  horario: "Lun a Sáb · 10 a 19 h",
  moneda: "ARS",

  // Interruptor para el futuro carrito / pago online.
  // Dejalo en false hasta que lo implementemos.
  carritoActivo: false,
};

/* ---------------------------------------------------------
   PRODUCTOS
   - imagen: poné tus fotos en la carpeta "img/" (ideal: cuadradas, 800x800, .jpg o .webp)
   - mercadoLibre: link a la publicación (o "" si no está publicada)
   - estado: "Nuevo", "Usado - Excelente", "Usado - Muy bueno", etc.
   - vendido: true para mostrarlo como vendido
   --------------------------------------------------------- */
const PRODUCTOS = [
  {
    id: 1,
    nombre: "iPhone 12 128 GB",
    precio: 420000,
    categoria: "Celulares",
    estado: "Usado - Excelente",
    imagen: "img/iphone12.jpg",
    descripcion: "Batería 88%. Con caja y cargador.",
    mercadoLibre: "https://www.mercadolibre.com.ar/",
    vendido: false,
  },
  {
    id: 2,
    nombre: "Samsung Galaxy A54",
    precio: 310000,
    categoria: "Celulares",
    estado: "Usado - Muy bueno",
    imagen: "img/a54.jpg",
    descripcion: "Libre de fábrica. Funda de regalo.",
    mercadoLibre: "",
    vendido: false,
  },
  {
    id: 3,
    nombre: "Notebook Lenovo IdeaPad 3",
    precio: 520000,
    categoria: "Computación",
    estado: "Usado - Excelente",
    imagen: "img/lenovo.jpg",
    descripcion: "Ryzen 5, 8 GB RAM, SSD 256 GB.",
    mercadoLibre: "https://www.mercadolibre.com.ar/",
    vendido: false,
  },
  {
    id: 4,
    nombre: "PlayStation 4 Slim 1 TB",
    precio: 290000,
    categoria: "Consolas",
    estado: "Usado - Muy bueno",
    imagen: "img/ps4.jpg",
    descripcion: "Con 2 joysticks y 3 juegos.",
    mercadoLibre: "https://www.mercadolibre.com.ar/",
    vendido: false,
  },
  {
    id: 5,
    nombre: "Auriculares JBL Tune 510BT",
    precio: 45000,
    categoria: "Audio",
    estado: "Nuevo",
    imagen: "img/jbl.jpg",
    descripcion: "Bluetooth, 40 h de batería. Sellados.",
    mercadoLibre: "",
    vendido: false,
  },
  {
    id: 6,
    nombre: "Smart TV LG 43\" 4K",
    precio: 380000,
    categoria: "TV y Video",
    estado: "Usado - Excelente",
    imagen: "img/tv-lg.jpg",
    descripcion: "WebOS, control mágico incluido.",
    mercadoLibre: "https://www.mercadolibre.com.ar/",
    vendido: true,
  },
];
