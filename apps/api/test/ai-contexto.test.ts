// Regla 2 de PRODUCTO.md: la IA suma lo que ya sabe del cliente: su ficha, y también su último check-in y sus comidas.
import { beforeAll, describe, expect, it } from "vitest"
import { approvedPlan, type IaWorld, iaWorld } from "./setup-ia"

let w: IaWorld
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

beforeAll(async () => {
  w = await iaWorld("ctx")
})

describe("contexto de la IA con check-ins y comidas", () => {
  it("el último check-in pone el peso (y lo usa el cálculo de la dieta), la cintura y la nota; la dieta suma los días con comidas", async () => {
    const N = { token: w.nutri.token, org: w.orgId }
    const context = async () =>
      (await w.env.request("GET", `/api/ai/context?clientId=${w.client.id}&kind=diet`, N)).data.uses as {
        key: string
        label: string
        source: string
      }[]
    const fact = (uses: { key: string }[], key: string) => uses.find((u) => u.key === key)

    // Solo la ficha (68 kg) y sin dieta: no hay registro de comidas que contar.
    let uses = await context()
    expect(fact(uses, "weightKg")).toMatchObject({ label: "68 kg", source: "ficha" })
    expect(fact(uses, "foodLogDays")).toBeUndefined()
    const first = await approvedPlan(w, "diet")

    // Con dieta y sin registrar comidas.
    uses = await context()
    expect(fact(uses, "foodLogDays")).toMatchObject({
      label: "Registró comidas 0 de los últimos 7 días",
      source: "registro",
    })

    const form = new FormData()
    form.set("data", JSON.stringify({ date: day(0), weightKg: 64, measurements: { waistCm: 78 }, note: "Más energía" }))
    expect((await w.env.request("POST", "/api/checkins", { token: w.client.token, org: w.orgId, form })).status).toBe(
      201,
    )
    await w.env.deps.background.idle()
    uses = await context()
    expect(fact(uses, "weightKg")).toMatchObject({
      label: expect.stringMatching(/^64 kg \(check-in del /),
      source: "registro",
    })
    expect(fact(uses, "waistCm")).toMatchObject({ label: expect.stringMatching(/^Cintura 78 cm/), source: "registro" })
    expect(fact(uses, "checkinNote")).toMatchObject({ label: "Nota del check-in: «Más energía»" })

    // La dieta nueva se calcula con 64 kg, no con los 68 de la ficha: menos gasto basal.
    const second = await approvedPlan(w, "diet")
    expect(second.kcalTarget).toBeLessThan(first.kcalTarget)
  })
})
