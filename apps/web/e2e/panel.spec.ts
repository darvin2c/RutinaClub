import { expect, type Page, test } from "@playwright/test"

const OWNER = { email: "dueno@demo.pe", password: "demo1234" }

async function signIn(page: Page) {
  await page.goto("/entrar")
  await page.getByLabel("Correo").fill(OWNER.email)
  await page.getByLabel("Contraseña").fill(OWNER.password)
  await page.getByRole("button", { name: "Entrar" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Inicio" })).toBeVisible()
}

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

test("entra y ve el inicio con su organización", async ({ page }) => {
  await expect(page.getByText("Clientes activos en")).toBeVisible()
  await expect(page.getByRole("navigation").or(page.locator("[data-sidebar=sidebar]")).first()).toBeVisible()
  await expect(page.getByRole("link", { name: "Clientes" })).toBeVisible()
})

test("cambia el color de la marca y se aplica al panel", async ({ page }) => {
  await page.getByRole("link", { name: "Marca" }).click()
  const hex = page.getByLabel("Código del color")
  const before = await hex.inputValue()

  const target = before.toLowerCase() === "#ea580c" ? "Morado" : "Naranja"
  await page.getByRole("button", { name: target, exact: true }).click()
  await page.getByRole("button", { name: "Guardar cambios" }).click()
  await expect(page.getByText("Marca guardada")).toBeVisible()

  const fill = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--primary-fill"))
  expect(fill.trim()).not.toBe("")
  // Sale y vuelve: lo guardado viene de la API.
  await page.getByRole("link", { name: "Inicio" }).click()
  await page.getByRole("link", { name: "Marca" }).click()
  await expect(page.getByRole("button", { name: target, exact: true })).toHaveAttribute("aria-pressed", "true")

  // Deja la marca como estaba para no ensuciar la semilla.
  await hex.fill(before)
  await hex.blur()
  await page.getByRole("button", { name: "Guardar cambios" }).click()
  await expect(page.getByText("Marca guardada").first()).toBeVisible()
})

test("invita un cliente y obtiene el enlace", async ({ page }) => {
  await page.getByRole("link", { name: "Clientes" }).click()
  await page.getByRole("button", { name: "Invitar cliente" }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("Correo").fill(`e2e+${Date.now()}@demo.pe`)
  await dialog.getByRole("button", { name: "Enviar invitación" }).click()
  await expect(dialog.getByLabel("Enlace de la invitación")).toHaveValue(/\/invitacion\/.+/)
})

test("asigna una rutina a un cliente", async ({ page }) => {
  await page.getByRole("link", { name: "Clientes" }).click()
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
  const review = page.getByRole("link", { name: "Revisar" }).first()
  test.skip((await review.count()) === 0, "La semilla no tiene check-ins por revisar")
  await review.click()
  const pending = page.getByRole("listitem").filter({ hasText: "Por revisar" }).first()
  await pending.getByLabel("Tu comentario").fill("Buen avance, sigue así.")
  await pending.getByRole("button", { name: "Marcar revisado" }).click()
  await expect(page.getByText("Check-in revisado")).toBeVisible()
})
