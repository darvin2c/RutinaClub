import { createReadStream, statSync } from "node:fs"
import { Readable } from "node:stream"
import { demo3dPath } from "@easygym/db/seed"
import { Hono } from "hono"
import type { AppEnv } from "../lib/context"
import { notFound } from "../lib/http"

const TYPES: Record<string, string> = { mp4: "video/mp4", png: "image/png" }

/** `bytes=a-b`, `bytes=a-` o `bytes=-n` (un solo rango). null si no se puede atender (→ 416). */
export function parseRange(header: string, size: number): { start: number; end: number } | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!m || (!m[1] && !m[2]) || size === 0) return null
  let start: number
  let end: number
  if (!m[1]) {
    // Los últimos n bytes.
    const n = Number(m[2])
    if (n === 0) return null
    start = Math.max(0, size - n)
    end = size - 1
  } else {
    start = Number(m[1])
    end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
  }
  if (start > end || start >= size) return null
  return { start, end }
}

/**
 * Demostraciones 3D de la biblioteca: videos (`.mp4`) y pósters (`.png`) en `/<key>/<archivo>`.
 * Públicos (sin sesión ni organización) para que el reproductor de la app y el panel los carguen directo.
 * Caché inmutable (los archivos no cambian sin cambiar la semilla), ETag y `Range` (206) para el video.
 */
export function publicRoutes() {
  const r = new Hono<AppEnv>()

  r.on(["GET", "HEAD"], "/public/exercise-3d/:key/:file", (c) => {
    const path = demo3dPath(c.req.param("key"), c.req.param("file"))
    if (!path) throw notFound("No encontramos esa demostración 3D.")
    const st = statSync(path)
    const size = st.size
    const etag = `"${size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`
    const headers: Record<string, string> = {
      "content-type": TYPES[path.split(".").pop() as string] ?? "application/octet-stream",
      "cache-control": "public, max-age=31536000, immutable",
      etag,
      "accept-ranges": "bytes",
      "access-control-allow-origin": "*",
      "access-control-expose-headers": "Content-Range, Content-Length, Accept-Ranges, ETag",
    }
    if (c.req.header("if-none-match") === etag) return c.body(null, 304, headers)

    const rangeHeader = c.req.header("range")
    // `If-Range` con otro ETag: el archivo cambió, se manda entero.
    const ifRange = c.req.header("if-range")
    const range = rangeHeader && (!ifRange || ifRange === etag) ? parseRange(rangeHeader, size) : undefined
    if (range === null)
      return c.json({ error: { code: "invalid", message: "El rango pedido no es válido." } }, 416, {
        ...headers,
        "content-type": "application/json; charset=utf-8",
        "content-range": `bytes */${size}`,
      })
    const start = range?.start ?? 0
    const end = range?.end ?? size - 1
    const out = {
      ...headers,
      "content-length": String(end - start + 1),
      ...(range ? { "content-range": `bytes ${start}-${end}/${size}` } : {}),
    }
    const status = range ? 206 : 200
    if (c.req.method === "HEAD") return c.body(null, status, out)
    const stream = Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream<Uint8Array>
    return c.body(stream, status, out)
  })

  return r
}
