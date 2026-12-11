import { changeRequests, notifications, proposals, riskSignals } from "@easygym/db"
import { and, eq } from "drizzle-orm"
import { beforeAll, describe, expect, it } from "vitest"
import { equipmentFromText, minutesFromText } from "../src/services/change-requests"
import { expireDue } from "../src/services/proposals"
import { approvedPlan, type IaWorld, iaWorld } from "./setup-ia"

let w: IaWorld
const client = () => ({ token: w.client.token, org: w.orgId })
const trainer = () => ({ token: w.trainer.token, org: w.orgId })

beforeAll(async () => {
  w = await iaWorld("pd")
  await approvedPlan(w, "routine")
})

async function ask(kind: string, text: string) {
  const res = await w.env.request("POST", "/api/me/change-requests", { ...client(), json: { kind, text } })
  await w.env.deps.background.idle()
  await w.env.deps.notifier.idle()
  return res
}

describe("lectura del texto (regla)", () => {
  it("equipo y minutos", () => {
    expect(equipmentFromText("No tengo barra, solo mancuernas")).toEqual({
      places: ["casa"],
      items: ["mancuernas"],
      stated: ["mancuernas"],
    })
    expect(equipmentFromText("la máquina está malograda").items).not.toContain("maquina")
    expect(equipmentFromText("la máquina está malograda").items).toContain("barra")
    expect(equipmentFromText("Estoy en casa con una banda")).toEqual({
      places: ["casa"],
      items: ["banda"],
      stated: ["banda"],
    })
    expect(equipmentFromText("Hoy entreno en casa, no tengo máquinas, solo mancuernas de 6 kg")).toMatchObject({
      items: ["mancuernas"],
      stated: ["mancuernas"],
    })
    expect(minutesFromText("hoy tengo 30 minutos")).toBe(30)
    expect(minutesFromText("solo media hora")).toBe(30)
  })
})

describe("pedido de cambio del cliente (§7)", () => {
  let reqId: string
  it("crea el pedido, avisa al profesional y el cliente no ve la alternativa (D1)", async () => {
    const res = await ask("equipment", "Hoy no tengo barra, solo mancuernas")
    expect(res.status).toBe(201)
    reqId = res.data.id
    expect(res.data).toMatchObject({
      kind: "equipment",
      status: "waiting",
      professional: { id: w.trainer.id, typicalResponseMinutes: null },
      decision: null,
    })
    const one = await w.env.request("GET", `/api/me/change-requests/${reqId}`, client())
    expect(Object.keys(one.data).sort()).toEqual(
      ["createdAt", "date", "decision", "id", "kind", "professional", "status", "text"].sort(),
    )
    const told = await w.env.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, w.trainer.id), eq(notifications.kind, "change_request_submitted")))
    expect(told).toHaveLength(1)
    const plan = await w.env.request("GET", "/api/me/plan", client())
    expect(plan.data.today.override).toBeNull()
    const props = (await w.env.request("GET", "/api/ai/proposals", trainer())).data
    const p = props.find(
      (x: { request: { text: string } | null }) => x.request?.text === "Hoy no tengo barra, solo mancuernas",
    )
    expect(p).toMatchObject({
      kind: "change_request",
      source: "client",
      priority: "client_waiting",
      appliesTo: { kind: "date" },
    })
    expect(props[0].id).toBe(p.id)
  })

  it("al aprobar: cambio solo por hoy, el cliente lo ve en Mi plan y entrena con esas filas", async () => {
    const props = (await w.env.request("GET", "/api/ai/proposals", trainer())).data
    const p = props.find((x: { request: unknown }) => x.request)
    const ok = await w.env.request("POST", `/api/ai/proposals/${p.id}/approve`, {
      ...trainer(),
      json: { clientNote: "Hoy con mancuernas, igual de bien.", idempotencyKey: "pedido-1" },
    })
    expect(ok.status).toBe(200)
    await w.env.deps.notifier.idle()
    const req = (await w.env.request("GET", `/api/me/change-requests/${reqId}`, client())).data
    expect(req).toMatchObject({
      status: "approved",
      decision: { by: { id: w.trainer.id }, note: "Hoy con mancuernas, igual de bien." },
    })
    const plan = (await w.env.request("GET", "/api/me/plan", client())).data
    expect(plan.today.override.rows.length).toBeGreaterThan(0)
    for (const r of plan.today.override.rows) {
      expect(r.rowId).toMatch(/^ovr_/)
      expect(r.exercise.equipment).not.toBe("barra")
    }
    const started = await w.env.request("POST", "/api/workouts", {
      ...client(),
      json: { routineDayId: plan.today.routineDayId },
    })
    expect(started.status).toBe(201)
    expect(started.data.sets.every((s: { routineExerciseId: string }) => s.routineExerciseId.startsWith("ovr_"))).toBe(
      true,
    )
    const decided = await w.env.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, w.client.id), eq(notifications.kind, "change_request_decided")))
    expect(decided.at(-1)?.body).toBe("Hoy con mancuernas, igual de bien.")
  })

  it("dolor en el texto: pasa a pain, con prioridad de riesgo, y nunca se aplica solo", async () => {
    await w.env.request("PATCH", "/api/orgs/current", {
      token: w.owner.token,
      org: w.orgId,
      json: { autoApproveEquipmentSwaps: true },
    })
    const res = await ask("other", "me duele la rodilla, ¿qué hago hoy?")
    expect(res.data).toMatchObject({ kind: "pain", status: "waiting" })
    const [p] = await w.env.db.select().from(proposals).where(eq(proposals.requestId, res.data.id))
    expect(p).toMatchObject({ priority: "risk", status: "pending" })
    await w.env.request("POST", `/api/me/change-requests/${res.data.id}/cancel`, client())
  })

  it("D6: con el interruptor, un cambio simple de equipo se aplica solo y el profesional lo ve", async () => {
    // Sin la señal de dolor de la prueba anterior.
    await w.env.db.update(riskSignals).set({ closedAt: new Date() }).where(eq(riskSignals.userId, w.client.id))
    // El día que toca: para cada patrón con barra, un ejercicio propio con banda que lo reemplace.
    const plan = (await w.env.request("GET", "/api/me/plan", client())).data
    const day = plan.routine.days.find((d: { id: string }) => d.id === plan.today.routineDayId)
    const draftDay = (
      await w.env.request("POST", "/api/ai/threads", {
        ...trainer(),
        json: { kind: "adjust_routine", clientId: w.client.id },
      })
    ).data
    const t = (await w.env.request("GET", `/api/ai/threads/${draftDay.id}`, trainer())).data
    const rows = t.version.content.days.find((d: { key: string }) => d.key === day.id).rows as {
      exercise: { equipment: string; pattern: string; primaryMuscle: string }
    }[]
    const equip = rows[0]?.exercise.equipment as string
    for (const [i, r] of rows.filter((x) => x.exercise.equipment === equip).entries())
      await w.env.request("POST", "/api/exercises", {
        ...trainer(),
        json: {
          name: `Variante con banda ${i + 1}`,
          primaryMuscle: r.exercise.primaryMuscle,
          equipment: equip === "banda" ? "mancuernas" : "banda",
          level: "principiante",
          safety: { pattern: r.exercise.pattern, jointLoad: {}, impact: false, timed: false, stance: "de_pie" },
        },
      })
    const word =
      {
        barra: "barra",
        mancuernas: "mancuernas",
        maquina: "máquina",
        polea: "polea",
        kettlebell: "kettlebell",
        banda: "banda",
        banco: "banco",
      }[equip] ?? equip
    const res = await ask("equipment", `hoy no tengo ${word}`)
    const [p] = await w.env.db.select().from(proposals).where(eq(proposals.requestId, res.data.id))
    expect(p?.status).toBe("auto_applied")
    expect((p?.changes as { op: string }[]).every((c) => c.op === "replace")).toBe(true)
    expect(res.data.status).toBe("approved")
    const n = await w.env.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, w.trainer.id), eq(notifications.kind, "plan_auto_adjusted")))
    expect(n).toHaveLength(1)
    const today = (await w.env.request("GET", "/api/me/plan", client())).data.today
    expect(today.override.rows.every((r: { exercise: { equipment: string } }) => r.exercise.equipment !== equip)).toBe(
      true,
    )
  })

  it("máximo 3 abiertos → 429; vencen al pasar el día con «Hoy sigue tu plan normal»", async () => {
    await w.env.request("PATCH", "/api/orgs/current", {
      token: w.owner.token,
      org: w.orgId,
      json: { autoApproveEquipmentSwaps: false },
    })
    const open = await w.env.db.select().from(changeRequests).where(eq(changeRequests.clientId, w.client.id))
    let n = open.filter((r) => r.status === "waiting").length
    while (n < 3) {
      expect((await ask("time", "hoy tengo 30 minutos")).status).toBe(201)
      n++
    }
    expect((await ask("other", "otra cosa")).status).toBe(429)
    const realNow = w.env.deps.now
    w.env.deps.now = () => new Date(Date.now() + 2 * 86_400_000)
    try {
      expect(await expireDue(w.env.deps)).toBeGreaterThan(0)
    } finally {
      w.env.deps.now = realNow
    }
    await w.env.deps.notifier.idle()
    const left = await w.env.db
      .select()
      .from(changeRequests)
      .where(and(eq(changeRequests.clientId, w.client.id), eq(changeRequests.status, "waiting")))
    expect(left).toEqual([])
    const told = await w.env.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, w.client.id), eq(notifications.kind, "change_request_decided")))
    expect(told.some((x) => x.body === "Hoy sigue tu plan normal.")).toBe(true)
  })

  it("el equipo no usa los endpoints del cliente", async () => {
    const res = await w.env.request("POST", "/api/me/change-requests", {
      ...trainer(),
      json: { kind: "other", text: "x" },
    })
    expect(res.status).toBe(403)
  })
})
