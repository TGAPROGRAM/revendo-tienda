import { Aviso, type Env, type Envio } from "./tipos";
import { simple } from "./util";

export interface Variante { id: number; nombre: string; precio: number; precio_lista: number; stock: number; precio_propio: number | null }
export interface Imagen { id: string; ancho: number; alto: number }
export interface Producto {
  id: number; slug: string; nombre: string; descripcion: string; specs: [string, string][]; categoria: string;
  precio_base: number; descuento: number; descuento_desde: number | null; descuento_hasta: number | null; activo: boolean; creado: number;
  /** Porcentaje vigente en este momento (0 si no hay). */
  oferta: number;
  variantes: Variante[]; imagenes: Imagen[]; stock: number;
  puntaje: number; opiniones: number;
}

/** Trae productos con variantes, fotos y calificación. `donde` es siempre un literal del código. */
async function traer(env: Env, donde: string, ...args: unknown[]): Promise<Producto[]> {
  const sub = `SELECT id FROM productos p WHERE p.eliminado=0 AND ${donde}`;
  const q = (s: string) => env.DB.prepare(s).bind(...args);
  const [p, v, i, o] = await env.DB.batch<any>([
    q(`SELECT * FROM productos p WHERE p.eliminado=0 AND ${donde} ORDER BY p.creado DESC, p.id`),
    q(`SELECT * FROM variantes WHERE eliminado=0 AND producto_id IN (${sub}) ORDER BY orden, id`),
    q(`SELECT * FROM imagenes WHERE producto_id IN (${sub}) ORDER BY orden`),
    q(`SELECT producto_id, count(*) n, avg(puntaje) a FROM opiniones WHERE visible=1 AND producto_id IN (${sub}) GROUP BY producto_id`),
  ]);
  const ahora = Date.now();
  return p.results.map((x) => {
    const oferta = x.descuento && (!x.descuento_desde || x.descuento_desde <= ahora) && (!x.descuento_hasta || x.descuento_hasta > ahora) ? x.descuento : 0;
    const variantes: Variante[] = v.results.filter((y) => y.producto_id === x.id).map((y) => {
      const lista = y.precio ?? x.precio;
      // Con descuento se redondea al peso.
      return { id: y.id, nombre: y.nombre, stock: y.stock, precio_propio: y.precio, precio_lista: lista, precio: oferta ? Math.round((lista * (100 - oferta)) / 1e4) * 100 : lista };
    });
    const r = o.results.find((y) => y.producto_id === x.id);
    return {
      id: x.id, slug: x.slug, nombre: x.nombre, descripcion: x.descripcion, specs: JSON.parse(x.specs), categoria: x.categoria,
      precio_base: x.precio, descuento: x.descuento, descuento_desde: x.descuento_desde, descuento_hasta: x.descuento_hasta, activo: !!x.activo, creado: x.creado,
      oferta, variantes, stock: variantes.reduce((s, y) => s + y.stock, 0),
      imagenes: i.results.filter((y) => y.producto_id === x.id).map((y) => ({ id: y.id, ancho: y.ancho, alto: y.alto })),
      puntaje: r?.a ?? 0, opiniones: r?.n ?? 0,
    };
  });
}

/** Productos visibles, con los agotados al final. */
export async function publicados(env: Env) {
  const l = await traer(env, "p.activo=1");
  return l.sort((a, b) => Number(b.stock > 0) - Number(a.stock > 0));
}
export const todos = (env: Env) => traer(env, "1");
export const porSlug = async (env: Env, slug: string) => (await traer(env, "p.activo=1 AND p.slug=?", slug))[0] as Producto | undefined;
export const porId = async (env: Env, id: number) => (await traer(env, "p.id=?", id))[0] as Producto | undefined;

export function buscar(l: Producto[], q: string) {
  const palabras = simple(q).split(/\s+/).filter(Boolean);
  return l.filter((p) => {
    const t = simple([p.nombre, p.categoria, p.descripcion, ...p.variantes.map((v) => v.nombre), ...p.specs.flat()].join(" "));
    return palabras.every((w) => t.includes(w));
  });
}
/** Categorías con productos; con una sola no aporta nada mostrarla. */
export function categorias(l: Producto[]) {
  const c = [...new Set(l.map((p) => p.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
  return c.length > 1 ? c : [];
}

/* ---------- Carrito: el navegador manda solo ids y cantidades ---------- */
export interface Linea {
  v: number; c: number; producto_id: number; nombre: string; variante: string; slug: string; imagen: string | null;
  precio: number; precio_lista: number; stock: number;
}
export const MAX_LINEAS = 20, MAX_UNIDADES = 50;

export function leerItems(x: unknown): Map<number, number> {
  if (!Array.isArray(x) || x.length > MAX_LINEAS) throw new Aviso(`El carrito puede tener hasta ${MAX_LINEAS} productos distintos.`);
  const m = new Map<number, number>();
  for (const i of x) {
    const v = Number(i?.v), c = Number(i?.c);
    if (!Number.isInteger(v) || !Number.isInteger(c) || v < 1 || c < 1) throw new Aviso("El carrito tiene datos que no son válidos.");
    m.set(v, Math.min((m.get(v) ?? 0) + c, MAX_UNIDADES));
  }
  return m;
}

/** Arma las líneas con precio y stock actuales. Omite lo que ya no se vende. */
export async function cotizar(env: Env, items: Map<number, number>): Promise<Linea[]> {
  if (!items.size) return [];
  const ids = JSON.stringify([...items.keys()]);
  const prods = await traer(env, "p.activo=1 AND p.id IN (SELECT producto_id FROM variantes WHERE eliminado=0 AND id IN (SELECT value FROM json_each(?)))", ids);
  const l: Linea[] = [];
  for (const [id, c] of items) {
    for (const p of prods) {
      const v = p.variantes.find((x) => x.id === id);
      if (v) l.push({ v: id, c, producto_id: p.id, nombre: p.nombre, variante: v.nombre, slug: p.slug, imagen: p.imagenes[0]?.id ?? null, precio: v.precio, precio_lista: v.precio_lista, stock: v.stock });
    }
  }
  return l;
}

/* ---------- Envíos ---------- */
export async function listarEnvios(env: Env, soloActivos = true): Promise<Envio[]> {
  const { results } = await env.DB.prepare(`SELECT * FROM envios ${soloActivos ? "WHERE activo=1" : ""} ORDER BY costo, id`).all<any>();
  return results.map((e) => ({ ...e, tipo: e.sucursal ? "sucursal" : e.tipo, provincias: JSON.parse(e.provincias) }));
}
export const costoEnvio = (e: Envio, subtotal: number) => (e.gratis_desde !== null && subtotal >= e.gratis_desde ? 0 : e.costo);
