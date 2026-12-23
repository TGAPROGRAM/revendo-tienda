# NEXO · Tienda online

Tienda con catálogo, carrito, checkout sin registro, Mercado Pago (Checkout Bricks), transferencia bancaria, correos automáticos y panel de administración. Corre completa en el plan gratuito de Cloudflare.

| Pieza | Servicio |
| --- | --- |
| Páginas y servidor | Cloudflare Workers (`src/`) |
| Productos, pedidos, stock, pagos y configuración | Cloudflare D1 |
| Fotos y comprobantes | Cloudflare Workers KV |
| Correos | Brevo o Resend |
| Cobros con tarjeta, dinero en cuenta y efectivo | Mercado Pago |

Los productos, los precios, el stock, los datos bancarios y los textos se manejan desde `/admin`. No hace falta tocar el código.

## Publicar

1. En Cloudflare: **Workers & Pages > Create application > GitHub** y elegí este repositorio. El nombre del proyecto tiene que ser `nexo-tienda`, igual que en `wrangler.jsonc`. Comando de publicación: `npx wrangler deploy`.
2. La base de datos y el almacén de archivos se crean solos en la primera publicación, y las tablas en la primera visita. Si la publicación falla por eso, crealos a mano en **Storage & Databases** y agregá `"database_id"` e `"id"` en `wrangler.jsonc`.
3. En el Worker, **Settings > Variables and Secrets**, cargá como *Secret*:

| Nombre | Para qué | Obligatorio |
| --- | --- | --- |
| `ADMIN_PASSWORD` | Contraseña del panel, 12 caracteres o más | Sí |
| `BREVO_API_KEY` o `RESEND_API_KEY` | Enviar correos | Sí, una |
| `MP_ACCESS_TOKEN`, `MP_PUBLIC_KEY`, `MP_WEBHOOK_SECRET` | Mercado Pago | Para cobrar con Mercado Pago |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` | Protección contra robots | No |

4. Entrá a `/admin`: la lista “Puesta en marcha” muestra qué falta.

Webhook de Mercado Pago: `https://TU-DIRECCION/api/webhooks/mercadopago`, evento **Pagos**.

## Desarrollo

```sh
npm install
cp .dev.vars.example .dev.vars   # completar al menos ADMIN_PASSWORD
npm run dev                      # http://localhost:8787
npm run tipos                    # revisa tipos
npm test                         # prueba la tienda completa con Mercado Pago y correo simulados
```

## Cómo se cuida cada venta

- El navegador manda solo productos y cantidades. Precios, envío y total los calcula el servidor.
- Crear un pedido descuenta el stock en la misma transacción, y la base rechaza cualquier stock negativo. Si no se paga a tiempo, una tarea cada 5 minutos lo devuelve.
- Un pago de Mercado Pago se aprueba solo después de leerlo desde su API y verificar pedido, moneda e importe. El webhook valida la firma, y la tarea periódica revisa lo que un aviso perdido pudiera dejar pendiente.
- Los correos salen de una bandeja con clave única: se reintentan sin duplicarse.
- Los pedidos se consultan con un enlace secreto de 256 bits, y los comprobantes solo con la sesión del panel.

## Respaldo

- D1 guarda 7 días de historial en el plan gratuito. Para volver atrás: `npx wrangler d1 time-travel restore nexo-tienda --timestamp=FECHA`.
- Desde **Panel > Inicio > Copia de seguridad** se descarga todo en un archivo. No incluye fotos ni comprobantes.

La tipografía Figtree se distribuye con licencia OFL (`public/fonts/OFL.txt`).
