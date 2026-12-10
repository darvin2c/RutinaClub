import { type Browser, expect, type Page, test } from "@playwright/test"
import { invite, MOCK, signIn, uniqueEmail } from "./helpers"

// Una persona nueva entra por el enlace, crea su cuenta y queda en la organización;
// luego el dueño le cambia el rol y la quita. Va en orden.
test.describe.configure({ mode: "serial" })
test.skip(MOCK, "Necesita la API real: la invitación se acepta en otro navegador.")

const name = `Entrenador E2E ${Date.now()}`
const email = uniqueEmail("entrenador")
const password = "clave-e2e-123"
let owner: Page

async function acceptAsNewUser(browser: Browser, link: string, person: { name: string; password: string }) {
  const context = await browser.newContext({ locale: "es-PE", timezoneId: "America/Lima" })
  const page = await context.newPage()
  await page.goto(link)
  await expect(page.getByText("Gym Titan").first()).toBeVisible()
  await page.getByLabel("Nombre y apellido").fill(person.name)
  await page.getByLabel("Contraseña").fill(person.password)
  await page.getByRole("button", { name: "Crear cuenta y aceptar" }).click()
  return { context, page }
}

test.beforeAll(async ({ browser }) => {
  owner = await browser.newPage()
  await signIn(owner)
})
test.afterAll(async () => {
  await owner.close()
})

test("acepta una invitación de entrenador creando su cuenta y entra al panel", async ({ browser }) => {
  await owner.getByRole("link", { name: "Equipo", exact: true }).click()
  await owner.getByRole("button", { name: "Invitar" }).click()
  const link = await invite(owner, email, "Entrenador")
  await owner.keyboard.press("Escape")
  await expect(owner.getByText(email)).toBeVisible()

  const { context, page } = await acceptAsNewUser(browser, link, { name, password })
  await expect(page.getByRole("heading", { level: 1, name: "Inicio" })).toBeVisible()
  const sidebar = page.locator("[data-sidebar=sidebar]").first()
  await expect(sidebar.getByText("Gym Titan")).toBeVisible()
  await expect(sidebar.getByText(name)).toBeVisible()
  await expect(sidebar.getByText("Entrenador", { exact: true })).toBeVisible()
  // Menú de entrenador: no administra el equipo ni la marca.
  await expect(sidebar.getByRole("link", { name: "Clientes", exact: true })).toBeVisible()
  await expect(sidebar.getByRole("link", { name: "Equipo", exact: true })).toHaveCount(0)
  await expect(sidebar.getByRole("link", { name: "Marca", exact: true })).toHaveCount(0)
  await context.close()

  // Para el dueño ya es miembro y la invitación dejó de estar pendiente.
  await owner.reload()
  await expect(owner.getByLabel(`Rol de ${name}`)).toBeVisible()
  await expect(owner.getByLabel(`Cancelar invitación a ${email}`)).toHaveCount(0)
})

test("el dueño le cambia el rol", async () => {
  const role = owner.getByLabel(`Rol de ${name}`)
  await role.selectOption({ label: "Nutricionista" })
  await expect(owner.getByText("Rol cambiado")).toBeVisible()
  await owner.reload()
  await expect(owner.getByLabel(`Rol de ${name}`)).toHaveValue("nutritionist")
})

test("el dueño lo quita del equipo", async () => {
  await owner.getByRole("button", { name: `Quitar a ${name}` }).click()
  const confirm = owner.getByRole("alertdialog")
  await expect(confirm).toContainText(`¿Quitar a ${name} del equipo?`)
  await confirm.getByRole("button", { name: "Quitar" }).click()
  await expect(owner.getByText("Quitado del equipo")).toBeVisible()
  await expect(owner.getByLabel(`Rol de ${name}`)).toHaveCount(0)
  await owner.reload()
  await expect(owner.getByRole("heading", { level: 1, name: "Equipo" })).toBeVisible()
  await expect(owner.getByText(name)).toHaveCount(0)
})

test("un cliente acepta su invitación y se le pide bajar la app", async ({ browser }) => {
  await owner.getByRole("link", { name: "Clientes", exact: true }).click()
  await owner.getByRole("button", { name: "Invitar cliente" }).click()
  const clientName = `Cliente E2E ${Date.now()}`
  const link = await invite(owner, uniqueEmail("cliente"))
  const { context, page } = await acceptAsNewUser(browser, link, { name: clientName, password })
  await expect(page.getByText("Ya eres parte de Gym Titan")).toBeVisible()
  await context.close()

  await owner.keyboard.press("Escape")
  await owner.getByLabel("Buscar cliente").fill(clientName)
  await expect(owner.getByRole("table").getByText(clientName)).toBeVisible()
})
