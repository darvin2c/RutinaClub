import { notifications, proposals, workoutSets, workouts } from "@easygym/db"
import { and, eq } from "drizzle-orm"
import { beforeAll, describe, expect, it } from "vitest"
import { orgRow } from "../src/services/proposals"
import { easyCompletion, setsIncomplete, watchClient } from "../src/services/watcher"
import { approvedPlan, type IaWorld, iaWorld } from "./setup-ia"

let w: IaWorld
type Ex = { id: string; sets: number; repsMax: number; exercise: { id: string; name: string } }
let routine: { id: string; days: { id: string; name: string; exercises: Ex[] }[] }
const trainer = () => ({ token: w.trainer.token, org: w.orgId })
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000)

/** Siembra una sesión terminada del día con las series dadas por fila. */
async function session(dayIdx: number, ago: number, perRow: (e: Ex) => { done: number; reps: number; kg: number }) {
  const day = routine.days[dayIdx] as (typeof routine.days)[number]
  const [wk] = await w.env.db
    .insert(workouts)
    .values({
      orgId: w.orgId,
      clientId: w.client.id,
      routineId: routine.id,
      routineDayId: day.id,
      dayName: day.name,
      startedAt: daysAgo(ago),
      finishedAt: daysAgo(ago),
    })
    .returning()
  const rows = day.exercises.flatMap((e) => {
    const s = perRow(e)
    return Array.from({ length: e.sets }, (_, i) => ({
      workoutId: (wk as { id: string }).id,
      routineExerciseId: e.id,
      exerciseId: e.exercise.id,
      setNumber: i + 1,
      reps: s.reps,
      weightKg: s.kg,
      done: i < s.done,
    }))
  })
  await w.env.db.insert(workoutSets).values(rows)
}

beforeAll(async () => {
  w = await iaWorld("pp")
  routine = await approvedPlan(w, "routine")
})

describe("vigilante (§6.2)", () => {
  it("sets_incomplete y easy_completion con datos sembrados, con evidencia y sin duplicados", async () => {
    const day = routine.days[0] as (typeof routine.days)[number]
    const [weak, strong] = day.exercises as [Ex, Ex]
    const perRow = (e: Ex) =>
      e.id === weak.id
        ? { done: 1, reps: 6, kg: 20 }
        : e.id === strong.id
          ? { done: e.sets, reps: e.repsMax, kg: 30 }
          : { done: e.sets, reps: 1, kg: 10 }
    await session(0, 6, perRow)
    await session(0, 2, perRow)
    const org = await orgRow(w.env.deps, w.orgId)
    const created = await watchClient(w.env.deps, org, w.client.id, [setsIncomplete, easyCompletion])
    const inc = created.find((p) => p.rule === "sets_incomplete" && p.target === weak.id)
    expect(inc).toBeTruthy()
    expect(inc?.evidence).toEqual([
      expect.objectContaining({
        type: "sets_incomplete",
        exercise: { id: weak.exercise.id, name: weak.exercise.name },
        sessions: [expect.objectContaining({ done: 1, planned: weak.sets }), expect.objectContaining({ done: 1 })],
      }),
    ])
    const prog = created.find((p) => p.rule === "easy_completion" && p.target === strong.id)
    expect(prog?.kind).toBe("progression")
    expect(prog?.title).toBe(`Subir ${strong.exercise.name.toLowerCase()} a 32.5 kg`)
    // Otra pasada la misma semana: nada nuevo.
    expect(await watchClient(w.env.deps, org, w.client.id, [setsIncomplete, easyCompletion])).toEqual([])
    await w.env.deps.notifier.idle()
    const sent = await w.env.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.kind, "proposal_created"), eq(notifications.userId, w.trainer.id)))
    expect(sent.length).toBeGreaterThan(0)
    const toClient = await w.env.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.kind, "proposal_created"), eq(notifications.userId, w.client.id)))
    expect(toClient).toEqual([])
  })

  it("la bandeja ordena por prioridad; el cliente no ve propuestas (D1)", async () => {
    const list = await w.env.request("GET", "/api/ai/proposals", trainer())
    expect(list.status).toBe(200)
    expect(list.data.length).toBeGreaterThan(0)
    expect(list.data[0]).toMatchObject({ status: "pending", client: { id: w.client.id }, plan: { kind: "routine" } })
    expect(list.data[0].changes.length).toBeGreaterThan(0)
    const asClient = await w.env.request("GET", "/api/ai/proposals", { token: w.client.token, org: w.orgId })
    expect(asClient.status).toBe(403)
    const nutri = await w.env.request("GET", "/api/ai/proposals", { token: w.nutri.token, org: w.orgId })
    expect(nutri.data).toEqual([])
  })

  it("aprobar aplica en el sitio y avisa al cliente; repetir devuelve lo mismo; la otra queda SUPERSEDED", async () => {
    const list = (await w.env.request("GET", "/api/ai/proposals", trainer())).data
    const [a, b] = list
    const ok = await w.env.request("POST", `/api/ai/proposals/${a.id}/approve`, {
      ...trainer(),
      json: { clientNote: "Bajamos un poco para que termines todo.", idempotencyKey: "aprobar-1" },
    })
    expect(ok.status).toBe(200)
    expect(ok.data.proposal.status).toBe("approved")
    expect(ok.data.plan.id).toBe(routine.id)
    const again = await w.env.request("POST", `/api/ai/proposals/${a.id}/approve`, {
      ...trainer(),
      json: { idempotencyKey: "aprobar-1" },
    })
    expect(again.status).toBe(200)
    expect(again.data.proposal.decidedAt).toBe(ok.data.proposal.decidedAt)
    await w.env.deps.notifier.idle()
    const told = await w.env.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, w.client.id), eq(notifications.kind, "routine_assigned")))
    expect(told.at(-1)?.body).toBe("Bajamos un poco para que termines todo.")
    const late = await w.env.request("POST", `/api/ai/proposals/${b.id}/approve`, {
      ...trainer(),
      json: { idempotencyKey: "aprobar-2" },
    })
    expect(late.status).toBe(409)
    expect(late.data.error.details.reason).toBe("SUPERSEDED")
    const [row] = await w.env.db.select().from(proposals).where(eq(proposals.id, b.id))
    expect(row?.status).toBe("superseded")
  })

  it("descartar guarda el motivo y enfría la regla 14 días", async () => {
    routine = (await w.env.request("GET", `/api/routines/${routine.id}`, trainer())).data
    const org = await orgRow(w.env.deps, w.orgId)
    const day = routine.days[1] as (typeof routine.days)[number]
    const weak = day.exercises[0] as Ex
    const perRow = (e: Ex) => (e.id === weak.id ? { done: 0, reps: 0, kg: 0 } : { done: e.sets, reps: 1, kg: 5 })
    // Necesita aparecer en la sesión: una serie registrada sin hacer.
    await session(1, 5, (e) => ({ ...perRow(e), done: e.id === weak.id ? 0 : e.sets }))
    await session(1, 1, (e) => ({ ...perRow(e), done: e.id === weak.id ? 0 : e.sets }))
    const [p] = await watchClient(w.env.deps, org, w.client.id, [setsIncomplete])
    expect(p).toBeTruthy()
    const res = await w.env.request("POST", `/api/ai/proposals/${p?.id}/discard`, {
      ...trainer(),
      json: { reason: "ya_lo_hice", note: "Se lo cambié en persona" },
    })
    expect(res.data).toMatchObject({ status: "discarded" })
    const [row] = await w.env.db
      .select()
      .from(proposals)
      .where(eq(proposals.id, p?.id as string))
    expect(row?.discardReason).toBe("ya_lo_hice")
    expect(await watchClient(w.env.deps, org, w.client.id, [setsIncomplete])).toEqual([])
  })

  it("editar abre un hilo adjust_* con los cambios; al aprobarlo la propuesta queda edited_approved", async () => {
    routine = (await w.env.request("GET", `/api/routines/${routine.id}`, trainer())).data
    const org = await orgRow(w.env.deps, w.orgId)
    const day = routine.days[2] as (typeof routine.days)[number]
    const strong = day.exercises[0] as Ex
    const perRow = (e: Ex) => ({ done: e.sets, reps: e.id === strong.id ? e.repsMax : 1, kg: 40 })
    await session(2, 4, perRow)
    await session(2, 1, perRow)
    const [p] = await watchClient(w.env.deps, org, w.client.id, [easyCompletion])
    expect(p).toBeTruthy()
    const ed = await w.env.request("POST", `/api/ai/proposals/${p?.id}/edit`, trainer())
    expect(ed.status).toBe(201)
    expect(ed.data.thread).toMatchObject({ kind: "adjust_routine", proposalId: p?.id })
    const t = (await w.env.request("GET", `/api/ai/threads/${ed.data.thread.id}`, trainer())).data
    expect(t.version.cause).toBe("proposal")
    const ok = await w.env.request("POST", `/api/ai/threads/${t.id}/approve`, {
      ...trainer(),
      json: {
        version: 1,
        startDate: new Date().toISOString().slice(0, 10),
        clientNote: "",
        idempotencyKey: "editar-1",
      },
    })
    expect(ok.status).toBe(200)
    const [row] = await w.env.db
      .select()
      .from(proposals)
      .where(eq(proposals.id, p?.id as string))
    expect(row?.status).toBe("edited_approved")
  })

  it("dolor en un mensaje → propuesta pain_reported con prioridad de riesgo y la cita", async () => {
    await w.env.request("POST", `/api/threads/${w.client.id}/messages`, {
      token: w.client.token,
      org: w.orgId,
      json: { body: "me duele la rodilla cuando bajo" },
    })
    await w.env.deps.background.idle()
    const rows = await w.env.db
      .select()
      .from(proposals)
      .where(and(eq(proposals.clientId, w.client.id), eq(proposals.rule, "pain_reported")))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ priority: "risk", target: "rodilla", status: "pending" })
    expect(rows[0]?.evidence).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: "quote", text: "me duele la rodilla cuando bajo" })]),
    )
  })
})
