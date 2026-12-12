import { expect, test } from "@playwright/test"
import { apiAs, MOCK, signIn } from "./helpers"

const ORANGE = "rgb(255, 90, 31)"
const WHITE = "rgb(255, 255, 255)"

test("la marca visible es Rutina Club en entrar, el título y el menú", async ({ page }) => {
  await page.goto("/entrar")
  await expect(page).toHaveTitle("Rutina Club")
  await expect(page.getByRole("img", { name: "Rutina Club" })).toBeVisible()
  await expect(page.getByText(/easygym/i)).toHaveCount(0)

  await signIn(page)
  await expect(page.locator("[data-sidebar=header]").getByRole("img", { name: "Rutina Club" })).toBeVisible()
  await page.getByRole("link", { name: "Equipo", exact: true }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Equipo" })).toBeVisible()
  await expect(page.getByText(/easygym/i)).toHaveCount(0)
})

test("Gym Titan, sin color elegido, va en el naranja de fábrica con letra blanca en negrita", async ({ page }) => {
  test.skip(MOCK, "la semilla demo de la API real")
  await signIn(page)
  await page.getByRole("link", { name: "Equipo", exact: true }).click()
  const invite = page.locator("header").getByRole("button", { name: "Invitar profesional" })
  await expect(invite).toHaveCSS("background-color", ORANGE)
  await expect(invite).toHaveCSS("color", WHITE)
  await expect(invite).toHaveCSS("font-weight", "700")
})

test("al cerrar sesión desde un gym rosa, entrar vuelve al naranja de la plataforma", async ({ page }) => {
  test.skip(MOCK, "la semilla demo de la API real")
  // Karla abre su espacio, Coach Karla (rosa).
  const karla = await apiAs("karla@demo.pe")
  const me = await (await karla.get("/api/me")).json()
  const coach = me.memberships.find((m: { org: { name: string } }) => m.org.name === "Coach Karla").org.id as string
  await page.addInitScript((id) => localStorage.setItem("easygym.org", id), coach)
  await signIn(page, { email: "karla@demo.pe", password: "demo1234" })
  // En su espacio de profesional ve la salida a la app; el panel va con su rosa.
  await expect(page.getByText("Tu trabajo con clientes está en la app Rutina Club")).toBeVisible()
  const fill = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--primary-fill").trim().toLowerCase(),
  )
  expect(fill).toBe("#db2777")

  await page.getByRole("button", { name: /^Tu cuenta:/ }).click()
  await page.getByRole("menuitem", { name: "Cerrar sesión" }).click()
  await expect(page.getByRole("button", { name: "Entrar" })).toHaveCSS("background-color", ORANGE)
})

test("entrar va con la marca Check: naranja con letra blanca, sus fuentes, favicon y manifiesto", async ({
  page,
  request,
}) => {
  await page.goto("/entrar")
  const button = page.getByRole("button", { name: "Entrar" })
  await expect(button).toHaveCSS("background-color", ORANGE)
  // Sobre el naranja, blanco en negrita (3,1:1, decisión del dueño), en claro y en oscuro.
  await expect(button).toHaveCSS("color", WHITE)
  await expect(button).toHaveCSS("font-weight", "700")
  await expect(page.locator(".franja-plataforma")).toHaveCSS("color", WHITE)
  await page.evaluate(() => document.documentElement.classList.add("dark"))
  await expect(button).toHaveCSS("background-color", ORANGE)
  await expect(button).toHaveCSS("color", WHITE)
  await page.evaluate(() => document.documentElement.classList.remove("dark"))
  await expect(page.getByRole("heading", { name: "Entrar" })).toHaveCSS("font-family", /Bricolage Grotesque/)
  expect(await page.evaluate(() => document.fonts.check('700 31px "Bricolage Grotesque"'))).toBe(true)

  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/site.webmanifest")
  const manifest = await (await request.get("/site.webmanifest")).json()
  expect(manifest.name).toBe("Rutina Club")
  for (const href of ["/favicon.svg", "/favicon.ico", "/apple-touch-icon.png", "/icon-192.png", "/icon-512.png"]) {
    expect((await request.get(href)).ok(), href).toBe(true)
  }
})

test("la invitación va con el color del gym que invita, no con el naranja de la plataforma", async ({ page }) => {
  test.skip(MOCK, "crea la invitación en la API real")
  // Coach Karla (rosa) invita; la franja y el botón toman su color.
  const karla = await apiAs("karla@demo.pe")
  const me = await (await karla.get("/api/me")).json()
  const coach = me.memberships.find((m: { org: { name: string } }) => m.org.name === "Coach Karla").org.id as string
  const inv = await karla.post("/api/invitations", {
    headers: { "X-Org-Id": coach },
    data: { email: `marca-gym+${Date.now()}@demo.pe`, role: "client" },
  })
  const id = (await inv.json()).invitation.id as string
  await page.goto(`/invitacion/${id}`)
  await expect(page.getByText(/Te invita /)).toBeVisible()
  await expect(page.getByRole("button", { name: "Crear cuenta y aceptar" })).toHaveCSS(
    "background-color",
    "rgb(219, 39, 119)",
  )
  await expect(page.getByRole("img", { name: "Rutina Club" })).toBeVisible()
})
