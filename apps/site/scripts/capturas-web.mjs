// Graba cada página del build a 1440 y 390 de ancho, en claro y oscuro, a página completa y con
// movimiento reducido, en docs/capturas (<página>-<ancho>-<claro|oscuro>.webp).
// Uso (desde apps/site, después de pnpm build): node scripts/capturas-web.mjs [puerto]
// Levanta astro preview en el puerto dado (por defecto 4410) y lo apaga al terminar.
import { spawn } from "node:child_process"
import { mkdirSync, readdirSync, realpathSync, statSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const raiz = join(here, "..")
const { chromium } = createRequire(join(raiz, "../web/package.json"))("@playwright/test")
const sharp = createRequire(realpathSync(join(raiz, "node_modules/astro/package.json")))("sharp")
const PUERTO = Number(process.argv[2] ?? 4410)
const BASE = `http://localhost:${PUERTO}`
const OUT = join(raiz, "docs/capturas")
mkdirSync(OUT, { recursive: true })

const dist = join(raiz, "dist")
const paginas = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) return f === "_astro" || f === "assets" || f === "og" ? [] : paginas(p)
    return f.endsWith(".html")
      ? [
          relative(dist, p)
            .replaceAll("\\", "/")
            .replace(/\.html$/, ""),
        ]
      : []
  })
const rutas = paginas(dist)

const preview = spawn(
  process.execPath,
  [join(raiz, "node_modules/astro/bin/astro.mjs"), "preview", "--port", String(PUERTO)],
  {
    cwd: raiz,
    stdio: "ignore",
  },
)
for (let i = 0; ; i++) {
  if (
    await fetch(BASE)
      .then((r) => r.ok)
      .catch(() => false)
  )
    break
  if (i > 60) throw new Error("astro preview no responde")
  await new Promise((r) => setTimeout(r, 500))
}

const browser = await chromium.launch()
try {
  for (const ancho of [1440, 390]) {
    for (const modo of ["claro", "oscuro"]) {
      const ctx = await browser.newContext({
        viewport: { width: ancho, height: ancho === 390 ? 844 : 900 },
        deviceScaleFactor: 1,
        reducedMotion: "reduce",
        colorScheme: modo === "oscuro" ? "dark" : "light",
      })
      await ctx.addInitScript((m) => localStorage.setItem("modo", m), modo)
      const page = await ctx.newPage()
      for (const ruta of rutas) {
        const url = ruta === "index" ? "/" : ruta === "404" ? "/404.html" : `/${ruta}`
        await page.goto(BASE + url, { waitUntil: "networkidle" })
        // las imágenes diferidas y los momentos entran recorriendo la página
        await page.evaluate(async () => {
          for (const img of document.querySelectorAll('img[loading="lazy"]')) img.loading = "eager"
          for (let y = 0; y < document.body.scrollHeight; y += 600) {
            window.scrollTo(0, y)
            await new Promise((r) => setTimeout(r, 60))
          }
          window.scrollTo(0, 0)
          await Promise.all([...document.images].map((i) => (i.complete ? null : i.decode().catch(() => null))))
        })
        await page.waitForTimeout(400)
        const nombre = ruta === "index" ? "inicio" : ruta.replaceAll("/", "-")
        const png = await page.screenshot({ fullPage: true })
        await sharp(png)
          .webp({ quality: 80 })
          .toFile(join(OUT, `${nombre}-${ancho}-${modo}.webp`))
        console.log(nombre, ancho, modo)
      }
      await ctx.close()
    }
  }
} finally {
  await browser.close()
  preview.kill()
}
