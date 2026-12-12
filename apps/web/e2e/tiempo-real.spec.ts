import { expect, type Page, test } from "@playwright/test"
import { apiAs, inviteClientFromApp, MOCK, uniqueEmail } from "./helpers"

test.skip(MOCK, "El tiempo real lo sirve la API de verdad.")

/** Dueño nuevo con un cliente que ya aceptó (sin equipo asignado: los avisos le llegan al dueño). */
async function setup(page: Page) {
  const ownerEmail = uniqueEmail("vivo")
  await page.goto("/crear-cuenta")
  await page.getByLabel("Nombre y apellido").fill("Dueña En Vivo")
  await page.getByLabel("Correo").fill(ownerEmail)
  await page.getByLabel("Contraseña").fill("demo1234")
  await page.getByRole("button", { name: "Crear cuenta" }).click()
  await page.getByLabel("Nombre", { exact: true }).fill(`Gym Vivo ${Date.now()}`)
  await page.getByRole("button", { name: "Crear" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Reportes" })).toBeVisible({ timeout: 15_000 })

  // El cliente lo invita la app (el panel ya no invita clientes).
  const clientEmail = uniqueEmail("cliente-vivo")
  const { invitationId, orgId } = await inviteClientFromApp(page, clientEmail)
  const client = await apiAs(clientEmail, "demo1234", "Rocío Cliente")
  const accepted = await client.post(`/api/invitations/${invitationId}/accept`)
  expect(accepted.ok()).toBe(true)
  return { client, orgId }
}

test("avisos en vivo: un check-in nuevo suena en la campana; lo del cliente se abre en la app", async ({ page }) => {
  const { client, orgId } = await setup(page)
  const bell = page.getByRole("button", { name: /^Avisos/ })
  await expect(bell).toHaveAccessibleName("Avisos")

  const created = await client.post("/api/checkins", {
    headers: { "X-Org-Id": orgId },
    multipart: {
      data: JSON.stringify({ date: new Date().toISOString().slice(0, 10), weightKg: 64.2, note: "Semana dura" }),
    },
  })
  expect(created.ok()).toBe(true)
  await expect(bell).toHaveAccessibleName("Avisos: 1 sin leer", { timeout: 5_000 })

  await bell.click()
  const item = page.getByRole("button", { name: /Rocío Cliente/ }).first()
  await expect(item).toContainText("Ábrelo en la app")
  await item.click()
  // Se marca leído y el panel se queda donde estaba (ya no hay ficha de cliente).
  await expect(bell).toHaveAccessibleName("Avisos")
  await expect(page).toHaveURL(/\/$/)
})
