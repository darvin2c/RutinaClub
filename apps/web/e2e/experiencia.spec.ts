import { expect, test } from "@playwright/test"
import { MOCK, signIn } from "./helpers"

test.describe("con sesión", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page)
  })

  test("elige el tema oscuro y se mantiene al volver a entrar", async ({ page }) => {
    const html = page.locator("html")
    await page.getByRole("button", { name: /Tu cuenta/ }).click()
    await page.getByRole("menuitemradio", { name: "Oscuro" }).click()
    await expect(html).toHaveClass(/dark/)
    await page.reload()
    await expect(html).toHaveClass(/dark/)
    await expect(page.getByRole("heading", { level: 1, name: "Reportes" })).toBeVisible()

    await page.getByRole("button", { name: /Tu cuenta/ }).click()
    await page.getByRole("menuitemradio", { name: "Claro" }).click()
    await expect(html).not.toHaveClass(/dark/)
  })

  test("si la sesión vence a mitad de uso, vuelve a entrar y regresa a donde estaba", async ({ page, context }) => {
    test.skip(MOCK, "La API simulada guarda la sesión en la página, no en una cookie.")
    await page.getByRole("link", { name: "Marca", exact: true }).click()
    await expect(page.getByRole("heading", { level: 1, name: "Marca" })).toBeVisible()
    await context.clearCookies()
    // Lo que haga a continuación y pida datos recibe 401 y lo lleva a entrar. Equipo puede abrir con lo que Reportes
    // ya trajo (mismo equipo e invitaciones): la lista de usuarios del mes sí se pide en ese momento.
    await page
      .getByRole("link", { name: "Equipo", exact: true })
      .click({ timeout: 3_000 })
      .catch(() => undefined)
    await page
      .getByRole("button", { name: "Ver usuarios del mes" })
      .click({ timeout: 3_000 })
      .catch(() => undefined)
    await expect(page).toHaveURL(/\/entrar\?redirect=/)
    const back = new URL(page.url()).searchParams.get("redirect") ?? ""
    expect(back).toMatch(/^\/(equipo|marca)/)
    await page.getByLabel("Correo").fill("dueno@demo.pe")
    await page.getByLabel("Contraseña").fill("demo1234")
    await page.getByRole("button", { name: "Entrar" }).click()
    await expect(page).toHaveURL(new RegExp(`${back}$`))
    await expect(
      page.getByRole("heading", { level: 1, name: back.startsWith("/marca") ? "Marca" : "Equipo" }),
    ).toBeVisible()
  })

  test("avisa cuando se pierde la conexión", async ({ page, context }) => {
    await context.setOffline(true)
    await expect(page.getByText("Sin conexión. Lo que guardes se enviará cuando vuelva.")).toBeVisible()
    await context.setOffline(false)
    await expect(page.getByText("Sin conexión.")).toHaveCount(0)
  })
})

test("página que no existe e invitación que no existe tienen salida", async ({ page }) => {
  await page.goto("/esta-pagina-no-existe")
  await expect(page.getByRole("heading", { name: "No encontramos esta página" })).toBeVisible()
  await expect(page.getByRole("link", { name: "Ir al inicio" })).toBeVisible()

  await page.goto("/invitacion/no-existe")
  await expect(page.getByRole("heading", { name: "No encontramos esta invitación" })).toBeVisible()
  await expect(page.getByText("pide a quien te invitó que te mande uno nuevo")).toBeVisible()
  await expect(page.getByRole("link", { name: "Ir a entrar" })).toBeVisible()
})
