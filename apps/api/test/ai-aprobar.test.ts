import { aiApprovals, aiThreads, notifications } from "@easygym/db"
import { and, eq } from "drizzle-orm"
import { beforeAll, describe, expect, it } from "vitest"
import { createTestEnv, type TestEnv } from "./helpers"

let env: TestEnv
let orgId: string
let owner: { token: string; id: string }
let trainer: { token: string; id: string }
let nutri: { token: string; id: string }
let otherNutri: { token: string; id: string }
let sofia: { token: string; id: string }

const as = (who: { token: string }) => ({ token: who.token, org: orgId })
const today = () => new Date().toISOString().slice(0, 10)

beforeAll(async () => {
  env = await createTestEnv()
  owner = await env.signUp("ap-owner@test.pe", "Marta Dueña")
  orgId = (await env.createOrg(owner.token, "Gym Aprobar")).id
  trainer = await env.join(owner.token, orgId, "ap-trainer@test.pe", "trainer")
  nutri = await env.join(owner.token, orgId, "ap-nutri@test.pe", "nutritionist")
  otherNutri = await env.join(owner.token, orgId, "ap-nutri2@test.pe", "nutritionist")
  sofia = await env.join(owner.token, orgId, "ap-sofia@test.pe", "client")
  await env.request("PATCH", `/api/clients/${sofia.id}`, {
    ...as(owner),
    json: { trainerId: trainer.id, nutritionistId: nutri.id },
  })
  await env.request("PATCH", `/api/clients/${sofia.id}/profile`, {
    ...as(owner),
    json: {
      goal: "ganar_musculo",
      level: "principiante",
      daysPerWeek: 3,
      sessionMinutes: 45,
      equipment: { places: ["gym"], items: [], notes: null },
      activity: "activa",
      heightCm: 170,
      weightKg: 68,
      birthDate: "1996-01-10",
      sex: "m",
    },
  })
})

async function newRoutineThread() {
  const res = await env.request("POST", "/api/ai/threads", {
    ...as(trainer),
    json: {
      kind: "routine",
      clientId: sofia.id,
      // «Ninguna lesión», guardado en la ficha como lo haría la respuesta a la pregunta.
      facts: [{ field: "injuries", label: "Lesiones", value: [], confidence: 1, saveToProfile: true }],
    },
  })
  await env.deps.aiRuns.idle()
  expect(res.status).toBe(201)
  return res.data.id as string
}

describe("pasar al otro profesional", () => {
  it("al nutricionista asignado: hilo nuevo y aviso ai_handoff", async () => {
    const id = await newRoutineThread()
    const res = await env.request("POST", `/api/ai/threads/${id}/handoff`, {
      ...as(trainer),
      json: { toUserId: nutri.id, kind: "diet" },
    })
    expect(res.status).toBe(201)
    expect(res.data.thread).toMatchObject({ kind: "diet", client: { id: sofia.id } })
    await env.deps.notifier.idle()
    const sent = await env.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, nutri.id), eq(notifications.kind, "ai_handoff")))
    expect(sent).toHaveLength(1)
    const mine = await env.request("GET", `/api/ai/threads/${res.data.thread.id}`, as(nutri))
    expect(mine.status).toBe(200)
  })

  it("a alguien que no tiene al cliente asignado → 400, sin hilo ni aviso", async () => {
    const id = await newRoutineThread()
    const before = (await env.db.select().from(aiThreads)).length
    const res = await env.request("POST", `/api/ai/threads/${id}/handoff`, {
      ...as(trainer),
      json: { toUserId: otherNutri.id, kind: "diet" },
    })
    expect(res.status).toBe(400)
    expect(res.data.error.message).toMatch(/no tiene a este cliente asignado/)
    expect((await env.db.select().from(aiThreads)).length).toBe(before)
  })
})

describe("aprobar después de una caída", () => {
  it("una clave sin resultado reciente → 409 IN_PROGRESS; vieja → se libera y aprueba", async () => {
    const id = await newRoutineThread()
    const t = (await env.request("GET", `/api/ai/threads/${id}`, as(trainer))).data
    await env.db.insert(aiApprovals).values({ threadId: id, key: "clave-caida-1", result: null })
    const body = { version: t.version.number, startDate: today(), clientNote: "", idempotencyKey: "clave-caida-1" }
    const busy = await env.request("POST", `/api/ai/threads/${id}/approve`, { ...as(trainer), json: body })
    expect(busy.status).toBe(409)
    expect(busy.data.error.details.reason).toBe("IN_PROGRESS")
    await env.db
      .update(aiApprovals)
      .set({ createdAt: new Date(Date.now() - 10 * 60_000) })
      .where(eq(aiApprovals.key, "clave-caida-1"))
    const ok = await env.request("POST", `/api/ai/threads/${id}/approve`, { ...as(trainer), json: body })
    expect(ok.status).toBe(200)
    const again = await env.request("POST", `/api/ai/threads/${id}/approve`, { ...as(trainer), json: body })
    expect(again.data.plan.id).toBe(ok.data.plan.id)
  })

  it("si el plan ya se había creado (caída después de confirmar), rearma el resultado sin duplicar", async () => {
    const id = await newRoutineThread()
    const t = (await env.request("GET", `/api/ai/threads/${id}`, as(trainer))).data
    const body = { version: t.version.number, startDate: today(), clientNote: "", idempotencyKey: "clave-caida-2" }
    const ok = await env.request("POST", `/api/ai/threads/${id}/approve`, { ...as(trainer), json: body })
    expect(ok.status).toBe(200)
    // Simula una caída vieja: la clave quedó sin resultado.
    await env.db
      .update(aiApprovals)
      .set({ result: null, createdAt: new Date(Date.now() - 10 * 60_000) })
      .where(eq(aiApprovals.key, "clave-caida-2"))
    const again = await env.request("POST", `/api/ai/threads/${id}/approve`, { ...as(trainer), json: body })
    expect(again.status).toBe(200)
    expect(again.data.plan.id).toBe(ok.data.plan.id)
    expect(again.data.message.id).toBe(ok.data.message.id)
  })
})
