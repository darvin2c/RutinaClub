import { expect, test } from "@playwright/test"
import { MOCK, signIn } from "./helpers"

const CARDS = ["Usuarios activos", "Cumplimiento promedio", "Propuestas de la IA revisadas", "Tiempo hasta aprobar"]
const RANGE = /^(Del \d{1,2}( de [a-z]+( de \d{4})?)? al \d{1,2} de [a-z]+ de \d{4}|El \d{1,2} de [a-z]+ de \d{4})$/

test.describe("dueño del gimnasio", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page)
  })

  test("Reportes: 4 tarjetas, el gráfico de 8 semanas, el resumen y la tabla por profesional", async ({ page }) => {
    await expect(page.getByRole("heading", { level: 1, name: "Reportes" })).toBeVisible()
    const subtitle = page.locator("header").getByText(RANGE)
    await expect(subtitle).toBeVisible()
    for (const card of CARDS) await expect(page.getByRole("region", { name: card })).toBeVisible()
    await expect(page.getByRole("button", { name: "Mes", exact: true })).toHaveAttribute("aria-pressed", "true")
    await expect(page.getByRole("list", { name: "Cumplimiento por semana" }).getByRole("listitem")).toHaveCount(8)
    await expect(page.getByRole("region", { name: "Resumen del mes" })).toBeVisible()
    const table = page.getByRole("table")
    await expect(table.getByRole("columnheader", { name: "Profesional" })).toBeVisible()
    await expect(table.getByRole("row")).not.toHaveCount(1)
    // Sin montos en ninguna parte.
    await expect(page.getByRole("main")).not.toContainText(/S\/|precio|monto|soles/i)

    // Semana: cambia el rango y el resumen.
    await page.getByRole("button", { name: "Semana", exact: true }).click()
    await expect(page).toHaveURL(/period=week/)
    await expect(page.getByRole("button", { name: "Semana", exact: true })).toHaveAttribute("aria-pressed", "true")
    await expect(page.getByRole("region", { name: "Usuarios activos" })).toBeVisible()
    await expect(page.getByRole("region", { name: "Resumen de la semana" })).toBeVisible()

    // Trimestre, y el anterior con la flecha.
    await page.getByRole("button", { name: "Trimestre", exact: true }).click()
    await expect(page).toHaveURL(/period=quarter/)
    await expect(page.getByRole("region", { name: "Resumen del trimestre" })).toBeVisible()
    const before = await subtitle.textContent()
    await expect(page.getByRole("button", { name: "Período siguiente" })).toBeDisabled()
    await page.getByRole("button", { name: "Período anterior" }).click()
    await expect(page).toHaveURL(/from=\d{4}-\d{2}-\d{2}/)
    await expect(subtitle).not.toHaveText(before ?? "")
    await expect(page.getByRole("button", { name: "Período siguiente" })).toBeEnabled()
  })

  test("en el celular, Reportes no se sale de la pantalla", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto("/")
    await expect(page.getByRole("region", { name: "Usuarios activos" })).toBeVisible()
    // En el celular, una ficha por profesional en vez de la tabla.
    await expect(page.getByRole("table")).toBeHidden()
    await expect(page.getByRole("list", { name: "Profesionales" }).getByRole("listitem").first()).toContainText(
      "Cumplimiento",
    )
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(1)
  })

  test("Equipo: personas, invitaciones y «Usuarios de tu cuenta» con la lista del mes", async ({ page }) => {
    await page.getByRole("link", { name: "Equipo", exact: true }).click()
    await expect(page.getByRole("heading", { level: 1, name: "Equipo" })).toBeVisible()
    await expect(page.locator("header").getByText(/^\d+ profesionales? · \d+ usuarios? activos?$/)).toBeVisible()
    for (const col of ["Persona", "Rol", "Clientes", "En el catálogo", "Último uso"])
      await expect(page.getByRole("columnheader", { name: col })).toBeVisible()
    await expect(page.getByTestId("team-member").first()).toBeVisible()
    await expect(page.getByRole("heading", { name: "Invitaciones pendientes" })).toBeVisible()

    const card = page.locator("section", { has: page.getByRole("heading", { name: "Usuarios de tu cuenta" }) })
    await expect(card.getByText("Activos hoy")).toBeVisible()
    await expect(card.getByText(/^Usaron la app en [a-z]+$/)).toBeVisible()
    await expect(card.getByText("Invitados sin entrar")).toBeVisible()
    await expect(card).toContainText("sin comisión")
    await card.getByRole("button", { name: "Ver usuarios del mes" }).click()
    const sheet = page.getByRole("dialog")
    await expect(sheet.getByRole("heading", { name: /^Usaron la app en / })).toBeVisible()
    await expect(sheet.getByRole("list", { name: "Usuarios del mes" }).getByRole("listitem").first()).toBeVisible()
    await expect(sheet.getByText(/^Primer uso: /).first()).toBeVisible()
    if (MOCK) {
      // La simulada tiene más de una página.
      await sheet.getByRole("button", { name: "Cargar más" }).click()
      await expect(sheet.getByRole("button", { name: "Cargar más" })).toHaveCount(0)
    }
    await page.keyboard.press("Escape")
    await expect(page.getByRole("main")).not.toContainText(/S\/|precio|monto|soles/i)
  })
})

test("un entrenador no ve Reportes: su trabajo está en la app", async ({ page }) => {
  await signIn(page, { email: "diego@demo.pe", password: "demo1234" })
  await expect(page.getByText("Tu trabajo con clientes está en la app Rutina Club")).toBeVisible()
  await expect(page.getByRole("link", { name: "Reportes", exact: true })).toHaveCount(0)
  await expect(page.getByRole("region", { name: "Usuarios activos" })).toHaveCount(0)
  await expect(page.getByText("Usuarios de tu cuenta")).toHaveCount(0)
  await expect(page.getByRole("link", { name: "Mi cuenta" })).toBeVisible()
})

test("dueña de un espacio de profesional: cambia a su espacio y ve sus usuarios", async ({ page }) => {
  test.skip(MOCK, "La simulada no tiene el espacio de Karla.")
  await signIn(page, { email: "karla@demo.pe", password: "demo1234" })
  // En Gym Titan es entrenadora: su inicio, sin Reportes ni «Usuarios de tu cuenta».
  await expect(page.getByText(/^Gym Titan · Entrenador$/)).toBeVisible()
  await expect(page.getByRole("link", { name: "Reportes", exact: true })).toHaveCount(0)
  await expect(page.getByRole("heading", { name: "Usuarios de tu cuenta" })).toHaveCount(0)

  // En Coach Karla es dueña: ve lo que usan sus clientes (sin montos).
  await page.getByRole("listitem").filter({ hasText: "Coach Karla" }).getByRole("button", { name: "Cambiar" }).click()
  await expect(page.getByText(/^Coach Karla · Dueño$/)).toBeVisible()
  await expect(page.getByText("Tu trabajo con clientes está en la app Rutina Club")).toBeVisible()
  const card = page.locator("section", { has: page.getByRole("heading", { name: "Usuarios de tu cuenta" }) })
  await expect(card.getByText("Activos hoy")).toBeVisible()
  await expect(card.getByRole("alert")).toHaveCount(0)
  await card.getByRole("button", { name: "Ver usuarios del mes" }).click()
  await expect(page.getByRole("dialog").getByRole("heading", { name: /^Usaron la app en / })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("main")).not.toContainText(/S\/|precio|monto|soles/i)
})
