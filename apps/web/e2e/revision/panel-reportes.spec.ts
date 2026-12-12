import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { type APIRequestContext, type Browser, expect, type Page, request, test } from "@playwright/test"

/*
 * Capturas del panel reducido (fase 5): Reportes, Equipo, Marca, Ajustes y la pantalla «tu trabajo está en la app»,
 * en docs/revision/panel-reportes/<pantalla>-<ancho>-<tema>.jpg, contra la API real con la semilla demo:
 *   pnpm db:seed --demo && VITE_API_URL=http://localhost:8797 pnpm revision e2e/revision/panel-reportes.spec.ts
 */

const API = process.env.VITE_API_URL ?? "http://localhost:8787"
const WEB = "http://localhost:3000"
const OUT = join(import.meta.dirname, "../../docs/revision/panel-reportes")
const WIDTHS = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } } as const
const THEMES = ["claro", "oscuro"] as const
const ORG_KEY = "easygym.org"

type Storage = Awaited<ReturnType<APIRequestContext["storageState"]>>
type Screen = { name: string; path: string; full?: boolean; open?: (page: Page, mobile: boolean) => Promise<void> }

async function signIn(email: string) {
  const ctx = await request.newContext({ baseURL: API, extraHTTPHeaders: { Origin: WEB } })
  const r = await ctx.post("/api/auth/sign-in/email", { data: { email, password: "demo1234" } })
  expect(r.ok()).toBe(true)
  const me = await (await ctx.get("/api/me")).json()
  return { ctx, me, storage: await ctx.storageState() }
}

/** Espera fuentes y animaciones de entrada: la primera página de un contexto nuevo salía a medio aparecer. */
async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(
    () =>
      document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity),
    null,
    { timeout: 10_000 },
  )
  await page.waitForTimeout(400)
}

async function shoot(browser: Browser, storage: Storage, orgId: string | null, screens: Screen[]) {
  mkdirSync(OUT, { recursive: true })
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
        ([t, key, org]) => {
          localStorage.setItem("easygym.theme", t as string)
          if (org) localStorage.setItem(key as string, org)
        },
        [theme === "oscuro" ? "dark" : "light", ORG_KEY, orgId],
      )
      const page = await context.newPage()
      const mobile = w === "390"
      for (const s of screens) {
        await page.goto(WEB + s.path)
        await page.waitForLoadState("networkidle")
        await settle(page)
        if (s.open) {
          await s.open(page, mobile)
          await page.waitForTimeout(700)
          await settle(page)
        }
        // El menú lateral es fijo a la altura de la ventana: para una página larga, la ventana se agranda a la altura
        // del documento y así la captura completa se ve como en pantalla (sin el menú cortado a media página).
        const full = s.full ?? true
        if (full && !mobile) {
          const height = await page.evaluate(() => document.documentElement.scrollHeight)
          if (height > viewport.height) await page.setViewportSize({ width: viewport.width, height })
        }
        await page.screenshot({
          path: join(OUT, `${s.name}-${w}-${theme}.jpg`),
          type: "jpeg",
          quality: 78,
          fullPage: full,
        })
        await page.setViewportSize(viewport)
      }
      await context.close()
    }
  }
}

test("capturas: panel reducido a Reportes y Equipo", async ({ browser }) => {
  test.setTimeout(20 * 60_000)
  // Diego y Karla entran primero: así Equipo muestra su último uso y no «—» recién sembrada la base.
  const diego = await signIn("diego@demo.pe")
  const karla = await signIn("karla@demo.pe")
  const owner = await signIn("dueno@demo.pe")
  const gym = owner.me.memberships.find((m: { role: string }) => m.role === "owner").org.id as string
  await shoot(browser, owner.storage, gym, [
    { name: "01-reportes-mes", path: "/" },
    { name: "02-reportes-semana", path: "/?period=week" },
    { name: "03-reportes-trimestre", path: "/?period=quarter" },
    { name: "04-equipo", path: "/equipo" },
    {
      name: "05-equipo-usuarios-del-mes",
      path: "/equipo",
      full: false,
      open: async (page) => {
        await page.getByRole("button", { name: "Ver usuarios del mes" }).click()
        await expect(page.getByRole("dialog")).toBeVisible()
      },
    },
    {
      name: "06-menu",
      path: "/",
      full: false,
      open: async (page, mobile) => {
        if (mobile) await page.getByRole("button", { name: "Abrir menú" }).first().click()
      },
    },
    {
      name: "11-reportes-detalle-semana",
      path: "/",
      full: false,
      open: async (page) => {
        const bar = page.getByRole("list", { name: "Cumplimiento por semana" }).getByRole("button").last()
        await bar.scrollIntoViewIfNeeded()
        await bar.hover()
        await expect(page.getByRole("tooltip")).toBeVisible()
      },
    },
    {
      name: "12-equipo-persona-resaltada",
      path: "/",
      full: false,
      open: async (page) => {
        await page.getByRole("link", { name: /Ver a .+ en Equipo/ }).click()
        await expect(page.locator("[data-focused]").first()).toBeAttached()
        await page.waitForTimeout(600)
      },
    },
    {
      // Un mes sin datos: barras fantasma, sin promedio, sin resumen y sin con qué comparar.
      name: "13-reportes-sin-datos",
      path: "/?period=month&from=2026-06-01",
      full: false,
      open: async (page) => {
        const bar = page.getByRole("list", { name: "Cumplimiento por semana" }).getByRole("button").nth(3)
        await bar.scrollIntoViewIfNeeded()
        await bar.hover()
        await expect(page.getByRole("tooltip")).toBeVisible()
      },
    },
    { name: "07-marca", path: "/marca" },
    { name: "08-ajustes", path: "/ajustes" },
  ])

  // Un entrenador del gym: su trabajo con clientes está en la app.
  await shoot(browser, diego.storage, gym, [{ name: "09-entrenador", path: "/" }])

  // La dueña de un espacio de profesional: la app y, además, los usuarios de su cuenta.
  const own = karla.me.memberships.find((m: { role: string; org: { kind: string } }) => m.org.kind === "trainer")
  await shoot(browser, karla.storage, own?.org.id ?? null, [{ name: "10-profesional-independiente", path: "/" }])
})
