import { expect, test } from "@playwright/test"
import { signIn } from "./helpers"

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

test("entra y ve Reportes; el menú es Reportes y Equipo (lo de clientes vive en la app)", async ({ page }) => {
  await expect(page.getByRole("heading", { level: 1, name: "Reportes" })).toBeVisible()
  const nav = page.getByRole("navigation", { name: "Menú principal" })
  await expect(nav.getByRole("link")).toHaveText(["Reportes", "Equipo"])
  for (const gone of ["Clientes", "Rutinas", "Dietas", "Ejercicios", "Alimentos", "Mensajes"])
    await expect(page.getByRole("link", { name: gone, exact: true })).toHaveCount(0)
  // Lo retirado ya no existe: va a la página de «no encontrada», con salida.
  await page.goto("/rutinas")
  await expect(page.getByRole("heading", { name: "No encontramos esta página" })).toBeVisible()
})

test("cambia el color de la marca y se aplica al panel", async ({ page }) => {
  await page.getByRole("link", { name: "Marca", exact: true }).click()
  const hex = page.getByLabel("Código del color")
  const before = await hex.inputValue()

  const target = before.toLowerCase() === "#7c3aed" ? "Azul" : "Morado"
  await page.getByRole("button", { name: target, exact: true }).click()
  await page.getByRole("button", { name: "Guardar cambios" }).click()
  await expect(page.getByText("Marca guardada")).toBeVisible()

  const fill = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--primary-fill"))
  expect(fill.trim()).not.toBe("")
  // Sale y vuelve: lo guardado viene de la API.
  await page.getByRole("link", { name: "Reportes", exact: true }).click()
  await page.getByRole("link", { name: "Marca", exact: true }).click()
  await expect(page.getByRole("button", { name: target, exact: true })).toHaveAttribute("aria-pressed", "true")

  // Deja la marca como estaba para no ensuciar la semilla.
  await hex.fill(before)
  await hex.blur()
  await page.getByRole("button", { name: "Guardar cambios" }).click()
  await expect(page.getByText("Marca guardada").first()).toBeVisible()
})
