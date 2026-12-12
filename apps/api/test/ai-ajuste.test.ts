import { beforeAll, describe, expect, it } from "vitest"
import { approvedPlan, type IaWorld, iaWorld } from "./setup-ia"

let w: IaWorld
let routine: { id: string; days: { id: string; exercises: { id: string; sets: number }[] }[] }
const today = () => new Date().toISOString().slice(0, 10)
const as = () => ({ token: w.trainer.token, org: w.orgId })

beforeAll(async () => {
  w = await iaWorld("aj")
  routine = await approvedPlan(w, "routine")
})

async function adjustThread() {
  const res = await w.env.request("POST", "/api/ai/threads", {
    ...as(),
    json: { kind: "adjust_routine", clientId: w.client.id },
  })
  expect(res.status).toBe(201)
  await w.env.deps.aiRuns.idle()
  return (await w.env.request("GET", `/api/ai/threads/${res.data.id}`, as())).data
}

describe("hilos adjust_* (D19: en el sitio)", () => {
  it("el borrador parte del plan vigente con sus ids", async () => {
    const t = await adjustThread()
    expect(t.version.number).toBe(1)
    expect(t.version.content.days.map((d: { key: string }) => d.key)).toEqual(routine.days.map((d) => d.id))
    expect(t.version.content.days[0].rows.map((r: { rowId: string }) => r.rowId)).toEqual(
      routine.days[0]?.exercises.map((e) => e.id),
    )
  })

  it("aprobar aplica en el sitio: mismo plan, version + 1, solo la fila cambiada tiene id nuevo", async () => {
    const t = await adjustThread()
    const first = t.version.content.days[0].rows[0]
    const patched = await w.env.request("PATCH", `/api/ai/drafts/${t.version.draftId}/rows/${first.rowId}`, {
      ...as(),
      headers: { "if-match": "1" },
      json: { sets: first.sets + 1 },
    })
    expect(patched.status).toBe(200)
    const ok = await w.env.request("POST", `/api/ai/threads/${t.id}/approve`, {
      ...as(),
      json: { version: 2, startDate: today(), clientNote: "", idempotencyKey: `adj-${t.id}` },
    })
    expect(ok.status).toBe(200)
    expect(ok.data.plan.id).toBe(routine.id)
    expect(ok.data.message.parts[0].plan).toMatchObject({ id: routine.id, version: 2 })
    const now = (await w.env.request("GET", `/api/routines/${routine.id}`, as())).data
    expect(now.days.map((d: { id: string }) => d.id)).toEqual(routine.days.map((d) => d.id))
    const before = routine.days[0]?.exercises ?? []
    const after = now.days[0].exercises as { id: string; sets: number }[]
    expect(after[0]?.id).not.toBe(before[0]?.id)
    expect(after[0]?.sets).toBe((before[0]?.sets ?? 0) + 1)
    expect(after.slice(1).map((e) => e.id)).toEqual(before.slice(1).map((e) => e.id))
    routine = now
  })

  it("si el plan cambió desde que se abrió el ajuste → 409 SUPERSEDED", async () => {
    const a = await adjustThread()
    const b = await adjustThread()
    const okA = await w.env.request("POST", `/api/ai/threads/${a.id}/approve`, {
      ...as(),
      json: { version: 1, startDate: today(), clientNote: "", idempotencyKey: `adj-${a.id}` },
    })
    expect(okA.status).toBe(200)
    const okB = await w.env.request("POST", `/api/ai/threads/${b.id}/approve`, {
      ...as(),
      json: { version: 1, startDate: today(), clientNote: "", idempotencyKey: `adj-${b.id}` },
    })
    expect(okB.status).toBe(409)
    expect(okB.data.error.details.reason).toBe("SUPERSEDED")
  })

  it("sin plan vigente → 400", async () => {
    const res = await w.env.request("POST", "/api/ai/threads", {
      token: w.nutri.token,
      org: w.orgId,
      json: { kind: "adjust_diet", clientId: w.client.id },
    })
    expect(res.status).toBe(400)
    expect(res.data.error.details).toEqual({ reason: "NO_PLAN" })
  })
})
