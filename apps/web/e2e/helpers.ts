import { expect, type Locator, type Page } from "@playwright/test"

export const OWNER = { email: "dueno@demo.pe", password: "demo1234" }

export async function signIn(page: Page, { email, password } = OWNER) {
  await page.goto("/entrar")
  await page.getByLabel("Correo").fill(email)
  await page.getByLabel("Contraseña").fill(password)
  await page.getByRole("button", { name: "Entrar" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Inicio" })).toBeVisible()
}

/** La imagen cargó de verdad (no es un enlace roto). */
export async function expectImageLoaded(img: Locator) {
  await expect(img).toBeVisible()
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true)
}

export async function invite(page: Page, email: string, role?: "Entrenador" | "Nutricionista" | "Cliente") {
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("Correo").fill(email)
  if (role) await dialog.getByLabel("Rol").selectOption({ label: role })
  await dialog.getByRole("button", { name: "Enviar invitación" }).click()
  const link = dialog.getByLabel("Enlace de la invitación")
  await expect(link).toHaveValue(/\/invitacion\/.+/)
  return link.inputValue()
}

export const uniqueEmail = (prefix: string) => `${prefix}+${Date.now()}@demo.pe`

/** La API simulada vive dentro de cada página: no sirve para varios navegadores ni para recargar. */
export const MOCK = process.env.E2E_MOCK === "1"
