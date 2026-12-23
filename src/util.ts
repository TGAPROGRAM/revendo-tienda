import { Aviso } from "./tipos";

/* ---------- HTML seguro: todo valor se escapa salvo lo marcado como crudo ---------- */
export class Crudo {
  constructor(public s: string) {}
  toString() { return this.s; }
}
export const crudo = (s: string) => new Crudo(s);
export const esc = (v: unknown) =>
  String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function parte(v: unknown): string {
  if (v === null || v === undefined || v === false || v === true) return "";
  if (v instanceof Crudo) return v.s;
  if (Array.isArray(v)) return v.map(parte).join("");
  return esc(v);
}
export function html(t: TemplateStringsArray, ...v: unknown[]): Crudo {
  let s = t[0];
  for (let i = 0; i < v.length; i++) s += parte(v[i]) + t[i + 1];
  return new Crudo(s);
}
/** JSON dentro de una etiqueta <script> de datos. */
export const jsonHtml = (d: unknown) => crudo(JSON.stringify(d).replace(/</g, "\\u003c"));

/** Texto plano con "## títulos", "- listas" y párrafos. */
export function textoHtml(t: string): Crudo {
  const bloques = t.replace(/\r/g, "").split(/\n{2,}|\n(?=## )|(?<=^## .*)\n/m);
  return crudo(bloques.map((b) => b.trim()).filter(Boolean).map((b) => {
    if (b.startsWith("## ")) return `<h2>${esc(b.slice(3))}</h2>`;
    const l = b.split("\n");
    if (l.every((x) => x.startsWith("- "))) return `<ul>${l.map((x) => `<li>${esc(x.slice(2))}</li>`).join("")}</ul>`;
    return `<p>${l.map(esc).join("<br>")}</p>`;
  }).join(""));
}
/** Separa un texto en pares { título, cuerpo } usando los "## ". */
export function secciones(t: string) {
  return t.replace(/\r/g, "").split(/^## /m).slice(1).map((s) => {
    const n = s.indexOf("\n");
    return n < 0 ? { t: s.trim(), c: "" } : { t: s.slice(0, n).trim(), c: s.slice(n + 1).trim() };
  });
}

/* ---------- Dinero (siempre en centavos enteros) y fechas ---------- */
const f0 = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
const f2 = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const pesos = (c: number) => "$ " + (c % 100 ? f2 : f0).format(c / 100);

const ZONA = "America/Argentina/Buenos_Aires";
const fFecha = new Intl.DateTimeFormat("es-AR", { timeZone: ZONA, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export const fecha = (ms: number) => fFecha.format(ms).replace(",", "") + " h";
/** Fecha ISO con el huso de Argentina (UTC-3 todo el año), como la pide Mercado Pago. */
export const isoArg = (ms: number) => new Date(ms - 3 * 36e5).toISOString().replace("Z", "-03:00");

export const numero = (id: number) => "#" + String(id).padStart(4, "0");
export const MIN = 60_000, HORA = 60 * MIN, DIA = 24 * HORA;

/* ---------- Identificadores ---------- */
export function azar(bytes = 32) {
  return [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export async function sha256(t: string) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)));
}
/** Identificador con formato UUID, siempre el mismo para el mismo texto. */
export async function uuidDe(t: string) {
  const h = await sha256(t);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
export const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
export async function hmac(clave: string, t: string) {
  const e = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", e.encode(clave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, e.encode(t)));
}
/** Compara dos hashes del mismo largo sin revelar en qué carácter difieren. */
export function igual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
export const simple = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
export const slug = (t: string) => simple(t).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "producto";

/* ---------- Validación ---------- */
type Datos = Record<string, unknown>;
export function objeto(v: unknown): Datos {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Aviso("Los datos enviados no son válidos.");
  return v as Datos;
}
export function texto(d: Datos, campo: string, nombre: string, o: { max?: number; min?: number; opcional?: boolean; lineas?: boolean } = {}) {
  const { max = 120, min = 1, opcional = false, lineas = false } = o;
  const v = d[campo];
  let s = typeof v === "string" || typeof v === "number" ? String(v).trim() : "";
  // eslint-disable-next-line no-control-regex
  s = lineas ? s.replace(/\r/g, "").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ") : s.replace(/[\u0000-\u001f\u007f]+/g, " ");
  if (!s) {
    if (opcional) return "";
    throw new Aviso(`Completá el campo “${nombre}”.`, 400, { campo });
  }
  if (s.length < min) throw new Aviso(`“${nombre}” es demasiado corto.`, 400, { campo });
  if (s.length > max) throw new Aviso(`“${nombre}” es demasiado largo (máximo ${max} caracteres).`, 400, { campo });
  return s;
}
export function correo(d: Datos, campo = "email", nombre = "Correo electrónico", opcional = false) {
  const s = texto(d, campo, nombre, { max: 160, opcional }).toLowerCase();
  if (s && !/^[^\s@<>"',;:()\\]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s)) throw new Aviso("Revisá el correo electrónico: no parece válido.", 400, { campo });
  return s;
}
export function entero(d: Datos, campo: string, nombre: string, min: number, max: number) {
  const n = typeof d[campo] === "string" && (d[campo] as string).trim() !== "" ? Number(d[campo]) : d[campo];
  if (typeof n !== "number" || !Number.isInteger(n) || n < min || n > max) throw new Aviso(`Revisá el valor de “${nombre}”.`, 400, { campo });
  return n;
}
export function enlace(d: Datos, campo: string, nombre: string) {
  const s = texto(d, campo, nombre, { max: 500, opcional: true });
  if (!s) return "";
  const u = URL.canParse(s) ? new URL(s) : null;
  if (!u || (u.protocol !== "https:" && u.protocol !== "http:")) throw new Aviso(`“${nombre}” tiene que ser un enlace que empiece con https://`, 400, { campo });
  return u.href;
}
/** CBU y CVU comparten el mismo dígito verificador: detecta errores de tipeo. */
export function cbuValido(c: string) {
  if (!/^\d{22}$/.test(c)) return false;
  const verifica = (b: string, pesos: number[]) => {
    const n = b.length - 1;
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(b[i]) * pesos[i % pesos.length];
    return (10 - (s % 10)) % 10 === Number(b[n]);
  };
  return verifica(c.slice(0, 8), [7, 1, 3, 9]) && verifica(c.slice(8), [3, 9, 7, 1]);
}

export const PROVINCIAS = ["Buenos Aires", "Ciudad Autónoma de Buenos Aires", "Catamarca", "Chaco", "Chubut", "Córdoba", "Corrientes", "Entre Ríos", "Formosa", "Jujuy", "La Pampa", "La Rioja", "Mendoza", "Misiones", "Neuquén", "Río Negro", "Salta", "San Juan", "San Luis", "Santa Cruz", "Santa Fe", "Santiago del Estero", "Tierra del Fuego", "Tucumán"];
