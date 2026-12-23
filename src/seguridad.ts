import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import { Aviso, type Env } from "./tipos";
import { azar, HORA, igual, sha256 } from "./util";

type C = Context<{ Bindings: Env }>;
const COOKIE = "__Host-nexo";
const DURACION = 12 * HORA;

function ip(c: C) {
  const v = c.req.header("cf-connecting-ip") ?? "local";
  // En IPv6 una misma persona controla un bloque /64 entero.
  return v.includes(":") ? v.split(":").slice(0, 4).join(":") : v;
}

/** Suma un uso y falla si se superó el máximo dentro de la ventana. */
export async function limitar(c: C, accion: string, max: number, ventana: number) {
  const ahora = Date.now();
  const clave = await sha256(`${accion}|${ip(c)}`); // no se guarda la IP
  const r = await c.env.DB.prepare(
    `INSERT INTO limites VALUES (?1, 1, ?2)
     ON CONFLICT(clave) DO UPDATE SET
       cuenta = CASE WHEN vence < ?3 THEN 1 ELSE cuenta + 1 END,
       vence = CASE WHEN vence < ?3 THEN ?2 ELSE vence END
     RETURNING cuenta`,
  ).bind(clave, ahora + ventana, ahora).first<{ cuenta: number }>();
  if (r!.cuenta > max) throw new Aviso("Hiciste demasiados intentos. Esperá unos minutos y volvé a probar.", 429);
  return () => c.env.DB.prepare("DELETE FROM limites WHERE clave=?").bind(clave).run();
}

/** Rechaza pedidos que no salgan de la propia tienda (CSRF). */
export function mismoOrigen(c: C) {
  const o = c.req.header("origin");
  if (o !== new URL(c.req.url).origin) throw new Aviso("Solicitud no permitida.", 403);
}

/** Campo trampa que las personas no ven, y Turnstile si está configurado. */
export async function antispam(c: C, d: Record<string, unknown>) {
  if (d.sitio_web) throw new Aviso("No pudimos procesar el formulario.", 400);
  if (!c.env.TURNSTILE_SECRET || !c.env.TURNSTILE_SITE_KEY) return;
  const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ secret: c.env.TURNSTILE_SECRET, response: d.turnstile, remoteip: c.req.header("cf-connecting-ip") }),
  });
  if (!((await r.json()) as { success: boolean }).success) throw new Aviso("No pudimos verificar que seas una persona. Recargá la página y probá de nuevo.", 403);
}

/* ---------- Sesión del administrador ---------- */
export const claveAdminValida = (env: Env) => (env.ADMIN_PASSWORD ?? "").length >= 12;

export async function ingresar(c: C, clave: string) {
  if (!claveAdminValida(c.env)) throw new Aviso("Falta configurar la contraseña del panel (ADMIN_PASSWORD, de 12 caracteres o más) en Cloudflare.", 503);
  const perdonar = await limitar(c, "ingreso", 5, HORA / 4);
  if (!igual(await sha256(clave), await sha256(c.env.ADMIN_PASSWORD!))) throw new Aviso("La contraseña no es correcta.", 401);
  await perdonar();
  const token = azar();
  await c.env.DB.prepare("INSERT INTO sesiones VALUES (?,?)").bind(await huella(c.env, token), Date.now() + DURACION).run();
  c.header("set-cookie", `${COOKIE}=${token}; Path=/; Max-Age=${DURACION / 1000}; HttpOnly; Secure; SameSite=Strict`);
}
/** La huella incluye la contraseña: al cambiarla se cierran todas las sesiones. */
const huella = (env: Env, token: string) => sha256(token + env.ADMIN_PASSWORD);

export async function haySesion(c: C) {
  const t = getCookie(c, COOKIE);
  if (!t || !claveAdminValida(c.env)) return false;
  return !!(await c.env.DB.prepare("SELECT 1 FROM sesiones WHERE hash=? AND vence>?").bind(await huella(c.env, t), Date.now()).first());
}
export async function salir(c: C) {
  const t = getCookie(c, COOKIE);
  if (t) await c.env.DB.prepare("DELETE FROM sesiones WHERE hash=?").bind(await huella(c.env, t)).run();
  c.header("set-cookie", `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`);
}

/* ---------- Cabeceras ---------- */
const CSP = [
  "default-src 'self'", "img-src 'self' data: blob: https://*.mlstatic.com", "style-src 'self' 'unsafe-inline'",
  "script-src 'self' https://challenges.cloudflare.com", "frame-src https://challenges.cloudflare.com",
  "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
].join("; ");
// La página de pago carga el SDK de Mercado Pago, que a su vez trae recursos de varios dominios propios.
const CSP_PAGO = "object-src 'none'; base-uri 'self'; frame-ancestors 'none'";

export function cabeceras(h: Headers, ruta: string) {
  if (!h.has("content-security-policy")) h.set("content-security-policy", ruta.endsWith("/pagar") ? CSP_PAGO : CSP);
  h.set("x-content-type-options", "nosniff");
  h.set("referrer-policy", "strict-origin-when-cross-origin");
  h.set("strict-transport-security", "max-age=31536000");
  h.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  if (!h.has("cache-control")) h.set("cache-control", "no-store");
}
