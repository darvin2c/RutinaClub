// Graba las capturas del panel que usa la web, sin recortes, a 2x, en claro y oscuro.
// Requiere la API (8787) y el panel (3000) con la semilla demo: pnpm db:seed --demo.
// Uso: node apps/site/scripts/capturas-panel.mjs   (desde la raíz del repo)
import { mkdirSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const require = createRequire(join(here, "../../web/package.json"))
const { chromium, request } = require("@playwright/test")

const API = "http://localhost:8787"
const WEB = "http://localhost:3000"
const OUT = join(here, "../.capturas")
mkdirSync(OUT, { recursive: true })

const api = await request.newContext({ baseURL: API, extraHTTPHeaders: { Origin: WEB } })
const login = await api.post("/api/auth/sign-in/email", { data: { email: "dueno@demo.pe", password: "demo1234" } })
if (!login.ok()) throw new Error(`No entra: ${login.status()}`)
const get = async (path, org) => {
  const r = await api.get(path, { headers: org ? { "X-Org-Id": org } : {} })
  if (!r.ok()) throw new Error(`${path}: ${r.status()}`)
  return r.json()
}
const me = await get("/api/me")
const org = me.memberships.find((m) => m.role !== "client").org
const clients = await get("/api/clients", org.id)
const lucia = clients.find((c) => c.person.name.startsWith("Lucía")) ?? clients[0]
const routines = await get("/api/routines?templates=true", org.id)
const diets = await get("/api/diets?templates=true", org.id)
const storage = await api.storageState()

const screens = [
  ["panel-inicio", "/"],
  ["panel-clientes", "/clientes"],
  ["panel-cliente", `/clientes/${lucia.person.id}`],
  ["panel-rutinas", "/rutinas"],
  ["panel-ejercicios", "/ejercicios"],
  ["panel-dietas", "/dietas"],
  ["panel-alimentos", "/alimentos"],
  ["panel-equipo", "/equipo"],
  ["panel-rutina", `/rutinas/${routines[0].id}`],
  ["panel-dieta", `/dietas/${diets[0].id}`],
  ["panel-progreso", `/clientes/${lucia.person.id}?tab=progreso`],
  ["panel-mensajes", `/mensajes?cliente=${lucia.person.id}`],
  ["panel-marca", "/marca"],
]

const browser = await chromium.launch()
for (const theme of ["light", "dark"]) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    colorScheme: theme,
    storageState: storage,
    locale: "es-PE",
    timezoneId: "America/Lima",
  })
  await context.addInitScript((t) => localStorage.setItem("easygym.theme", t), theme)
  const page = await context.newPage()
  for (const [name, path] of screens) {
    await page.goto(WEB + path)
    await page.waitForLoadState("networkidle").catch(() => undefined)
    await page
      .waitForFunction(() => !document.querySelector('[data-slot="skeleton"]'), undefined, { timeout: 10_000 })
      .catch(() => undefined)
    await page.waitForTimeout(600)
    await page.screenshot({ path: join(OUT, `${name}${theme === "dark" ? "-oscuro" : ""}.png`) })
    console.log(name, theme)
  }
  await context.close()
}
await browser.close()
await api.dispose()
