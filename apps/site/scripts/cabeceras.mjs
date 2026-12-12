// Escribe dist/_headers (Cloudflare Pages) después de cada build: caché de los recursos con hash y las cabeceras de
// seguridad, con una Content-Security-Policy estricta. Los scripts en línea (modo claro/oscuro y animaciones de
// Base.astro) entran por su hash sha256, calculado aquí sobre el HTML armado: si cambian, el hash cambia solo.
// Uso: corre como postbuild. `node scripts/cabeceras.mjs --ver` imprime la política sin escribir.
import { createHash } from "node:crypto"
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "dist")
const html = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) return html(p)
    return f.endsWith(".html") ? [p] : []
  })

const hashes = new Set()
for (const archivo of html(dist)) {
  for (const [, attrs, cuerpo] of readFileSync(archivo, "utf8").matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
    // Los bloques de datos (JSON-LD) no se ejecutan y los externos van por 'self'.
    if (/\bsrc=/.test(attrs) || /application\/ld\+json/.test(attrs)) continue
    hashes.add(`'sha256-${createHash("sha256").update(cuerpo).digest("base64")}'`)
  }
}

export const csp = [
  "default-src 'self'",
  `script-src 'self' ${[...hashes].sort().join(" ")}`,
  // Las hojas de estilo van en línea (build.inlineStylesheets) y el kit pone estilos desde JS.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "upgrade-insecure-requests",
].join("; ")

const cabeceras = `/_astro/*
  Cache-Control: public, max-age=31536000, immutable
/*
  Content-Security-Policy: ${csp}
  Strict-Transport-Security: max-age=63072000; includeSubDomains; preload
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  X-Frame-Options: DENY
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
  Cross-Origin-Opener-Policy: same-origin
`

if (process.argv.includes("--ver")) console.log(cabeceras)
else {
  writeFileSync(join(dist, "_headers"), cabeceras)
  console.log(`dist/_headers: CSP con ${hashes.size} scripts en línea por hash.`)
}
