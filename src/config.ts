import type { Env } from "./tipos";
import { TEXTOS } from "./textos";

export const DEFECTO = {
  tienda: { descripcion: "Comprá online sin crear una cuenta y seguí tu pedido en todo momento." },
  contacto: { whatsapp: "", email: "", telefono: "", instagram: "", ciudad: "", direccion: "", horario: "" },
  legal: { razon_social: "", cuit: "", domicilio: "" },
  banco: { activo: false, titular: "", cuit: "", banco: "", cbu: "", alias: "" },
  avisos: { email: "", remitente: "" },
  reservas: { mp_minutos: 45, efectivo_dias: 3, transferencia_horas: 48 },
  textos: TEXTOS,
  // Uso interno: medios de pago que informa Mercado Pago para esta cuenta
  mp_medios: { fecha: 0, lista: [] as { id: string; nombre: string; tipo: string; logo: string }[] },
};
export type Config = typeof DEFECTO;

export async function leerConfig(env: Env): Promise<Config> {
  const { results } = await env.DB.prepare("SELECT clave, valor FROM config").all<{ clave: string; valor: string }>();
  const c = structuredClone(DEFECTO) as Record<string, object>;
  for (const r of results) if (r.clave in c) c[r.clave] = { ...c[r.clave], ...JSON.parse(r.valor) };
  return c as unknown as Config;
}
export function guardarConfig(env: Env, clave: keyof Config, valor: object) {
  return env.DB.prepare("INSERT INTO config VALUES (?,?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor")
    .bind(clave, JSON.stringify(valor)).run();
}

/** Solo se ofrece un medio de pago si está realmente configurado. */
export const mpActivo = (env: Env) => !!(env.MP_ACCESS_TOKEN && env.MP_PUBLIC_KEY && env.MP_WEBHOOK_SECRET);
export const bancoActivo = (c: Config) => !!(c.banco.activo && c.banco.titular && c.banco.banco && c.banco.cbu);
