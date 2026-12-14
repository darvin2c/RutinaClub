import { expect, type Page, test } from "@playwright/test"
import { expectImageLoaded, MOCK, signIn } from "./helpers"

test.beforeEach(async ({ page }) => {
  await signIn(page)
  await page.getByRole("link", { name: "Marca", exact: true }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Marca" })).toBeVisible()
})

/** Un PNG real de 120×120 hecho en el navegador. */
async function makePng(page: Page) {
  const base64 = await page.evaluate(() => {
    const c = document.createElement("canvas")
    c.width = 120
    c.height = 120
    const g = c.getContext("2d") as CanvasRenderingContext2D
    g.fillStyle = "#0e7490"
    g.fillRect(0, 0, 120, 120)
    g.fillStyle = "#ffffff"
    g.fillRect(30, 30, 60, 60)
    return c.toDataURL("image/png").split(",")[1] as string
  })
  return Buffer.from(base64, "base64")
}

test("sube el logo, se ve en el menú y en la vista previa, y se quita", async ({ page }) => {
  // Si quedó un logo de otra corrida, se quita primero.
  const stale = page.getByRole("button", { name: "Quitar logo" })
  if (await stale.count()) {
    await stale.click()
    await expect(page.getByText("Logo quitado")).toBeVisible()
  }

  await page
    .getByLabel("Elegir logo")
    .setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: await makePng(page) })
  await expect(page.getByText("Logo guardado")).toBeVisible()
  await expectImageLoaded(page.getByRole("img", { name: "Logo de Gym Titan" }))
  await expectImageLoaded(page.getByTestId("org-logo"))
  await expectImageLoaded(page.getByTestId("preview-logo"))

  // Sigue ahí al volver a cargar: viene de la API.
  if (!MOCK) {
    await page.reload()
    await expectImageLoaded(page.getByTestId("org-logo"))
  }

  await page.getByRole("button", { name: "Quitar logo" }).click()
  await expect(page.getByText("Logo quitado")).toBeVisible()
  await expect(page.getByTestId("org-logo")).toHaveCount(0)
  await expect(page.getByTestId("preview-logo")).toHaveCount(0)
  await expect(page.getByText("Suelta aquí el logo o haz clic para elegirlo")).toBeVisible()
})

test("rechaza un archivo que no es imagen", async ({ page }) => {
  await page
    .getByLabel("Elegir logo")
    .setInputFiles({ name: "notas.txt", mimeType: "text/plain", buffer: Buffer.from("hola") })
  await expect(page.getByText("Usa una imagen PNG, JPG, WebP o SVG.")).toBeVisible()
})

test("vuelve al color y fondo de fábrica", async ({ page }) => {
  const hex = page.getByLabel("Código del color")
  const before = await hex.inputValue()
  const factory = page.getByRole("button", { name: "Naranja Rutina Club, de fábrica" })

  // Parte de una marca distinta: azul y fondo oscuro.
  await page.getByRole("button", { name: "Azul", exact: true }).click()
  await page.getByRole("button", { name: "Oscuro" }).click()
  await page.getByRole("button", { name: "Guardar cambios" }).click()
  await expect(page.getByText("Marca guardada")).toBeVisible()

  await page.getByRole("button", { name: "Volver al de fábrica" }).click()
  await expect(hex).toHaveValue(/^#ff5a1f$/i)
  await expect(factory).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByRole("button", { name: "Claro" })).toHaveAttribute("aria-pressed", "true")
  await page.getByRole("button", { name: "Guardar cambios" }).click()
  await expect(page.getByText("Marca guardada").last()).toBeVisible()

  // Guardado en la API y aplicado al panel.
  await page.getByRole("link", { name: "Reportes", exact: true }).click()
  await page.getByRole("link", { name: "Marca", exact: true }).click()
  await expect(factory).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByRole("button", { name: "Claro" })).toHaveAttribute("aria-pressed", "true")
  const css = await page.evaluate(() => {
    const s = getComputedStyle(document.documentElement)
    return [s.getPropertyValue("--primary-fill"), s.getPropertyValue("--primary-fill-foreground")]
  })
  // El naranja exacto con letra blanca (decisión del dueño).
  expect(css.map((v) => v.trim().toLowerCase())).toEqual(["#ff5a1f", "#ffffff"])

  // Deja la marca como estaba.
  if (before.toLowerCase() !== "#ff5a1f") {
    await hex.fill(before)
    await hex.blur()
    await page.getByRole("button", { name: "Guardar cambios" }).click()
    await expect(page.getByText("Marca guardada").last()).toBeVisible()
  }
})
