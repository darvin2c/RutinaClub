// Entrenador IA del usuario directo (docs/API-IA.md §8): plan inicial, chat por intención, riesgo y límites.
import {
  aiRuns,
  clientInjuries,
  clients,
  diets,
  exercises,
  orgs,
  planOverrides,
  proposals,
  riskSignals,
  routines,
  workouts,
} from "@easygym/db"
import { type Decider, SimulatedDecider } from "@easygym/shared/ai/decider"
import type { DietDraft, RoutineDraft } from "@easygym/shared/api-ia-types"
import { and, eq, inArray } from "drizzle-orm"
import { beforeAll, describe, expect, it } from "vitest"
import { coachApply } from "../src/services/coach"
import { withinDirectLimits } from "../src/services/coach-limits"
import { planDraftOf } from "../src/services/plan-draft"
import { orgRow } from "../src/services/proposals"
import { planAuthor } from "../src/services/routines"
import { watchClient, weightRules } from "../src/services/watcher"
import { createTestEnv, type TestEnv } from "./helpers"

const NO_PARQ = {
  heart: false,
  chestPain: false,
  dizziness: false,
  bloodPressure: false,
  joints: false,
  pregnancy: false,
}
// Lunes 14 de diciembre de 2026, 10:00 en Lima: la rutina de 3 días va lunes, miércoles y viernes.
const MONDAY = new Date("2026-12-14T15:00:00Z")
const DAY = 86_400_000

let env: TestEnv
type Direct = { token: string; id: string; org: string }
let andrea: Direct

async function direct(email: string, name: string, parq = NO_PARQ): Promise<Direct> {
  const p = await env.signUp(email, name)
  const res = await env.request("POST", "/api/onboarding/direct", {
    token: p.token,
    json: {
      profile: {
        goal: "bajar_grasa",
        level: "principiante",
        equipment: { places: ["casa"], items: ["mancuernas", "banda"], notes: null },
        daysPerWeek: 3,
        sessionMinutes: 45,
        activity: "de_pie",
        allergies: ["lactosa"],
        heightCm: 160,
        weightKg: 70,
        birthDate: "1995-03-02",
        sex: "f",
        injuries: [],
      },
      parq,
    },
  })
  expect(res.status).toBe(201)
  return { ...p, org: res.data.org.id as string }
}

const req = (method: string, path: string, who: Direct, json?: unknown) =>
  env.request(method, path, { token: who.token, org: who.org, ...(json ? { json } : {}) })

/** Manda un mensaje al entrenador y devuelve la respuesta de la IA. */
async function ask(who: Direct, text: string) {
  const res = await req("POST", "/api/me/coach/messages", who, { body: text })
  expect(res.status).toBe(202)
  expect(res.data.message.body).toBe(text)
  await env.deps.aiRuns.idle()
  const msgs = (await req("GET", "/api/me/coach/messages", who)).data
  const last = msgs.at(-1)
  expect(last.author.kind).toBe("ai")
  expect(last.status).toBe("done")
  return last as { body: string; parts: { type: string; [k: string]: unknown }[] }
}
const part = (m: { parts: { type: string }[] }, type: string) =>
  m.parts.find((p) => p.type === type) as Record<string, unknown> | undefined

beforeAll(async () => {
  env = await createTestEnv()
  env.deps.now = () => MONDAY
  andrea = await direct("coach-andrea@test.pe", "Andrea Quispe")
})

describe("acceso", () => {
  it("solo el usuario directo en su espacio personal; /api/ai/* le responde 403", async () => {
    const st = await req("GET", "/api/me/coach", andrea)
    expect(st.status).toBe(200)
    expect(st.data).toMatchObject({ adjustments: [], riskBlocked: [] })
    expect(typeof st.data.threadId).toBe("string")
    // Siempre el mismo hilo.
    expect((await req("GET", "/api/me/coach", andrea)).data.threadId).toBe(st.data.threadId)
    expect((await req("GET", "/api/ai/threads", andrea)).status).toBe(403)

    const owner = await env.signUp("coach-owner@test.pe", "Marta Dueña")
    const gym = (await env.createOrg(owner.token, "Gym Coach")).id
    const client = await env.join(owner.token, gym, "coach-cli@test.pe", "client")
    expect((await env.request("GET", "/api/me/coach", { token: client.token, org: gym })).status).toBe(403)
    expect((await env.request("GET", "/api/me/coach", { token: owner.token, org: gym })).status).toBe(403)

    // En pausa (entrena con un profesional del catálogo): 409 PAUSED.
    const bea = await direct("coach-bea@test.pe", "Bea Ríos")
    await env.db
      .update(clients)
      .set({ status: "inactive", pausedAt: new Date() })
      .where(and(eq(clients.orgId, bea.org), eq(clients.userId, bea.id)))
    const paused = await req("GET", "/api/me/coach", bea)
    expect(paused.status).toBe(409)
    expect(paused.data.error.details.reason).toBe("PAUSED")
  })
})

describe("plan inicial", () => {
  it("genera rutina y dieta como directo, se aprueban solas y los pasos se ven en el hilo", async () => {
    const res = await req("POST", "/api/me/coach/plan", andrea)
    expect(res.status).toBe(202)
    expect(res.data).toMatchObject({ threadId: expect.any(String), runId: expect.any(String) })
    await env.deps.aiRuns.idle()
    const plan = (await req("GET", "/api/me/plan", andrea)).data
    expect(plan.routine.days).toHaveLength(3)
    expect(plan.routine.days.map((d: { weekday: number }) => d.weekday)).toEqual([1, 3, 5])
    expect(plan.routine.approvedAt).not.toBeNull()
    expect(plan.diet).not.toBeNull()
    const msgs = (await req("GET", "/api/me/coach/messages", andrea)).data
    const last = msgs.at(-1)
    const steps = part(last, "steps")?.steps as { label: string; status: string }[]
    expect(steps.map((s) => s.label)).toEqual([
      "Rutina de 3 días en casa",
      "Sin saltos ni impacto los primeros días",
      expect.stringMatching(/^Dieta sin lactosa de unas \d+ kcal$/),
      "Cuándo revisar tu avance",
    ])
    expect(last.parts.filter((p: { type: string }) => p.type === "assigned")).toHaveLength(2)
    expect(last.body).toMatch(/^Listo, Andrea: ya tienes/)
    // La fecha de la revisión, como se dice: lunes 14 + 7 = lunes 21.
    expect((steps.at(-1) as { detail?: string }).detail).toBe("El lunes 21 miro cómo entrenaste y ajusto si hace falta")
    // Ya tiene plan: se pide en el chat.
    const again = await req("POST", "/api/me/coach/plan", andrea)
    expect(again.status).toBe(409)
    expect(again.data.error.details.reason).toBe("PLAN_EXISTS")
  })

  it("primer plan: «Empiezo de cero» y «Entreno a veces» salen con ejercicios de principiante; el plan dice que lo armó la IA", async () => {
    for (const [email, level] of [
      ["coach-cero@test.pe", "principiante"],
      ["coach-algo@test.pe", "intermedio"],
    ] as const) {
      const p = await env.signUp(email, "Rocío Vargas")
      const res = await env.request("POST", "/api/onboarding/direct", {
        token: p.token,
        json: {
          profile: {
            goal: "bajar_grasa",
            level,
            equipment: { places: ["casa"], items: ["mancuernas", "banda"], notes: null },
            daysPerWeek: 3,
            sessionMinutes: 40,
            activity: "de_pie",
            allergies: [],
            heightCm: 162,
            weightKg: 68,
            birthDate: "1996-05-01",
            sex: "f",
            injuries: [],
          },
          parq: NO_PARQ,
        },
      })
      const who = { ...p, org: res.data.org.id as string }
      expect((await req("POST", "/api/me/coach/plan", who)).status).toBe(202)
      await env.deps.aiRuns.idle()
      const plan = (await req("GET", "/api/me/plan", who)).data
      const ids = plan.routine.days.flatMap((d: { exercises: { exercise: { id: string } }[] }) =>
        d.exercises.map((e) => e.exercise.id),
      )
      const rows = await env.db
        .select({ level: exercises.level, name: exercises.name })
        .from(exercises)
        .where(inArray(exercises.id, ids))
      expect(rows.length, level).toBeGreaterThan(0)
      expect(
        rows.filter((r) => r.level !== "principiante").map((r) => r.name),
        level,
      ).toEqual([])
      expect(plan.routine.createdBy).toMatchObject({ kind: "ai", id: p.id })
      expect(plan.diet.createdBy).toMatchObject({ kind: "ai", id: p.id })
    }
  })

  it("autor del plan: la IA solo si es del directo; si lo armó (o aprobó) un profesional, la persona", () => {
    const names = new Map([
      ["karla", "Karla Mendoza"],
      ["lu", "Lucía"],
    ])
    expect(planAuthor({ createdBy: "lu", clientId: "lu", source: "ia" }, names)).toEqual({
      id: "lu",
      name: "Lucía",
      kind: "ai",
    })
    expect(planAuthor({ createdBy: "karla", clientId: "lu", source: "ia" }, names).kind).toBe("person")
    expect(planAuthor({ createdBy: "karla", clientId: "lu", source: "manual" }, names).kind).toBe("person")
  })
  it("si la dieta falla, la rutina queda, el mensaje dice qué faltó y «Reintentar» arma solo la dieta", async () => {
    const sim = new SimulatedDecider()
    const failing = (purposes: string[]): Decider => ({
      provider: "simulado",
      ask(r) {
        if (purposes.includes(r.purpose))
          throw new Error('TypeSafe respondió 400: {"error_type":"max_tokens_exceeded"}')
        return sim.ask(r)
      },
    })
    const real = env.deps.decider
    const lia = await direct("coach-lia@test.pe", "Lía Mamani")
    const lastRun = async () => {
      await env.deps.aiRuns.idle()
      const msgs = (await req("GET", "/api/me/coach/messages", lia)).data
      const last = msgs.at(-1)
      const [run] = await env.db.select().from(aiRuns).where(eq(aiRuns.id, last.runId))
      return { last, run }
    }
    try {
      env.deps.decider = failing(["diet_generate"])
      expect((await req("POST", "/api/me/coach/plan", lia)).status).toBe(202)
      let { last, run } = await lastRun()
      // La corrida termina bien: lo hecho se guardó y el mensaje dice qué faltó, tal cual (sin Luna).
      expect(run?.status).toBe("done")
      expect(last.status).toBe("done")
      expect(last.writtenBy).toBe("plantilla")
      expect(last.body).toMatch(/^Listo, Lía: ya tienes .+ en Mi plan\. No pude armar tu dieta ahora; reinténtalo/)
      const steps = part(last, "steps")?.steps as { key: string; detail: string | null; status: string }[]
      expect(steps.find((x) => x.key === "energy")).toMatchObject({
        status: "skipped",
        detail: "No se pudo armar ahora",
      })
      expect(last.parts.filter((p: { type: string }) => p.type === "assigned")).toHaveLength(1)
      expect(part(last, "actions")?.items).toEqual([{ label: "Reintentar la dieta", action: "retry_plan" }])
      let plan = (await req("GET", "/api/me/plan", lia)).data
      expect(plan.routine).not.toBeNull()
      expect(plan.diet).toBeNull()

      // Vuelve a fallar: tampoco es un error genérico, sino el mismo aviso con «Reintentar».
      expect((await req("POST", "/api/me/coach/plan", lia)).status).toBe(202)
      ;({ last, run } = await lastRun())
      expect(run?.status).toBe("done")
      expect(last.body).toBe("No pude armar tu dieta ahora; reinténtalo en un momento.")
      expect(part(last, "actions")?.items).toEqual([{ label: "Reintentar la dieta", action: "retry_plan" }])
      expect(last.parts.some((p: { type: string; key?: string }) => p.type === "steps")).toBe(true)

      // Reintentar con el modelo de vuelta: arma solo la dieta.
      env.deps.decider = real
      expect((await req("POST", "/api/me/coach/plan", lia)).status).toBe(202)
      ;({ last } = await lastRun())
      plan = (await req("GET", "/api/me/plan", lia)).data
      expect(plan.diet).not.toBeNull()
      expect(last.parts.filter((p: { type: string }) => p.type === "assigned")).toHaveLength(1)
      expect((part(last, "steps")?.steps as { key: string }[]).map((x) => x.key)).not.toContain("split")
    } finally {
      env.deps.decider = real
    }
  })

  it("si fallan las dos partes, no queda nada a medias y se puede reintentar todo", async () => {
    const real = env.deps.decider
    const neo = await direct("coach-neo@test.pe", "Neo Flores")
    try {
      env.deps.decider = {
        provider: "simulado",
        ask() {
          throw new Error("TypeSafe no respondió")
        },
      }
      expect((await req("POST", "/api/me/coach/plan", neo)).status).toBe(202)
      await env.deps.aiRuns.idle()
      const last = (await req("GET", "/api/me/coach/messages", neo)).data.at(-1)
      expect(last.status).toBe("done")
      expect(last.body).toBe("No pude armar tu rutina y tu dieta ahora; reinténtalo en un momento.")
      expect(part(last, "actions")?.items).toEqual([{ label: "Reintentar lo que falta", action: "retry_plan" }])
      expect(last.parts.some((p: { type: string }) => p.type === "assigned")).toBe(false)
      const steps = part(last, "steps")?.steps as { label: string }[]
      expect(steps.map((x) => x.label)).not.toContain("Cuándo revisar tu avance")
      const plan = (await req("GET", "/api/me/plan", neo)).data
      expect(plan.routine).toBeNull()
      expect(plan.diet).toBeNull()
    } finally {
      env.deps.decider = real
    }
  })
})

describe("chat", () => {
  it("poco tiempo: circuito solo por hoy en Hoy, queda como ajuste aplicado; «plan completo» lo quita", async () => {
    const m = await ask(andrea, "Hoy solo tengo 20 minutos, algo rápido")
    const o = part(m, "today_override") as {
      date: string
      label: string
      minutes: number
      rounds: number
      restBetweenRoundsS: number
      rows: { rowId: string; sets: number; restS: number }[]
    }
    expect(o).toMatchObject({
      date: "2026-12-14",
      label: "Hoy · circuito",
      rounds: 3,
      restBetweenRoundsS: 45,
    })
    // Los minutos son lo que dura el circuito (no lo que pidió), y el texto los dice sin dudar.
    expect(o.minutes).toBeGreaterThan(5)
    expect(o.minutes).toBeLessThanOrEqual(20)
    expect(m.body).toContain(`Son unos ${o.minutes} minutos.`)
    expect(o.rows.length).toBeGreaterThanOrEqual(2)
    expect(o.rows.every((r) => r.rowId.startsWith("ovr_") && r.sets === 3 && r.restS === 0)).toBe(true)
    expect((part(m, "actions")?.items as { action: string }[]).map((a) => a.action)).toEqual(["open_today", "send"])
    expect(m.body).toContain("Te lo dejé listo en Hoy")

    const today = (await req("GET", "/api/me/plan", andrea)).data.today
    expect(today.override).toMatchObject({
      label: "Hoy · circuito",
      minutes: o.minutes,
      rounds: 3,
      restBetweenRoundsS: 45,
    })
    // Entrenar hoy usa el circuito.
    const w = await req("POST", "/api/workouts", andrea, { routineDayId: today.routineDayId })
    expect(w.status).toBe(201)
    expect(w.data.sets.length).toBe(o.rows.length * 3)
    // Que no quede abierto (si no, el próximo entrenamiento de ese día lo retomaría).
    await env.db.delete(workouts).where(eq(workouts.id, w.data.id))

    const st = (await req("GET", "/api/me/coach", andrea)).data
    expect(st.adjustments[0]).toMatchObject({ status: "auto_applied", source: "coach", title: "Hoy · circuito" })

    const back = await ask(andrea, "Mejor hago el plan completo hoy")
    expect(back.body).toContain("plan completo")
    expect((await req("GET", "/api/me/plan", andrea)).data.today.override).toBeNull()
  })

  it("sin el equipo: cambia el día de hoy con lo que tiene", async () => {
    const m = await ask(andrea, "Estoy de viaje en un hotel, no tengo mancuernas ni banda")
    const o = part(m, "today_override") as { label: string; rows: { exercise: { equipment: string } }[] }
    expect(o.label).toBe("Sin equipo · Día A")
    expect(o.rows.length).toBeGreaterThan(0)
    expect(o.rows.every((r) => r.exercise.equipment === "peso_corporal")).toBe(true)
    expect(m.body).toContain("Te lo dejé listo en Hoy")
    expect((await req("GET", "/api/me/plan", andrea)).data.today.override.label).toBe("Sin equipo · Día A")
    await ask(andrea, "Mejor hago el plan completo hoy")
  })

  it("mover la sesión: el día pasa al domingo y el lunes queda de descanso; a un día ocupado, no", async () => {
    // «al domingo» manda sobre «el sábado»: el sábado no tiene sesión, así que no hay nada que mover.
    const sat = await ask(andrea, "Quiero correr el sábado, ¿puedo mover mi sesión al domingo?")
    expect(sat.body).toMatch(/^El sábado no tienes sesión/)
    const fri = await ask(andrea, "Quiero correr el viernes, ¿puedo mover mi sesión al domingo?")
    expect((part(fri, "today_override") as { date: string }).date).toBe("2026-12-20")
    const [friday] = await env.db
      .select()
      .from(planOverrides)
      .where(and(eq(planOverrides.clientId, andrea.id), eq(planOverrides.date, "2026-12-18")))
    expect(friday?.rows).toEqual([])
    await env.db.delete(planOverrides).where(eq(planOverrides.clientId, andrea.id))

    const busy = await ask(andrea, "¿Puedo mover mi sesión del lunes al miércoles?")
    expect(busy.body).toMatch(/^El miércoles ya tienes tu Día/)
    expect(part(busy, "today_override")).toBeUndefined()

    const m = await ask(andrea, "Quiero mover mi sesión del lunes al domingo")
    const o = part(m, "today_override") as { date: string; rows: unknown[] }
    expect(o.date).toBe("2026-12-20")
    expect(o.rows.length).toBeGreaterThan(0)
    const rows = await env.db
      .select()
      .from(planOverrides)
      .where(and(eq(planOverrides.orgId, andrea.org), eq(planOverrides.clientId, andrea.id)))
    const byDate = new Map(rows.map((r) => [r.date, r]))
    expect(byDate.get("2026-12-14")?.rows).toEqual([])
    expect(byDate.get("2026-12-20")?.rows.length).toBe(o.rows.length)
    await env.db.delete(planOverrides).where(eq(planOverrides.clientId, andrea.id))
  })

  it("una pregunta: Luna responde con los hechos del plan, sin cambiar nada", async () => {
    const m = await ask(andrea, "¿Cuántos días por semana entreno y qué ejercicios tengo?")
    expect(m.body).toMatch(/^Tu plan tiene 3 días por semana\. Hoy toca Día A/)
    expect(m.parts).toEqual([])
    const diet = await ask(andrea, "¿Cuántas calorías y cuánta proteína como en la cena?")
    expect(diet.body).toMatch(/^Tu dieta es de unas \d+ kcal con \d+ g de proteína/)
  })
})

describe("riesgo (§8.4)", () => {
  it("pérdida rápida en el espacio personal: abre la señal perdida_rapida y el entrenador IA no lo ajusta solo", async () => {
    const lu = await direct("coach-perdida@test.pe", "Lu Rápida")
    expect((await req("POST", "/api/me/coach/plan", lu)).status).toBe(202)
    await env.deps.aiRuns.idle()
    const dietBefore = (await req("GET", "/api/me/plan", lu)).data.diet
    const form = (date: string, weightKg: number) => {
      const f = new FormData()
      f.set("data", JSON.stringify({ date, weightKg }))
      return f
    }
    for (const [date, kg] of [
      ["2026-11-30", 70],
      ["2026-12-14", 67.6],
    ] as const)
      expect(
        (await env.request("POST", "/api/checkins", { token: lu.token, org: lu.org, form: form(date, kg) })).status,
      ).toBe(201)
    await env.deps.background.idle()
    await watchClient(env.deps, await orgRow(env.deps, lu.org), lu.id, [weightRules])
    const open = await env.db
      .select()
      .from(riskSignals)
      .where(and(eq(riskSignals.userId, lu.id), eq(riskSignals.kind, "perdida_rapida")))
    expect(open).toHaveLength(1)
    // Lo de riesgo se registra; la dieta no cambia sola por eso.
    const dietAfter = (await req("GET", "/api/me/plan", lu)).data.diet
    expect(dietAfter.version).toBe(dietBefore.version)
  })

  it("dolor: pausa lo que carga esa zona, bloquea y recomienda un profesional; al resolverla vuelve con una serie menos", async () => {
    const before = (await req("GET", "/api/me/plan", andrea)).data.routine
    // Un circuito de hoy guardado antes del dolor.
    await ask(andrea, "Hoy solo tengo 20 minutos, algo rápido")
    const circuit = (await req("GET", "/api/me/plan", andrea)).data.today.override as { rows: { exerciseId: string }[] }
    expect(circuit.rows.length).toBeGreaterThan(0)
    const m = await ask(andrea, "Me duele la rodilla cuando bajo escaleras")
    const risk = part(m, "risk") as {
      title: string
      paused: { exerciseName: string; rowId: string }[]
      alarm: string | null
      joint: string
    }
    expect(risk).toMatchObject({ title: "Esto no lo ajusto por mi cuenta", joint: "rodilla" })
    expect(risk.alarm).toMatch(/ve a un médico/)
    expect(risk.paused.length).toBeGreaterThan(0)
    expect(part(m, "actions")?.items).toEqual([
      { label: "Buscar un profesional", action: "open_catalog", query: { joint: "rodilla" } },
      { label: "Seguir con el torso por ahora", action: "keep_going" },
    ])
    expect(m.body).toMatch(/^Una molestia así necesita a una persona/)

    const plan = (await req("GET", "/api/me/plan", andrea)).data
    const rows = plan.routine.days.flatMap((d: { exercises: unknown[] }) => d.exercises) as {
      id: string
      sets: number
      pausedAt: string | null
      pausedReason: string | null
    }[]
    const paused = rows.filter((r) => r.pausedAt)
    expect(paused.map((r) => r.id).sort()).toEqual(risk.paused.map((p) => p.rowId).sort())
    expect(paused.every((r) => r.pausedReason === "dolor:rodilla")).toBe(true)
    // Nada se sube: la rutina no cambió de versión.
    expect(plan.routine.version).toBe(before.version)
    // Entrenar ese día no trae lo pausado.
    const day = plan.routine.days.find((d: { exercises: { pausedAt: string | null }[] }) =>
      d.exercises.some((x) => x.pausedAt),
    )
    // Ni el circuito de hoy trae lo que carga la rodilla.
    const pausedEx = new Set(
      plan.routine.days
        .flatMap((d: { exercises: { id: string; exercise: { id: string } }[] }) => d.exercises)
        .filter((x: { id: string }) => risk.paused.some((p) => p.rowId === x.id))
        .map((x: { exercise: { id: string } }) => x.exercise.id),
    )
    expect(pausedEx.size).toBeGreaterThan(0)
    const kept = circuit.rows.filter((r) => !pausedEx.has(r.exerciseId))
    if (kept.length) expect(plan.today.override.rows).toEqual(kept)
    // Sin nada que quede, el día vuelve a su plan: un override vacío sería descanso.
    else expect(plan.today.override).toBeNull()
    await ask(andrea, "Mejor hago el plan completo hoy")
    const w = await req("POST", "/api/workouts", andrea, { routineDayId: day.id })
    expect(w.status).toBe(201)
    const ids = new Set(w.data.sets.map((s: { routineExerciseId: string }) => s.routineExerciseId))
    for (const p of risk.paused) expect(ids.has(p.rowId)).toBe(false)

    const st = (await req("GET", "/api/me/coach", andrea)).data
    expect(st.riskBlocked).toHaveLength(1)
    expect(st.riskBlocked[0]).toMatchObject({
      status: "blocked_risk",
      priority: "risk",
      title: "Molestia en la rodilla",
    })
    // Otra vez la misma molestia: no se duplica.
    await ask(andrea, "Sigue doliendo la rodilla")
    expect((await req("GET", "/api/me/coach", andrea)).data.riskBlocked).toHaveLength(1)

    // La marca resuelta: vuelve con una serie menos la primera semana.
    const profile = (await env.request("GET", "/api/me/profile", { token: andrea.token })).data
    const injury = profile.injuries.find((i: { joint: string; status: string }) => i.joint === "rodilla")
    expect(injury.status).toBe("activa")
    const ok = await env.request("PATCH", `/api/me/injuries/${injury.id}`, {
      token: andrea.token,
      json: { status: "resuelta" },
    })
    expect(ok.status).toBe(200)
    const after = (await req("GET", "/api/me/plan", andrea)).data.routine.days.flatMap(
      (d: { exercises: unknown[] }) => d.exercises,
    ) as { id: string; sets: number; pausedAt: string | null; resumedAt: string | null }[]
    for (const p of paused) {
      const now = after.find((x) => x.id === p.id)
      expect(now?.pausedAt).toBeNull()
      expect(now?.resumedAt).not.toBeNull()
      expect(now?.sets).toBe(Math.max(1, p.sets - 1))
    }
    expect((await req("GET", "/api/me/coach", andrea)).data.riskBlocked).toHaveLength(0)
    // Pasada la semana, vuelve a sus series.
    env.deps.now = () => new Date(MONDAY.getTime() + 8 * DAY)
    try {
      const later = (await req("GET", "/api/me/plan", andrea)).data.routine.days.flatMap(
        (d: { exercises: unknown[] }) => d.exercises,
      ) as { id: string; sets: number; resumedAt: string | null }[]
      for (const p of paused) expect(later.find((x) => x.id === p.id)).toMatchObject({ sets: p.sets, resumedAt: null })
    } finally {
      env.deps.now = () => MONDAY
    }
  })

  it("señal de alarma: «ve a un médico», sin «seguir por ahora»", async () => {
    const m = await ask(andrea, "Ayer casi me desmayé, tuve mareos y palpitaciones al entrenar")
    const risk = part(m, "risk") as { title: string; alarm: string | null; joint: string | null; paused: unknown[] }
    expect(risk).toMatchObject({ title: "Esto necesita un médico", joint: null, paused: [] })
    expect(m.body).toMatch(/ve a un médico/)
    expect((part(m, "actions")?.items as { action: string }[]).map((a) => a.action)).toEqual(["open_catalog"])
  })
})

describe("filtro de salud (§2.4)", () => {
  /** Un ajuste chico de la dieta vigente (dentro de los límites del §8.3). */
  async function dietDraft(who: Direct) {
    const org = await orgRow(env.deps, who.org)
    const [d] = await env.db
      .select({ id: diets.id })
      .from(diets)
      .where(and(eq(diets.orgId, who.org), eq(diets.clientId, who.id), eq(diets.active, true)))
    const base = await planDraftOf(env.db, who.org, { kind: "diet", id: (d as { id: string }).id })
    if (base?.kind !== "diet") throw new Error("sin dieta")
    const draft = {
      kind: "progression" as const,
      rule: "food_off_plan",
      target: "diet",
      title: "Ajustar la dieta",
      reason: "Comidas fuera del plan.",
      why: "Comidas fuera del plan.",
      evidence: [],
      base,
      after: structuredClone(base.draft) as DietDraft,
      scope: {},
    }
    // Una porción más del primer alimento: un cambio chico, sin tocar las kcal objetivo.
    const item = draft.after.meals[0]?.items[0] as DietDraft["meals"][number]["items"][number]
    item.portion = { ...item.portion, count: item.portion.count + 1, grams: item.portion.grams * 2 }
    return { org, draft }
  }

  it("con un «sí» y sin visto bueno no arma el plan (409 NEEDS_CLEARANCE); con el visto bueno, sí", async () => {
    const lu = await direct("coach-parq@test.pe", "Lu Parq", { ...NO_PARQ, heart: true })
    const no = await req("POST", "/api/me/coach/plan", lu)
    expect(no.status).toBe(409)
    expect(no.data.error.details).toMatchObject({ reason: "NEEDS_CLEARANCE" })
    expect((await req("POST", "/api/me/clearance/attest", lu, { confirm: true })).status).toBe(200)
    expect((await req("POST", "/api/me/coach/plan", lu)).status).toBe(202)
    await env.deps.aiRuns.idle()
  })

  it("embarazo marcado: la dieta no se ajusta sola; sin esa marca, el mismo ajuste sí", async () => {
    const ok = await direct("coach-dieta@test.pe", "Dani Dieta")
    await req("POST", "/api/me/coach/plan", ok)
    await env.deps.aiRuns.idle()
    const control = await dietDraft(ok)
    expect(await coachApply(env.deps, control.org, ok.id, [control.draft])).toHaveLength(1)

    const pia = await direct("coach-embarazo@test.pe", "Pía Espera", { ...NO_PARQ, pregnancy: true })
    await req("POST", "/api/me/clearance/attest", pia, { confirm: true })
    await req("POST", "/api/me/coach/plan", pia)
    await env.deps.aiRuns.idle()
    const held = await dietDraft(pia)
    expect(await coachApply(env.deps, held.org, pia.id, [held.draft])).toHaveLength(0)
  })

  it("un «sí» marcado con el plan ya armado frena los ajustes solos hasta el visto bueno", async () => {
    const ro = await direct("coach-parq-despues@test.pe", "Ro Después")
    await req("POST", "/api/me/coach/plan", ro)
    await env.deps.aiRuns.idle()
    expect((await req("PUT", "/api/me/parq", ro, { ...NO_PARQ, dizziness: true })).status).toBe(200)
    const held = await dietDraft(ro)
    expect(await coachApply(env.deps, held.org, ro.id, [held.draft])).toHaveLength(0)
    // Con el visto bueno, el mismo ajuste se aplica.
    expect((await req("POST", "/api/me/clearance/attest", ro, { confirm: true })).status).toBe(200)
    const again = await dietDraft(ro)
    expect(await coachApply(env.deps, again.org, ro.id, [again.draft])).toHaveLength(1)
  })
})

describe("ajustes solos (§8.1, §8.3)", () => {
  it("dentro de los límites se aplica solo (auto_applied); el segundo de la semana o uno grande, no", async () => {
    const cata = await direct("coach-cata@test.pe", "Cata Vega")
    await req("POST", "/api/me/coach/plan", cata)
    await env.deps.aiRuns.idle()
    const org = await orgRow(env.deps, cata.org)
    const [r] = await env.db
      .select()
      .from(routines)
      .where(and(eq(routines.orgId, cata.org), eq(routines.clientId, cata.id), eq(routines.active, true)))
    const base = await planDraftOf(env.db, cata.org, { kind: "routine", id: (r as { id: string }).id })
    if (base?.kind !== "routine") throw new Error("sin rutina")
    const draft = (kg: number) => {
      const after = structuredClone(base.draft)
      const row = after.days[0]?.rows[0] as RoutineDraft["days"][number]["rows"][number]
      row.targetWeightKg = (row.targetWeightKg ?? 0) + kg
      return {
        kind: "progression" as const,
        rule: "easy_completion",
        target: row.rowId,
        title: `Subir ${row.exercise.name.toLowerCase()}`,
        reason: "Completó todo al tope.",
        why: "Hizo todas las series al tope en sus 2 últimas sesiones.",
        evidence: [],
        base,
        after,
        scope: { dayId: after.days[0]?.key },
      }
    }
    // +5 kg: fuera de los límites, no se aplica.
    expect(await coachApply(env.deps, org, cata.id, [draft(5)])).toHaveLength(0)
    const applied = await coachApply(env.deps, org, cata.id, [draft(2.5)])
    expect(applied).toHaveLength(1)
    expect(applied[0]).toMatchObject({ status: "auto_applied", source: "coach", decidedBy: cata.id })
    const [r2] = await env.db
      .select()
      .from(routines)
      .where(eq(routines.id, (r as { id: string }).id))
    expect(r2?.version).toBe((r as { version: number }).version + 1)
    // Tope: uno por semana en la rutina.
    const fresh = await planDraftOf(env.db, cata.org, { kind: "routine", id: (r as { id: string }).id })
    if (fresh?.kind !== "routine") throw new Error("sin rutina")
    const second = { ...draft(2.5), base: fresh, after: structuredClone(fresh.draft) }
    ;(second.after.days[0]?.rows[1] as { sets: number }).sets += 1
    expect(await coachApply(env.deps, org, cata.id, [second])).toHaveLength(0)
    const st = (await req("GET", "/api/me/coach", cata)).data
    expect(st.adjustments).toHaveLength(1)

    // La semana siguiente, con una molestia abierta, no se aplica nada solo (§8.4).
    env.deps.now = () => new Date(MONDAY.getTime() + 7 * DAY)
    try {
      await ask(cata, "Me duele el hombro al levantar los brazos")
      const third = { ...draft(2.5), base: fresh, after: structuredClone(fresh.draft) }
      expect(await coachApply(env.deps, org, cata.id, [third])).toHaveLength(0)
      const change = await ask(cata, "Quiero subir de peso de ahora en adelante, más difícil")
      expect(change.body).toMatch(/^Mientras tengas una molestia/)
    } finally {
      env.deps.now = () => MONDAY
    }
    const rows = await env.db.select().from(proposals).where(eq(proposals.clientId, cata.id))
    expect(rows.filter((p) => p.status === "auto_applied")).toHaveLength(1)
  })

  it("límites como función pura", () => {
    const row = (o: Record<string, unknown> = {}) => ({
      rowId: "r1",
      exerciseId: "e1",
      exercise: {
        key: null,
        name: "Sentadilla",
        primaryMuscle: "cuadriceps",
        equipment: "mancuernas",
        level: "principiante",
        pattern: "sentadilla",
      },
      sets: 3,
      repsMin: 10,
      repsMax: 12,
      durationS: null,
      restS: 60,
      targetWeightKg: 10,
      notes: null,
      pick: { by: "regla", confidence: null, slot: null },
      ...o,
    })
    const r = (x: Record<string, unknown> = {}) =>
      ({
        name: "R",
        split: "",
        daysPerWeek: 1,
        sessionMinutes: 40,
        progression: "",
        days: [{ key: "d1", name: "Día A", focus: null, weekday: 1, estMinutes: 40, rows: [row(x)] }],
      }) as unknown as RoutineDraft
    const exercises = new Map([
      [
        "e1",
        {
          id: "e1",
          key: null,
          name: "Sentadilla",
          primaryMuscle: "cuadriceps",
          equipment: "mancuernas",
          level: "principiante" as const,
          safety: null,
        },
      ],
      [
        "e2",
        {
          id: "e2",
          key: null,
          name: "Sentadilla búlgara",
          primaryMuscle: "cuadriceps",
          equipment: "mancuernas",
          level: "intermedio" as const,
          safety: null,
        },
      ],
    ])
    const routine = (after: RoutineDraft, rule = "easy_completion", autoThisWeek = 0) =>
      withinDirectLimits({ kind: "routine", rule, before: r(), after, exercises, autoThisWeek })
    expect(routine(r({ targetWeightKg: 12.5 }))).toEqual({ ok: true })
    expect(routine(r({ targetWeightKg: 13 })).ok).toBe(false)
    expect(routine(r({ sets: 4 })).ok).toBe(true)
    expect(routine(r({ sets: 5 })).ok).toBe(false)
    expect(routine(r({ sets: 4, targetWeightKg: 12.5 })).ok).toBe(false)
    expect(routine(r({ targetWeightKg: 12.5 }), "load_stall").ok).toBe(false)
    expect(routine(r({ sets: 2 }), "sets_incomplete").ok).toBe(true)
    expect(routine(r({ exerciseId: "e2" }), "load_stall").ok).toBe(false)
    expect(routine(r({ targetWeightKg: 12.5 }), "easy_completion", 1).ok).toBe(false)

    const d = (kcal: number, tdee = 1900) =>
      ({
        name: "D",
        energy: { method: "mifflin_st_jeor", bmr: 1400, tdee, adjustmentPct: -15, label: "Déficit" },
        targets: { kcal, proteinG: 100, carbsG: 150, fatG: 50 },
        totals: { kcal, proteinG: 100, carbsG: 150, fatG: 50 },
        meals: [],
        tips: [],
      }) as DietDraft
    const diet = (to: number, o: { last?: string | null; auto?: number; tdee?: number } = {}) =>
      withinDirectLimits({
        kind: "diet",
        rule: "weight_flat",
        before: d(1700, o.tdee),
        after: d(to, o.tdee),
        autoThisWeek: o.auto ?? 0,
        lastKcalChange: o.last ?? null,
        today: "2026-12-14",
        kcalFloor: 1200,
      })
    expect(diet(1550)).toEqual({ ok: true })
    expect(diet(1500).ok).toBe(false)
    expect(diet(1850)).toEqual({ ok: true })
    expect(diet(1550, { last: "2026-12-05" }).ok).toBe(false)
    expect(diet(1550, { last: "2026-11-30" })).toEqual({ ok: true })
    expect(diet(1550, { tdee: 1937 })).toEqual({ ok: true })
    expect(diet(1550, { tdee: 1940 }).ok).toBe(false)
    expect(diet(1550, { auto: 1 }).ok).toBe(false)
    expect(
      withinDirectLimits({
        kind: "diet",
        rule: "x",
        before: d(1300),
        after: d(1150),
        autoThisWeek: 0,
        lastKcalChange: null,
        today: "2026-12-14",
        kcalFloor: 1200,
      }).ok,
    ).toBe(false)
  })
})

describe("resolver una molestia", () => {
  it("fuera del espacio personal no toca las señales de un profesional", async () => {
    const owner = await env.signUp("coach-owner2@test.pe", "Lía Dueña")
    const gym = (await env.createOrg(owner.token, "Gym Lía")).id
    const cli = await env.join(owner.token, gym, "coach-cli2@test.pe", "client")
    const [inj] = await env.db
      .insert(clientInjuries)
      .values({ userId: cli.id, joint: "hombro", side: null, description: "Me duele el hombro", source: "cliente" })
      .returning()
    await env.db
      .insert(riskSignals)
      .values({ userId: cli.id, orgId: gym, kind: "dolor", joint: "hombro", detail: "Dolor", sourceType: "message" })
    const ok = await env.request("PATCH", `/api/me/injuries/${inj?.id}`, {
      token: cli.token,
      json: { status: "resuelta" },
    })
    expect(ok.status).toBe(200)
    const [sig] = await env.db.select().from(riskSignals).where(eq(riskSignals.userId, cli.id))
    expect(sig?.closedAt).toBeNull()
  })
})

describe("suscripción (sin montos)", () => {
  it("la prueba de 14 días la arranca la API al crear su espacio → lapsed; pedirla otra vez no la reinicia", async () => {
    const dani = await direct("coach-dani@test.pe", "Dani Paz")
    // Sin que la app haga nada: crear el espacio personal ya la empieza.
    const sub = await req("GET", "/api/me/subscription", dani)
    expect(sub.data.status).toBe("trial")
    expect(sub.data.trialEndsAt).toMatch(/^2026-12-28T10:00:00/)
    const t = await req("POST", "/api/me/subscription/trial", dani)
    expect(t.status).toBe(200)
    expect(t.data).toEqual(sub.data)
    env.deps.now = () => new Date(MONDAY.getTime() + 3 * DAY)
    try {
      expect((await req("POST", "/api/me/subscription/trial", dani)).data.trialEndsAt).toBe(t.data.trialEndsAt)
      env.deps.now = () => new Date(MONDAY.getTime() + 15 * DAY)
      expect((await req("GET", "/api/me/subscription", dani)).data.status).toBe("lapsed")
      await env.db
        .update(orgs)
        .set({ paidUntil: new Date(MONDAY.getTime() + 45 * DAY) })
        .where(eq(orgs.id, dani.org))
      expect((await req("GET", "/api/me/subscription", dani)).data.status).toBe("active")
    } finally {
      env.deps.now = () => MONDAY
    }
    expect(JSON.stringify(t.data)).not.toMatch(/precio|monto|S\//)
  })
  it("un espacio de antes, sin prueba, la empieza la primera vez que usa a su entrenador; si ya pagó, no", async () => {
    const leo = await direct("coach-viejo@test.pe", "Leo Vega")
    await env.db.update(orgs).set({ trialStartedAt: null, trialEndsAt: null }).where(eq(orgs.id, leo.org))
    expect((await req("GET", "/api/me/subscription", leo)).data).toEqual({ status: "none", trialEndsAt: null })
    const sent = await req("POST", "/api/me/coach/messages", leo, { body: "Hola" })
    expect(sent.status).toBeLessThan(300)
    await env.deps.aiRuns.idle()
    const after = await req("GET", "/api/me/subscription", leo)
    expect(after.data.status).toBe("trial")
    expect(after.data.trialEndsAt).toMatch(/^2026-12-28T10:00:00/)

    const ana = await direct("coach-pagado@test.pe", "Ana Ruiz")
    await env.db
      .update(orgs)
      .set({ trialStartedAt: null, trialEndsAt: null, paidUntil: new Date(MONDAY.getTime() + 30 * DAY) })
      .where(eq(orgs.id, ana.org))
    await req("POST", "/api/me/coach/messages", ana, { body: "Hola" })
    await env.deps.aiRuns.idle()
    const [row] = await env.db.select().from(orgs).where(eq(orgs.id, ana.org))
    expect(row?.trialStartedAt).toBeNull()
  })
  it("prueba vencida: el plan sigue y se entrena; el entrenador IA queda en pausa sin chat, sin plan nuevo y sin ajustes", async () => {
    const vale = await direct("coach-vencida@test.pe", "Vale Ríos")
    await req("POST", "/api/me/subscription/trial", vale)
    await req("POST", "/api/me/coach/plan", vale)
    await env.deps.aiRuns.idle()
    const org = await orgRow(env.deps, vale.org)
    const [r] = await env.db
      .select()
      .from(routines)
      .where(and(eq(routines.orgId, vale.org), eq(routines.clientId, vale.id), eq(routines.active, true)))
    const base = await planDraftOf(env.db, vale.org, { kind: "routine", id: (r as { id: string }).id })
    if (base?.kind !== "routine") throw new Error("sin rutina")
    const after = structuredClone(base.draft)
    const row = after.days[0]?.rows[0] as RoutineDraft["days"][number]["rows"][number]
    row.targetWeightKg = (row.targetWeightKg ?? 0) + 2.5
    const draft = {
      kind: "progression" as const,
      rule: "easy_completion",
      target: row.rowId,
      title: "Subir peso",
      reason: "Completó todo al tope.",
      why: "Completó todo al tope.",
      evidence: [],
      base,
      after,
      scope: { dayId: after.days[0]?.key },
    }

    env.deps.now = () => new Date(MONDAY.getTime() + 15 * DAY)
    try {
      expect((await req("GET", "/api/me/subscription", vale)).data.status).toBe("lapsed")
      // El plan sigue visible y se puede entrenar.
      const plan = await req("GET", "/api/me/plan", vale)
      expect(plan.status).toBe(200)
      expect(plan.data.routine.id).toBe((r as { id: string }).id)
      // Sin chat nuevo, con un mensaje amable y sin montos.
      const msg = await req("POST", "/api/me/coach/messages", vale, { body: "¿Puedo cambiar algo?" })
      expect(msg.status).toBe(409)
      expect(msg.data.error.details).toMatchObject({ reason: "SUBSCRIPTION_LAPSED" })
      expect(msg.data.error.message).toMatch(/Tu plan sigue aquí/)
      expect(msg.data.error.message).not.toMatch(/precio|monto|S\//)
      // Sin ajustes solos.
      expect(await coachApply(env.deps, org, vale.id, [draft])).toHaveLength(0)
      // Al suscribirse vuelve todo.
      await env.db
        .update(orgs)
        .set({ paidUntil: new Date(MONDAY.getTime() + 45 * DAY) })
        .where(eq(orgs.id, vale.org))
      expect(await coachApply(env.deps, await orgRow(env.deps, vale.org), vale.id, [draft])).toHaveLength(1)
    } finally {
      env.deps.now = () => MONDAY
    }
  })
})
