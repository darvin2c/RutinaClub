import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { expect, request, test } from "@playwright/test"

/*
 * Capturas de Equipo con Clientes (docs/revision/asignar-clientes/<pantalla>-<ancho>-<tema>.jpg), página completa, contra la API real con
 * la semilla demo (`pnpm db:seed --demo`):  pnpm revision e2e/revision/asignar-clientes.spec.ts
 */

const API = process.env.VITE_API_URL ?? "http://localhost:8787"
const WEB = "http://localhost:3000"
const OUT = join(import.meta.dirname, "../../docs/revision/asignar-clientes")
const WIDTHS = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } } as const
const THEMES = ["claro", "oscuro"] as const

test("capturas: Equipo con la sección Clientes para asignar", async ({ browser }) => {
  test.setTimeout(5 * 60_000)
  mkdirSync(OUT, { recursive: true })
  const owner = await request.newContext({ baseURL: API, extraHTTPHeaders: { Origin: WEB } })
  const r = await owner.post("/api/auth/sign-in/email", { data: { email: "dueno@demo.pe", password: "demo1234" } })
  expect(r.ok()).toBe(true)
  const storage = await owner.storageState()
  for (const [w, viewport] of Object.entries(WIDTHS)) {
    for (const theme of THEMES) {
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
      await page.goto(`${WEB}/equipo`)
      const section = page.getByRole("region", { name: "Clientes" })
      await expect(
        section
          .getByLabel(/^Entrenador de /)
          .filter({ visible: true })
          .first(),
      ).toBeVisible()
      await page.waitForTimeout(800)
      await page.screenshot({
        path: join(OUT, `01-equipo-${w}-${theme}.jpg`),
        type: "jpeg",
        quality: 75,
        fullPage: true,
      })
      await section.scrollIntoViewIfNeeded()
      await page.screenshot({ path: join(OUT, `02-clientes-${w}-${theme}.jpg`), type: "jpeg", quality: 75 })
      await context.close()
    }
  }
})
