// Cuatro arreglos que vio la app con datos reales: la fila sola de un ajuste, la nota de un ajuste, los avisos que no
// son del cambio y la ficha del ejercicio para el cliente.
import { exercises, routineDays, routineExercises } from "@easygym/db"
import { onlyNewWarnings } from "@easygym/shared/ai/safety"
import type { SafetyWarning } from "@easygym/shared/api-ia-types"
import { and, eq, isNull } from "drizzle-orm"
import { beforeAll, describe, expect, it } from "vitest"
import { approvedPlan, type IaWorld, iaWorld } from "./setup-ia"

let w: IaWorld
let routine: { id: string; days: { id: string; exercises: { id: string; sets: number; exerciseId?: string }[] }[] }
const as = () => ({ token: w.trainer.token, org: w.orgId })
const today = () => new Date().toISOString().slice(0, 10)

beforeAll(async () => {
  w = await iaWorld("ar")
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

async function thread(id: string) {
  return (await w.env.request("GET", `/api/ai/threads/${id}`, as())).data
}

async function say(id: string, text: string) {
  const res = await w.env.request("POST", `/api/ai/threads/${id}/messages`, { ...as(), json: { body: text } })
  expect(res.status).toBeLessThan(300)
  await w.env.deps.aiRuns.idle()
  return thread(id)
}

type Row = { rowId: string; sets: number; exercise: { name: string } }

describe("ajustes", () => {
  it("«déjalo igual pero con 4 series» va a la única fila que cambió, sin preguntar cuál", async () => {
    const t = await adjustThread()
    const row = t.version.content.days[0].rows[1] as Row
    const patched = await w.env.request("PATCH", `/api/ai/drafts/${t.version.draftId}/rows/${row.rowId}`, {
      ...as(),
      headers: { "if-match": "1" },
      json: { sets: row.sets === 2 ? 3 : 2 },
    })
    expect(patched.status).toBe(200)
    const after = await say(t.id, "déjalo igual pero con 4 series")
    expect(after.version.number).toBe(3)
    const rows = after.version.content.days[0].rows as Row[]
    expect(rows.find((r) => r.rowId === row.rowId)?.sets).toBe(4)
    const last = after.messages.at(-1)
    expect(last.body).not.toMatch(/¿Sobre qué ejercicio/)
  })

  it("la nota al cliente de un ajuste cuenta el cambio, no presenta un plan nuevo", async () => {
    const t = await adjustThread()
    const row = t.version.content.days[0].rows[0] as Row
    await w.env.request("PATCH", `/api/ai/drafts/${t.version.draftId}/rows/${row.rowId}`, {
      ...as(),
      headers: { "if-match": "1" },
      json: { sets: 5 },
    })
    const note = await w.env.request("POST", `/api/ai/threads/${t.id}/client-note`, as())
    expect(note.status).toBe(200)
    expect(note.data.text).toMatch(/^Hola \S+, ajusté tu rutina: dejé /)
    expect(note.data.text).toContain("5 series")
    expect(note.data.text).not.toMatch(/te dejo tu rutina|días por semana/)
    // Sin cambios todavía: lo dice así.
    const t2 = await adjustThread()
    const same = await w.env.request("POST", `/api/ai/threads/${t2.id}/client-note`, as())
    expect(same.data.text).toMatch(/la dejamos como está/)
  })

  it("los avisos de filas que no cambian no aparecen ni hay que aceptarlos", async () => {
    // Una fila del plan pasa a un ejercicio avanzado: el plan aprobado ya tiene ese aviso LEVEL.
    const first = routine.days[0]?.exercises[0]
    const [hard] = await w.env.db
      .select()
      .from(exercises)
      .where(and(isNull(exercises.orgId), eq(exercises.level, "avanzado")))
      .limit(1)
    const advanced =
      hard ??
      (
        await w.env.db
          .insert(exercises)
          .values({
            orgId: w.orgId,
            name: "Dominada lastrada del estudio",
            primaryMuscle: "espalda",
            equipment: "otro",
            level: "avanzado",
            pattern: "traccion_vertical",
            jointLoad: {},
            impact: false,
            timed: false,
            stance: "apoyado",
          })
          .returning()
      )[0]
    await w.env.db
      .update(routineExercises)
      .set({ exerciseId: (advanced as { id: string }).id })
      .where(eq(routineExercises.id, first?.id as string))
    const t = await adjustThread()
    const other = t.version.content.days[0].rows[1] as Row
    const patched = await w.env.request("PATCH", `/api/ai/drafts/${t.version.draftId}/rows/${other.rowId}`, {
      ...as(),
      headers: { "if-match": "1" },
      json: { sets: 4 },
    })
    expect(patched.status).toBe(200)
    const now = await thread(t.id)
    const levels = (now.version.warnings as SafetyWarning[]).filter((x) => x.code === "LEVEL")
    expect(levels).toEqual([])
    const ok = await w.env.request("POST", `/api/ai/threads/${t.id}/approve`, {
      ...as(),
      json: { version: 2, startDate: today(), clientNote: "", idempotencyKey: `arr-${t.id}` },
    })
    expect(ok.status).toBe(200)
  })

  it("onlyNewWarnings: quita lo que ya estaba en la misma fila; deja bloqueos y PAIN_REVIEW", () => {
    const wr = (code: string, rowId: string | null, severity: "warn" | "block" = "warn") =>
      ({ code, rowId, severity, overridable: true, message: code, facts: {} }) as SafetyWarning
    const base = [wr("LEVEL", "a"), wr("ALLERGEN", "b", "block"), wr("PAIN_REVIEW", "c")]
    const now = [
      wr("LEVEL", "a"),
      wr("LEVEL", "d"),
      wr("ALLERGEN", "b", "block"),
      wr("PAIN_REVIEW", "c"),
      wr("SESSION_LONG", null),
    ]
    expect(onlyNewWarnings(now, base).map((x) => `${x.code}:${x.rowId}`)).toEqual([
      "LEVEL:d",
      "ALLERGEN:b",
      "PAIN_REVIEW:c",
      "SESSION_LONG:null",
    ])
  })
})

describe("ficha del ejercicio", () => {
  it("el cliente puede abrir un ejercicio de su plan (y del catálogo); uno de otro espacio no", async () => {
    const [inPlan] = await w.env.db
      .select({ id: routineExercises.exerciseId })
      .from(routineExercises)
      .innerJoin(routineDays, eq(routineDays.id, routineExercises.dayId))
      .where(eq(routineDays.routineId, routine.id))
    const exId = inPlan?.id as string
    const res = await w.env.request("GET", `/api/exercises/${exId}`, { token: w.client.token, org: w.orgId })
    expect(res.status).toBe(200)
    expect(res.data).toMatchObject({ id: exId })
    expect(res.data.name).toBeTruthy()
    expect(res.data.primaryMuscle).toBeTruthy()
    const other = await iaWorld("ar2", { env: w.env })
    const [own] = await w.env.db
      .insert(exercises)
      .values({
        orgId: other.orgId,
        name: "Ejercicio del otro gym",
        primaryMuscle: "pecho",
        equipment: "maquina",
        level: "principiante",
      })
      .returning()
    const hidden = await w.env.request("GET", `/api/exercises/${own?.id}`, { token: w.client.token, org: w.orgId })
    expect(hidden.status).toBe(404)
    expect(
      (await w.env.request("GET", "/api/exercises/no-existe", { token: w.client.token, org: w.orgId })).status,
    ).toBe(404)
  })
})
