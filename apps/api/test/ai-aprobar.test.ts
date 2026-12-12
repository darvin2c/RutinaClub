import { aiApprovals, aiThreads, notifications } from "@easygym/db"
import { estimateDayMinutes } from "@easygym/shared/ai/clinical"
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

describe("la rutina asignada: días desde la fecha de inicio y un solo cálculo de minutos", () => {
  const weekdayOf = (day: string) => ((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7) + 1
  const addDays = (day: string, n: number) => {
    const d = new Date(`${day}T12:00:00Z`)
    d.setUTCDate(d.getUTCDate() + n)
    return d.toISOString().slice(0, 10)
  }

  it("si empieza otro día de la semana, el Día A cae ese día y los demás se corren igual", async () => {
    const id = await newRoutineThread()
    const t = (await env.request("GET", `/api/ai/threads/${id}`, as(trainer))).data
    const before = t.version.content.days.map((d: { weekday: number | null }) => d.weekday) as number[]
    expect(before[0]).toBeTruthy()
    // Una fecha cuyo día de la semana es el siguiente al del Día A (nunca el mismo).
    let start = today()
    while (weekdayOf(start) !== ((before[0] as number) % 7) + 1) start = addDays(start, 1)
    const body = { version: t.version.number, startDate: start, clientNote: "", idempotencyKey: "dias-desde-inicio" }
    const ok = await env.request("POST", `/api/ai/threads/${id}/approve`, { ...as(trainer), json: body })
    expect(ok.status).toBe(200)
    const shifted = before.map((w) => (w % 7) + 1)
    const plan = (await env.request("GET", `/api/routines/${ok.data.plan.id}`, as(trainer))).data
    expect(plan.days.map((d: { weekday: number }) => d.weekday)).toEqual(shifted)
    // El hilo muestra la versión aprobada con los mismos días que la rutina.
    const after = (await env.request("GET", `/api/ai/threads/${id}`, as(trainer))).data
    expect(after.version.content.days.map((d: { weekday: number }) => d.weekday)).toEqual(shifted)
  })

  it("los minutos de cada día son los del borrador, para el cliente y para el profesional", async () => {
    const id = await newRoutineThread()
    const t = (await env.request("GET", `/api/ai/threads/${id}`, as(trainer))).data
    const draftMinutes = t.version.content.days.map((d: { estMinutes: number }) => d.estMinutes)
    const body = { version: t.version.number, startDate: today(), clientNote: "", idempotencyKey: "minutos-unicos" }
    const ok = await env.request("POST", `/api/ai/threads/${id}/approve`, { ...as(trainer), json: body })
    expect(ok.status).toBe(200)
    const pro = (await env.request("GET", `/api/routines/${ok.data.plan.id}`, as(trainer))).data
    const client = (await env.request("GET", `/api/routines/${ok.data.plan.id}`, as(sofia))).data
    expect(pro.days.map((d: { estMinutes: number }) => d.estMinutes)).toEqual(draftMinutes)
    expect(client.days.map((d: { estMinutes: number }) => d.estMinutes)).toEqual(draftMinutes)
  })

  it("una rutina hecha a mano también trae sus minutos, con el mismo cálculo", async () => {
    const list = (await env.request("GET", "/api/exercises", as(trainer))).data
    const ids = (Array.isArray(list) ? list : list.items).slice(0, 2).map((e: { id: string }) => e.id)
    const rows = [
      { exerciseId: ids[0], sets: 3, repsMin: 8, repsMax: 12, restSeconds: 90 },
      { exerciseId: ids[1], sets: 4, repsMin: 10, repsMax: 15, restSeconds: 60 },
    ]
    const made = await env.request("POST", "/api/routines", {
      ...as(trainer),
      json: { name: "A mano", isTemplate: true, days: [{ name: "Día A", exercises: rows }] },
    })
    expect(made.status).toBe(201)
    const got = (await env.request("GET", `/api/routines/${made.data.id}`, as(trainer))).data
    expect(got.days[0].estMinutes).toBe(estimateDayMinutes(rows.map((r) => ({ ...r, restS: r.restSeconds }))))
  })

  it("con una fila editada, los minutos del borrador aprobado y de la rutina siguen siendo los mismos", async () => {
    const id = await newRoutineThread()
    const t = (await env.request("GET", `/api/ai/threads/${id}`, as(trainer))).data
    const row = t.version.content.days[0].rows[0]
    const edited = await env.request("PATCH", `/api/ai/drafts/${t.draft.id}/rows/${row.rowId}`, {
      ...as(trainer),
      json: { sets: row.sets + 2 },
      headers: { "if-match": String(t.version.number) },
    })
    expect(edited.status).toBe(200)
    const body = { version: edited.data.number, startDate: today(), clientNote: "", idempotencyKey: "minutos-editado" }
    const ok = await env.request("POST", `/api/ai/threads/${id}/approve`, { ...as(trainer), json: body })
    expect(ok.status).toBe(200)
    const after = (await env.request("GET", `/api/ai/threads/${id}`, as(trainer))).data
    const draftMinutes = after.version.content.days.map((d: { estMinutes: number }) => d.estMinutes)
    expect(draftMinutes[0]).toBeGreaterThan(t.version.content.days[0].estMinutes)
    const client = (await env.request("GET", "/api/me/plan", as(sofia))).data
    expect(client.routine.days.map((d: { estMinutes: number }) => d.estMinutes)).toEqual(draftMinutes)
  })

  it("si el cliente eligió sus días, se respetan aunque empiece otro día", async () => {
    const set = (preferredWeekdays: number[]) =>
      env.request("PATCH", `/api/clients/${sofia.id}/profile`, { ...as(owner), json: { preferredWeekdays } })
    expect((await set([1, 3, 5])).status).toBe(200)
    try {
      const id = await newRoutineThread()
      const t = (await env.request("GET", `/api/ai/threads/${id}`, as(trainer))).data
      expect(t.version.content.days.map((d: { weekday: number }) => d.weekday)).toEqual([1, 3, 5])
      let start = today()
      while (weekdayOf(start) !== 6) start = addDays(start, 1)
      const body = { version: t.version.number, startDate: start, clientNote: "", idempotencyKey: "dias-elegidos" }
      const ok = await env.request("POST", `/api/ai/threads/${id}/approve`, { ...as(trainer), json: body })
      expect(ok.status).toBe(200)
      const plan = (await env.request("GET", `/api/routines/${ok.data.plan.id}`, as(trainer))).data
      expect(plan.days.map((d: { weekday: number }) => d.weekday)).toEqual([1, 3, 5])
    } finally {
      await set([])
    }
  })
})
