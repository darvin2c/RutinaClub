import { aiCache, clientInjuries, notifications, riskSignals } from "@easygym/db"
import { and, eq } from "drizzle-orm"
import { beforeAll, describe, expect, it } from "vitest"
import { painMentionKey } from "../src/services/ai-pain"
import { createTestEnv, type TestEnv } from "./helpers"

let env: TestEnv
let orgId: string
let owner: { token: string; id: string }
let trainer: { token: string; id: string }
let ana: { token: string; id: string }

beforeAll(async () => {
  env = await createTestEnv()
  owner = await env.signUp("dl-owner@test.pe", "Marta Dueña")
  orgId = (await env.createOrg(owner.token, "Gym Dolor")).id
  trainer = await env.join(owner.token, orgId, "dl-trainer@test.pe", "trainer")
  ana = await env.join(owner.token, orgId, "dl-ana@test.pe", "client")
  await env.request("PATCH", `/api/clients/${ana.id}`, {
    token: owner.token,
    org: orgId,
    json: { trainerId: trainer.id },
  })
})

async function say(body: string) {
  const res = await env.request("POST", `/api/threads/${ana.id}/messages`, {
    token: ana.token,
    org: orgId,
    json: { body },
  })
  expect(res.status).toBe(201)
  await env.deps.background.idle()
  await env.deps.notifier.idle()
  return res.data.id as string
}

describe("detección de dolor en lo que escribe el cliente (§6.3)", () => {
  it("dolor claro: señal abierta con la cita y lesión ia_detectada sin confirmar", async () => {
    const id = await say("Profe, me duele la rodilla derecha al bajar escaleras")
    const signals = await env.db.select().from(riskSignals).where(eq(riskSignals.userId, ana.id))
    expect(signals).toEqual([
      expect.objectContaining({ kind: "dolor", joint: "rodilla", sourceType: "message", sourceRefId: id }),
    ])
    expect(signals[0]?.quote).toMatch(/me duele la rodilla/)
    const injuries = await env.db.select().from(clientInjuries).where(eq(clientInjuries.userId, ana.id))
    expect(injuries).toEqual([
      expect.objectContaining({ joint: "rodilla", side: "derecha", source: "ia_detectada", confirmedBy: null }),
    ])
    // Otra vez la rodilla: otra señal, pero no otra lesión.
    await say("sigue el dolor en la rodilla")
    expect(await env.db.select().from(clientInjuries).where(eq(clientInjuries.userId, ana.id))).toHaveLength(1)
  })

  it("señal de alarma: aviso risk_flag al profesional (aunque apague avisos) y nada se ajusta solo", async () => {
    await env.request("PUT", "/api/me/notification-prefs", {
      token: trainer.token,
      json: {
        push: false,
        messages: false,
        checkins: false,
        plan: false,
        membership: false,
        workoutReminder: { enabled: false, time: "18:00" },
        mealReminder: { enabled: false, time: "20:30" },
        weeklyCheckin: { enabled: false, weekday: 1, time: "09:00" },
      },
    })
    await say("ayer me desmayé y tuve mareos")
    const flags = await env.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, trainer.id), eq(notifications.kind, "risk_flag")))
    expect(flags).toHaveLength(1)
    expect(flags[0]?.title).toMatch(/cuanto antes/)
  })

  it("una mención suave solo marca la bandeja", async () => {
    const before = (await env.db.select().from(riskSignals).where(eq(riskSignals.userId, ana.id))).length
    await say("hoy terminé con una molestia")
    expect((await env.db.select().from(riskSignals).where(eq(riskSignals.userId, ana.id))).length).toBe(before)
    const [mark] = await env.db
      .select()
      .from(aiCache)
      .where(eq(aiCache.key, painMentionKey(orgId, ana.id)))
    expect(mark?.value).toMatchObject({ type: "message", quote: "hoy terminé con una molestia" })
  })

  it("lo que escribe el profesional no se analiza", async () => {
    const before = (await env.db.select().from(riskSignals)).length
    await env.request("POST", `/api/threads/${ana.id}/messages`, {
      token: trainer.token,
      org: orgId,
      json: { body: "si te duele la rodilla, avísame" },
    })
    await env.deps.background.idle()
    expect((await env.db.select().from(riskSignals)).length).toBe(before)
  })
})
