import { expect, test } from "@playwright/test"
import { apiAs, invite, MOCK, signIn, uniqueEmail } from "./helpers"

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

test("entra y ve el inicio con su organización", async ({ page }) => {
  await expect(page.getByText("Clientes activos en")).toBeVisible()
  await expect(page.getByRole("navigation").or(page.locator("[data-sidebar=sidebar]")).first()).toBeVisible()
  await expect(page.getByRole("link", { name: "Clientes", exact: true })).toBeVisible()
})

test("cambia el color de la marca y se aplica al panel", async ({ page }) => {
  await page.getByRole("link", { name: "Marca", exact: true }).click()
  const hex = page.getByLabel("Código del color")
  const before = await hex.inputValue()

  const target = before.toLowerCase() === "#ea580c" ? "Morado" : "Naranja"
  await page.getByRole("button", { name: target, exact: true }).click()
  await page.getByRole("button", { name: "Guardar cambios" }).click()
  await expect(page.getByText("Marca guardada")).toBeVisible()

  const fill = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--primary-fill"))
  expect(fill.trim()).not.toBe("")
  // Sale y vuelve: lo guardado viene de la API.
  await page.getByRole("link", { name: "Inicio", exact: true }).click()
  await page.getByRole("link", { name: "Marca", exact: true }).click()
  await expect(page.getByRole("button", { name: target, exact: true })).toHaveAttribute("aria-pressed", "true")

  // Deja la marca como estaba para no ensuciar la semilla.
  await hex.fill(before)
  await hex.blur()
  await page.getByRole("button", { name: "Guardar cambios" }).click()
  await expect(page.getByText("Marca guardada").first()).toBeVisible()
})

test("invita un cliente y obtiene el enlace", async ({ page }) => {
  await page.getByRole("link", { name: "Clientes", exact: true }).click()
  await page.getByRole("button", { name: "Invitar cliente" }).click()
  await invite(page, uniqueEmail("e2e"))
})

test("asigna una rutina a un cliente", async ({ page }) => {
  await page.getByRole("link", { name: "Clientes", exact: true }).click()
  await page.getByRole("table").getByRole("link").first().click()
  await page.getByRole("tab", { name: "Rutina" }).click()
  await page.getByRole("button", { name: /Asignar plantilla|Cambiar por plantilla/ }).click()
  const dialog = page.getByRole("dialog", { name: "Asignar rutina" })
  await expect(dialog.getByLabel("Plantilla")).toBeVisible()
  await dialog.getByRole("button", { name: "Asignar" }).click()
  await expect(page.getByText("Rutina asignada")).toBeVisible()
  await expect(page.getByRole("button", { name: "Editar la suya" })).toBeVisible()
})

test("revisa un check-in pendiente", async ({ page }) => {
  test.skip(MOCK, "La API simulada ya trae check-ins por revisar en su propia página.")
  // Lucía manda su check-in desde la app.
  const lucia = await apiAs("lucia@demo.pe")
  const me = await (await lucia.get("/api/me")).json()
  const titan = me.memberships.find((m: { org: { name: string } }) => m.org.name === "Gym Titan").org.id
  const sent = await lucia.post("/api/checkins", {
    headers: { "X-Org-Id": titan },
    multipart: { data: JSON.stringify({ date: new Date().toISOString().slice(0, 10), weightKg: 65.4 }) },
  })
  expect(sent.ok()).toBe(true)
  await page.reload()
  const review = page.getByRole("link", { name: "Revisar" }).first()
  await review.click()
  const pending = page.getByRole("listitem").filter({ hasText: "Por revisar" }).first()
  await pending.getByLabel("Tu comentario").fill("Buen avance, sigue así.")
  await pending.getByRole("button", { name: "Marcar revisado" }).click()
  await expect(page.getByText("Check-in revisado")).toBeVisible()
})
