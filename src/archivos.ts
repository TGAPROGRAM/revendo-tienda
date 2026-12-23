import { Aviso, type Env } from "./tipos";
import { azar } from "./util";

/* Las fotos y los comprobantes viven en Workers KV: gratis, sin tarjeta y sin
   límite práctico para este tamaño de tienda. Las claves son aleatorias. */

function tipoReal(b: Uint8Array): string | null {
  const s = String.fromCharCode(...b.subarray(0, 12));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (s.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (s.startsWith("RIFF") && s.slice(8, 12) === "WEBP") return "image/webp";
  if (s.startsWith("%PDF-")) return "application/pdf";
  return null;
}

/** Valida por contenido (no por extensión) y devuelve los bytes con su tipo. */
export async function leerArchivo(req: Request, maxMb: number, conPdf: boolean) {
  const max = maxMb * 1024 * 1024;
  const demasiado = new Aviso(`El archivo supera los ${maxMb} MB.`, 413);
  if (Number(req.headers.get("content-length") ?? 0) > max) throw demasiado;
  const datos = await req.arrayBuffer();
  if (datos.byteLength > max) throw demasiado;
  const tipo = tipoReal(new Uint8Array(datos));
  if (!tipo || (tipo === "application/pdf" && !conPdf)) throw new Aviso(conPdf ? "Subí una imagen (JPG, PNG o WebP) o un PDF." : "Subí una imagen JPG, PNG o WebP.", 415);
  return { datos, tipo };
}

export async function guardarComprobante(env: Env, a: { datos: ArrayBuffer; tipo: string }) {
  const id = azar(16);
  await env.ARCHIVOS.put("comprobante/" + id, a.datos, { metadata: { tipo: a.tipo } });
  return id;
}

export async function servirImagen(env: Env, id: string, chica: boolean) {
  if (!/^[a-f0-9]{32}$/.test(id)) return null;
  const r = await env.ARCHIVOS.getWithMetadata<{ tipo: string }>(`img/${id}/${chica ? "m" : "g"}`, { type: "stream", cacheTtl: 86400 });
  if (!r.value) return null;
  return new Response(r.value, { headers: { "content-type": r.metadata?.tipo ?? "image/webp", "cache-control": "public, max-age=31536000, immutable" } });
}

export async function servirComprobante(env: Env, id: string) {
  const r = await env.ARCHIVOS.getWithMetadata<{ tipo: string }>("comprobante/" + id, { type: "stream" });
  if (!r.value) return null;
  return new Response(r.value, {
    headers: {
      "content-type": r.metadata?.tipo ?? "application/octet-stream",
      "content-disposition": "inline",
      "cache-control": "private, no-store",
      "content-security-policy": "default-src 'none'; img-src 'self'; object-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    },
  });
}
