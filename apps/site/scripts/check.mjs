// Revisa el sitio armado (dist): enlaces internos y anclas que existan, imágenes con alt, una sola H1, lang,
// título y descripción únicos, canonical, imagen para compartir que exista y JSON-LD que se pueda leer.
// Las cifras del catálogo («201 ejercicios», «1631 alimentos») deben ser las del seed de @easygym/db.
// Sin dependencias. Uso: pnpm build && node scripts/check.mjs
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { catalogo } from "./catalogo.mjs"

const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "dist")
if (!existsSync(dist)) {
  console.error("No existe dist: corre pnpm build antes.")
  process.exit(1)
}
const SITIO = "https://rutinaclub.com"
const errores = []
const fallo = (pagina, msg) => errores.push(`${pagina}: ${msg}`)

function html(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) return html(p)
    return f.endsWith(".html") ? [p] : []
  })
}

const archivos = html(dist)
const ruta = (archivo) => {
  const r = `/${relative(dist, archivo)
    .replaceAll("\\", "/")
    .replace(/\.html$/, "")}`
  return r === "/index" ? "/" : r
}
const paginas = new Map(archivos.map((a) => [ruta(a), readFileSync(a, "utf8")]))
const ids = new Map([...paginas].map(([r, h]) => [r, new Set([...h.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))]))

/** ¿Existe el destino de un enlace del sitio? */
function destino(p) {
  if (p === "/" || paginas.has(p)) return true
  const f = join(dist, p)
  return existsSync(f) && statSync(f).isFile()
}

const titulos = new Map()
const descripciones = new Map()
for (const [r, h] of paginas) {
  const noindex = /<meta name="robots" content="noindex"/.test(h)
  if (!/<html[^>]*\slang="es"/.test(h)) fallo(r, 'falta lang="es"')
  const h1 = (h.match(/<h1[\s>]/g) ?? []).length
  if (h1 !== 1) fallo(r, `tiene ${h1} H1 (debe tener una)`)
  const titulo = h.match(/<title>([^<]*)<\/title>/)?.[1]
  const desc = h.match(/<meta name="description" content="([^"]*)"/)?.[1]
  if (!titulo) fallo(r, "sin <title>")
  else if (titulos.has(titulo)) fallo(r, `título repetido con ${titulos.get(titulo)}`)
  else titulos.set(titulo, r)
  if (!desc) fallo(r, "sin meta description")
  else if (descripciones.has(desc)) fallo(r, `descripción repetida con ${descripciones.get(desc)}`)
  else descripciones.set(desc, r)
  if (titulo && titulo.length > 75) fallo(r, `título largo (${titulo.length} caracteres)`)
  if (desc && (desc.length < 70 || desc.length > 170)) fallo(r, `descripción de ${desc.length} caracteres`)
  if (!noindex && !h.includes(`<link rel="canonical" href="${new URL(r, SITIO).href}"`))
    fallo(r, "canonical ausente o distinto")
  const og = h.match(/<meta property="og:image" content="([^"]+)"/)?.[1]
  if (!og) fallo(r, "sin og:image")
  else if (!destino(new URL(og).pathname)) fallo(r, `og:image no existe: ${new URL(og).pathname} (corre pnpm og)`)
  for (const [, json] of h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      JSON.parse(json)
    } catch {
      fallo(r, "JSON-LD inválido")
    }
  }
  for (const [img] of h.matchAll(/<img\b[^>]*>/g)) {
    if (!/\salt(="|[\s/>])/.test(img)) fallo(r, `imagen sin alt: ${img.slice(0, 80)}`)
    if (!/\swidth="/.test(img) || !/\sheight="/.test(img)) fallo(r, `imagen sin width/height: ${img.slice(0, 80)}`)
  }
  for (const [, ref] of h.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
    if (/^(mailto:|tel:|data:|https?:|#$)/.test(ref) && !ref.startsWith(SITIO)) continue
    const u = new URL(ref, new URL(r, SITIO))
    if (u.origin !== SITIO) continue
    const p = decodeURIComponent(u.pathname)
    if (!destino(p)) fallo(r, `enlace roto: ${ref}`)
    else if (u.hash && paginas.has(p) && !ids.get(p).has(u.hash.slice(1))) fallo(r, `ancla sin destino: ${ref}`)
  }
  for (const [, srcset] of h.matchAll(/\ssrcset="([^"]+)"/g)) {
    for (const parte of srcset.split(",")) {
      const p = parte.trim().split(/\s+/)[0]
      if (p.startsWith("/") && !destino(p)) fallo(r, `srcset roto: ${p}`)
    }
  }
}

for (const f of ["robots.txt", "llms.txt", "llms-full.txt", "sitemap-index.xml", "404.html"]) {
  if (!existsSync(join(dist, f))) errores.push(`falta dist/${f}`)
}

// Cifras del catálogo: ni marcadores sin cambiar ni números escritos a mano que ya no coincidan con el seed.
const textos = [...paginas, ...["llms.txt", "llms-full.txt"].map((f) => [`/${f}`, readFileSync(join(dist, f), "utf8")])]
for (const [r, h] of textos) {
  if (/\{\{(ejercicios|alimentos)\}\}/.test(h)) fallo(r, "quedó un marcador {{ejercicios}} o {{alimentos}} sin cambiar")
  for (const [, n, que] of h.matchAll(/(\d[\d.,\u00a0 ]{2,})\s+(ejercicios|alimentos)/g)) {
    const cifra = Number(n.replace(/\D/g, ""))
    if (cifra >= 100 && cifra !== catalogo[que]) fallo(r, `dice ${cifra} ${que}; el catálogo tiene ${catalogo[que]}`)
  }
}

if (errores.length) {
  console.error(errores.join("\n"))
  console.error(`\n${errores.length} problemas en ${paginas.size} páginas.`)
  process.exit(1)
}
console.log(`OK: ${paginas.size} páginas sin enlaces rotos, con una H1, metadatos únicos, og:image y JSON-LD válido.`)
