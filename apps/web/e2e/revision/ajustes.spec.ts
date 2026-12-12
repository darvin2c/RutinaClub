import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { expect, request, test } from "@playwright/test"

/*
 * Capturas de Ajustes (docs/revision/ajustes/<pantalla>-<ancho>-<tema>.jpg), página completa, contra la API real con
 * la semilla demo (`pnpm db:seed --demo`):  pnpm revision e2e/revision/ajustes.spec.ts
 */

const API = process.env.VITE_API_URL ?? "http://localhost:8787"
const WEB = "http://localhost:3000"
const OUT = join(import.meta.dirname, "../../docs/revision/ajustes")
const WIDTHS = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } } as const
const THEMES = ["claro", "oscuro"] as const

test("capturas: Ajustes con distrito, pedidos de cambio y catálogo", async ({ browser }) => {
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
      await page.goto(`${WEB}/ajustes`)
      await expect(page.getByRole("switch", { name: /Reemplazos simples de equipo/ })).toBeVisible()
      await page.waitForTimeout(800)
      await page.screenshot({
        path: join(OUT, `01-ajustes-${w}-${theme}.jpg`),
        type: "jpeg",
        quality: 75,
        fullPage: true,
      })
      // Con un cambio sin guardar: el botón se habilita.
      await page.getByRole("switch", { name: /Reemplazos simples de equipo/ }).click()
      await page.getByRole("button", { name: "Guardar" }).scrollIntoViewIfNeeded()
      await page.screenshot({ path: join(OUT, `02-sin-guardar-${w}-${theme}.jpg`), type: "jpeg", quality: 75 })
      await context.close()
    }
  }
})
