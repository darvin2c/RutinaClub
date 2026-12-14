import { expect, test } from "@playwright/test"
import { MOCK, signIn } from "./helpers"

const CARDS = [
  "Usuarios activos",
  "Retención",
  "Cumplimiento del entrenamiento",
  "Cumplimiento de la dieta",
  "Propuestas de la IA revisadas",
  "Tiempo hasta aprobar",
]
const MONTH = "(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)"
/** «vs. 1–11 nov», «vs. 30 nov–4 dic» o «vs. 1 nov»: el mismo tramo del período anterior. */
const SAME_SPAN = /vs\. (\d{1,2}( [a-z]{3})?–)?\d{1,2} [a-z]{3}/
const RANGE = /^(Del \d{1,2}( de [a-z]+( de \d{4})?)? al \d{1,2} de [a-z]+ de \d{4}|El \d{1,2} de [a-z]+ de \d{4})$/

test.describe("dueño del gimnasio", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page)
  })

  test("Reportes: 6 tarjetas, el gráfico de 8 semanas, el resumen y la tabla por profesional", async ({ page }) => {
    await expect(page.getByRole("heading", { level: 1, name: "Reportes" })).toBeVisible()
    const subtitle = page.locator("header").getByText(RANGE)
    await expect(subtitle).toBeVisible()
    for (const card of CARDS) await expect(page.getByRole("region", { name: card })).toBeVisible()
    await expect(page.getByRole("button", { name: "Mes", exact: true })).toHaveAttribute("aria-pressed", "true")
    // Comparaciones honestas: el mes en curso contra el mismo tramo del anterior, con la variación en una píldora.
    const users = page.getByRole("region", { name: "Usuarios activos" })
    if (!/^El 1 de /.test((await subtitle.textContent()) ?? "")) await expect(users).toContainText(SAME_SPAN)
    await expect(users.locator("[data-tone]")).toBeVisible()
    await expect(page.getByRole("region", { name: "Tiempo hasta aprobar" })).toContainText("Menos es mejor")

    const chart = page.getByRole("list", { name: "Cumplimiento por semana" })
    await expect(chart.getByRole("listitem")).toHaveCount(8)
    // La línea del promedio y el detalle de cada barra, con el mouse y con el teclado.
    await expect(page.getByTestId("weekly-average-line")).toBeVisible()
    const bars = chart.getByRole("button")
    await bars.last().hover()
    await expect(page.getByRole("tooltip")).toContainText(/Semana del \d{1,2} [a-z]{3}/)
    await expect(page.getByRole("tooltip")).toContainText(/\d+ de \d+ sesi(ón|ones) · \d+ %/)
    await page.mouse.move(0, 0)
    await expect(page.getByRole("tooltip")).toHaveCount(0)
    await bars.nth(3).focus()
    await expect(page.getByRole("tooltip")).toContainText(/de \d+ sesi/)
    await page.keyboard.press("Escape")
    await expect(page.getByRole("tooltip")).toHaveCount(0)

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

    // Un mes cerrado se compara con el anterior entero: «vs. octubre».
    await page.getByRole("button", { name: "Mes", exact: true }).click()
    await page.getByRole("button", { name: "Período anterior" }).click()
    await expect(page.getByRole("region", { name: "Usuarios activos" })).toContainText(new RegExp(`vs\\. ${MONTH}`))
    // En un período pasado, esa columna sigue siendo el estado de hoy: lo dice.
    await expect(page.getByRole("columnheader", { name: "Sin entrenar +7 días (hoy)" })).toBeVisible()
  })

  test("el oficio del perfil público reemplaza al rol: Karla es «Entrenadora»", async ({ page }) => {
    // El mes en curso: la columna no necesita aclarar «(hoy)».
    await expect(page.getByRole("columnheader", { name: "Sin entrenar +7 días", exact: true })).toBeVisible()
    const karla = page.getByRole("row").filter({ hasText: "Karla Mendoza" })
    await expect(karla).toContainText("Entrenadora")
    await page.getByRole("link", { name: "Equipo", exact: true }).click()
    const member = page.getByTestId("team-member").filter({ hasText: "Karla Mendoza" })
    // La celda del rol lleva debajo qué hace (Entrenamiento).
    await expect(member.getByRole("cell", { name: /^Entrenadora/ })).toBeVisible()
    // Sin oficio escrito, el rol de siempre.
    await expect(page.getByTestId("team-member").filter({ hasText: "Martín Salazar" })).toContainText("Dueño")
  })

  test("el resumen lleva a Equipo con la persona que tarda en aprobar resaltada", async ({ page }) => {
    const summary = page.getByRole("region", { name: "Resumen del mes" })
    const link = summary.getByRole("link", { name: /Ver a .+ en Equipo/ })
    await expect(summary.getByRole("list", { name: "Para revisar" })).toBeVisible()
    test.skip((await link.count()) === 0, "Este mes nadie tarda en aprobar.")
    const name = ((await link.textContent()) ?? "").match(/Ver a (.+) en Equipo/)?.[1] ?? ""
    await link.click()
    await expect(page).toHaveURL(/\/equipo\?persona=/)
    const row = page.getByTestId("team-member").and(page.locator("[data-focused]"))
    await expect(row).toBeVisible()
    await expect(row).toContainText(name)
    await expect(row).toBeInViewport()
    // Sin enlaces a fichas de clientes: el panel no las tiene.
    await page.goBack()
    await expect(summary.getByRole("link")).toHaveCount(1)
  })

  test("en el celular, Reportes no se sale de la pantalla", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto("/")
    await expect(page.getByRole("region", { name: "Usuarios activos" })).toBeVisible()
    // En el celular, una ficha por profesional en vez de la tabla.
    await expect(page.getByRole("table")).toBeHidden()
    await expect(page.getByRole("list", { name: "Profesionales" }).getByRole("listitem").first()).toContainText(
      "Entrenamiento",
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
    // Sin invitaciones, el estado vacío invita desde ahí mismo.
    const empty = page.getByText("Nadie está esperando entrar")
    if (await empty.isVisible()) {
      await page.getByRole("main").getByRole("button", { name: "Invitar profesional" }).last().click()
      await expect(page.getByRole("dialog", { name: "Invitar profesional" })).toBeVisible()
      await page.keyboard.press("Escape")
    }

    const card = page.locator("section", { has: page.getByRole("heading", { name: "Usuarios de tu cuenta" }) })
    await expect(card.getByText("Activos hoy")).toBeVisible()
    await expect(card.getByText(/^Usaron la app en [a-z]+$/)).toBeVisible()
    await expect(card.getByText("Es lo que se cobra este mes")).toBeVisible()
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
