import { expect, type Locator, type Page, test } from "@playwright/test"
import { apiAs, expectImageLoaded, invite, MOCK, uniqueEmail } from "./helpers"

test.skip(MOCK, "Las fotos de perfil (y su cookie) las sirve la API de verdad.")

/** Un PNG real hecho en el navegador, de un color, para distinguir a cada persona. */
async function makePng(page: Page, color: string) {
  const base64 = await page.evaluate((fill) => {
    const c = document.createElement("canvas")
    c.width = 300
    c.height = 200
    const g = c.getContext("2d") as CanvasRenderingContext2D
    g.fillStyle = fill
    g.fillRect(0, 0, 300, 200)
    g.fillStyle = "#ffffff"
    g.beginPath()
    g.arc(150, 80, 40, 0, Math.PI * 2)
    g.fill()
    g.fillRect(90, 130, 120, 70)
    return c.toDataURL("image/png").split(",")[1] as string
  }, color)
  return Buffer.from(base64, "base64")
}

/** El avatar de una persona dentro de `scope`: su foto cargó de verdad (con la cookie de sesión). */
async function expectFace(scope: Locator) {
  const img = scope.locator("[data-slot=person-avatar] img").first()
  await expectImageLoaded(img)
  await expect(img).toHaveAttribute("src", /\/api\/avatars\//)
  await expect(img).toHaveAttribute("data-state", "ready")
}

/** Dueño nuevo con un cliente que ya aceptó: los avisos del cliente le llegan al dueño. */
async function setup(page: Page) {
  const ownerEmail = uniqueEmail("fotos")
  await page.goto("/crear-cuenta")
  await page.getByLabel("Nombre y apellido").fill("Dueña Con Foto")
  await page.getByLabel("Correo").fill(ownerEmail)
  await page.getByLabel("Contraseña").fill("demo1234")
  await page.getByRole("button", { name: "Crear cuenta" }).click()
  await page.getByLabel("Nombre", { exact: true }).fill(`Gym Fotos ${Date.now()}`)
  await page.getByRole("button", { name: "Crear" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Inicio" })).toBeVisible({ timeout: 15_000 })

  await page.getByRole("link", { name: "Clientes", exact: true }).click()
  await page.getByRole("button", { name: "Invitar cliente" }).first().click()
  const clientEmail = uniqueEmail("cliente-foto")
  const link = await invite(page, clientEmail)
  await page.keyboard.press("Escape")
  const invitationId = link.split("/invitacion/")[1] as string
  const client = await apiAs(clientEmail, "demo1234", "Rocío Foto")
  expect((await client.post(`/api/invitations/${invitationId}/accept`)).ok()).toBe(true)
  const me = await (await client.get("/api/me")).json()
  return { client, orgId: me.memberships[0].org.id as string, clientId: me.user.id as string }
}

test("foto de perfil: se sube en Mi cuenta y se ve en todo el panel; sin foto o si falla, iniciales", async ({
  page,
}) => {
  const { client, orgId, clientId } = await setup(page)

  // El cliente sube su foto (desde la app) y escribe.
  const up = await client.put("/api/me/photo", {
    multipart: { file: { name: "rocio.png", mimeType: "image/png", buffer: await makePng(page, "#be185d") } },
  })
  expect(up.ok()).toBe(true)
  expect((await up.json()).image).toMatch(/\/api\/avatars\//)
  const sent = await client.post(`/api/threads/${clientId}/messages`, {
    headers: { "X-Org-Id": orgId },
    data: { body: "Hola, ya puse mi foto." },
  })
  expect(sent.ok()).toBe(true)

  // Mi cuenta: subir con vista previa y estado de carga.
  await page.getByRole("button", { name: /Tu cuenta/ }).click()
  await page.getByRole("menuitem", { name: "Mi cuenta" }).click()
  const panel = page.locator("section", { has: page.getByRole("heading", { name: "Foto de perfil" }) })
  await expect(panel.locator("[data-slot=person-avatar]")).toHaveText("DC")
  // Un archivo que no es foto no se sube.
  await page.getByLabel("Elegir foto de perfil").setInputFiles({
    name: "notas.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("hola"),
  })
  await expect(panel.getByText("Usa una foto JPG, PNG, WebP o HEIC.")).toBeVisible()
  // La subida tarda un poco: se ve "Subiendo…" con la vista previa.
  await page.route("**/api/me/photo", async (route) => {
    await new Promise((r) => setTimeout(r, 600))
    await route.continue()
  })
  await page.getByLabel("Elegir foto de perfil").setInputFiles({
    name: "yo.png",
    mimeType: "image/png",
    buffer: await makePng(page, "#0e7490"),
  })
  await expect(panel.getByRole("button", { name: "Subiendo…" })).toBeDisabled()
  await expect(panel.getByTestId("photo-preview")).toHaveAttribute("data-state", "uploading")
  await expect(page.getByText("Foto guardada")).toBeVisible()
  await page.unroute("**/api/me/photo")
  await expect(panel.getByRole("button", { name: "Cambiar foto" })).toBeEnabled()
  await expect(panel.getByText("Usa una foto")).toHaveCount(0)
  await expectFace(panel)
  // El menú de usuario también cambia, sin recargar.
  await expectFace(page.getByRole("button", { name: /Tu cuenta/ }))

  // Equipo: mi cara.
  await page.getByRole("link", { name: "Equipo", exact: true }).click()
  await expectFace(page.getByRole("main").locator("li", { hasText: "Dueña Con Foto" }))

  // Clientes: lista y ficha.
  await page.getByRole("link", { name: "Clientes", exact: true }).click()
  const row = page.getByRole("main").getByRole("row", { name: /Rocío Foto/ })
  await expectFace(row)
  await row.getByRole("link", { name: "Rocío Foto" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Rocío Foto" })).toBeVisible()
  await expectFace(page.locator("header", { has: page.getByRole("heading", { level: 1, name: "Rocío Foto" }) }))

  // Mensajes: lista, cabecera y globos (el del cliente y el mío).
  await page.goto(`/mensajes?cliente=${clientId}`)
  await expectFace(page.getByRole("button", { name: /Rocío Foto/ }))
  await expect(page.getByTestId("chat-message").getByText("Hola, ya puse mi foto.")).toBeVisible()
  await expectFace(page.getByTestId("chat-message").filter({ hasText: "Hola, ya puse mi foto." }))
  await page.getByLabel("Escribe un mensaje").fill("¡Se ve bien!")
  await page.getByRole("button", { name: "Enviar" }).click()
  await expect(page.getByText("Enviando…")).toHaveCount(0)
  await expectFace(page.getByTestId("chat-message").filter({ hasText: "¡Se ve bien!" }))

  // Avisos: el del mensaje del cliente lleva su cara.
  await page.getByRole("button", { name: /^Avisos/ }).click()
  await expectFace(page.getByRole("button", { name: /Mensaje de Rocío Foto/ }))
  await page.keyboard.press("Escape")

  // Si la foto no carga (404, sin acceso), quedan las iniciales.
  await page.route("**/api/avatars/**", (route) => route.fulfill({ status: 404, body: "" }))
  await page.reload()
  const fallback = page.getByRole("button", { name: /Rocío Foto/ }).locator("[data-slot=person-avatar]")
  await expect(fallback).toHaveText("RF")
  await expect(fallback.locator("img")).toHaveCount(0)
  await page.unroute("**/api/avatars/**")

  // Quitar la foto: vuelven las iniciales.
  await page.getByRole("button", { name: /Tu cuenta/ }).click()
  await page.getByRole("menuitem", { name: "Mi cuenta" }).click()
  await panel.getByRole("button", { name: "Quitar" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Quitar foto" }).click()
  await expect(page.getByText("Foto quitada")).toBeVisible()
  await expect(panel.locator("[data-slot=person-avatar] img")).toHaveCount(0)
  await expect(panel.locator("[data-slot=person-avatar]")).toHaveText("DC")
  await expect(page.getByRole("button", { name: /Tu cuenta/ }).locator("[data-slot=person-avatar] img")).toHaveCount(0)
})
