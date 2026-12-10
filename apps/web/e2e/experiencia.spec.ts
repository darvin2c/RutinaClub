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
    await expect(page.getByRole("heading", { level: 1, name: "Inicio" })).toBeVisible()

    await page.getByRole("button", { name: /Tu cuenta/ }).click()
    await page.getByRole("menuitemradio", { name: "Claro" }).click()
    await expect(html).not.toHaveClass(/dark/)
  })

  test("si la sesión vence a mitad de uso, vuelve a entrar y regresa a donde estaba", async ({ page, context }) => {
    test.skip(MOCK, "La API simulada guarda la sesión en la página, no en una cookie.")
    await page.getByRole("link", { name: "Clientes", exact: true }).click()
    await expect(page.getByRole("heading", { level: 1, name: "Clientes" })).toBeVisible()
    await context.clearCookies()
    // Lo que haga a continuación (o una consulta de fondo) recibe 401 y lo lleva a entrar.
    await page
      .getByRole("link", { name: "Rutinas", exact: true })
      .click({ timeout: 3_000 })
      .catch(() => undefined)
    await expect(page).toHaveURL(/\/entrar\?redirect=/)
    const back = new URL(page.url()).searchParams.get("redirect") ?? ""
    expect(back).toMatch(/^\/(clientes|rutinas)/)
    await page.getByLabel("Correo").fill("dueno@demo.pe")
    await page.getByLabel("Contraseña").fill("demo1234")
    await page.getByRole("button", { name: "Entrar" }).click()
    await expect(page).toHaveURL(new RegExp(`${back}$`))
    await expect(
      page.getByRole("heading", { level: 1, name: back.startsWith("/rutinas") ? "Rutinas" : "Clientes" }),
    ).toBeVisible()
  })

  test("avisa cuando se pierde la conexión", async ({ page, context }) => {
    await context.setOffline(true)
    await expect(page.getByText("Sin conexión. Lo que guardes se enviará cuando vuelva.")).toBeVisible()
    await context.setOffline(false)
    await expect(page.getByText("Sin conexión.")).toHaveCount(0)
  })

  test("el editor no pierde lo escrito: pregunta al salir y recupera el borrador", async ({ page }) => {
    await page.goto("/rutinas/nueva")
    const name = page.getByLabel("Nombre", { exact: true })
    await name.fill("Rutina a medias")

    await page.getByRole("link", { name: "Dietas", exact: true }).click()
    const ask = page.getByRole("alertdialog", { name: "¿Salir sin guardar?" })
    await expect(ask).toBeVisible()
    await ask.getByRole("button", { name: "Seguir editando" }).click()
    await expect(page).toHaveURL(/\/rutinas\/nueva/)
    await expect(name).toHaveValue("Rutina a medias")

    await page.getByRole("link", { name: "Dietas", exact: true }).click()
    await page.getByRole("alertdialog").getByRole("button", { name: "Salir" }).click()
    await expect(page.getByRole("heading", { level: 1, name: "Dietas" })).toBeVisible()

    await page.goto("/rutinas/nueva")
    await expect(page.getByText("Recuperamos cambios que no guardaste.")).toBeVisible()
    await expect(page.getByLabel("Nombre", { exact: true })).toHaveValue("Rutina a medias")
    await page.getByRole("button", { name: "Descartarlos" }).click()
    await expect(page.getByLabel("Nombre", { exact: true })).toHaveValue("")
    // Sin cambios ya no pregunta.
    await page.getByRole("link", { name: "Dietas", exact: true }).click()
    await expect(page.getByRole("heading", { level: 1, name: "Dietas" })).toBeVisible()
  })

  test("clientes con teclado: / busca, flechas recorren, Enter abre", async ({ page }) => {
    await page.getByRole("link", { name: "Clientes", exact: true }).click()
    await expect(page.getByRole("table")).toBeVisible()
    await page.keyboard.press("/")
    await expect(page.getByLabel("Buscar cliente")).toBeFocused()
    await page.keyboard.press("ArrowDown")
    const rows = page.locator("tbody tr")
    await expect(rows.first()).toBeFocused()
    await page.keyboard.press("ArrowDown")
    await expect(rows.nth(1)).toBeFocused()
    const name = (await rows.nth(1).locator("a").innerText()).trim()
    await page.keyboard.press("Enter")
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible()

    // Pestañas de la ficha con flechas.
    await page.getByRole("tab", { name: "Resumen" }).focus()
    await page.keyboard.press("ArrowRight")
    await expect(page.getByRole("tab", { name: "Rutina" })).toHaveAttribute("aria-selected", "true")
    await expect(page.getByRole("tab", { name: "Rutina" })).toBeFocused()
  })

  test("en el celular, clientes se ven como tarjetas", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto("/clientes")
    await expect(page.getByRole("table")).toBeHidden()
    const first = page.getByRole("list").getByRole("link").first()
    await expect(first).toBeVisible()
    const box = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(box).toBeLessThanOrEqual(1)
    await first.click()
    await expect(page.getByRole("tab", { name: "Resumen" })).toBeVisible()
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
