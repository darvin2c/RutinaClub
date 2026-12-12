import { expect, test } from "@playwright/test"
import { signIn } from "./helpers"

test("el dueño le quita la nutricionista a un cliente, lo encuentra entre los sin asignar y se la vuelve a asignar", async ({
  page,
}) => {
  await signIn(page)
  await page.goto("/equipo")
  const section = page.getByRole("region", { name: "Clientes" })
  const table = section.locator("table")
  const first = table.getByLabel(/^Nutricionista de /).first()
  await expect(first).toBeVisible()
  const label = (await first.getAttribute("aria-label")) as string
  const name = label.replace("Nutricionista de ", "")
  const select = table.getByLabel(label, { exact: true })
  const original = await select.inputValue()
  expect(original).not.toBe("")

  await select.selectOption("")
  await expect(page.getByText(`${name.split(" ")[0]} queda sin nutricionista`)).toBeVisible()
  await section.getByLabel("Mostrar").selectOption("missing:nutritionist")
  await expect(select).toHaveValue("")

  await select.selectOption(original)
  await expect(page.getByText(new RegExp(`atiende ahora la dieta de ${name.split(" ")[0]}`))).toBeVisible()
  await expect(select).toHaveCount(0)

  // Guardado: al volver, con todos, tiene su nutricionista.
  await page.reload()
  await expect(
    page.getByRole("region", { name: "Clientes" }).locator("table").getByLabel(label, { exact: true }),
  ).toHaveValue(original)
})
