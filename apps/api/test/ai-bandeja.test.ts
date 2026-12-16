import { foodLogs, foods, messages, proposals, routineDays, routines, workouts } from "@easygym/db"
import { and, eq } from "drizzle-orm"
import { beforeAll, describe, expect, it } from "vitest"
import type { UserEvent } from "../src/realtime"
import { ALARM_REPLY } from "../src/services/ai-summaries"
import { daySummaryText } from "../src/services/inbox"
import { approvedPlan, type IaWorld, iaWorld } from "./setup-ia"

let w: IaWorld
const client = () => ({ token: w.client.token, org: w.orgId })
const trainer = () => ({ token: w.trainer.token, org: w.orgId })
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

beforeAll(async () => {
  w = await iaWorld("bj")
  await approvedPlan(w, "routine")
})

async function say(body: string) {
  const res = await w.env.request("POST", `/api/threads/${w.client.id}/messages`, { ...client(), json: { body } })
  await w.env.deps.background.idle()
  return res.data
}

async function checkin(date: string, weightKg: number, note?: string) {
  const form = new FormData()
  form.set("data", JSON.stringify({ date, weightKg, measurements: { waistCm: weightKg + 10 }, note }))
  const res = await w.env.request("POST", "/api/checkins", { ...client(), form })
  expect(res.status).toBe(201)
  await w.env.deps.background.idle()
  return res.data
}

describe("bandeja «Por aprobar» e Inicio (§6.4)", () => {
  it("trae saludo, resumen, propuestas, atención y el día; el cliente no entra", async () => {
    const res = await w.env.request("GET", "/api/ai/inbox", trainer())
    expect(res.status).toBe(200)
    expect(res.data.greeting).toMatchObject({ date: expect.any(String) })
    expect(res.data.summary).toMatchObject({ writtenBy: "plantilla", facts: { clients: 1 } })
    // La atención del resumen cuenta personas, como Inicio (aunque una tenga varias cosas).
    const people = new Set(res.data.attention.map((a: { client: { id: string } }) => a.client.id)).size
    expect(res.data.summary.facts.attention).toBe(people)
    expect(res.data.summary.text).toMatch(/1 cliente necesita tu atención/)
    expect(res.data.proposals).toEqual({ total: 0, items: [] })
    expect(res.data.hireRequests).toEqual([])
    expect(res.data.attention).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "no_workout", client: expect.objectContaining({ id: w.client.id }) }),
      ]),
    )
    expect(Array.isArray(res.data.day)).toBe(true)
    expect((await w.env.request("GET", "/api/ai/inbox", client())).status).toBe(403)
  })

  it("resumen del día: concuerda en singular y plural", () => {
    expect(daySummaryText({ training: 0, clients: 4, proposals: 2, attention: 1 })).toBe(
      "Hoy no hay sesiones planeadas entre tus 4 clientes. Tienes 2 propuestas por aprobar. 1 cliente necesita tu atención.",
    )
    expect(daySummaryText({ training: 1, clients: 3, proposals: 1, attention: 0 })).toBe(
      "Hoy entrena 1 de tus 3 clientes. Tienes 1 propuesta por aprobar.",
    )
    expect(daySummaryText({ training: 0, clients: 1, proposals: 0, attention: 2 })).toBe(
      "Hoy tu cliente no tiene sesión planeada. 2 clientes necesitan tu atención.",
    )
  })

  it("un pedido del cliente avisa en vivo al equipo con el evento inbox", async () => {
    const got: UserEvent[] = []
    const off = w.env.deps.realtime.subscribeUser(w.trainer.id, (e) => got.push(e))
    await w.env.request("POST", "/api/me/change-requests", {
      ...client(),
      json: { kind: "time", text: "hoy tengo 30 minutos" },
    })
    await w.env.deps.background.idle()
    off()
    expect(got).toEqual(expect.arrayContaining([{ type: "inbox", changed: ["proposals"] }]))
    const inbox = (await w.env.request("GET", "/api/ai/inbox", trainer())).data
    expect(inbox.proposals.total).toBe(1)
    expect(inbox.proposals.items[0]).toMatchObject({ kind: "change_request", priority: "client_waiting" })
  })
})

describe("«Necesitan atención» en la bandeja (§6.4)", () => {
  it("comidas sin registrar, check-in sin revisar y membresía por vencer; revisado o lejano, ya no", async () => {
    const x = await iaWorld("bjat", { env: w.env })
    await approvedPlan(x, "diet")
    const as = (who: { token: string }) => ({ token: who.token, org: x.orgId })
    const attention = async (who = x.nutri) =>
      (
        (await x.env.request("GET", "/api/ai/inbox", as(who))).data.attention as { kind: string; action: unknown }[]
      ).map((a) => a.kind)

    // Con dieta y sin registros de comida.
    expect(await attention()).toContain("no_food_log")

    // Un check-in sin revisar: lo ven quienes lo atienden, con la acción de revisarlo.
    const form = new FormData()
    form.set("data", JSON.stringify({ date: day(0), weightKg: 67, measurements: {} }))
    const ci = await x.env.request("POST", "/api/checkins", { ...as(x.client), form })
    expect(ci.status).toBe(201)
    await x.env.deps.background.idle()
    const pending = (await x.env.request("GET", "/api/ai/inbox", as(x.trainer))).data.attention.find(
      (a: { kind: string }) => a.kind === "checkin_pending",
    )
    expect(pending).toMatchObject({ action: { kind: "review_checkin", id: ci.data.id } })
    // La fecha se lee como persona («Check-in del 9 dic sin revisar»), no en ISO.
    const [, mm, dd] = day(0).split("-")
    const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]
    expect(pending.detail).toBe(`Check-in del ${Number(dd)} ${months[Number(mm) - 1]} sin revisar`)
    const review = await x.env.request("POST", `/api/checkins/${ci.data.id}/review`, {
      ...as(x.trainer),
      json: { comment: "Vas bien, sigue así." },
    })
    expect(review.status).toBe(200)
    expect(await attention(x.trainer)).not.toContain("checkin_pending")

    // La membresía vence en 3 días: aviso; en 10, todavía no.
    const ends = async (d: string) =>
      x.env.request("PATCH", `/api/clients/${x.client.id}`, { ...as(x.owner), json: { membershipEndsAt: d } })
    await ends(day(3))
    expect(await attention()).toContain("membership_expiring")
    await ends(day(10))
    expect(await attention()).not.toContain("membership_expiring")
  })
})

describe("«Por aprobar»: rutinas y dietas nuevas (§6.4)", () => {
  it("un borrador listo sin aprobar aparece para quien lo ve; al aprobarlo, sale; otro entrenador no lo ve", async () => {
    const x = await iaWorld("bjdr", { env: w.env })
    const other = await x.env.join(x.owner.token, x.orgId, "bjdr-otro@test.pe", "trainer")
    const as = (who: { token: string }) => ({ token: who.token, org: x.orgId })
    const drafts = async (who: { token: string }) => (await x.env.request("GET", "/api/ai/inbox", as(who))).data.drafts

    const res = await x.env.request("POST", "/api/ai/threads", {
      ...as(x.trainer),
      json: {
        kind: "routine",
        clientId: x.client.id,
        facts: [{ field: "injuries", label: "Lesiones", value: [], confidence: 1, saveToProfile: true }],
      },
    })
    expect(res.status).toBe(201)
    await x.env.deps.aiRuns.idle()
    const mine = await drafts(x.trainer)
    expect(mine.total).toBe(1)
    expect(mine.items[0]).toMatchObject({ id: res.data.id, kind: "routine", client: { id: x.client.id } })
    // La dueña ve a todos; otro entrenador sin ese cliente, no.
    expect((await drafts(x.owner)).total).toBe(1)
    expect((await drafts(other)).total).toBe(0)

    const t = (await x.env.request("GET", `/api/ai/threads/${res.data.id}`, as(x.trainer))).data
    const ok = await x.env.request("POST", `/api/ai/threads/${t.id}/approve`, {
      ...as(x.trainer),
      json: { version: t.version.number, startDate: day(0), clientNote: "", idempotencyKey: `k-${t.id}` },
    })
    expect(ok.status).toBe(200)
    expect((await drafts(x.trainer)).total).toBe(0)
  })
})

describe("estado en la lista de clientes (GET /api/clients)", () => {
  it("sin plan → atención → al día → propuesta, según quién mira; con filtro ?state=", async () => {
    const x = await iaWorld("bjst", { env: w.env })
    const as = (who: { token: string }) => ({ token: who.token, org: x.orgId })
    const row = async (who: { token: string }) => {
      const res = await x.env.request("GET", "/api/clients?status=active", as(who))
      const listed = res.data.find((r: { person: { id: string } }) => r.person.id === x.client.id)
      // La ficha (GET /api/clients/:id) dice lo mismo que la lista.
      const detail = (await x.env.request("GET", `/api/clients/${x.client.id}`, as(who))).data
      expect({ state: detail.state, stateDetail: detail.stateDetail }).toEqual({
        state: listed.state,
        stateDetail: listed.stateDetail,
      })
      return listed
    }

    // El entrenador no arma la dieta (tiene nutricionista): a él solo le falta la rutina. A la dueña, las dos.
    expect(await row(x.trainer)).toMatchObject({ state: "sin_plan", stateDetail: "No tiene rutina" })
    expect(await row(x.owner)).toMatchObject({ state: "sin_plan", stateDetail: "No tiene rutina ni dieta" })

    await approvedPlan(x, "routine")
    await approvedPlan(x, "diet")
    expect(await row(x.trainer)).toMatchObject({ state: "atencion", stateDetail: "No entrena hace 7 días o más" })

    const [rt] = await x.env.db
      .select()
      .from(routines)
      .where(and(eq(routines.clientId, x.client.id), eq(routines.active, true)))
    const [d1] = await x.env.db
      .select()
      .from(routineDays)
      .where(eq(routineDays.routineId, rt?.id as string))
    const at = new Date(Date.now() - 3_600_000)
    await x.env.db.insert(workouts).values({
      orgId: x.orgId,
      clientId: x.client.id,
      routineDayId: d1?.id as string,
      dayName: d1?.name as string,
      startedAt: at,
      finishedAt: new Date(at.getTime() + 1_800_000),
    })
    // Entrenó; falta que registre comidas.
    expect(await row(x.trainer)).toMatchObject({ state: "atencion", stateDetail: "No registra comidas hace 3 días" })
    const [food] = await x.env.db.select().from(foods).limit(1)
    await x.env.db.insert(foodLogs).values({
      orgId: x.orgId,
      clientId: x.client.id,
      date: day(0),
      mealName: "Almuerzo",
      foodId: food?.id as string,
      foodName: "Arroz",
      grams: 100,
      kcal: 130,
      proteinG: 3,
      carbsG: 28,
      fatG: 0,
    })
    expect(await row(x.trainer)).toMatchObject({ state: "al_dia", stateDetail: null })
    expect(await row(x.owner)).toMatchObject({ state: "al_dia", stateDetail: null })

    await x.env.db.insert(proposals).values({
      orgId: x.orgId,
      clientId: x.client.id,
      kind: "routine_adjust",
      source: "watcher",
      rule: "easy_completion",
      title: "Subir el peso en sentadilla",
      reason: "Lo completa fácil",
      planKind: "routine",
      planId: rt?.id as string,
      planVersion: 1,
      before: {},
      after: {},
      target: "t1",
      dedupeKey: "bjst-1",
      expiresAt: new Date(Date.now() + 7 * 86_400_000),
    })
    expect(await row(x.trainer)).toMatchObject({ state: "propuesta", stateDetail: "Subir el peso en sentadilla" })

    const only = await x.env.request("GET", "/api/clients?state=propuesta", as(x.trainer))
    expect(only.data.map((r: { person: { id: string } }) => r.person.id)).toEqual([x.client.id])
    expect(only.headers.get("X-Total-Count")).toBe("1")
    expect((await x.env.request("GET", "/api/clients?state=al_dia", as(x.trainer))).data).toEqual([])
    expect((await x.env.request("GET", "/api/clients?state=otro", as(x.trainer))).status).toBe(400)
  })
})

describe("respuesta sugerida (§11.1)", () => {
  it("solo con un mensaje del cliente sin responder; se guarda por mensaje", async () => {
    const m = await say("No podré ir mañana en la mañana, ¿puedo cambiar el horario?")
    const a = await w.env.request("GET", `/api/threads/${w.client.id}/suggestion`, trainer())
    expect(a.data).toMatchObject({ risk: "none", writtenBy: "plantilla", basedOn: { messageId: m.id } })
    expect(a.data.body).toMatch(/horario/)
    const b = await w.env.request("GET", `/api/threads/${w.client.id}/suggestion`, trainer())
    expect(b.data.id).toBe(a.data.id)
    const sent = await w.env.request("POST", `/api/threads/${w.client.id}/messages`, {
      ...trainer(),
      json: { body: a.data.body, suggestionId: a.data.id, suggestionEdited: false },
    })
    const [row] = await w.env.db.select().from(messages).where(eq(messages.id, sent.data.id))
    expect(row).toMatchObject({ suggestionId: a.data.id, suggestionEdited: false })
    expect((await w.env.request("GET", `/api/threads/${w.client.id}/suggestion`, trainer())).data).toBeNull()
    expect((await w.env.request("GET", `/api/threads/${w.client.id}/suggestion`, client())).status).toBe(403)
  })

  it("con dolor pide prudencia; con alarma va la plantilla médica", async () => {
    await say("me duele el hombro desde ayer")
    const pain = (await w.env.request("GET", `/api/threads/${w.client.id}/suggestion`, trainer())).data
    expect(pain.risk).toBe("pain")
    expect(pain.body).toMatch(/No fuerces esa zona/)
    await say("anoche me desmayé y tuve palpitaciones")
    const alarm = (await w.env.request("GET", `/api/threads/${w.client.id}/suggestion`, trainer())).data
    expect(alarm).toMatchObject({ risk: "alarm", body: ALARM_REPLY, writtenBy: "plantilla" })
  })
})

describe("resúmenes (§11.2 y §11.3)", () => {
  it("el check-in trae su resumen para el equipo, no para el cliente; se puede rehacer", async () => {
    await checkin(day(-14), 70)
    const ck = await checkin(day(0), 68.5, "Todo bien, con más energía")
    const staff = (await w.env.request("GET", `/api/checkins?clientId=${w.client.id}`, trainer())).data
    const mine = staff.find((x: { id: string }) => x.id === ck.id)
    expect(mine.aiSummary.text).toMatch(/bajó 1,5 kg/)
    // la fecha del check-in anterior va escrita («1 de diciembre»), nunca como 2026-12-01
    expect(mine.aiSummary.text).toMatch(/desde el \d{1,2} de [a-z]+\./)
    expect(mine.aiSummary.text).not.toMatch(/\d{4}-\d{2}-\d{2}/)
    expect(mine.aiSummary.text).toMatch(/Cintura 78,5 cm|Cintura 78.5 cm/)
    const own = (await w.env.request("GET", "/api/checkins", client())).data
    expect(own.find((x: { id: string }) => x.id === ck.id)).not.toHaveProperty("aiSummary")
    const again = await w.env.request("POST", `/api/checkins/${ck.id}/summary/refresh`, trainer())
    expect(again.data.text).toBe(mine.aiSummary.text)
  })

  it("resumen de progreso con los números del código", async () => {
    const res = await w.env.request("GET", `/api/clients/${w.client.id}/progress/summary?weeks=4`, trainer())
    expect(res.status).toBe(200)
    expect(res.data).toMatchObject({ weeks: 4, writtenBy: "plantilla", facts: { weightKg: 68.5, weightDeltaKg: -1.5 } })
    expect(res.data.text).toMatch(/bajó 1,5 kg/)
    expect(res.data.pendingProposalId).toEqual(expect.any(String))
  })
})
