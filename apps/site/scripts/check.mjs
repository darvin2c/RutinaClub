// Revisa la web estática: enlaces internos, anclas, imágenes y fuentes que existan,
// y que cada <img> tenga alt, width y height. Sin dependencias: node apps/site/scripts/check.mjs
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, join, normalize } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const allowedHosts = new Set(["app.rutinaclub.com", "rutinaclub.com", "commons.wikimedia.org"])
const errors = []
const fail = (file, msg) => errors.push(`${file}: ${msg}`)

const pages = readdirSync(root).filter((f) => f.endsWith(".html"))
const ids = new Map(pages.map((p) => [p, new Set([...read(p).matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))]))

function read(file) {
  return readFileSync(join(root, file), "utf8")
}

function checkLocal(page, ref, what) {
  const [path, hash] = ref.split("#")
  const target = path === "" || path === "./" ? page : normalize(path)
  if (path && path !== "./" && !existsSync(join(root, target))) return fail(page, `${what} no existe: ${ref}`)
  if (path && path !== "./" && statSync(join(root, target)).size === 0) return fail(page, `${what} vacío: ${ref}`)
  if (hash && target.endsWith(".html") && !ids.get(target === "./" ? "index.html" : target)?.has(hash))
    fail(page, `ancla sin destino: ${ref}`)
}

for (const page of pages) {
  const html = read(page)
  for (const [, ref] of html.matchAll(/\shref="([^"]+)"/g)) {
    if (ref.startsWith("mailto:")) {
      if (ref !== "mailto:hola@rutinaclub.com") fail(page, `correo inesperado: ${ref}`)
    } else if (/^https?:/.test(ref)) {
      const host = new URL(ref).host
      if (!allowedHosts.has(host)) fail(page, `enlace externo no previsto: ${ref}`)
    } else if (ref.startsWith("#")) {
      if (ref !== "#" && !ids.get(page).has(ref.slice(1))) fail(page, `ancla sin destino: ${ref}`)
    } else checkLocal(page, ref, "enlace")
  }
  for (const [tag] of html.matchAll(/<img\b[^>]*>/g)) {
    const src = tag.match(/\ssrc="([^"]+)"/)?.[1]
    if (!src) fail(page, `img sin src: ${tag}`)
    else checkLocal(page, src, "imagen")
    for (const attr of ["alt", "width", "height"])
      if (!new RegExp(`\\s${attr}="`).test(tag)) fail(page, `img sin ${attr}: ${src}`)
    if (/\sloading="lazy"/.test(tag)) fail(page, `img con loading=lazy (deja marcos vacíos en capturas): ${src}`)
  }
  for (const [, src] of html.matchAll(/<(?:script|link)\b[^>]*\s(?:src|href)="([^"]+)"/g))
    if (!/^(https?:|mailto:|#)/.test(src)) checkLocal(page, src, "recurso")
}

for (const css of readdirSync(root).filter((f) => f.endsWith(".css")))
  for (const [, ref] of read(css).matchAll(/url\("?([^")]+)"?\)/g))
    if (!/^(data:|https?:)/.test(ref)) checkLocal(css, ref, "url() en CSS")

if (errors.length) {
  console.error(errors.join("\n"))
  process.exit(1)
}
console.log(`apps/site: ${pages.length} páginas sin enlaces ni imágenes rotas`)
