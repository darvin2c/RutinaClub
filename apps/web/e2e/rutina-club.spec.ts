import { expect, test } from "@playwright/test"
import { signIn } from "./helpers"

test("la marca visible es Rutina Club en entrar, el título y el menú", async ({ page }) => {
  await page.goto("/entrar")
  await expect(page).toHaveTitle("Rutina Club")
  await expect(page.getByText("Rutina Club", { exact: true })).toBeVisible()
  await expect(page.getByText(/easygym/i)).toHaveCount(0)

  await signIn(page)
  await expect(page.locator("[data-sidebar=header]").getByText("Rutina Club")).toBeVisible()
  await page.getByRole("link", { name: "Ejercicios", exact: true }).click()
  await expect(page.getByText("Biblioteca de Rutina Club", { exact: false })).toBeVisible()
  await expect(page.getByText(/easygym/i)).toHaveCount(0)
})
