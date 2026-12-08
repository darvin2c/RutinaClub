// Genera packages/db/seed/data/3d/<key>.glb para cada ejercicio de la biblioteca y, con --review, los cuadros
// de revisión. Uso:
//   node packages/db/seed/3d/run.ts                 # todos
//   node packages/db/seed/3d/run.ts --only a,b      # algunos
//   node packages/db/seed/3d/run.ts --review        # además, 3 cuadros por ejercicio y hoja de contacto

import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { contactSheet, type SheetRow } from "./contact-sheet.ts"
import { demoMuscles, SOURCES } from "./mapping.ts"
import { ensureTenset, outDir, reviewDir, seedDir, tensetDir } from "./tenset.ts"

type Exercise = { key: string; name: string; primaryMuscle: string; secondaryMuscles: string[] }

/** Importa un paquete instalado en el checkout de tenset (vite, playwright, gltf-transform, meshoptimizer). */
async function imp<T>(name: string, sub = "."): Promise<T> {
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

const args = process.argv.slice(2)
const only = args.includes("--only") ? new Set((args[args.indexOf("--only") + 1] ?? "").split(",")) : null
const review = args.includes("--review")
const reviewOnly = args.includes("--review-only")

const exercises: Exercise[] = JSON.parse(readFileSync(resolve(seedDir, "data/exercises.json"), "utf8"))
const todo = exercises.filter((e) => !only || only.has(e.key))
for (const e of todo) if (!SOURCES[e.key]) throw new Error(`sin fuente de animación: ${e.key}`)

ensureTenset()
mkdirSync(outDir, { recursive: true })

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

const gt = await imp<typeof import("@gltf-transform/core")>("@gltf-transform/core")
const { ALL_EXTENSIONS } = await imp<typeof import("@gltf-transform/extensions")>("@gltf-transform/extensions")
const fn = await imp<typeof import("@gltf-transform/functions")>("@gltf-transform/functions")
const mo = await imp<typeof import("meshoptimizer")>("meshoptimizer")
await mo.MeshoptEncoder.ready
await mo.MeshoptDecoder.ready
const io = new gt.NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": mo.MeshoptDecoder, "meshopt.encoder": mo.MeshoptEncoder })

async function optimize(raw: Uint8Array): Promise<Uint8Array> {
  const doc = await io.readBinary(raw)
  doc.getRoot().getAsset().generator = "easyGym (packages/db/seed/3d)"
  await doc.transform(
    fn.dedup({ propertyTypes: [gt.PropertyType.ACCESSOR, gt.PropertyType.MESH] }),
    fn.prune({ keepAttributes: false }),
    fn.resample({ tolerance: 1e-4 }),
    fn.meshopt({ encoder: mo.MeshoptEncoder, level: "high" }),
  )
  return io.writeBinary(doc)
}

type Meta = { durationS: number; bytes: number; props: number; source: string; view: { az: number; elev: number } }
const meta: Record<string, Meta> = {}
const metaPath = resolve(outDir, "meta.json")
try {
  Object.assign(meta, JSON.parse(readFileSync(metaPath, "utf8")))
} catch {}

const failures: string[] = []
const sheet: SheetRow[] = []
for (const [i, e] of todo.entries()) {
  const src = SOURCES[e.key]
  if (!src) continue
  const file = resolve(outDir, `${e.key}.glb`)
  const tag = `[${i + 1}/${todo.length}] ${e.key}`
  try {
    let glb: Uint8Array
    if (!reviewOnly) {
      const muscles = demoMuscles(e)
      const res = await page.evaluate((req) => window.exportExercise(req), {
        key: e.key,
        source:
          "tenset" in src ? { kind: "tenset" as const, id: src.tenset } : { kind: "custom" as const, name: src.custom },
        muscles,
      })
      glb = await optimize(Buffer.from(res.glb, "base64"))
      writeFileSync(file, glb)
      meta[e.key] = {
        durationS: Math.round(res.durationS * 100) / 100,
        bytes: glb.byteLength,
        props: res.props,
        source: "tenset" in src ? `tenset:${src.tenset}` : `easygym:${src.custom}`,
        view: src.view ?? res.hero,
      }
      console.log(
        `${tag}: ${(glb.byteLength / 1024).toFixed(0)} KB, ${res.durationS.toFixed(2)} s, ${res.props} piezas`,
      )
    } else glb = readFileSync(file)
    if (review || reviewOnly) {
      mkdirSync(reviewDir, { recursive: true })
      const view = src.view ?? meta[e.key]?.view ?? { az: -35, elev: 0.3 }
      const shots = await page.evaluate(([b64, v]) => window.renderGlb(b64, v), [
        Buffer.from(glb).toString("base64"),
        view,
      ] as const)
      const png = (s: string) => Buffer.from(s.split(",")[1] ?? "", "base64")
      shots.hero.forEach((s, k) => {
        writeFileSync(resolve(reviewDir, `${e.key}-${k + 1}.png`), png(s))
      })
      sheet.push({ e, src, meta: meta[e.key], us: shots.us, hero: shots.hero, side: shots.side })
    }
  } catch (err) {
    failures.push(`${e.key}: ${(err as Error).message}`)
    console.error(`${tag}: FALLÓ ${(err as Error).message}`)
  }
}

writeFileSync(metaPath, `${JSON.stringify(meta, null, 2)}\n`)
if (sheet.length) {
  const name = args.includes("--sheet") ? (args[args.indexOf("--sheet") + 1] ?? "hoja-de-contacto") : "hoja-de-contacto"
  const html = contactSheet(sheet)
  writeFileSync(resolve(reviewDir, `${name}.html`), html)
  const sp = await browser.newPage({ viewport: { width: 1400, height: 800 } })
  await sp.setContent(html, { waitUntil: "load" })
  await sp.screenshot({ path: resolve(reviewDir, `${name}.png`), fullPage: true })
  await sp.close()
  console.log(`hoja de contacto: ${resolve(reviewDir, `${name}.png`)}`)
}
await browser.close()
await server.close()
if (failures.length) {
  console.error(`\n${failures.length} fallaron:\n${failures.join("\n")}`)
  process.exit(1)
}
