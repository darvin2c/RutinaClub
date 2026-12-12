import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { type APIRequestContext, type Browser, expect, type Page, request, test } from "@playwright/test"

/*
 * Capturas del alta de la organización (el asistente de tres pasos, Reportes vacío y lo que ve después cada uno),
 * en docs/revision/alta-organizacion/<pantalla>-<ancho>-<tema>.jpg, contra la API real con la semilla demo:
 *   VITE_API_URL=http://localhost:8797 pnpm revision e2e/revision/alta-organizacion.spec.ts
 * Cada corrida crea cuentas nuevas (correos únicos).
 */

const API = process.env.VITE_API_URL ?? "http://localhost:8787"
const WEB = "http://localhost:3000"
const OUT = join(import.meta.dirname, "../../docs/revision/alta-organizacion")
const WIDTHS = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } } as const
const THEMES = ["claro", "oscuro"] as const
const ORG_KEY = "easygym.org"
const RUN = Date.now()

type Storage = Awaited<ReturnType<APIRequestContext["storageState"]>>
type Screen = { name: string; path: string; full?: boolean; open?: (page: Page, mobile: boolean) => Promise<void> }

/** Una cuenta nueva con sesión. */
async function account(prefix: string, name: string) {
  const ctx = await request.newContext({ baseURL: API, extraHTTPHeaders: { Origin: WEB } })
  const email = `${prefix}.${RUN}@revision.pe`
  const r = await ctx.post("/api/auth/sign-up/email", { data: { email, password: "demo1234", name } })
  expect(r.ok()).toBe(true)
  return { ctx, email, storage: async () => ctx.storageState() }
}

async function call<T>(ctx: APIRequestContext, method: string, path: string, org: string | null, data?: unknown) {
  const r = await ctx.fetch(path, { method, data, headers: { Origin: WEB, ...(org ? { "X-Org-Id": org } : {}) } })
  if (!r.ok()) throw new Error(`${method} ${path}: ${r.status()} ${await r.text()}`)
  return (r.status() === 204 ? undefined : await r.json()) as T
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
        // A 390 nada se sale por el costado.
        const wide = await page.evaluate(() => document.documentElement.scrollWidth)
        expect(wide, `${s.name} a ${w} px se desborda`).toBeLessThanOrEqual(viewport.width)
        // Página larga: la ventana se agranda a la altura del documento y la captura completa se ve como en pantalla.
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

type Created = { org: { id: string } }

test("capturas: alta de la organización", async ({ browser }) => {
  test.setTimeout(20 * 60_000)

  // Recién registrada, sin organización: el camino y los datos.
  const nueva = await account("alta.nueva", "Lucía Fernández")
  await shoot(browser, await nueva.storage(), null, [
    { name: "01-camino", path: "/crear-organizacion" },
    {
      name: "02-datos-gym",
      path: "/crear-organizacion?paso=1&tipo=gym",
      full: false,
      open: async (page) => {
        await page.getByLabel("Nombre del gym").fill("Fuerza Sur")
        await page.getByText("4 a 10", { exact: true }).click()
        await page.getByRole("combobox", { name: "Distrito" }).fill("sur")
        await expect(page.getByRole("listbox")).toBeVisible()
      },
    },
    {
      name: "03-datos-gym-reconocido",
      path: "/crear-organizacion?paso=1&tipo=gym",
      full: false,
      open: async (page) => {
        await page.getByLabel("Nombre del gym").fill("Fuerza Sur")
        await page.getByRole("combobox", { name: "Distrito" }).fill("surco")
        await page.getByText("4 a 10", { exact: true }).click()
      },
    },
    {
      name: "04-datos-gym-errores",
      path: "/crear-organizacion?paso=1&tipo=gym",
      full: false,
      open: async (page) => {
        await page.getByRole("button", { name: /Crear mi gym/ }).click()
        await expect(page.getByText("Elige cuántos son.")).toBeVisible()
      },
    },
    {
      name: "05-datos-profesional",
      path: "/crear-organizacion?paso=1&tipo=profesional",
      full: false,
      open: async (page) => {
        await page.getByLabel("Nombre de tu espacio").fill("Coach Rocío")
        await page.getByText("Entrenamiento", { exact: true }).click()
      },
    },
  ])

  // Un gym recién creado, con su color, una entrenadora que ya se unió y el resto por invitar.
  const duena = await account("alta.duena", "Martina Salas")
  const gym = (
    await call<Created>(duena.ctx, "POST", "/api/onboarding/gym", null, {
      name: "Fuerza Sur",
      district: "surco",
      teamSize: "4-10",
    })
  ).org.id
  await call(duena.ctx, "PATCH", "/api/orgs/current", gym, { brandColor: "#0e7490" })
  const dianaEmail = `alta.diana.${RUN}@revision.pe`
  const inv = await call<{ invitation: { id: string } }>(duena.ctx, "POST", "/api/invitations", gym, {
    email: dianaEmail,
    role: "trainer",
  })
  const diana = await account("alta.diana", "Diana Ríos")
  expect(diana.email).toBe(dianaEmail)
  await call(diana.ctx, "POST", `/api/invitations/${inv.invitation.id}/accept`, null)
  const flow = `/crear-organizacion?paso=2&tipo=gym&org=${gym}&equipo=4-10`
  let sent = 0
  await shoot(browser, await duena.storage(), gym, [
    { name: "06-marca", path: flow },
    {
      name: "07-marca-oscura",
      path: flow,
      open: async (page) => {
        await page.getByRole("button", { name: "Morado", exact: true }).click()
        await page.getByRole("button", { name: "Oscuro", exact: true }).click()
      },
    },
    {
      // Se envían dos invitaciones en la pantalla (así se ven los enlaces para copiar); antes se cancelan las de la
      // captura anterior.
      name: "08-equipo-enviadas",
      path: `/crear-organizacion?paso=3&tipo=gym&org=${gym}&equipo=4-10`,
      open: async (page) => {
        const list = await call<{ id: string; status: string }[]>(page.request, "GET", `${API}/api/invitations`, gym)
        for (const i of list.filter((x) => x.status === "pending"))
          await call(page.request, "DELETE", `${API}/api/invitations/${i.id}`, gym)
        await page.reload()
        await page.waitForLoadState("networkidle")
        sent++
        await page.getByLabel("Correo de la persona 1").fill(`jorge.${sent}.${RUN}@revision.pe`)
        await page.getByLabel("Correo de la persona 2").fill(`valeria.${sent}.${RUN}@revision.pe`)
        await page.getByRole("button", { name: /Enviar invitaciones/ }).click()
        await expect(page.getByRole("list", { name: "Invitaciones enviadas" }).getByRole("listitem")).toHaveCount(3)
        await page.waitForTimeout(4500) // que se vaya el aviso
      },
    },
    { name: "09-reportes-primeros-pasos", path: "/" },
    { name: "10-equipo-org-nueva", path: "/equipo" },
    {
      name: "11-menu",
      path: "/",
      full: false,
      open: async (page, mobile) => {
        if (mobile) await page.getByRole("button", { name: "Abrir menú" }).first().click()
      },
    },
  ])

  // Recién creado y sin nada más: el equipo por invitar y Reportes en el primer paso.
  const solo = await account("alta.solo", "Andrés Quispe")
  const fresh = (
    await call<Created>(solo.ctx, "POST", "/api/onboarding/gym", null, {
      name: "Andes Gym",
      district: "Arequipa",
      teamSize: "1-3",
    })
  ).org.id
  await shoot(browser, await solo.storage(), fresh, [
    { name: "12-equipo-por-invitar", path: `/crear-organizacion?paso=3&tipo=gym&org=${fresh}&equipo=1-3` },
    { name: "13-reportes-recien-creado", path: "/" },
  ])

  // La profesional independiente tras su alta: su marca (paso 2 de 2) y su inicio.
  const pro = await account("alta.pro", "Rocío Vargas")
  const space = (
    await call<Created>(pro.ctx, "POST", "/api/onboarding/professional", null, {
      spaceName: "Coach Rocío",
      disciplines: ["training", "nutrition"],
    })
  ).org.id
  await call(pro.ctx, "PATCH", "/api/orgs/current", space, { brandColor: "#db2777" })
  await shoot(browser, await pro.storage(), space, [
    { name: "14-marca-profesional", path: `/crear-organizacion?paso=2&tipo=profesional&org=${space}` },
    { name: "15-profesional-inicio", path: "/" },
  ])
})
