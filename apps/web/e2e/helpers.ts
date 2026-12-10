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

export const API = process.env.VITE_API_URL ?? "http://localhost:8787"

/** Una sesión de la API (como la app del cliente), con cookie. Crea la cuenta si se da `name`. */
export async function apiAs(email: string, password = "demo1234", name?: string) {
  const { request } = await import("@playwright/test")
  const ctx = await request.newContext({ baseURL: API, extraHTTPHeaders: { Origin: "http://localhost:3000" } })
  let r = name
    ? await ctx.post("/api/auth/sign-up/email", { data: { email, password, name } })
    : await ctx.post("/api/auth/sign-in/email", { data: { email, password } })
  if (!r.ok() && name) r = await ctx.post("/api/auth/sign-in/email", { data: { email, password } })
  if (!r.ok()) throw new Error(`No entra ${email}: ${r.status()} ${await r.text()}`)
  return ctx
}
