import { aiCache, changeRequests, notifications, proposals, riskSignals } from "@easygym/db"
import { and, eq } from "drizzle-orm"
import { beforeAll, describe, expect, it } from "vitest"
import { dietToInput } from "../src/services/diets"
import { dietDraftOf } from "../src/services/plan-draft"
import { expireDue, orgRow } from "../src/services/proposals"
import {
  adherenceLow,
  type ClientData,
  foodOffPlan,
  loadClientData,
  loadStall,
  type Session,
  watchClient,
  weightRules,
} from "../src/services/watcher"
import { approvedPlan, type IaWorld, iaWorld } from "./setup-ia"

let w: IaWorld
let data: ClientData
const client = () => ({ token: w.client.token, org: w.orgId })
const trainer = () => ({ token: w.trainer.token, org: w.orgId })
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

beforeAll(async () => {
  w = await iaWorld("rv")
  // Sin rutina todavía: un pedido de cambio no tiene sobre qué armarse.
  // …pero si lo que escribe es una alarma, el equipo se entera igual.
  const none = await w.env.request("POST", "/api/me/change-requests", {
    ...client(),
    json: { kind: "other", text: "hoy me desmayé en la ducha" },
  })
  expect(none.status).toBe(400)
  await w.env.deps.notifier.idle()
  const flag = await w.env.db
    .select()
    .from(notifications)
    .where(and(eq(notifications.userId, w.trainer.id), eq(notifications.kind, "risk_flag")))
  expect(flag).toHaveLength(1)
  await approvedPlan(w, "routine")
  await approvedPlan(w, "diet")
  data = (await loadClientData(w.env.deps, await orgRow(w.env.deps, w.orgId), w.client.id)) as ClientData
})

describe("reglas del vigilante con datos sembrados", () => {
  it("load_stall: 3 semanas seguidas con el mismo mejor peso y todas las series", () => {
    const d0 = data.routine?.draft.days[0]
    const row = d0?.rows[0]
    if (!d0 || !row) throw new Error("sin rutina")
    const sessions: Session[] = [0, 7, 14].map((ago, i) => ({
      id: `s${i}`,
      date: day(-ago - 1),
      dayId: d0.key,
      sets: Array.from({ length: row.sets }, () => ({ rowId: row.rowId, done: true, reps: 8, weightKg: 40 })),
    }))
    const out = loadStall({ ...data, today: day(0), sessions })
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({
      rule: "load_stall",
      target: row.rowId,
      evidence: [{ type: "load_stall", weeks: 3, topSet: { weightKg: 40, reps: 8 } }],
    })
    // Con una semana con más peso, no.
    sessions[0]?.sets.forEach((s) => {
      s.weightKg = 42.5
    })
    expect(loadStall({ ...data, today: day(0), sessions })).toEqual([])
  })

  it("adherence_low: menos de la mitad de las sesiones en 2 semanas → menos días", () => {
    const days = data.routine?.draft.days.length ?? 0
    const out = adherenceLow({ ...data, today: day(0), routineSince: day(-30), sessions: [] })
    expect(out[0]).toMatchObject({
      rule: "adherence_low",
      evidence: [{ type: "adherence", planned: days * 2, done: 0 }],
    })
    expect(adherenceLow({ ...data, today: day(0), routineSince: day(-5), sessions: [] })).toEqual([])
  })

  it("weight_fast y weight_flat: kcal con el mismo motor del chat (piso y proteína)", () => {
    const target = data.diet?.draft.targets.kcal as number
    const fast = weightRules({
      ...data,
      today: day(0),
      weights: [
        { date: day(-14), kg: 70 },
        { date: day(0), kg: 67.6 },
      ],
    })
    expect(fast[0]).toMatchObject({ rule: "weight_fast", priority: "risk" })
    const up = fast[0]?.after as { targets: { kcal: number; proteinG: number }; totals: { kcal: number } }
    expect(up.targets.kcal).toBe(Math.round((target + 150) / 50) * 50)
    // Las porciones se resolvieron otra vez: el total del día se movió con la meta.
    expect(up.totals.kcal).toBeGreaterThan((data.diet?.draft.totals.kcal as number) + 50)
    expect(Math.abs(up.targets.proteinG - (data.diet?.draft.targets.proteinG as number))).toBeLessThanOrEqual(15)
    const flat = weightRules({
      ...data,
      today: day(0),
      goal: "bajar_grasa",
      weights: [
        { date: day(-21), kg: 70 },
        { date: day(-10), kg: 70.05 },
        { date: day(0), kg: 70 },
      ],
      foodDays: Array.from({ length: 20 }, (_, i) => ({ date: day(-i), kcal: target })),
    })
    expect(flat[0]).toMatchObject({ rule: "weight_flat", target: "kcal" })
    const after = flat[0]?.after as { targets: { kcal: number; proteinG: number } }
    expect(after.targets.kcal).toBeLessThan(target)
    expect(after.targets.kcal).toBeGreaterThanOrEqual(1200)
    // El peso quieto pero la cintura bajando: recomposición, el plan funciona y no se recorta.
    const flatInput = {
      ...data,
      today: day(0),
      goal: "bajar_grasa" as const,
      weights: [
        { date: day(-21), kg: 70 },
        { date: day(-10), kg: 70.05 },
        { date: day(0), kg: 70 },
      ],
      foodDays: Array.from({ length: 20 }, (_, i) => ({ date: day(-i), kcal: target })),
    }
    const waists = (cm: number) => [
      { date: day(-21), cm: 84 },
      { date: day(0), cm },
    ]
    expect(weightRules({ ...flatInput, waists: waists(82.5) })).toEqual([])
    // Medio centímetro no alcanza: puede ser cómo se midió.
    expect(weightRules({ ...flatInput, waists: waists(83.5) })[0]).toMatchObject({ rule: "weight_flat" })
  })

  it("food_off_plan: registra 5 de 7 días lejos de la meta → acerca la meta, como mucho 150 kcal", () => {
    const target = data.diet?.draft.targets.kcal as number
    const out = foodOffPlan({
      ...data,
      today: day(0),
      foodDays: Array.from({ length: 5 }, (_, i) => ({ date: day(-i), kcal: target * 1.5 })),
    })
    expect(out[0]).toMatchObject({ rule: "food_off_plan", evidence: [{ type: "food_logs", loggedDays: 5 }] })
    const kcal = (out[0]?.after as { targets: { kcal: number } }).targets.kcal
    expect(kcal - target).toBeGreaterThan(0)
    expect(kcal - target).toBeLessThanOrEqual(150)
  })

  it("weight_fast abre la señal perdida_rapida", async () => {
    const org = await orgRow(w.env.deps, w.orgId)
    const form = (date: string, weightKg: number) => {
      const f = new FormData()
      f.set("data", JSON.stringify({ date, weightKg }))
      return f
    }
    await w.env.request("POST", "/api/checkins", { ...client(), form: form(day(-14), 70) })
    await w.env.request("POST", "/api/checkins", { ...client(), form: form(day(0), 67.6) })
    await w.env.deps.background.idle()
    await watchClient(w.env.deps, org, w.client.id, [weightRules])
    const open = await w.env.db
      .select()
      .from(riskSignals)
      .where(and(eq(riskSignals.userId, w.client.id), eq(riskSignals.kind, "perdida_rapida")))
    expect(open).toHaveLength(1)
  })

  it("la nota del check-in: con dolor abre la señal y la propuesta pain_reported, citando la nota", async () => {
    const f = new FormData()
    const note = "esta semana me duele la rodilla al bajar escaleras"
    f.set("data", JSON.stringify({ date: day(-3), weightKg: 68.4, note }))
    const ck = await w.env.request("POST", "/api/checkins", { ...client(), form: f })
    expect(ck.status).toBe(201)
    await w.env.deps.background.idle()
    const signals = await w.env.db
      .select()
      .from(riskSignals)
      .where(and(eq(riskSignals.userId, w.client.id), eq(riskSignals.sourceRefId, ck.data.id)))
    expect(signals).toEqual([expect.objectContaining({ kind: "dolor", joint: "rodilla", sourceType: "checkin" })])
    const rows = await w.env.db
      .select()
      .from(proposals)
      .where(and(eq(proposals.clientId, w.client.id), eq(proposals.rule, "pain_reported")))
    expect(rows).toEqual([expect.objectContaining({ priority: "risk", target: "rodilla", status: "pending" })])
    expect(rows[0]?.evidence).toEqual(expect.arrayContaining([expect.objectContaining({ type: "quote", text: note })]))
  })
})

describe("arreglos de la revisión", () => {
  it("editar una propuesta de un día y aprobar el hilo deja el cambio solo por hoy", async () => {
    const req = await w.env.request("POST", "/api/me/change-requests", {
      ...client(),
      json: { kind: "time", text: "hoy tengo 20 minutos" },
    })
    await w.env.deps.background.idle()
    const [p] = await w.env.db.select().from(proposals).where(eq(proposals.requestId, req.data.id))
    const before = (await w.env.request("GET", `/api/routines/${p?.planId}`, trainer())).data
    const ed = await w.env.request("POST", `/api/ai/proposals/${p?.id}/edit`, trainer())
    const ok = await w.env.request("POST", `/api/ai/threads/${ed.data.thread.id}/approve`, {
      ...trainer(),
      json: { version: 1, startDate: day(0), clientNote: "Hoy corto.", idempotencyKey: "edit-one-day" },
    })
    expect(ok.status).toBe(200)
    const after = (await w.env.request("GET", `/api/routines/${p?.planId}`, trainer())).data
    expect(after.version).toBe(before.version)
    const today = (await w.env.request("GET", "/api/me/plan", client())).data.today
    expect(today.override).not.toBeNull()
    const [r] = await w.env.db.select().from(changeRequests).where(eq(changeRequests.id, req.data.id))
    expect(r).toMatchObject({ status: "approved", decisionNote: "Hoy corto." })
    await w.env.deps.notifier.idle()
    const told = await w.env.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, w.client.id), eq(notifications.kind, "change_request_decided")))
    expect(told.at(-1)?.body).toBe("Hoy corto.")
  })

  it("editar la rutina a mano sube la versión y deja superado lo pendiente", async () => {
    const org = await orgRow(w.env.deps, w.orgId)
    const r = (await w.env.request("GET", "/api/me/plan", client())).data.routine
    const [pending] = await w.env.db
      .insert(proposals)
      .values({
        orgId: w.orgId,
        clientId: w.client.id,
        kind: "routine_adjust",
        source: "watcher",
        rule: "prueba",
        target: "x",
        dedupeKey: "prueba-manual",
        title: "Prueba",
        reason: "Prueba",
        planKind: "routine",
        planId: r.id,
        planVersion: r.version,
        before: {},
        after: {},
        expiresAt: new Date(Date.now() + 86_400_000),
      })
      .returning()
    const full = (await w.env.request("GET", `/api/routines/${r.id}`, trainer())).data
    const put = await w.env.request("PUT", `/api/routines/${r.id}`, {
      ...trainer(),
      json: {
        name: `${full.name} (editada)`,
        isTemplate: false,
        days: full.days.map((d: { name: string; exercises: Record<string, unknown>[] }) => ({
          name: d.name,
          exercises: d.exercises.map((e) => ({
            exerciseId: (e.exercise as { id: string }).id,
            sets: e.sets,
            repsMin: e.repsMin,
            repsMax: e.repsMax,
            restSeconds: e.restSeconds,
            durationS: e.durationS,
          })),
        })),
      },
    })
    expect(put.status, JSON.stringify(put.data)).toBe(200)
    expect((await w.env.request("GET", `/api/routines/${r.id}`, trainer())).data.version).toBe(r.version + 1)
    const [now] = await w.env.db
      .select()
      .from(proposals)
      .where(eq(proposals.id, pending?.id as string))
    expect(now?.status).toBe("superseded")
    expect(org.id).toBe(w.orgId)
  })

  it("rehacer toda la rutina en un ajuste conserva los ids de los días", async () => {
    const r = (await w.env.request("GET", "/api/me/plan", client())).data.routine
    const t = await w.env.request("POST", "/api/ai/threads", {
      ...trainer(),
      json: { kind: "adjust_routine", clientId: w.client.id },
    })
    const detail = (await w.env.request("GET", `/api/ai/threads/${t.data.id}`, trainer())).data
    const regen = await w.env.request("POST", `/api/ai/drafts/${detail.version.draftId}/regenerate`, {
      ...trainer(),
      json: { scope: "all" },
    })
    expect(regen.status).toBe(202)
    await w.env.deps.aiRuns.idle()
    const v = (await w.env.request("GET", `/api/ai/threads/${t.data.id}`, trainer())).data.version
    const ok = await w.env.request("POST", `/api/ai/threads/${t.data.id}/approve`, {
      ...trainer(),
      json: { version: v.number, startDate: day(0), clientNote: "", idempotencyKey: "rehacer-todo" },
    })
    expect(ok.status).toBe(200)
    const after = (await w.env.request("GET", `/api/routines/${r.id}`, trainer())).data
    const keep = Math.min(after.days.length, r.days.length)
    expect(after.days.slice(0, keep).map((d: { id: string }) => d.id)).toEqual(
      r.days.slice(0, keep).map((d: { id: string }) => d.id),
    )
  })

  it("un pedido con alarma: sin alternativa, el profesional lo cierra con nota y nunca dice «plan normal»", async () => {
    await w.env.db.update(changeRequests).set({ status: "canceled" }).where(eq(changeRequests.clientId, w.client.id))
    const req = await w.env.request("POST", "/api/me/change-requests", {
      ...client(),
      json: { kind: "other", text: "ayer me desmayé y tuve palpitaciones" },
    })
    await w.env.deps.background.idle()
    const [p] = await w.env.db.select().from(proposals).where(eq(proposals.requestId, req.data.id))
    expect(p?.status).toBe("blocked_risk")
    expect(p?.changes).toEqual([])
    const inbox = (await w.env.request("GET", "/api/ai/inbox", trainer())).data
    expect(inbox.proposals.items[0]).toMatchObject({ id: p?.id, status: "blocked_risk", priority: "risk" })
    const approve = await w.env.request("POST", `/api/ai/proposals/${p?.id}/approve`, {
      ...trainer(),
      json: { idempotencyKey: "alarma-1" },
    })
    expect(approve.status).toBe(409)
    // Al vencer: sin «Hoy sigue tu plan normal».
    const realNow = w.env.deps.now
    w.env.deps.now = () => new Date(Date.now() + 2 * 86_400_000)
    try {
      await expireDue(w.env.deps)
    } finally {
      w.env.deps.now = realNow
    }
    await w.env.deps.notifier.idle()
    const told = await w.env.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, w.client.id), eq(notifications.kind, "change_request_decided")))
    expect(told.some((n) => n.data.requestId === req.data.id)).toBe(false)
    const closed = await w.env.request("POST", `/api/ai/proposals/${p?.id}/discard`, {
      ...trainer(),
      json: { reason: "otro", note: "Te llamo ahora." },
    })
    expect(closed.data.status).toBe("discarded")
  })

  it("la sugerencia de un mensaje con alarma es la plantilla médica aunque la detección de fondo no haya terminado", async () => {
    const sent = await w.env.request("POST", `/api/threads/${w.client.id}/messages`, {
      ...client(),
      json: { body: "siento opresión torácica y me desmayé" },
    })
    // Como si la detección de fondo no hubiera llegado todavía.
    await w.env.deps.background.idle()
    await w.env.db.delete(aiCache).where(eq(aiCache.key, `pain:message:${sent.data.id}`))
    const s = (await w.env.request("GET", `/api/threads/${w.client.id}/suggestion`, trainer())).data
    expect(s.risk).toBe("alarm")
    await w.env.deps.background.idle()
  })
  it("una propuesta de un día que ya venció no se aplica por la puerta del hilo", async () => {
    await w.env.db.update(changeRequests).set({ status: "canceled" }).where(eq(changeRequests.clientId, w.client.id))
    const req = await w.env.request("POST", "/api/me/change-requests", {
      ...client(),
      json: { kind: "time", text: "hoy solo tengo 25 minutos" },
    })
    await w.env.deps.background.idle()
    const [p] = await w.env.db.select().from(proposals).where(eq(proposals.requestId, req.data.id))
    const before = (await w.env.request("GET", `/api/routines/${p?.planId}`, trainer())).data
    const ed = await w.env.request("POST", `/api/ai/proposals/${p?.id}/edit`, trainer())
    await w.env.db
      .update(proposals)
      .set({ status: "expired" })
      .where(eq(proposals.id, p?.id as string))
    const res = await w.env.request("POST", `/api/ai/threads/${ed.data.thread.id}/approve`, {
      ...trainer(),
      json: { version: 1, startDate: day(0), clientNote: "", idempotencyKey: "vencida-1" },
    })
    expect(res.status).toBe(409)
    expect(res.data.error.details.reason).toBe("EXPIRED")
    expect((await w.env.request("GET", `/api/routines/${p?.planId}`, trainer())).data.version).toBe(before.version)
  })

  it("un pedido que espera se vuelve a armar si la rutina cambia a mano", async () => {
    await w.env.db.update(changeRequests).set({ status: "canceled" }).where(eq(changeRequests.clientId, w.client.id))
    const req = await w.env.request("POST", "/api/me/change-requests", {
      ...client(),
      json: { kind: "time", text: "hoy tengo media hora" },
    })
    await w.env.deps.background.idle()
    const [first] = await w.env.db.select().from(proposals).where(eq(proposals.requestId, req.data.id))
    const full = (await w.env.request("GET", `/api/routines/${first?.planId}`, trainer())).data
    const put = await w.env.request("PUT", `/api/routines/${full.id}`, {
      ...trainer(),
      json: {
        name: full.name,
        isTemplate: false,
        days: full.days.map((d: { name: string; exercises: Record<string, unknown>[] }) => ({
          name: d.name,
          exercises: d.exercises.map((e) => ({
            exerciseId: (e.exercise as { id: string }).id,
            sets: e.sets,
            repsMin: e.repsMin,
            repsMax: e.repsMax,
            restSeconds: e.restSeconds,
            durationS: e.durationS,
          })),
        })),
      },
    })
    expect(put.status).toBe(200)
    await w.env.deps.background.idle()
    const all = await w.env.db.select().from(proposals).where(eq(proposals.requestId, req.data.id))
    expect(all.find((x) => x.id === first?.id)?.status).toBe("superseded")
    const fresh = all.find((x) => x.status === "pending")
    expect(fresh?.planVersion).toBe(full.version + 1)
    const [r] = await w.env.db.select().from(changeRequests).where(eq(changeRequests.id, req.data.id))
    expect(r).toMatchObject({ status: "waiting", proposalId: fresh?.id })
  })

  it("una dieta de la IA se puede editar a mano y sigue leyéndose como borrador", async () => {
    const d = (await w.env.request("GET", "/api/me/plan", client())).data.diet
    const full = (await w.env.request("GET", `/api/diets/${d.id}`, { token: w.nutri.token, org: w.orgId })).data
    const put = await w.env.request("PUT", `/api/diets/${d.id}`, {
      token: w.nutri.token,
      org: w.orgId,
      json: dietToInput(full),
    })
    expect(put.status, JSON.stringify(put.data)).toBe(200)
    const after = (await w.env.request("GET", `/api/diets/${d.id}`, { token: w.nutri.token, org: w.orgId })).data
    expect(after.version).toBe(full.version + 1)
    expect(await dietDraftOf(w.env.db, w.orgId, d.id)).not.toBeNull()
  })
})
