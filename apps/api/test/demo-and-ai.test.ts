import { assertNotProduction, DEMO_PASSWORD, seedDemo } from "@easygym/db/seed"
import sharp from "sharp"
import { beforeAll, describe, expect, it } from "vitest"
import { PORTION_OPTIONS } from "../src/ai/classifier"
import { JevClassifier } from "../src/ai/jev"
import { templateMessage } from "../src/ai/writer"
import { createTestEnv, type TestEnv } from "./helpers"

let env: TestEnv

type JevRequest = {
  model: string
  state: { foto: string }
  assets: unknown
  questions: Record<string, { instructions: string; type: string; criteria?: unknown }>
}

const jpeg = async (width: number, height: number) =>
  new Uint8Array(
    await sharp({ create: { width, height, channels: 3, background: "#c84" } })
      .jpeg()
      .toBuffer(),
  )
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
    expect(gym).toMatchObject({ name: "Gym Titan", kind: "gym", brand: { color: "#ff5a1f" } })
    const clients = await env.request("GET", "/api/clients", { token: owner, org: gym.id })
    expect(clients.data).toHaveLength(8)
    const dash = await env.request("GET", "/api/dashboard", { token: owner, org: gym.id })
    // El cliente pausado usó la app hasta hace 10 días: cuenta este mes si ese día cae en este mes (zona de Lima).
    const limaMonth = (d: Date) => new Date(d.getTime() - 5 * 3600_000).toISOString().slice(0, 7)
    const pausedThisMonth = limaMonth(new Date(Date.now() - 10 * 86400_000)) === limaMonth(new Date())
    expect(dash.data.activeClientsThisMonth).toBe(pausedThisMonth ? 8 : 7)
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

  it("nunca en producción: falla antes de tocar la base", async () => {
    expect(() => assertNotProduction({ NODE_ENV: "production" })).toThrow(/no corre en producción/)
    expect(() => assertNotProduction({ NODE_ENV: "test" })).not.toThrow()
    const before = process.env.NODE_ENV
    process.env.NODE_ENV = "production"
    try {
      await expect(seedDemo(env.db)).rejects.toThrow(/no corre en producción/)
    } finally {
      process.env.NODE_ENV = before
    }
  })

  it("se puede volver a correr (idempotente)", async () => {
    await seedDemo(env.db)
    const owner = await login("dueno@demo.pe")
    const me = await env.request("GET", "/api/me", { token: owner })
    expect(me.data.memberships).toHaveLength(1)
  })
})

describe("IA", () => {
  it("Jev: arma el pedido de System One (foto una sola vez en state) y lee Choice/Box/Noul", async () => {
    const calls: {
      url: string
      init: RequestInit
      req: JevRequest
    }[] = []
    const fakeFetch = (async (url: string, init: RequestInit) => {
      const req = JSON.parse(await ((init.body as FormData).get("request") as Blob).text())
      calls.push({ url, init, req })
      if (req.questions.has_arroz) {
        // Pedido de componentes: arroz sí (0.9), carne no llega al umbral (0.7).
        const answers: Record<string, unknown> = {}
        for (const k of Object.keys(req.questions)) {
          if (k.startsWith("has_")) answers[k] = { type: "noul", noul: 0.1 }
          else answers[k] = { type: "box", box: null, confidence: 0 }
        }
        answers.has_arroz = { type: "noul", noul: 0.9 }
        answers.box_arroz = { type: "box", box: { top: 0.2, left: 0.1, bottom: 0.8, right: 0.4 }, confidence: 0.8 }
        answers.has_carne = { type: "noul", noul: 0.7 }
        return Response.json({ model: "jev-1.14.0", answers })
      }
      return Response.json({
        model: "jev-1.14.0",
        answers: {
          has_food: { type: "choice", choice: "si", confidence: 0.99 },
          dish: { type: "choice", choice: "lomo", confidence: 0.7, probabilities: { lomo: 0.7, aji: 0.2, otro: 0.1 } },
          portion: { type: "choice", choice: "1½", confidence: 0.6 },
          dish_box: { type: "box", box: { top: 0.1, left: 0.2, bottom: 0.9, right: 0.8 }, confidence: 0.9 },
        },
      })
    }) as unknown as typeof fetch
    const jev = new JevClassifier("clave", { fetch: fakeFetch })
    const out = await jev.classify({
      image: await jpeg(1600, 1200),
      portions: PORTION_OPTIONS,
      catalog: [
        { foodId: "f1", key: "lomo", name: "Lomo saltado", group: "carnes" },
        { foodId: "f2", key: "aji", name: "Ají de gallina", group: "carnes", description: "pollo en crema amarilla" },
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
      components: [{ name: "Arroz", confidence: 0.9, box: { top: 0.2, left: 0.1, bottom: 0.8, right: 0.4 } }],
    })
    expect(calls).toHaveLength(2)
    const main = calls.find((x) => x.req.questions.dish) as (typeof calls)[number]
    expect(main.url).toBe("https://api.typesafe.ai/v1/systemone")
    const headers = main.init.headers as Record<string, string>
    expect(headers.Authorization).toBe("Bearer clave")
    expect(headers["TypeSafe-Danger-Zone-Images"]).toBe("true")
    expect(main.req.model).toBe("jev-1.14.0")
    // La referencia de la imagen aparece solo en state; las preguntas dicen `foto`.
    const ref = main.req.state.foto as string
    expect(main.req.assets).toEqual({ [ref]: { type: "image", format: "jpeg", part: "photo" } })
    expect(JSON.stringify(main.req.questions)).not.toContain(ref)
    expect(main.req.questions.dish?.instructions).toContain("`foto`")
    expect(main.req.questions.dish?.criteria).toEqual({
      lomo: "Lomo saltado",
      aji: "Ají de gallina: pollo en crema amarilla",
    })
    expect(main.req.questions.dish_box?.type).toBe("box")
    // Copia para Jev: lado mayor 1024 px.
    const photo = (main.init.body as FormData).get("photo") as Blob
    const meta = await sharp(Buffer.from(await photo.arrayBuffer())).metadata()
    expect([meta.width, meta.height]).toEqual([1024, 768])
  })

  it("Jev: sin componentes claros usa la caja del plato; si el pedido de componentes falla, igual responde", async () => {
    const fakeFetch = (async (_url: string, init: RequestInit) => {
      const req = JSON.parse(await ((init.body as FormData).get("request") as Blob).text())
      if (req.questions.has_arroz) return new Response("caído", { status: 500 })
      return Response.json({
        answers: {
          has_food: { type: "choice", choice: "si", confidence: 0.9 },
          dish: { type: "choice", choice: "lomo", confidence: 0.8, probabilities: { lomo: 0.8, aji: 0.2 } },
          portion: { type: "choice", choice: "1", confidence: 0.5 },
          dish_box: { type: "box", box: { top: 0, left: 0, bottom: 1, right: 1 }, confidence: 0.9 },
        },
      })
    }) as unknown as typeof fetch
    const out = await new JevClassifier("k", { fetch: fakeFetch }).classify({
      image: await jpeg(400, 300),
      portions: PORTION_OPTIONS,
      catalog: [
        { foodId: "f1", key: "lomo", name: "Lomo saltado", group: "carnes" },
        { foodId: "f2", key: "aji", name: "Ají de gallina", group: "carnes" },
      ],
    })
    expect(out.components).toEqual([
      { name: "Lomo saltado", confidence: 0.8, box: { top: 0, left: 0, bottom: 1, right: 1 } },
    ])
  })

  it("Jev: más de 255 opciones → primero grupo y luego plato", async () => {
    let groupCalls = 0
    const fakeFetch = (async (_url: string, init: RequestInit) => {
      const req = JSON.parse(await ((init.body as FormData).get("request") as Blob).text())
      if (req.questions.has_arroz) return Response.json({ answers: {} })
      if (req.questions.group) {
        groupCalls++
        expect(Object.keys(req.questions)).toEqual(["group"])
        return Response.json({
          answers: {
            group: { type: "choice", choice: "frutas", confidence: 0.8, probabilities: { frutas: 0.95, otros: 0.05 } },
          },
        })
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
      image: await jpeg(400, 300),
      catalog,
      portions: PORTION_OPTIONS,
    })
    expect(groupCalls).toBe(1)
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
