// Captura cada pantalla del prototipo (un solo navegador, desde el disco, sin servidor).
// - Recorre los .html, encuentra cada <section class="screen" id> y la fotografía en modo captura.
// - Si la pantalla tiene más contenido que el alto del teléfono, saca también la versión bajada (-fin).
// - Revisa que todo enlace interno apunte a un archivo y a una pantalla que existen.
// Uso (desde la raíz del repo): node apps/prototipo-ia/scripts/capturas.mjs [archivo.html...]
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const raiz = join(here, "..")
const OUT = join(raiz, "capturas")
mkdirSync(OUT, { recursive: true })
const require = createRequire(join(raiz, "../web/package.json"))
const { chromium } = require("@playwright/test")

const pedidos = process.argv.slice(2)
const archivos = readdirSync(raiz).filter((f) => f.endsWith(".html") && f !== "index.html")
const lista = pedidos.length ? archivos.filter((f) => pedidos.includes(f)) : archivos

// enlaces: archivo#pantalla debe existir
const ids = Object.fromEntries(
  readdirSync(raiz)
    .filter((f) => f.endsWith(".html"))
    .map((f) => [
      f,
      [...readFileSync(join(raiz, f), "utf8").matchAll(/<section[^>]*\bid="([^"]+)"/g)].map((m) => m[1]),
    ]),
)
const navJs = readFileSync(join(raiz, "assets/proto.js"), "utf8")
let rotos = 0
for (const f of Object.keys(ids)) {
  const html = readFileSync(join(raiz, f), "utf8") + (f === "index.html" ? "" : navJs)
  for (const [, href] of html.matchAll(/href="([^"]+)"/g)) {
    if (/^(https?:|mailto:)/.test(href) || href.endsWith(".css") || href.includes("${")) continue
    const [file, hash] = href.startsWith("#") ? [f, href.slice(1)] : href.split("#")
    if (!existsSync(join(raiz, file))) {
      console.log(`roto en ${f}: ${href} (no hay archivo)`)
      rotos++
    } else if (hash && ids[file] && !ids[file].includes(hash)) {
      console.log(`roto en ${f}: ${href} (no hay pantalla)`)
      rotos++
    }
  }
}
console.log(rotos ? `${rotos} enlaces rotos` : "enlaces: todos llevan a una pantalla que existe")

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 }, deviceScaleFactor: 2 })
let n = 0
for (const f of lista) {
  const base = pathToFileURL(join(raiz, f)).href
  for (const id of ids[f]) {
    for (const fin of [false, true]) {
      await page.goto(`${base}?captura${fin ? "&scroll=fin" : ""}#${id}`)
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(120)
      const marco = page.locator(".phone, .desk").first()
      const largo = await page.evaluate(() => {
        const s = document.querySelector(".screen.is-on .scroll")
        return s ? s.scrollHeight - s.clientHeight > 40 : false
      })
      if (fin && !largo) continue
      const nombre = `${f.replace(".html", "")}-${id}${fin ? "-fin" : ""}.jpg`
      await marco.screenshot({ path: join(OUT, nombre), type: "jpeg", quality: 84 })
      n++
    }
  }
}
await browser.close()
console.log(`${n} capturas en ${OUT}`)
