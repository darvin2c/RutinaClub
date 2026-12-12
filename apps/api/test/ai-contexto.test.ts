// Regla 2 de PRODUCTO.md: la IA suma lo que ya sabe del cliente: su ficha, y también su último check-in y sus comidas.
import { checkins, dietMeals, diets, foodLogs, foods } from "@easygym/db"
import { and, asc, eq } from "drizzle-orm"
import { beforeAll, describe, expect, it } from "vitest"
import { mealPatternsOf, weightTrendLabel, weightTrendOf } from "../src/services/ai-context"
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

describe("tendencia del peso y patrones de comida (reglas)", () => {
  it("la tendencia pide dos pesos separados por 14 días o más", () => {
    expect(weightTrendOf([{ date: "2026-11-01", weightKg: 70 }])).toBeNull()
    expect(
      weightTrendOf([
        { date: "2026-11-01", weightKg: 70 },
        { date: "2026-11-10", weightKg: 69 },
      ]),
    ).toBeNull()
    const t = weightTrendOf([
      { date: "2026-12-06", weightKg: 67.6 },
      { date: "2026-11-01", weightKg: 70 },
      { date: "2026-11-20", weightKg: 68.9 },
    ])
    expect(t).toEqual({ fromKg: 70, toKg: 67.6, deltaKg: -2.4, weeks: 5 })
    expect(weightTrendLabel(t as NonNullable<typeof t>)).toBe("Bajó 2,4 kg en 5 semanas (de 70 kg a 67,6 kg)")
    expect(weightTrendLabel({ fromKg: 70, toKg: 70.3, deltaKg: 0.3, weeks: 3 })).toBe(
      "Peso estable en 3 semanas (70,3 kg)",
    )
  })

  it("se salta una comida, otra la registra tarde; con pocos días, nada", () => {
    const meals = [
      { name: "Desayuno", time: "07:30" },
      { name: "Media tarde", time: "16:30" },
      { name: "Cena", time: "20:00" },
    ]
    const days = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]
    const logs = days.flatMap((date, i) => [
      { date, mealName: "Desayuno", minutes: 7 * 60 + 40 },
      // Cena a las 22:00 o más tarde (y una vez «cena» en minúsculas, sin importar cómo la escriba).
      { date, mealName: i === 0 ? "cena" : "Cena", minutes: 22 * 60 + i * 5 },
      ...(i === 0 ? [{ date, mealName: "Media tarde", minutes: 16 * 60 + 40 }] : []),
    ])
    expect(mealPatternsOf(meals, logs)).toEqual([
      "Suele saltarse media tarde",
      "Cena tarde: suele registrarla a las 22:10 (plan: 20:00)",
    ])
    expect(mealPatternsOf(meals, logs.slice(0, 6))).toEqual([])
  })

  it("entran al contexto: la tendencia en los dos, los patrones solo en la dieta", async () => {
    const x = await iaWorld("ctxt", { env: w.env })
    await approvedPlan(x, "diet")
    const [diet] = await x.env.db
      .select()
      .from(diets)
      .where(and(eq(diets.clientId, x.client.id), eq(diets.active, true)))
    const meals = await x.env.db
      .select()
      .from(dietMeals)
      .where(eq(dietMeals.dietId, diet?.id as string))
      .orderBy(asc(dietMeals.order))
    const first = meals[0] as (typeof meals)[number]
    await x.env.db.insert(checkins).values([
      { orgId: x.orgId, clientId: x.client.id, date: day(-35), weightKg: 70 },
      { orgId: x.orgId, clientId: x.client.id, date: day(-1), weightKg: 67.6 },
    ])
    // Cinco días registra solo la primera comida, dos horas después de la hora del plan.
    const [food] = await x.env.db.select().from(foods).limit(1)
    const [h, m] = first.time.split(":").map(Number)
    const late = `${String((h as number) + 2).padStart(2, "0")}:${String(m).padStart(2, "0")}`
    await x.env.db.insert(foodLogs).values(
      [-5, -4, -3, -2, -1].map((n) => ({
        orgId: x.orgId,
        clientId: x.client.id,
        date: day(n),
        mealName: first.name,
        foodId: food?.id as string,
        foodName: "Avena",
        grams: 50,
        kcal: 190,
        proteinG: 6,
        carbsG: 33,
        fatG: 3,
        createdAt: new Date(`${day(n)}T${late}:00-05:00`),
      })),
    )
    const uses = async (kind: string) =>
      (
        await x.env.request("GET", `/api/ai/context?clientId=${x.client.id}&kind=${kind}`, {
          token: x.owner.token,
          org: x.orgId,
        })
      ).data.uses as { key: string; label: string; source: string }[]
    const diet2 = await uses("diet")
    expect(diet2.find((u) => u.key === "weightTrend")).toEqual({
      key: "weightTrend",
      label: "Bajó 2,4 kg en 5 semanas (de 70 kg a 67,6 kg)",
      source: "historial",
    })
    const patterns = diet2.find((u) => u.key === "mealPatterns")?.label ?? ""
    expect(patterns).toContain(`${first.name} tarde: suele registrarla a las ${late} (plan: ${first.time})`)
    for (const other of meals.slice(1)) expect(patterns).toContain(`Suele saltarse ${other.name.toLowerCase()}`)
    const routine = await uses("routine")
    expect(routine.some((u) => u.key === "weightTrend")).toBe(true)
    expect(routine.some((u) => u.key === "mealPatterns")).toBe(false)
  })
})
