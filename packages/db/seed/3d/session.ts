// Sesión del exportador: Vite sirviendo el checkout de tenset (con la página de easyGym copiada en easygym/) y un
// Chrome sin ventana con la página abierta. La usan run.ts (GLB) y render.ts (videos en Blender).

import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { ensureTenset, tensetDir } from "./tenset.ts"

/** Importa un paquete instalado en el checkout de tenset (vite, playwright, gltf-transform, meshoptimizer). */
export async function imp<T>(name: string, sub = "."): Promise<T> {
  const dir = resolve(tensetDir, "node_modules", name)
  const pkg = JSON.parse(readFileSync(resolve(dir, "package.json"), "utf8"))
  const pick = (e: unknown): string | undefined => {
    if (typeof e === "string") return e
    if (e && typeof e === "object") {
      const o = e as Record<string, unknown>
      return pick(o.import) ?? pick(o.node) ?? pick(o.default) ?? pick(o.require)
    }
    return undefined
  }
  const entry = pick(pkg.exports?.[sub] ?? (sub === "." ? pkg.exports : undefined)) ?? pkg.module ?? pkg.main
  return import(pathToFileURL(resolve(dir, entry)).href) as Promise<T>
}

export async function openSession() {
  ensureTenset()
  const vite = await imp<typeof import("vite")>("vite")
  const server = await vite.createServer({
    root: tensetDir,
    configFile: resolve(tensetDir, "vite.config.ts"),
    server: { port: 5310, strictPort: false },
    logLevel: "warn",
  })
  await server.listen()
  const url = server.resolvedUrls?.local[0] ?? "http://localhost:5310/"
  const { chromium } = await imp<typeof import("playwright")>("@playwright/test")
  const browser = await chromium.launch({
    channel: "chrome",
    args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
  })
  const page = await browser.newPage({ viewport: { width: 640, height: 640 } })
  page.on("console", (m) => {
    if (m.type() === "error") console.error("  [página]", m.text())
  })
  await page.goto(`${url}easygym/index.html`)
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120_000 })
  return {
    browser,
    page,
    close: async () => {
      await browser.close()
      await server.close()
    },
  }
}
