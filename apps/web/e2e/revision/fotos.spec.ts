import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { type APIRequestContext, type Browser, expect, type Page, request, test } from "@playwright/test"

/*
 * Capturas de las fotos de perfil (docs/revision/fotos/<pantalla>-<ancho>-<tema>.jpg), contra la API real
 * con la semilla demo (`pnpm db:seed --demo`):  pnpm revision e2e/revision/fotos.spec.ts
 * Martín (dueño), Diego, Lucía y Carlos tienen foto; los demás muestran sus iniciales.
 */

const API = process.env.VITE_API_URL ?? "http://localhost:8787"
const WEB = "http://localhost:3000"
const OUT = join(import.meta.dirname, "../../docs/revision/fotos")
const WIDTHS = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } } as const
const THEMES = ["claro", "oscuro"] as const

async function apiAs(email: string) {
  const ctx = await request.newContext({ baseURL: API, extraHTTPHeaders: { Origin: WEB } })
  const r = await ctx.post("/api/auth/sign-in/email", { data: { email, password: "demo1234" } })
  if (!r.ok()) throw new Error(`No entra ${email}: ${r.status()} ${await r.text()}`)
  return ctx
}

/** Un retrato simple (fondo, cabeza y hombros) en PNG, hecho en el navegador. */
async function portrait(page: Page, bg: string, skin: string, shirt: string) {
  const b64 = await page.evaluate(
    ([bg, skin, shirt]) => {
      const c = document.createElement("canvas")
      c.width = 600
      c.height = 600
      const g = c.getContext("2d") as CanvasRenderingContext2D
      const grad = g.createLinearGradient(0, 0, 600, 600)
      grad.addColorStop(0, bg as string)
      grad.addColorStop(1, "#111827")
      g.fillStyle = grad
      g.fillRect(0, 0, 600, 600)
      g.fillStyle = shirt as string
      g.beginPath()
      g.ellipse(300, 610, 230, 190, 0, 0, Math.PI * 2)
      g.fill()
      g.fillStyle = skin as string
      g.beginPath()
      g.arc(300, 260, 120, 0, Math.PI * 2)
      g.fill()
      return c.toDataURL("image/png").split(",")[1] as string
    },
    [bg, skin, shirt],
  )
  return Buffer.from(b64, "base64")
}

async function setPhoto(ctx: APIRequestContext, buffer: Buffer) {
  const r = await ctx.put("/api/me/photo", { multipart: { file: { name: "foto.png", mimeType: "image/png", buffer } } })
  if (!r.ok()) throw new Error(`Foto: ${r.status()} ${await r.text()}`)
}

/** Espera a que cada foto de perfil visible termine (cargada o caída a iniciales). */
async function settle(page: Page) {
  // Sin "networkidle": los avisos y el chat dejan un stream abierto.
  await page.waitForLoadState("load")
  await page.waitForTimeout(800)
  await expect
    .poll(() => page.locator('[data-slot=person-avatar] img[data-state="loading"]').count(), { timeout: 10_000 })
    .toBe(0)
  await page.waitForTimeout(300)
}

type Screen = { name: string; path: string; open?: (page: Page, mobile: boolean) => Promise<void> }

async function shoot(
  browser: Browser,
  storage: Awaited<ReturnType<APIRequestContext["storageState"]>>,
  screens: Screen[],
) {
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
        (t) => localStorage.setItem("easygym.theme", t),
        theme === "oscuro" ? "dark" : "light",
      )
      const page = await context.newPage()
      const mobile = w === "390"
      for (const s of screens) {
        await page.goto(WEB + s.path)
        await settle(page)
        if (s.open) {
          await s.open(page, mobile)
          await settle(page)
        }
        await page.screenshot({
          path: join(OUT, `${s.name}-${w}-${theme}.jpg`),
          fullPage: !s.open,
          type: "jpeg",
          quality: 70,
        })
      }
      await context.close()
    }
  }
}

test("capturas: fotos de perfil", async ({ browser, page }) => {
  test.setTimeout(10 * 60_000)
  await page.goto(WEB)
  const owner = await apiAs("dueno@demo.pe")
  const diego = await apiAs("diego@demo.pe")
  const lucia = await apiAs("lucia@demo.pe")
  const carlos = await apiAs("carlos@demo.pe")
  const nutri = await apiAs("nutri@demo.pe")
  await setPhoto(owner, await portrait(page, "#0e7490", "#d6a57c", "#1f2937"))
  await setPhoto(diego, await portrait(page, "#7c3aed", "#8d5a3b", "#f59e0b"))
  await setPhoto(lucia, await portrait(page, "#be185d", "#f1c27d", "#0f766e"))
  await setPhoto(carlos, await portrait(page, "#15803d", "#c68642", "#1d4ed8"))
  await nutri.delete("/api/me/photo")

  const me = await (await lucia.get("/api/me")).json()
  const luciaId = me.user.id as string
  const orgId = me.memberships.find((m: { role: string }) => m.role === "client").org.id as string
  await lucia.post(`/api/threads/${luciaId}/messages`, {
    headers: { "X-Org-Id": orgId },
    data: { body: "¡Listo! Ya subí mi foto de perfil 🙂" },
  })
  await owner.post(`/api/threads/${luciaId}/messages`, {
    headers: { "X-Org-Id": orgId },
    data: { body: "Se ve muy bien, Lucía. Nos vemos el jueves." },
  })

  const openMenu = async (page: Page, mobile: boolean) => {
    if (mobile) await page.getByRole("button", { name: "Abrir menú" }).first().click({ timeout: 10_000 })
    await page.getByRole("button", { name: /Tu cuenta/ }).click({ timeout: 10_000 })
  }
  await shoot(browser, await owner.storageState(), [
    { name: "1-mi-cuenta", path: "/cuenta" },
    { name: "2-menu-usuario", path: "/", open: openMenu },
    { name: "3-clientes", path: "/clientes" },
    { name: "4-ficha-cliente", path: `/clientes/${luciaId}` },
    { name: "5-equipo", path: "/equipo" },
    { name: "6-mensajes", path: `/mensajes?cliente=${luciaId}` },
    { name: "7-mensajes-lista", path: "/mensajes" },
    {
      name: "8-avisos",
      path: "/",
      open: async (page) => {
        await page
          .getByRole("button", { name: /^Avisos/ })
          .first()
          .click({ timeout: 10_000 })
      },
    },
    { name: "9-inicio", path: "/" },
  ])
  // Sin foto: Mi cuenta de Valeria (nutricionista) con sus iniciales.
  await shoot(browser, await nutri.storageState(), [{ name: "10-mi-cuenta-sin-foto", path: "/cuenta" }])
})
