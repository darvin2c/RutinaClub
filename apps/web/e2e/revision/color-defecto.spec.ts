import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { expect, request, test } from "@playwright/test"

/*
 * Capturas del naranja de fábrica en el panel (docs/revision/color-defecto/<pantalla>-<ancho>-<tema>.jpg):
 * Gym Titan, sin color elegido, contra la API real con la semilla demo (`pnpm db:seed --demo`):
 *   pnpm revision e2e/revision/color-defecto.spec.ts
 */

const API = process.env.VITE_API_URL ?? "http://localhost:8787"
const WEB = "http://localhost:3000"
const OUT = join(import.meta.dirname, "../../docs/revision/color-defecto")
const WIDTHS = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } } as const

test("capturas: naranja de fábrica en inicio, marca y clientes", async ({ browser }) => {
  test.setTimeout(10 * 60_000)
  mkdirSync(OUT, { recursive: true })
  const owner = await request.newContext({ baseURL: API, extraHTTPHeaders: { Origin: WEB } })
  const r = await owner.post("/api/auth/sign-in/email", { data: { email: "dueno@demo.pe", password: "demo1234" } })
  expect(r.ok()).toBe(true)
  const me = await (await owner.get("/api/me")).json()
  expect(me.memberships[0].org.brand.color).toBe("#ff5a1f")
  const storage = await owner.storageState()
  for (const [w, viewport] of Object.entries(WIDTHS)) {
    for (const theme of ["claro", "oscuro"] as const) {
      const context = await browser.newContext({
        viewport,
        locale: "es-PE",
        timezoneId: "America/Lima",
        colorScheme: theme === "oscuro" ? "dark" : "light",
        storageState: storage,
      })
      await context.addInitScript(
        (t) => localStorage.setItem("easygym.theme", t),
        theme === "oscuro" ? "dark" : "light",
      )
      const page = await context.newPage()
      for (const [name, path] of [
        ["1-inicio", "/"],
        ["2-marca", "/marca"],
        ["3-clientes", "/clientes"],
      ] as const) {
        await page.goto(WEB + path)
        await page.waitForLoadState("load")
        await page.waitForTimeout(1300)
        await page.screenshot({ path: join(OUT, `${name}-${w}-${theme}.jpg`), type: "jpeg", quality: 75 })
      }
      await context.close()
    }
  }
})
