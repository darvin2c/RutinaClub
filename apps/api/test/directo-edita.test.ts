// El usuario directo edita a mano su propio plan (sin la IA ni aprobación de nadie): misma mesa de trabajo que el
// profesional (`/api/ai/drafts/*`), solo con su propio borrador, y la seguridad del directo al guardar.
import { exercises, routineDays, routineExercises, routines } from "@easygym/db"
import type { DietDraft, RoutineDraft } from "@easygym/shared/api-ia-types"
import { and, eq, isNull } from "drizzle-orm"
import { beforeAll, describe, expect, it } from "vitest"
import { createTestEnv, type TestEnv } from "./helpers"

const NO_PARQ = {
  heart: false,
  chestPain: false,
  dizziness: false,
  bloodPressure: false,
  joints: false,
  pregnancy: false,
}
const MONDAY = new Date("2026-12-14T15:00:00Z")

let env: TestEnv
type Direct = { token: string; id: string; org: string }
type Version<T = RoutineDraft> = { draftId: string; number: number; content: T; warnings: { code: string }[] }
type Opened<T = RoutineDraft> = { threadId: string; draftId: string; version: Version<T> }

async function direct(email: string, name: string): Promise<Direct> {
  const p = await env.signUp(email, name)
  const res = await env.request("POST", "/api/onboarding/direct", {
    token: p.token,
    json: {
      profile: {
        goal: "ganar_musculo",
        level: "intermedio",
        equipment: { places: ["gym"], items: [], notes: null },
        daysPerWeek: 3,
        sessionMinutes: 45,
        activity: "de_pie",
        allergies: [],
        heightCm: 170,
        weightKg: 70,
        birthDate: "1995-03-02",
        sex: "m",
        injuries: [],
      },
      parq: NO_PARQ,
    },
  })
  expect(res.status, JSON.stringify(res.data)).toBe(201)
  const who = { ...p, org: res.data.org.id as string }
  expect((await req("POST", "/api/me/coach/plan", who)).status).toBe(202)
  await env.deps.aiRuns.idle()
  return who
}

const req = (method: string, path: string, who: Direct, json?: unknown, version?: number) =>
  env.request(method, path, {
    token: who.token,
    org: who.org,
    ...(json ? { json } : {}),
    ...(version ? { headers: { "if-match": String(version) } } : {}),
  })

const open = async <T = RoutineDraft>(who: Direct, kind: "routine" | "diet" = "routine") => {
  const res = await req("POST", "/api/me/plan/edit", who, { kind })
  expect(res.status).toBe(200)
  return res.data as Opened<T>
}
const draft = (o: { draftId: string }, path: string) => `/api/ai/drafts/${o.draftId}${path}`
const key = () => `k-${Math.random().toString(36).slice(2, 12)}`
const activeRoutine = async (who: Direct) =>
  (
    await env.db
      .select()
      .from(routines)
      .where(and(eq(routines.orgId, who.org), eq(routines.clientId, who.id), eq(routines.active, true)))
  )[0]

let andrea: Direct
let beto: Direct

beforeAll(async () => {
  env = await createTestEnv()
  env.deps.now = () => MONDAY
  andrea = await direct("edita-andrea@test.pe", "Andrea Quispe")
  beto = await direct("edita-beto@test.pe", "Beto Rojas")
})

describe("abrir, editar y guardar", () => {
  it("quita, agrega, deshace y guarda en su rutina; sin aprobación y con la misma clave devuelve lo mismo", async () => {
    const o = await open(andrea)
    expect(o.version.number).toBe(1)
    // Todos los días traen sus minutos desde la versión 1 (no solo el que se edita).
    for (const d of o.version.content.days) expect(d.estMinutes).toBeGreaterThan(0)
    // La misma edición abierta, no otra.
    expect((await open(andrea)).threadId).toBe(o.threadId)
    const before = await activeRoutine(andrea)
    const day = o.version.content.days[0]
    const gone = day?.rows[0]
    const del = await req("DELETE", draft(o, `/rows/${gone?.rowId}`), andrea, undefined, 1)
    expect(del.status).toBe(200)
    const found = await req("GET", draft(o, "/catalog?q=curl"), andrea)
    expect(found.status).toBe(200)
    const pick = found.data.find((a: { caution: string | null }) => !a.caution)
    const add = await req(
      "POST",
      draft(o, "/rows"),
      andrea,
      { where: { dayKey: day?.key }, exerciseId: pick.exerciseId },
      2,
    )
    expect(add.status).toBe(201)
    const moved = await req("POST", draft(o, `/rows/${day?.rows[1]?.rowId}/move`), andrea, { index: 0 }, 3)
    expect(moved.status).toBe(200)
    const undo = await req("POST", draft(o, "/undo"), andrea)
    expect(undo.data.number).toBe(5)

    const k = key()
    const saved = await req("POST", `/api/me/plan/edit/${o.threadId}/apply`, andrea, { version: 5, idempotencyKey: k })
    expect(saved.status).toBe(200)
    expect(saved.data.version).toBe((before?.version ?? 1) + 1)
    const names = saved.data.plan.days[0].exercises.map((e: { exercise: { name: string } }) => e.exercise.name)
    expect(names).toContain(pick.name)
    expect(names).not.toContain(gone?.exercise.name)
    expect((await activeRoutine(andrea))?.id).toBe(before?.id)
    // Repetir con la misma clave: lo mismo, sin otra versión.
    const again = await req("POST", `/api/me/plan/edit/${o.threadId}/apply`, andrea, { version: 5, idempotencyKey: k })
    expect(again.data.version).toBe(saved.data.version)
    // Guardada: la próxima edición parte del plan nuevo.
    const next = await open(andrea)
    expect(next.threadId).not.toBe(o.threadId)
    expect(next.version.content.days[0]?.rows.map((r) => r.exercise.name)).toEqual(names)
    // Sin cambios no hay nada que guardar.
    const none = await req("POST", `/api/me/plan/edit/${next.threadId}/apply`, andrea, {
      version: 1,
      idempotencyKey: key(),
    })
    expect(none.status).toBe(400)
    // El hilo del entrenador IA no cambia.
    const coach = await req("GET", "/api/me/coach", andrea)
    expect(coach.data.threadId).not.toBe(next.threadId)
  })

  it("su dieta: quita un alimento y guarda", async () => {
    const o = await open<DietDraft>(beto, "diet")
    const item = o.version.content.meals[0]?.items[0]
    const del = await req("DELETE", draft(o, `/rows/${item?.rowId}`), beto, undefined, 1)
    expect(del.status).toBe(200)
    const saved = await req("POST", `/api/me/plan/edit/${o.threadId}/apply`, beto, {
      version: 2,
      idempotencyKey: key(),
    })
    expect(saved.status).toBe(200)
    expect(saved.data.version).toBe(2)
  })

  it("descartar deja el plan como estaba y la próxima vez abre otra", async () => {
    const o = await open(beto)
    await req("DELETE", draft(o, `/rows/${o.version.content.days[0]?.rows[0]?.rowId}`), beto, undefined, 1)
    expect((await req("POST", `/api/me/plan/edit/${o.threadId}/discard`, beto)).status).toBe(204)
    const again = await open(beto)
    expect(again.threadId).not.toBe(o.threadId)
    expect(again.version.content).toEqual(o.version.content)
    await req("POST", `/api/me/plan/edit/${again.threadId}/discard`, beto)
  })
})

describe("seguridad", () => {
  it("lo que le carga una lesión no se guarda (él no acepta advertencias)", async () => {
    const who = await direct("edita-rodilla@test.pe", "Carla Díaz")
    expect(
      (
        await env.request("POST", "/api/me/injuries", {
          token: who.token,
          json: { joint: "rodilla", description: "Me duele" },
        })
      ).status,
    ).toBe(201)
    const o = await open(who)
    const [squat] = await env.db.select().from(exercises).where(eq(exercises.key, "sentadilla-con-barra"))
    const row = o.version.content.days[0]?.rows[0]
    const swap = await req("PATCH", draft(o, `/rows/${row?.rowId}`), who, { exerciseId: squat?.id }, 1)
    expect(swap.status).toBe(200)
    expect(swap.data.warnings.length).toBeGreaterThan(0)
    const res = await req("POST", `/api/me/plan/edit/${o.threadId}/apply`, who, { version: 2, idempotencyKey: key() })
    expect(res.status).toBe(409)
    expect(res.data.error.details.reason).toBe("SAFETY_BLOCK")
    expect(res.data.error.details.warnings.length).toBeGreaterThan(0)
    // Aceptar la advertencia es del profesional.
    const ov = await req("POST", draft(o, "/overrides"), who, { code: swap.data.warnings[0].code, reason: "Yo sé" })
    expect(ov.status).toBe(403)
  })

  it("PAR-Q con algún «sí»: puede quitar, no sumar ejercicios nuevos", async () => {
    const who = await direct("edita-parq@test.pe", "Diego Paz")
    expect(
      (await env.request("PUT", "/api/me/parq", { token: who.token, json: { ...NO_PARQ, heart: true } })).status,
    ).toBe(200)
    const o = await open(who)
    const day = o.version.content.days[0]
    const found = await req("GET", draft(o, "/catalog?q=curl"), who)
    const pick = found.data.find(
      (a: { caution: string | null; exerciseId: string }) =>
        !a.caution && !o.version.content.days.some((d) => d.rows.some((r) => r.exerciseId === a.exerciseId)),
    )
    await req("POST", draft(o, "/rows"), who, { where: { dayKey: day?.key }, exerciseId: pick.exerciseId }, 1)
    const blocked = await req("POST", `/api/me/plan/edit/${o.threadId}/apply`, who, {
      version: 2,
      idempotencyKey: key(),
    })
    expect(blocked.status).toBe(409)
    expect(blocked.data.error.details.reason).toBe("NEEDS_CLEARANCE")
    await req("POST", draft(o, "/undo"), who)
    await req("DELETE", draft(o, `/rows/${day?.rows[0]?.rowId}`), who, undefined, 3)
    const ok = await req("POST", `/api/me/plan/edit/${o.threadId}/apply`, who, { version: 4, idempotencyKey: key() })
    expect(ok.status).toBe(200)
  })

  it("si el entrenador IA cambió el plan mientras editaba: 409 y la próxima edición parte del plan de hoy", async () => {
    const o = await open(beto)
    await req("DELETE", draft(o, `/rows/${o.version.content.days[0]?.rows[0]?.rowId}`), beto, undefined, 1)
    const r = await activeRoutine(beto)
    await env.db
      .update(routines)
      .set({ version: (r?.version ?? 1) + 1 })
      .where(eq(routines.id, r?.id as string))
    const res = await req("POST", `/api/me/plan/edit/${o.threadId}/apply`, beto, { version: 2, idempotencyKey: key() })
    expect(res.status).toBe(409)
    expect(res.data.error.details.reason).toBe("SUPERSEDED")
    const again = await open(beto)
    expect(again.threadId).not.toBe(o.threadId)
    expect(again.version.number).toBe(1)
  })

  it("lo pausado por dolor se queda pausado al guardar", async () => {
    const o = await open(andrea)
    const r = await activeRoutine(andrea)
    const [first] = await env.db
      .select({ id: routineExercises.id })
      .from(routineExercises)
      .innerJoin(routineDays, eq(routineDays.id, routineExercises.dayId))
      .where(and(eq(routineDays.routineId, r?.id as string), isNull(routineExercises.pausedAt)))
      .limit(1)
    await env.db
      .update(routineExercises)
      .set({ pausedAt: new Date() })
      .where(eq(routineExercises.id, first?.id as string))
    await env.db
      .update(routines)
      .set({ version: (r?.version ?? 1) + 1 })
      .where(eq(routines.id, r?.id as string))
    await req("POST", `/api/me/plan/edit/${o.threadId}/discard`, andrea)
    const fresh = await open(andrea)
    expect(fresh.version.content.days.flatMap((d) => d.rows).map((x) => x.rowId)).not.toContain(first?.id)
    const lastDay = fresh.version.content.days.at(-1)
    await req("DELETE", draft(fresh, `/rows/${lastDay?.rows.at(-1)?.rowId}`), andrea, undefined, 1)
    const saved = await req("POST", `/api/me/plan/edit/${fresh.threadId}/apply`, andrea, {
      version: 2,
      idempotencyKey: key(),
    })
    expect(saved.status).toBe(200)
    const [still] = await env.db
      .select()
      .from(routineExercises)
      .where(eq(routineExercises.id, first?.id as string))
    expect(still?.pausedAt).not.toBeNull()
  })
})

describe("acceso", () => {
  it("solo su propio borrador, solo editar a mano; lo demás de /api/ai sigue cerrado", async () => {
    const o = await open(andrea)
    // Otro directo no ve el borrador de Andrea.
    expect(
      (await req("DELETE", draft(o, `/rows/${o.version.content.days[0]?.rows[0]?.rowId}`), beto, undefined, 1)).status,
    ).toBe(404)
    expect(
      (await req("POST", `/api/me/plan/edit/${o.threadId}/apply`, beto, { version: 1, idempotencyKey: key() })).status,
    ).toBe(404)
    // Lo que no es editar a mano: 403.
    for (const [m, p] of [
      ["GET", "/api/ai/threads"],
      ["GET", `/api/ai/threads/${o.threadId}`],
      ["POST", `/api/ai/threads/${o.threadId}/messages`],
      ["POST", `/api/ai/threads/${o.threadId}/approve`],
      ["POST", `/api/ai/threads/${o.threadId}/client-note`],
      ["GET", draft(o, "/versions")],
      ["POST", draft(o, "/regenerate")],
      ["POST", draft(o, "/restore")],
    ] as const)
      expect((await req(m, p, andrea, m === "GET" ? undefined : {})).status, `${m} ${p}`).toBe(403)
    // Crear hilos de IA, tampoco.
    expect(
      (await req("POST", "/api/ai/threads", andrea, { kind: "adjust_routine", clientId: andrea.id, start: false }))
        .status,
    ).toBe(403)
    // Su hilo del entrenador IA no se edita por esta puerta.
    const coach = (await req("GET", "/api/me/coach", andrea)).data.threadId
    expect(
      (await req("POST", `/api/me/plan/edit/${coach}/apply`, andrea, { version: 1, idempotencyKey: key() })).status,
    ).toBe(404)
    // Un cliente de un gym no tiene esta puerta.
    const owner = await env.signUp("edita-owner@test.pe", "Marta Dueña")
    const gym = (await env.createOrg(owner.token, "Gym Edita")).id
    const client = await env.join(owner.token, gym, "edita-cli@test.pe", "client")
    expect(
      (await env.request("POST", "/api/me/plan/edit", { token: client.token, org: gym, json: { kind: "routine" } }))
        .status,
    ).toBe(403)
    await req("POST", `/api/me/plan/edit/${o.threadId}/discard`, andrea)
  })
})
