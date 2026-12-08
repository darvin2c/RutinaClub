import { DEMO_PASSWORD, seedDemo } from "@easygym/db/seed"
import { beforeAll, describe, expect, it } from "vitest"
import { PORTION_OPTIONS } from "../src/ai/classifier"
import { JevClassifier } from "../src/ai/jev"
import { templateMessage } from "../src/ai/writer"
import { createTestEnv, type TestEnv } from "./helpers"

let env: TestEnv
beforeAll(async () => {
  env = await createTestEnv()
  await seedDemo(env.db)
})

const login = async (email: string) => {
  const res = await env.request("POST", "/api/auth/sign-in/email", { json: { email, password: DEMO_PASSWORD } })
  expect(res.status).toBe(200)
  return res.data.token as string
}

describe("seed de demostración", () => {
  it("dueño, equipo y Lucía en dos organizaciones", async () => {
    const owner = await login("dueno@demo.pe")
    const me = await env.request("GET", "/api/me", { token: owner })
    const gym = me.data.memberships[0].org
    expect(gym).toMatchObject({ name: "Gym Titan", kind: "gym", brand: { color: "#2563eb" } })
    const clients = await env.request("GET", "/api/clients", { token: owner, org: gym.id })
    expect(clients.data).toHaveLength(8)
    const dash = await env.request("GET", "/api/dashboard", { token: owner, org: gym.id })
    expect(dash.data.activeClientsThisMonth).toBe(7)
    expect(dash.data.team).toMatchObject({ trainers: 2, nutritionists: 1 })
    const kinds = new Set(dash.data.attention.map((a: { kind: string }) => a.kind))
    for (const k of ["no_workout", "no_food_log", "membership_expiring", "checkin_pending"]) expect(kinds).toContain(k)
    expect(dash.data.workoutCompliance).toBeGreaterThan(0)

    const lucia = await login("lucia@demo.pe")
    const lm = await env.request("GET", "/api/me", { token: lucia })
    expect(lm.data.memberships.map((m: { org: { name: string } }) => m.org.name).sort()).toEqual([
      "Coach Karla",
      "Gym Titan",
    ])
    const plan = await env.request("GET", "/api/me/plan", { token: lucia, org: gym.id })
    expect(plan.data.routine.days.length).toBe(4)
    expect(plan.data.diet.kcalTarget).toBe(1600)
    expect(plan.data.streakDays).toBeGreaterThan(0)
    const progress = await env.request("GET", "/api/progress", { token: lucia, org: gym.id })
    expect(progress.data.weight.length).toBeGreaterThanOrEqual(4)
    expect(progress.data.records.length).toBeGreaterThan(0)

    // Karla (entrenadora en el gym) ve solo a sus clientes ahí; en su org es dueña.
    const karla = await login("karla@demo.pe")
    const km = await env.request("GET", "/api/me", { token: karla })
    const roles = Object.fromEntries(
      km.data.memberships.map((m: { org: { name: string }; role: string }) => [m.org.name, m.role]),
    )
    expect(roles).toEqual({ "Gym Titan": "trainer", "Coach Karla": "owner" })
    const coach = km.data.memberships.find((m: { org: { name: string } }) => m.org.name === "Coach Karla").org
    const coachClients = await env.request("GET", "/api/clients", { token: karla, org: coach.id })
    expect(coachClients.data.map((c: { person: { email: string } }) => c.person.email)).toEqual(["lucia@demo.pe"])
    expect((await env.request("GET", "/api/clients", { token: karla, org: gym.id })).data).toHaveLength(4)
  })

  it("se puede volver a correr (idempotente)", async () => {
    await seedDemo(env.db)
    const owner = await login("dueno@demo.pe")
    const me = await env.request("GET", "/api/me", { token: owner })
    expect(me.data.memberships).toHaveLength(1)
  })
})

describe("IA", () => {
  it("Jev: arma el pedido de System One y lee Choice/Box", async () => {
    const calls: { url: string; init: RequestInit }[] = []
    const fakeFetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      return new Response(
        JSON.stringify({
          model: "jev-1.14.0",
          answers: {
            has_food: { type: "choice", choice: "si", confidence: 0.99 },
            dish: {
              type: "choice",
              choice: "lomo",
              confidence: 0.7,
              probabilities: { lomo: 0.7, aji: 0.2, otro: 0.1 },
            },
            portion: { type: "choice", choice: "1½", confidence: 0.6 },
            dish_box: { type: "box", box: { top: 0.1, left: 0.2, bottom: 0.9, right: 0.8 }, confidence: 0.9 },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      )
    }) as unknown as typeof fetch
    const jev = new JevClassifier("clave", { fetch: fakeFetch })
    const out = await jev.classify({
      image: new Uint8Array([1, 2, 3]),
      portions: PORTION_OPTIONS,
      catalog: [
        { foodId: "f1", key: "lomo", name: "Lomo saltado", group: "carnes" },
        { foodId: "f2", key: "aji", name: "Ají de gallina", group: "carnes" },
      ],
    })
    expect(out).toMatchObject({
      provider: "jev",
      hasFood: true,
      candidates: [
        { foodId: "f1", confidence: 0.7 },
        { foodId: "f2", confidence: 0.2 },
      ],
      portion: { factor: 1.5, confidence: 0.6 },
      components: [{ name: "Lomo saltado", box: { top: 0.1, left: 0.2, bottom: 0.9, right: 0.8 } }],
    })
    expect(calls[0]?.url).toBe("https://api.typesafe.ai/v1/systemone")
    const headers = calls[0]?.init.headers as Record<string, string>
    expect(headers.Authorization).toBe("Bearer clave")
    expect(headers["TypeSafe-Danger-Zone-Images"]).toBe("true")
    const form = calls[0]?.init.body as FormData
    const req = JSON.parse(await (form.get("request") as Blob).text())
    expect(req.model).toBe("jev-1.14.0")
    expect(req.assets.photo).toEqual({ type: "image", format: "jpeg", part: "photo" })
    expect(Object.keys(req.questions.dish.criteria)).toEqual(["lomo", "aji"])
    expect(req.questions.dish_box.type).toBe("box")
    expect(form.get("photo")).toBeInstanceOf(Blob)
  })

  it("Jev: más de 255 opciones → primero grupo y luego plato", async () => {
    let n = 0
    const fakeFetch = (async (_url: string, init: RequestInit) => {
      n++
      const req = JSON.parse(await ((init.body as FormData).get("request") as Blob).text())
      if (n === 1) {
        expect(Object.keys(req.questions)).toEqual(["group"])
        return Response.json({ answers: { group: { type: "choice", choice: "frutas", confidence: 0.8 } } })
      }
      expect(Object.keys(req.questions.dish.criteria).length).toBe(10)
      return Response.json({ answers: { dish: { type: "choice", choice: "fruta-3", confidence: 0.5 } } })
    }) as unknown as typeof fetch
    const catalog = Array.from({ length: 300 }, (_, i) => ({
      foodId: `id${i}`,
      key: i < 10 ? `fruta-${i}` : `otro-${i}`,
      name: `Alimento ${i}`,
      group: i < 10 ? "frutas" : "otros",
    }))
    const out = await new JevClassifier("k", { fetch: fakeFetch }).classify({
      image: new Uint8Array([1]),
      catalog,
      portions: PORTION_OPTIONS,
    })
    expect(n).toBe(2)
    expect(out.candidates[0]?.foodId).toBe("id3")
  })

  it("mensaje por plantilla (modo simulado)", () => {
    expect(
      templateMessage({
        clientName: "Lucía Fernández",
        foodName: "Lomo saltado con arroz",
        grams: 450,
        mealName: "Almuerzo",
        kcal: 700,
        totals: { kcal: 1200, proteinG: 60, carbsG: 120, fatG: 40 },
        targets: { kcal: 1600, proteinG: 110, carbsG: 170, fatG: 50 },
      }),
    ).toBe(
      "Listo, Lucía: registramos Lomo saltado con arroz (450 g, 700 kcal) en almuerzo. Hoy llevas 1200 de 1600 kcal: te quedan 400 kcal.",
    )
  })
})
