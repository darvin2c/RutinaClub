// Graba las capturas del panel que usa la web, en claro y oscuro:
// - panel-x.webp: la pantalla entera (1440 x 900 a 2x), para los recortes por CSS del inicio.
// - panel-x-zoom.webp: solo la zona que importa (sin la barra lateral), a 1180 px de ancho y 3x, para que
//   en el marco del navegador de la web el texto se lea casi a su tamaño real.
// Para que no todo salga del mismo color: Gym Titan con el naranja de fábrica, Gym Titan pasado a verde
// por la API (PATCH /api/orgs/current) y Coach Karla en rosa. Al final devuelve a Titan su color, pero
// igual conviene volver a sembrar: pnpm db:seed --demo (con la API detenida).
// Requiere la API (8787) y el panel (3000) con la semilla demo.
// Uso: node apps/site/scripts/capturas-panel.mjs [nombre...]   (desde la raíz del repo)
// Luego: node apps/site/scripts/capturas-panel.mjs --webp  (pasa .capturas/*.png a src/assets/panel)
import { mkdirSync, readdirSync, realpathSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const require = createRequire(join(here, "../../web/package.json"))
const { chromium, request } = require("@playwright/test")

const API = "http://localhost:8787"
const WEB = "http://localhost:3000"
const OUT = join(here, "../.capturas")
const ASSETS = join(here, "../src/assets/panel")
mkdirSync(OUT, { recursive: true })

if (process.argv.includes("--webp")) {
  const sharp = createRequire(realpathSync(join(here, "../node_modules/astro/package.json")))("sharp")
  for (const f of readdirSync(OUT).filter((f) => f.endsWith(".png"))) {
    await sharp(join(OUT, f))
      .webp({ quality: 86, effort: 6 })
      .toFile(join(ASSETS, f.replace(/\.png$/, ".webp")))
    console.log("webp", f)
  }
  process.exit(0)
}

const VERDE = "#15803d"
const SIDEBAR = 216 // ancho de la barra lateral del panel en escritorio

async function entrar(email) {
  const api = await request.newContext({ baseURL: API, extraHTTPHeaders: { Origin: WEB } })
  const r = await api.post("/api/auth/sign-in/email", { data: { email, password: "demo1234" } })
  if (!r.ok()) throw new Error(`${email} no entra: ${r.status()}`)
  const call = async (method, path, org, data) => {
    const res = await api.fetch(path, { method, data, headers: org ? { "X-Org-Id": org } : {} })
    if (!res.ok()) throw new Error(`${method} ${path}: ${res.status()}`)
    return res.json()
  }
  return { api, call, storage: await api.storageState() }
}

const dueno = await entrar("dueno@demo.pe")
const titan = (await dueno.call("GET", "/api/me")).memberships.find((m) => m.role !== "client").org
const karla = await entrar("karla@demo.pe")
const coach = (await karla.call("GET", "/api/me")).memberships.find((m) => m.org.name === "Coach Karla").org

const clientes = await dueno.call("GET", "/api/clients", titan.id)
const lucia = clientes.find((c) => c.person.name.startsWith("Lucía")) ?? clientes[0]
const dietas = await dueno.call("GET", "/api/diets?templates=true", titan.id)
const luciaCoach = (await karla.call("GET", "/api/clients", coach.id))[0]
const rutinaCoach = (await karla.call("GET", `/api/routines?clientId=${luciaCoach.person.id}`, coach.id))[0]

// [nombre, ruta, alto del recorte en px CSS]
const tomas = {
  naranja: [
    ["panel-inicio", "/", 640],
    ["panel-clientes", "/clientes", 560],
    ["panel-cliente", `/clientes/${lucia.person.id}`, 600],
    ["panel-equipo", "/equipo", 520],
    ["panel-mensajes", `/mensajes?cliente=${lucia.person.id}`, 620],
  ],
  verde: [
    ["panel-rutinas", "/rutinas", 330],
    ["panel-ejercicios", "/ejercicios", 600],
    ["panel-dietas", "/dietas", 310],
    ["panel-alimentos", "/alimentos", 600],
    ["panel-dieta", `/dietas/${dietas[0].id}`, 640],
    ["panel-progreso", `/clientes/${lucia.person.id}?tab=progreso`, 640],
  ],
  rosa: [
    ["panel-rutina", `/rutinas/${rutinaCoach.id}`, 640],
    ["panel-marca", "/marca", 760],
  ],
}
const solo = process.argv.slice(2).filter((a) => !a.startsWith("--"))
const quiero = (name) => solo.length === 0 || solo.includes(name)

const browser = await chromium.launch()

async function grabar(sesion, orgId, lista) {
  for (const theme of ["light", "dark"]) {
    const sufijo = theme === "dark" ? "-oscuro" : ""
    for (const zoom of [false, true]) {
      const context = await browser.newContext({
        viewport: zoom ? { width: 1180, height: 900 } : { width: 1440, height: 900 },
        deviceScaleFactor: zoom ? 3 : 2,
        colorScheme: theme,
        storageState: sesion.storage,
        locale: "es-PE",
        timezoneId: "America/Lima",
      })
      await context.addInitScript(
        ([t, org]) => {
          localStorage.setItem("easygym.theme", t)
          localStorage.setItem("easygym.org", org)
        },
        [theme, orgId],
      )
      const page = await context.newPage()
      for (const [name, path, alto] of lista) {
        if (!quiero(name)) continue
        await page.goto(WEB + path)
        await page.waitForLoadState("networkidle").catch(() => undefined)
        await page
          .waitForFunction(() => !document.querySelector('[data-slot="skeleton"]'), undefined, { timeout: 10_000 })
          .catch(() => undefined)
        await page.waitForTimeout(700)
        const file = join(OUT, `${name}${zoom ? "-zoom" : ""}${sufijo}.png`)
        if (zoom) {
          const vp = page.viewportSize()
          await page.screenshot({ path: file, clip: { x: SIDEBAR, y: 0, width: vp.width - SIDEBAR, height: alto } })
        } else {
          await page.screenshot({ path: file })
        }
        console.log(name, theme, zoom ? "zoom" : "")
      }
      await context.close()
    }
  }
}

try {
  await grabar(dueno, titan.id, tomas.naranja)
  await dueno.call("PATCH", "/api/orgs/current", titan.id, { brandColor: VERDE })
  await grabar(dueno, titan.id, tomas.verde)
  await grabar(karla, coach.id, tomas.rosa)
} finally {
  // Titan vuelve a su color de fábrica (el naranja)
  await dueno.call("PATCH", "/api/orgs/current", titan.id, { brandColor: "#ff5a1f" }).catch(() => undefined)
  await browser.close()
  await dueno.api.dispose()
  await karla.api.dispose()
}
