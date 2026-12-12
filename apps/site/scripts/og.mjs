// Genera una imagen para compartir (1200 x 630) por página: el título de la página sobre el naranja de la marca,
// con el logo y una captura real de la app con IA (Gym Titan, en el naranja de fábrica).
// Sobre el naranja, la letra va en blanco y en negrita (marca Check). Lee los títulos del sitio ya armado (dist) y escribe public/og/*.png.
// Uso: pnpm build && pnpm og && pnpm build   (las imágenes se guardan en git; el build solo las copia)
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { chromium } from "playwright-core"

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..")
const dist = join(raiz, "dist")
const salida = join(raiz, "public", "og")
const marca = join(raiz, "node_modules", "@easygym", "brand")
const url = (p) => pathToFileURL(p).href

function paginas(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) return f === "_astro" || f === "assets" ? [] : paginas(p)
    return f.endsWith(".html") ? [p] : []
  })
}

const logo = readFileSync(join(marca, "svg", "logo-horizontal-sobre-naranja.svg"), "utf8")
const captura = url(join(raiz, "src", "assets", "ia", "por-aprobar.webp"))

const plantilla = (titulo) => `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>
@font-face { font-family: B; src: url(${url(join(marca, "fonts", "BricolageGrotesque-variable.woff2"))}) format("woff2"); font-weight: 200 800; }
@font-face { font-family: F; src: url(${url(join(marca, "fonts", "Figtree-variable.woff2"))}) format("woff2"); font-weight: 300 900; }
html, body { margin: 0; width: 1200px; height: 630px; overflow: hidden; }
body { background: #ff5a1f; color: #ffffff; font-family: F; position: relative; }
.logo { position: absolute; left: 72px; top: 64px; height: 44px; }
.logo svg { height: 44px; width: auto; display: block; }
h1 { position: absolute; left: 72px; top: 170px; width: 700px; margin: 0; font: 800 64px/1.02 B; letter-spacing: -0.035em; text-wrap: balance; }
p { position: absolute; left: 72px; bottom: 60px; margin: 0; font: 700 28px/1.2 F; }
.tel { position: absolute; right: 70px; top: 60px; width: 290px; border-radius: 40px; overflow: hidden; border: 10px solid #1d2026; box-shadow: 0 40px 80px -30px rgb(29 32 38 / .6); }
.tel img { display: block; width: 100%; }
</style></head><body><div class="logo">${logo}</div><h1>${titulo}</h1><p>La IA propone. Tú apruebas.</p><div class="tel"><img src="${captura}"></div></body></html>`

const ent = (s) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")

const navegador = await chromium.launch({ channel: "chrome" })
const pagina = await navegador.newPage({ viewport: { width: 1200, height: 630 } })
const tmp = join(tmpdir(), `og-${process.pid}.html`)
mkdirSync(salida, { recursive: true })
let n = 0
for (const archivo of paginas(dist)) {
  const html = readFileSync(archivo, "utf8")
  const imagen = html.match(/<meta property="og:image" content="https:\/\/rutinaclub\.com\/og\/([^"]+)\.png"/)?.[1]
  const titulo = html.match(/<title>([^<]+)<\/title>/)?.[1]
  if (!imagen || !titulo) continue
  const corto = ent(titulo)
    .replace(/\s*\|\s*Rutina Club$/, "")
    .replace(/\s*\(borrador\)$/, "")
  writeFileSync(tmp, plantilla(corto.replace(/&/g, "&amp;").replace(/</g, "&lt;")))
  await pagina.goto(url(tmp))
  await pagina.evaluate(() => document.fonts.ready)
  await pagina.screenshot({ path: join(salida, `${imagen}.png`) })
  n++
  console.log(`og/${imagen}.png  ${relative(dist, archivo)}  "${corto}"`)
}
rmSync(tmp, { force: true })
await navegador.close()
console.log(`${n} imágenes en public/og`)
