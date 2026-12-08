import { expect, type Page, test } from "@playwright/test"
import { apiAs, invite, MOCK, uniqueEmail } from "./helpers"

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
  await expect(page.getByRole("heading", { level: 1, name: "Inicio" })).toBeVisible({ timeout: 15_000 })

  await page.getByRole("link", { name: "Clientes", exact: true }).click()
  await page.getByRole("button", { name: "Invitar cliente" }).first().click()
  const clientEmail = uniqueEmail("cliente-vivo")
  const link = await invite(page, clientEmail)
  await page.keyboard.press("Escape")
  const invitationId = link.split("/invitacion/")[1] as string

  const client = await apiAs(clientEmail, "demo1234", "Rocío Cliente")
  const accepted = await client.post(`/api/invitations/${invitationId}/accept`)
  expect(accepted.ok()).toBe(true)
  const me = await (await client.get("/api/me")).json()
  const orgId = me.memberships[0].org.id as string
  const clientId = me.user.id as string
  return { client, orgId, clientId }
}

test("mensajes en vivo: llega sin recargar, responde con foto y ve cuando lo leyó", async ({ page }) => {
  const { client, orgId, clientId } = await setup(page)
  await page.goto(`/mensajes?cliente=${clientId}`)
  await expect(page.getByText("Aún no hay mensajes. Escríbele a Rocío Cliente.")).toBeVisible()

  // Llega por el stream (sin esperar los 15 s del respaldo).
  const sent = await client.post(`/api/threads/${clientId}/messages`, {
    headers: { "X-Org-Id": orgId },
    data: { body: "Hola, ¿a qué hora abren el sábado?" },
  })
  expect(sent.ok()).toBe(true)
  await expect(page.getByText("Hola, ¿a qué hora abren el sábado?")).toBeVisible({ timeout: 5_000 })

  // Responde con texto y una foto.
  await page.locator('input[type="file"]').setInputFiles({
    name: "horario.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    ),
  })
  await expect(page.getByRole("img", { name: "Foto 1 para enviar" })).toBeVisible()
  await page.getByLabel("Escribe un mensaje").fill("De 8 a 14 h. Te mando el horario.")
  await page.getByRole("button", { name: "Enviar" }).click()
  await expect(page.getByText("De 8 a 14 h. Te mando el horario.")).toBeVisible()
  await expect(page.getByRole("img", { name: "Foto 1 de tu mensaje" })).toBeVisible()
  // Lo optimista se ve al instante; esperamos a que la API lo confirme.
  await expect(page.getByText("Enviando…")).toHaveCount(0)

  const thread = await (
    await client.get(`/api/threads/${clientId}/messages`, { headers: { "X-Org-Id": orgId } })
  ).json()
  const reply = thread.at(-1)
  expect(reply.body).toBe("De 8 a 14 h. Te mando el horario.")
  expect(reply.photoUrls).toHaveLength(1)

  // El cliente lo lee: "Visto" aparece solo.
  await client.post(`/api/threads/${clientId}/read`, { headers: { "X-Org-Id": orgId } })
  await expect(page.getByText("Visto por Rocío")).toBeVisible({ timeout: 5_000 })
})

test("avisos en vivo: un check-in nuevo suena en la campana y se revisa desde ahí", async ({ page }) => {
  const { client, orgId } = await setup(page)
  await page.goto("/clientes")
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
  await page
    .getByRole("button", { name: /Rocío Cliente/ })
    .first()
    .click()
  await expect(page.getByRole("tab", { name: "Check-ins" })).toHaveAttribute("aria-selected", "true")
  await expect(bell).toHaveAccessibleName("Avisos")
  const pending = page.getByRole("listitem").filter({ hasText: "Por revisar" }).first()
  await pending.getByLabel("Tu comentario").fill("Bien, descansa el domingo.")
  await pending.getByRole("button", { name: "Marcar revisado" }).click()
  await expect(page.getByText("Check-in revisado")).toBeVisible()
})
