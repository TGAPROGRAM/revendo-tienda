export interface Env {
  DB: D1Database;
  ARCHIVOS: KVNamespace;
  ASSETS?: Fetcher;
  VERSION?: { id: string };
  // Secretos (se cargan en Cloudflare, nunca en el repositorio)
  ADMIN_PASSWORD?: string;
  MP_ACCESS_TOKEN?: string;
  MP_PUBLIC_KEY?: string;
  MP_WEBHOOK_SECRET?: string;
  RESEND_API_KEY?: string;
  BREVO_API_KEY?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET?: string;
  // Solo para las pruebas automáticas: apuntan a un servidor simulado local
  MP_API?: string;
  RESEND_API?: string;
  BREVO_API?: string;
}

export type PagoEstado = "pendiente" | "pendiente_verificacion" | "aprobado" | "rechazado" | "reembolsado";
export type PedidoEstado = "recibido" | "en_preparacion" | "listo_para_retirar" | "enviado" | "entregado" | "cancelado";
export type Metodo = "mercadopago" | "transferencia";

export const PAGO_TEXTO: Record<PagoEstado, string> = {
  pendiente: "Pendiente",
  pendiente_verificacion: "Pendiente de verificación",
  aprobado: "Aprobado",
  rechazado: "Rechazado",
  reembolsado: "Reembolsado",
};
export const PEDIDO_TEXTO: Record<PedidoEstado, string> = {
  recibido: "Recibido",
  en_preparacion: "En preparación",
  listo_para_retirar: "Listo para retirar",
  enviado: "Enviado",
  entregado: "Entregado",
  cancelado: "Cancelado",
};
export const METODO_TEXTO: Record<Metodo, string> = {
  mercadopago: "Mercado Pago",
  transferencia: "Transferencia bancaria",
};

export interface Pedido {
  id: number;
  token: string;
  ref: string;
  origen: string;
  creado: number;
  nombre: string;
  email: string;
  telefono: string;
  provincia: string;
  localidad: string;
  cp: string;
  calle: string;
  piso: string;
  observaciones: string;
  envio_nombre: string;
  envio_tipo: EnvioTipo;
  envio_detalle: string;
  subtotal: number;
  envio: number;
  total: number;
  metodo: Metodo;
  pago_estado: PagoEstado;
  estado: PedidoEstado;
  stock_estado: "reservado" | "confirmado" | "liberado";
  reserva_vence: number | null;
  intento_hasta: number;
  mp_revisado: number;
  mp_preferencia: string | null;
  mp_ticket: string | null;
  comprobante: string | null;
  comprobantes_subidos: number;
  seguimiento: string;
  seguimiento_url: string;
  alerta: string;
  nota: string;
}

export interface Item {
  id: number;
  pedido_id: number;
  producto_id: number;
  variante_id: number;
  nombre: string;
  variante: string;
  slug: string;
  imagen: string | null;
  precio: number;
  cantidad: number;
}

/** "sucursal" es un envío que se retira en el correo; "retiro" es en persona con el vendedor. */
export type EnvioTipo = "domicilio" | "sucursal" | "retiro";

export interface Envio {
  id: number;
  nombre: string;
  tipo: EnvioTipo;
  costo: number;
  gratis_desde: number | null;
  provincias: string[];
  detalle: string;
  activo: number;
}

/** Error que se le puede mostrar tal cual al usuario. */
export class Aviso extends Error {
  constructor(mensaje: string, public status = 400, public extra: Record<string, unknown> = {}) {
    super(mensaje);
  }
}
