import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { type Browser, expect, type Page, request, test } from "@playwright/test"
import { orgDeletedMail, RUTINA_CLUB_BRAND, resetPasswordMail } from "../../../api/src/mail/templates"

/*
 * Capturas de la marca Rutina Club (docs/revision/marca/<pantalla>-<ancho>-<tema>.jpg), contra la API real
 * con la semilla demo (`pnpm db:seed --demo`):  pnpm revision e2e/revision/marca-producto.spec.ts
 */

const API = process.env.VITE_API_URL ?? "http://localhost:8787"
const WEB = "http://localhost:3000"
const OUT = join(import.meta.dirname, "../../docs/revision/marca")
const WIDTHS = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } } as const
const THEMES = ["claro", "oscuro"] as const

type Storage = Awaited<ReturnType<Awaited<ReturnType<typeof request.newContext>>["storageState"]>>
type Screen = { name: string; path: string; open?: (page: Page, mobile: boolean) => Promise<void> }

async function shoot(browser: Browser, storage: Storage | undefined, screens: Screen[]) {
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
        await page.waitForLoadState("load")
        await page.waitForTimeout(800)
        if (s.open) {
          await s.open(page, mobile)
          await page.waitForTimeout(600)
        }
        await expect(page.getByText(/easygym/i)).toHaveCount(0)
        await page.screenshot({ path: join(OUT, `${s.name}-${w}-${theme}.jpg`), type: "jpeg", quality: 70 })
      }
      await context.close()
    }
  }
}

test("capturas: marca Rutina Club", async ({ browser, page }) => {
  test.setTimeout(10 * 60_000)
  const owner = await request.newContext({ baseURL: API, extraHTTPHeaders: { Origin: WEB } })
  const r = await owner.post("/api/auth/sign-in/email", { data: { email: "dueno@demo.pe", password: "demo1234" } })
  expect(r.ok()).toBe(true)
  const me = await (await owner.get("/api/me")).json()
  const orgId = me.memberships.find((m: { role: string }) => m.role === "owner").org.id as string
  const inv = await owner.post("/api/invitations", {
    headers: { "X-Org-Id": orgId },
    data: { email: `marca+${Date.now()}@demo.pe`, role: "client" },
  })
  const invitationId = (await inv.json()).invitation.id as string

  await shoot(browser, undefined, [
    { name: "1-entrar", path: "/entrar" },
    { name: "2-crear-cuenta", path: "/crear-cuenta" },
    { name: "3-cuenta-eliminada", path: "/entrar?aviso=cuenta-eliminada" },
    { name: "4-invitacion", path: `/invitacion/${invitationId}` },
  ])
  await shoot(browser, await owner.storageState(), [
    {
      name: "5-menu",
      path: "/",
      open: async (page, mobile) => {
        if (mobile) await page.getByRole("button", { name: "Abrir menú" }).first().click({ timeout: 10_000 })
      },
    },
    {
      name: "6-ejercicios",
      path: "/ejercicios",
      open: async (page) => {
        await page
          .getByRole("button", { name: /Press de banca/ })
          .first()
          .click({ timeout: 10_000 })
      },
    },
  ])

  // Correos: se guardan como HTML y se fotografían a 600 px.
  const mails = {
    "7-correo-rutina-club": resetPasswordMail({
      to: "ana@demo.pe",
      name: "Ana",
      brand: RUTINA_CLUB_BRAND,
      link: "https://app.rutinaclub.com/restablecer?token=demo",
    }),
    "8-correo-gym": resetPasswordMail({
      to: "ana@demo.pe",
      name: "Ana",
      brand: { name: "Gym Titan", color: "#16a34a", logoUrl: null },
      link: "https://app.rutinaclub.com/restablecer?token=demo",
    }),
    "9-correo-org-eliminada": orgDeletedMail({
      to: "ana@demo.pe",
      name: "Ana",
      orgName: "Gym Titan",
      link: "https://app.rutinaclub.com",
    }),
  }
  await page.setViewportSize({ width: 600, height: 700 })
  for (const [name, mail] of Object.entries(mails)) {
    const html = mail.html ?? ""
    writeFileSync(join(OUT, `${name}.html`), html)
    await page.setContent(html)
    await page.screenshot({ path: join(OUT, `${name}.jpg`), fullPage: true, type: "jpeg", quality: 70 })
  }
})
