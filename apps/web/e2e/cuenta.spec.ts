import { expect, type Page, test } from "@playwright/test"
import { invite, MOCK, signIn, uniqueEmail } from "./helpers"

const PASSWORD = "demo1234"

/** Cuenta nueva con su propia organización: así las pruebas no tocan la demo. */
async function newOwner(page: Page, prefix: string) {
  const email = uniqueEmail(prefix)
  const org = `Gym ${prefix} ${Date.now()}`
  await page.goto("/crear-cuenta")
  await page.getByLabel("Nombre y apellido").fill("Prueba Cuenta")
  await page.getByLabel("Correo").fill(email)
  await page.getByLabel("Contraseña").fill(PASSWORD)
  await page.getByRole("button", { name: "Crear cuenta" }).click()
  await page.getByLabel("Nombre", { exact: true }).fill(org)
  await page.getByRole("button", { name: "Crear" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Reportes" })).toBeVisible({ timeout: 15_000 })
  return { email, org }
}

async function openAccount(page: Page) {
  await page.getByRole("button", { name: /Tu cuenta/ }).click()
  await page.getByRole("menuitem", { name: "Mi cuenta" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Mi cuenta" })).toBeVisible()
}

test("Mi cuenta: nombre y celular se guardan y validan", async ({ page }) => {
  await newOwner(page, "datos")
  await openAccount(page)
  const phone = page.getByLabel("Celular")
  await phone.fill("llámame")
  await page.getByRole("button", { name: "Guardar" }).click()
  await expect(page.getByText("Escribe un número válido")).toBeVisible()
  await phone.fill("+51 987 654 321")
  await page.getByLabel("Nombre", { exact: true }).fill("Prueba Cuenta Editada")
  await page.getByRole("button", { name: "Guardar" }).click()
  await expect(page.getByText("Datos guardados")).toBeVisible()
  await expect(page.getByRole("button", { name: /Tu cuenta: Prueba Cuenta Editada/ })).toBeVisible()
  if (!MOCK) {
    await page.reload()
    await expect(page.getByLabel("Celular")).toHaveValue("+51 987 654 321")
  }
})

test("Mi cuenta: cambia la contraseña y entra con la nueva", async ({ page }) => {
  test.skip(MOCK, "La API simulada se reinicia al recargar.")
  const { email } = await newOwner(page, "clave")
  await openAccount(page)
  await page.getByLabel("Contraseña actual").fill("equivocada")
  await page.getByLabel("Contraseña nueva", { exact: true }).fill("nueva12345")
  await page.getByLabel("Repite la contraseña nueva").fill("nueva1234")
  await page.getByRole("button", { name: "Cambiar contraseña" }).click()
  await expect(page.getByText("No coincide con la contraseña nueva.")).toBeVisible()
  await page.getByLabel("Repite la contraseña nueva").fill("nueva12345")
  await page.getByRole("button", { name: "Cambiar contraseña" }).click()
  await expect(page.getByText("La contraseña no es correcta.")).toBeVisible()
  await page.getByLabel("Contraseña actual").fill(PASSWORD)
  await page.getByRole("button", { name: "Cambiar contraseña" }).click()
  await expect(page.getByText("Contraseña cambiada. Cerramos tus otras sesiones.")).toBeVisible()
  await expect(page.getByLabel("Contraseña actual")).toHaveValue("")

  await page.getByRole("button", { name: /Tu cuenta/ }).click()
  await page.getByRole("menuitem", { name: "Cerrar sesión" }).click()
  await page.getByLabel("Correo").fill(email)
  await page.getByLabel("Contraseña").fill(PASSWORD)
  await page.getByRole("button", { name: "Entrar" }).click()
  await expect(page.getByText("Correo o contraseña incorrectos.")).toBeVisible()
  await page.getByLabel("Contraseña").fill("nueva12345")
  await page.getByRole("button", { name: "Entrar" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Reportes" })).toBeVisible()
})

test("Mi cuenta: ve sus sesiones y cierra las de otros dispositivos", async ({ page, browser }) => {
  test.skip(MOCK, "Necesita dos navegadores con la misma cuenta.")
  const { email } = await newOwner(page, "sesiones")
  const other = await browser.newContext()
  const otherPage = await other.newPage()
  await signIn(otherPage, { email, password: PASSWORD })

  await openAccount(page)
  const sessions = page.getByRole("list").filter({ hasText: "Este dispositivo" })
  await expect(sessions.getByRole("listitem")).toHaveCount(2)
  await page.getByRole("button", { name: "Cerrar las demás" }).click()
  await expect(page.getByText("Cerramos tus otras sesiones")).toBeVisible()
  await expect(sessions.getByRole("listitem")).toHaveCount(1)
  await expect(page.getByRole("button", { name: "Cerrar las demás" })).toBeDisabled()

  // El otro navegador queda fuera en su siguiente paso.
  await otherPage.reload()
  await expect(otherPage).toHaveURL(/\/entrar/)
  await other.close()

  await page.getByRole("button", { name: "Cerrar sesión en todos lados" }).click()
  await expect(page.getByText("Cerramos tu sesión en todos tus dispositivos.")).toBeVisible()
})

test("Mi cuenta: siendo dueño no puede eliminarla sin pasar o eliminar la organización", async ({ page }) => {
  await newOwner(page, "duena")
  await openAccount(page)
  await expect(page.getByText(/está a tu nombre/)).toBeVisible()
  await page.getByRole("button", { name: "Eliminar mi cuenta" }).click()
  const dialog = page.getByRole("dialog", { name: "¿Eliminar tu cuenta?" })
  await dialog.getByLabel("Contraseña").fill(PASSWORD)
  await dialog.getByRole("button", { name: "Eliminar mi cuenta" }).click()
  await expect(dialog.getByText("Antes de eliminar tu cuenta")).toBeVisible()
  await dialog.getByRole("link", { name: "Ir a Ajustes › Organización" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Ajustes" })).toBeVisible()
  await expect(page.getByRole("heading", { name: "Eliminar la organización" })).toBeVisible()
})

test("Ajustes: el dueño elimina su organización y luego su cuenta", async ({ page }) => {
  const { email, org } = await newOwner(page, "eliminar")
  await page.getByRole("link", { name: "Ajustes", exact: true }).click()
  await page.getByRole("button", { name: "Eliminar organización" }).click()
  const dialog = page.getByRole("dialog")
  const go = dialog.getByRole("button", { name: "Eliminar para siempre" })
  await expect(go).toBeDisabled()
  await dialog.getByLabel("Nombre de la organización").fill("otro nombre")
  await expect(go).toBeDisabled()
  await dialog.getByLabel("Nombre de la organización").fill(org)
  await go.click()
  await expect(page).toHaveURL(/\/crear-organizacion/)
  await expect(page.getByText(`Eliminamos ${org}`)).toBeVisible()

  // Sin organización puede eliminar su cuenta desde ahí mismo.
  await page.getByRole("button", { name: "Eliminar mi cuenta" }).click()
  const del = page.getByRole("dialog", { name: "¿Eliminar tu cuenta?" })
  await del.getByLabel("Contraseña").fill("mala-clave")
  await del.getByRole("button", { name: "Eliminar mi cuenta" }).click()
  await expect(del.getByText("La contraseña no es correcta.")).toBeVisible()
  await del.getByLabel("Contraseña").fill(PASSWORD)
  await del.getByRole("button", { name: "Eliminar mi cuenta" }).click()
  await expect(page.getByText("Eliminamos tu cuenta. Gracias por usar Rutina Club.")).toBeVisible()

  if (MOCK) return
  await page.getByLabel("Correo").fill(email)
  await page.getByLabel("Contraseña").fill(PASSWORD)
  await page.getByRole("button", { name: "Entrar" }).click()
  await expect(page.getByText("Correo o contraseña incorrectos.")).toBeVisible()
})

test("Ajustes: el dueño pasa la organización a alguien del equipo y queda como administrador", async ({
  page,
  browser,
}) => {
  test.skip(MOCK, "Necesita dos navegadores.")
  await newOwner(page, "pasar")
  await page.getByRole("link", { name: "Equipo", exact: true }).click()
  await page.locator("header").getByRole("button", { name: "Invitar profesional" }).click()
  const staffEmail = uniqueEmail("nuevo-dueno")
  const link = await invite(page, staffEmail, "Entrenador")
  await page.keyboard.press("Escape")

  const other = await browser.newContext()
  const staff = await other.newPage()
  await staff.goto(link)
  await staff.getByLabel("Nombre y apellido").fill("Nuevo Dueño")
  await staff.getByLabel("Contraseña").fill(PASSWORD)
  await staff.getByRole("button", { name: "Crear cuenta y aceptar" }).click()
  await expect(staff.getByText("Tu trabajo con clientes está en la app Rutina Club")).toBeVisible()
  await other.close()

  await page.goto("/ajustes")
  await page.getByLabel("Pasar a").selectOption({ label: "Nuevo Dueño · Entrenador" })
  await page.getByRole("button", { name: "Pasar organización" }).click()
  await page.getByRole("dialog").getByRole("button", { name: "Sí, pasarla" }).click()
  await expect(page.getByText(/ahora está a nombre de Nuevo Dueño/)).toBeVisible()
  // Ya es administrador: sigue viendo Ajustes, pero no la zona de la organización.
  await expect(page.getByRole("heading", { name: "Eliminar la organización" })).toHaveCount(0)
  await expect(page.getByRole("button", { name: /Tu cuenta/ })).toContainText("Administrador")
})
