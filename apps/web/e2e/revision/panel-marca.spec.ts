import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { type APIRequestContext, type Browser, expect, type Page, request, test } from "@playwright/test"
import {
  invitationMail,
  orgDeletedMail,
  resetPasswordMail,
  rutinaClubBrand,
  verifyEmailMail,
} from "../../../api/src/mail/templates"

/*
 * Capturas de la marca Check en el panel y los correos (docs/revision/panel-marca/<pantalla>-<ancho>-<tema>.jpg),
 * contra la API real con la semilla demo (`pnpm db:seed --demo`):
 *   pnpm revision e2e/revision/panel-marca.spec.ts
 */

const API = process.env.VITE_API_URL ?? "http://localhost:8787"
const WEB = "http://localhost:3000"
const OUT = join(import.meta.dirname, "../../docs/revision/panel-marca")
const WIDTHS = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } } as const
const THEMES = ["claro", "oscuro"] as const

type Storage = Awaited<ReturnType<APIRequestContext["storageState"]>>
type Screen = {
  name: string
  path: string | (() => Promise<string>)
  open?: (page: Page, mobile: boolean) => Promise<void>
}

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
        const path = typeof s.path === "string" ? s.path : await s.path()
        await page.goto(WEB + path)
        await page.waitForLoadState("load")
        await page.waitForTimeout(1300)
        if (s.open) {
          await s.open(page, mobile)
          await page.waitForTimeout(700)
        }
        await page.screenshot({ path: join(OUT, `${s.name}-${w}-${theme}.jpg`), type: "jpeg", quality: 75 })
      }
      await context.close()
    }
  }
}

test("capturas: marca Check en el panel y los correos", async ({ browser, page }) => {
  test.setTimeout(15 * 60_000)
  const owner = await request.newContext({ baseURL: API, extraHTTPHeaders: { Origin: WEB } })
  const r = await owner.post("/api/auth/sign-in/email", { data: { email: "dueno@demo.pe", password: "demo1234" } })
  expect(r.ok()).toBe(true)
  const me = await (await owner.get("/api/me")).json()
  const orgId = me.memberships.find((m: { role: string }) => m.role === "owner").org.id as string
  const invite = async () => {
    const inv = await owner.post("/api/invitations", {
      headers: { "X-Org-Id": orgId },
      data: { email: `panel-marca+${Date.now()}${Math.round(Math.random() * 1e6)}@demo.pe`, role: "client" },
    })
    return (await inv.json()).invitation.id as string
  }
  const pending = await invite()
  const canceled = await invite()
  await owner.delete(`/api/invitations/${canceled}`, { headers: { "X-Org-Id": orgId } })

  await shoot(browser, await owner.storageState(), [
    { name: "16-invitacion-otra-cuenta", path: `/invitacion/${pending}` },
    { name: "17-crear-organizacion", path: "/crear-organizacion" },
    {
      name: "18-menu",
      path: "/",
      open: async (page, mobile) => {
        if (mobile) await page.getByRole("button", { name: "Abrir menú" }).first().click({ timeout: 10_000 })
      },
    },
    // Colores dentro del panel (deltas, «Visible» del catálogo), con el color del gym.
    { name: "19-reportes", path: "/" },
    { name: "20-equipo", path: "/equipo" },
  ])

  await shoot(browser, undefined, [
    { name: "01-entrar", path: "/entrar" },
    { name: "02-entrar-aviso", path: "/entrar?aviso=contrasena-nueva" },
    {
      name: "03-entrar-error",
      path: "/entrar",
      open: async (page) => {
        await page.getByLabel("Correo").fill("dueno@demo.pe")
        await page.getByLabel("Contraseña").fill("otra-clave")
        await page.getByRole("button", { name: "Entrar" }).click()
        await expect(page.getByRole("alert")).toBeVisible()
      },
    },
    { name: "04-crear-cuenta", path: "/crear-cuenta" },
    { name: "05-olvide-contrasena", path: "/olvide-contrasena" },
    {
      name: "06-olvide-enviado",
      path: "/olvide-contrasena",
      open: async (page) => {
        await page.getByLabel("Correo").fill("ana@demo.pe")
        await page.getByRole("button", { name: /Enviar/ }).click()
      },
    },
    { name: "07-restablecer", path: "/restablecer?token=demo" },
    { name: "08-restablecer-sin-enlace", path: "/restablecer" },
    { name: "09-correo-verificado", path: "/correo-verificado" },
    { name: "10-correo-verificado-error", path: "/correo-verificado?error=INVALID_TOKEN" },
    { name: "11-invitacion", path: `/invitacion/${pending}` },
    {
      name: "12-invitacion-ya-tengo-cuenta",
      path: `/invitacion/${pending}`,
      open: async (page) => {
        await page.getByRole("tab", { name: "Ya tengo cuenta" }).click()
      },
    },
    { name: "13-invitacion-cancelada", path: `/invitacion/${canceled}` },
    { name: "14-invitacion-no-encontrada", path: "/invitacion/00000000-0000-0000-0000-000000000000" },
    {
      name: "15-invitacion-aceptada",
      path: async () => `/invitacion/${await invite()}`,
      open: async (page) => {
        await page.getByLabel("Nombre y apellido").fill("Rosa Quispe")
        await page.getByLabel("Contraseña").fill("demo12345")
        await page.getByRole("button", { name: "Crear cuenta y aceptar" }).click()
        await expect(page.getByRole("heading", { name: "¡Listo!" })).toBeVisible({ timeout: 15_000 })
        // La siguiente pantalla empieza sin sesión.
        await page.context().clearCookies()
      },
    },
  ])

  // Correos: se guardan como HTML y se fotografían a 600 y 390 px. Van solo en claro (color-scheme: light).
  const app = "https://app.rutinaclub.com"
  const gym = { name: "Gym Titan", color: "#2563eb", logoUrl: null }
  const mails = {
    "20-correo-restablecer-rutina-club": resetPasswordMail({
      to: "ana@demo.pe",
      name: "Ana",
      brand: rutinaClubBrand(WEB),
      link: `${app}/restablecer?token=demo`,
    }),
    "21-correo-confirmar-rutina-club": verifyEmailMail({
      to: "ana@demo.pe",
      name: "Ana",
      brand: rutinaClubBrand(WEB),
      link: `${API}/api/auth/verify-email?token=demo`,
    }),
    "22-correo-org-eliminada": orgDeletedMail({ to: "ana@demo.pe", name: "Ana", orgName: "Gym Titan", link: WEB }),
    "23-correo-invitacion-gym": invitationMail({
      to: "ana@demo.pe",
      brand: gym,
      inviterName: "Martín Salazar",
      orgName: "Gym Titan",
      roleName: "cliente",
      link: `${app}/invitacion/demo`,
      days: 7,
    }),
    "24-correo-restablecer-gym": resetPasswordMail({
      to: "ana@demo.pe",
      name: "Ana",
      brand: gym,
      link: `${app}/restablecer?token=demo`,
    }),
  }
  for (const [name, mail] of Object.entries(mails)) {
    const html = mail.html ?? ""
    writeFileSync(join(OUT, `${name}.html`), html)
    for (const width of [600, 390]) {
      await page.setViewportSize({ width, height: 700 })
      await page.setContent(html, { waitUntil: "load" })
      await page.screenshot({ path: join(OUT, `${name}-${width}.jpg`), fullPage: true, type: "jpeg", quality: 75 })
    }
  }
})
