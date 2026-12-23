/**
 * Esquema de la base. El Worker aplica solo las versiones que falten la primera
 * vez que arranca, así no hace falta correr comandos después de publicar.
 * Para cambiar el esquema: agregar un bloque nuevo al final, nunca editar uno ya publicado.
 */
const VERSIONES: string[][] = [
  [
    `CREATE TABLE productos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      nombre TEXT NOT NULL,
      descripcion TEXT NOT NULL DEFAULT '',
      specs TEXT NOT NULL DEFAULT '[]',
      categoria TEXT NOT NULL DEFAULT '',
      precio INTEGER NOT NULL CHECK (precio >= 0),
      descuento INTEGER NOT NULL DEFAULT 0 CHECK (descuento BETWEEN 0 AND 90),
      descuento_desde INTEGER,
      descuento_hasta INTEGER,
      activo INTEGER NOT NULL DEFAULT 0,
      eliminado INTEGER NOT NULL DEFAULT 0,
      creado INTEGER NOT NULL,
      modificado INTEGER NOT NULL
    )`,
    // El CHECK de stock es la garantía final: ninguna operación puede dejarlo negativo.
    `CREATE TABLE variantes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      producto_id INTEGER NOT NULL REFERENCES productos(id),
      nombre TEXT NOT NULL DEFAULT '',
      precio INTEGER CHECK (precio IS NULL OR precio >= 0),
      stock INTEGER NOT NULL DEFAULT 0 CONSTRAINT stock_suficiente CHECK (stock >= 0),
      orden INTEGER NOT NULL DEFAULT 0,
      eliminado INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE INDEX variantes_producto ON variantes(producto_id)`,
    `CREATE TABLE imagenes (
      id TEXT PRIMARY KEY,
      producto_id INTEGER NOT NULL REFERENCES productos(id),
      orden INTEGER NOT NULL DEFAULT 0,
      ancho INTEGER NOT NULL DEFAULT 0,
      alto INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE INDEX imagenes_producto ON imagenes(producto_id)`,
    `CREATE TABLE envios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      tipo TEXT NOT NULL CHECK (tipo IN ('domicilio','retiro')),
      costo INTEGER NOT NULL DEFAULT 0 CHECK (costo >= 0),
      gratis_desde INTEGER,
      provincias TEXT NOT NULL DEFAULT '[]',
      detalle TEXT NOT NULL DEFAULT '',
      activo INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE TABLE pedidos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT NOT NULL UNIQUE,
      ref TEXT NOT NULL UNIQUE,
      clave TEXT NOT NULL UNIQUE,
      origen TEXT NOT NULL,
      creado INTEGER NOT NULL,
      nombre TEXT NOT NULL, email TEXT NOT NULL, telefono TEXT NOT NULL,
      provincia TEXT NOT NULL DEFAULT '', localidad TEXT NOT NULL DEFAULT '', cp TEXT NOT NULL DEFAULT '',
      calle TEXT NOT NULL DEFAULT '', piso TEXT NOT NULL DEFAULT '',
      observaciones TEXT NOT NULL DEFAULT '',
      envio_nombre TEXT NOT NULL, envio_tipo TEXT NOT NULL, envio_detalle TEXT NOT NULL DEFAULT '',
      subtotal INTEGER NOT NULL, envio INTEGER NOT NULL, total INTEGER NOT NULL CHECK (total > 0),
      metodo TEXT NOT NULL CHECK (metodo IN ('mercadopago','transferencia')),
      pago_estado TEXT NOT NULL CHECK (pago_estado IN ('pendiente','pendiente_verificacion','aprobado','rechazado','reembolsado')),
      estado TEXT NOT NULL DEFAULT 'recibido' CHECK (estado IN ('recibido','en_preparacion','listo_para_retirar','enviado','entregado','cancelado')),
      stock_estado TEXT NOT NULL DEFAULT 'reservado' CHECK (stock_estado IN ('reservado','confirmado','liberado')),
      reserva_vence INTEGER,
      intento_hasta INTEGER NOT NULL DEFAULT 0,
      mp_revisado INTEGER NOT NULL DEFAULT 0,
      mp_preferencia TEXT,
      mp_ticket TEXT,
      comprobante TEXT,
      comprobantes_subidos INTEGER NOT NULL DEFAULT 0,
      seguimiento TEXT NOT NULL DEFAULT '', seguimiento_url TEXT NOT NULL DEFAULT '',
      alerta TEXT NOT NULL DEFAULT '',
      nota TEXT NOT NULL DEFAULT ''
    )`,
    `CREATE INDEX pedidos_creado ON pedidos(creado)`,
    `CREATE INDEX pedidos_reserva ON pedidos(stock_estado, reserva_vence)`,
    `CREATE TABLE items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pedido_id INTEGER NOT NULL REFERENCES pedidos(id),
      producto_id INTEGER NOT NULL,
      variante_id INTEGER NOT NULL,
      nombre TEXT NOT NULL, variante TEXT NOT NULL DEFAULT '', slug TEXT NOT NULL, imagen TEXT,
      precio INTEGER NOT NULL, cantidad INTEGER NOT NULL CHECK (cantidad > 0),
      UNIQUE (pedido_id, variante_id)
    )`,
    `CREATE TABLE pagos (
      id TEXT PRIMARY KEY,
      pedido_id INTEGER NOT NULL REFERENCES pedidos(id),
      estado TEXT NOT NULL,
      detalle TEXT NOT NULL DEFAULT '',
      monto INTEGER NOT NULL,
      medio TEXT NOT NULL DEFAULT '',
      prueba INTEGER NOT NULL DEFAULT 0,
      valido INTEGER NOT NULL DEFAULT 1,
      creado INTEGER NOT NULL,
      actualizado INTEGER NOT NULL
    )`,
    `CREATE INDEX pagos_pedido ON pagos(pedido_id)`,
    `CREATE TABLE historial (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pedido_id INTEGER NOT NULL REFERENCES pedidos(id),
      fecha INTEGER NOT NULL,
      texto TEXT NOT NULL,
      publico INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE INDEX historial_pedido ON historial(pedido_id)`,
    // Bandeja de salida: "clave" única evita correos duplicados.
    `CREATE TABLE correos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clave TEXT NOT NULL UNIQUE,
      tipo TEXT NOT NULL,
      para TEXT NOT NULL,
      pedido_id INTEGER,
      datos TEXT NOT NULL DEFAULT '{}',
      estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','enviando','enviado','fallido')),
      intentos INTEGER NOT NULL DEFAULT 0,
      proximo INTEGER NOT NULL,
      error TEXT NOT NULL DEFAULT '',
      creado INTEGER NOT NULL,
      enviado INTEGER
    )`,
    `CREATE INDEX correos_cola ON correos(estado, proximo)`,
    `CREATE TABLE opiniones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL UNIQUE REFERENCES items(id),
      producto_id INTEGER NOT NULL,
      autor TEXT NOT NULL,
      puntaje INTEGER NOT NULL CHECK (puntaje BETWEEN 1 AND 5),
      texto TEXT NOT NULL DEFAULT '',
      visible INTEGER NOT NULL DEFAULT 1,
      creado INTEGER NOT NULL
    )`,
    `CREATE INDEX opiniones_producto ON opiniones(producto_id)`,
    `CREATE TABLE arrepentimientos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      codigo TEXT NOT NULL UNIQUE,
      nombre TEXT NOT NULL, email TEXT NOT NULL, pedido TEXT NOT NULL DEFAULT '', motivo TEXT NOT NULL DEFAULT '',
      resuelto INTEGER NOT NULL DEFAULT 0,
      creado INTEGER NOT NULL
    )`,
    `CREATE TABLE config (clave TEXT PRIMARY KEY, valor TEXT NOT NULL)`,
    `CREATE TABLE sesiones (hash TEXT PRIMARY KEY, vence INTEGER NOT NULL)`,
    `CREATE TABLE limites (clave TEXT PRIMARY KEY, cuenta INTEGER NOT NULL, vence INTEGER NOT NULL)`,

    // Datos que ya tenía la página anterior. Los productos entran ocultos y sin stock:
    // no se ven en la tienda hasta que se revisen y activen desde el panel.
    `INSERT INTO config VALUES ('contacto', '{"whatsapp":"5492984603366","horario":"Lunes a sábado de 10 a 19 h"}')`,
    `INSERT INTO productos (slug,nombre,descripcion,categoria,precio,creado,modificado) VALUES
      ('iphone-12-128-gb','iPhone 12 128 GB','Con caja y cargador.','Celulares',42000000,0,0),
      ('samsung-galaxy-a54','Samsung Galaxy A54','Libre de fábrica. Funda de regalo.','Celulares',31000000,0,0),
      ('notebook-lenovo-ideapad-3','Notebook Lenovo IdeaPad 3','Ryzen 5, 8 GB RAM, SSD 256 GB.','Computación',52000000,0,0),
      ('playstation-4-slim-1-tb','PlayStation 4 Slim 1 TB','Con 2 joysticks y 3 juegos.','Consolas',29000000,0,0),
      ('auriculares-jbl-tune-510bt','Auriculares JBL Tune 510BT','Bluetooth, 40 h de batería.','Audio',4500000,0,0),
      ('smart-tv-lg-43-4k','Smart TV LG 43" 4K','WebOS, control mágico incluido.','TV y video',38000000,0,0)`,
    `INSERT INTO variantes (producto_id) SELECT id FROM productos`,
    `INSERT INTO envios (nombre,tipo,detalle) VALUES
      ('Retiro en persona','retiro','Coordinamos día y lugar cuando el pedido esté listo.'),
      ('Envío a domicilio','domicilio','')`,
  ],
  [
    // El tipo original solo admite domicilio o retiro: la entrega en sucursal del correo es un envío con esta marca.
    `ALTER TABLE envios ADD COLUMN sucursal INTEGER NOT NULL DEFAULT 0`,
    `UPDATE envios SET activo=0 WHERE tipo='domicilio'`,
    // Costos aproximados de diciembre de 2026 para un paquete chico. Se editan desde el panel.
    `INSERT INTO envios (nombre,tipo,sucursal,costo,provincias,detalle,activo) VALUES
      ('Andreani a domicilio','domicilio',0,1300000,'["Buenos Aires","Ciudad Autónoma de Buenos Aires","Córdoba","Entre Ríos","La Pampa","Santa Fe"]','Te llega a tu dirección.',1),
      ('Andreani a sucursal','domicilio',1,1000000,'["Buenos Aires","Ciudad Autónoma de Buenos Aires","Córdoba","Entre Ríos","La Pampa","Santa Fe"]','Lo retirás en una sucursal de Andreani de tu zona.',1),
      ('Andreani a domicilio','domicilio',0,1420000,'["Catamarca","Chaco","Corrientes","Formosa","Jujuy","La Rioja","Mendoza","Misiones","Salta","San Juan","San Luis","Santiago del Estero","Tucumán"]','Te llega a tu dirección.',1),
      ('Andreani a sucursal','domicilio',1,1100000,'["Catamarca","Chaco","Corrientes","Formosa","Jujuy","La Rioja","Mendoza","Misiones","Salta","San Juan","San Luis","Santiago del Estero","Tucumán"]','Lo retirás en una sucursal de Andreani de tu zona.',1),
      ('Andreani a domicilio','domicilio',0,1490000,'["Chubut","Neuquén","Río Negro"]','Te llega a tu dirección.',1),
      ('Andreani a sucursal','domicilio',1,1100000,'["Chubut","Neuquén","Río Negro"]','Lo retirás en una sucursal de Andreani de tu zona.',1),
      ('Andreani a domicilio','domicilio',0,1900000,'["Santa Cruz","Tierra del Fuego"]','Te llega a tu dirección.',1),
      ('Andreani a sucursal','domicilio',1,1450000,'["Santa Cruz","Tierra del Fuego"]','Lo retirás en una sucursal de Andreani de tu zona.',1)`,
  ],
];

let listo: Promise<void> | null = null;

export function asegurarEsquema(db: D1Database) {
  listo ??= migrar(db).catch((e) => { listo = null; throw e; });
  return listo;
}

async function migrar(db: D1Database) {
  const actual = async () => {
    const t = await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='version'").first();
    return t ? (await db.prepare("SELECT max(n) n FROM version").first<{ n: number }>())?.n ?? 0 : 0;
  };
  for (let n = await actual(); n < VERSIONES.length; n++) {
    try {
      // batch() es una transacción: o se aplica la versión entera o nada.
      await db.batch([
        ...(n === 0 ? [db.prepare("CREATE TABLE version (n INTEGER PRIMARY KEY)")] : []),
        db.prepare("INSERT INTO version VALUES (?)").bind(n + 1),
        ...VERSIONES[n].map((s) => db.prepare(s)),
      ]);
    } catch (e) {
      // Otra instancia pudo haberla aplicado al mismo tiempo.
      if ((await actual()) <= n) throw e;
    }
  }
}
