import { expect, test } from "@playwright/test"
import { MOCK, signIn } from "./helpers"

test("la marca visible es Rutina Club en entrar, el título y el menú", async ({ page }) => {
  await page.goto("/entrar")
  await expect(page).toHaveTitle("Rutina Club")
  await expect(page.getByRole("img", { name: "Rutina Club" })).toBeVisible()
  await expect(page.getByText(/easygym/i)).toHaveCount(0)

  await signIn(page)
  await expect(page.locator("[data-sidebar=header]").getByRole("img", { name: "Rutina Club" })).toBeVisible()
  await page.getByRole("link", { name: "Ejercicios", exact: true }).click()
  await expect(page.getByText("Biblioteca de Rutina Club", { exact: false })).toBeVisible()
  await expect(page.getByText(/easygym/i)).toHaveCount(0)

  // Al cerrar sesión desde el gym (azul), entrar vuelve al naranja de la plataforma sin recargar.
  await page.getByRole("button", { name: /^Tu cuenta:/ }).click()
  await page.getByRole("menuitem", { name: "Cerrar sesión" }).click()
  await expect(page.getByRole("button", { name: "Entrar" })).toHaveCSS("background-color", "rgb(255, 90, 31)")
})

test("entrar va con la marca Check: naranja con texto grafito, sus fuentes, favicon y manifiesto", async ({
  page,
  request,
}) => {
  await page.goto("/entrar")
  const button = page.getByRole("button", { name: "Entrar" })
  await expect(button).toHaveCSS("background-color", "rgb(255, 90, 31)")
  // Sobre el naranja, grafito: el blanco da 3,1:1.
  await expect(button).toHaveCSS("color", "rgb(29, 32, 38)")
  await expect(page.getByRole("heading", { name: "Entrar" })).toHaveCSS("font-family", /Bricolage Grotesque/)
  expect(await page.evaluate(() => document.fonts.check('700 31px "Bricolage Grotesque"'))).toBe(true)

  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/site.webmanifest")
  const manifest = await (await request.get("/site.webmanifest")).json()
  expect(manifest.name).toBe("Rutina Club")
  for (const href of ["/favicon.svg", "/favicon.ico", "/apple-touch-icon.png", "/icon-192.png", "/icon-512.png"]) {
    expect((await request.get(href)).ok(), href).toBe(true)
  }
})

test("la invitación va con el color del gym, no con el naranja de la plataforma", async ({ page, request }) => {
  // El gym demo (azul de fábrica) invita; la franja y el botón toman su color.
  test.skip(MOCK, "crea la invitación en la API real")
  const api = (process.env.VITE_API_URL || "http://localhost:8787").replace(/\/$/, "")
  const owner = await request.post(`${api}/api/auth/sign-in/email`, {
    headers: { Origin: "http://localhost:3000" },
    data: { email: "dueno@demo.pe", password: "demo1234" },
  })
  test.skip(!owner.ok(), "sin la API con la semilla demo")
  const me = await (await request.get(`${api}/api/me`)).json()
  const orgId = me.memberships.find((m: { role: string }) => m.role === "owner").org.id as string
  const inv = await request.post(`${api}/api/invitations`, {
    headers: { "X-Org-Id": orgId, Origin: "http://localhost:3000" },
    data: { email: `marca-gym+${Date.now()}@demo.pe`, role: "client" },
  })
  const id = (await inv.json()).invitation.id as string
  await page.goto(`/invitacion/${id}`)
  await expect(page.getByText(/Te invita /)).toBeVisible()
  await expect(page.getByRole("button", { name: "Crear cuenta y aceptar" })).not.toHaveCSS(
    "background-color",
    "rgb(255, 90, 31)",
  )
  await expect(page.getByRole("img", { name: "Rutina Club" })).toBeVisible()
})
