import { expect } from "vitest"
import { createTestEnv, type TestEnv } from "./helpers"

export type Who = { token: string; id: string }
export type IaWorld = { env: TestEnv; orgId: string; owner: Who; trainer: Who; nutri: Who; client: Who }

/** Un espacio con dueño, entrenador, nutricionista y una clienta con la ficha completa y sin lesiones. */
export async function iaWorld(prefix: string, opts: { env?: TestEnv } = {}): Promise<IaWorld> {
  const env = opts.env ?? (await createTestEnv())
  const owner = await env.signUp(`${prefix}-owner@test.pe`, "Marta Dueña")
  const orgId = (await env.createOrg(owner.token, `Gym ${prefix}`)).id
  const trainer = await env.join(owner.token, orgId, `${prefix}-trainer@test.pe`, "trainer")
  const nutri = await env.join(owner.token, orgId, `${prefix}-nutri@test.pe`, "nutritionist")
  const client = await env.join(owner.token, orgId, `${prefix}-sofia@test.pe`, "client")
  await env.request("PATCH", `/api/clients/${client.id}`, {
    token: owner.token,
    org: orgId,
    json: { trainerId: trainer.id, nutritionistId: nutri.id },
  })
  await env.request("PATCH", `/api/clients/${client.id}/profile`, {
    token: owner.token,
    org: orgId,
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
      sex: "f",
    },
  })
  return { env, orgId, owner, trainer, nutri, client }
}

const NO_INJURIES = [{ field: "injuries", label: "Lesiones", value: [], confidence: 1, saveToProfile: true }]
const NO_ALLERGIES = [{ field: "allergies", label: "Alergias", value: [], confidence: 1, saveToProfile: true }]

/** Genera y aprueba un plan con la IA (modo simulado). Devuelve el plan aprobado. */
/**
 * El próximo lunes (u hoy, si es lunes) según el reloj de la API: la rutina queda con los días de la semana del
 * borrador (lun/mié/vie), sin importar qué día se corran las pruebas.
 */
export function nextMonday(w: IaWorld) {
  const d = new Date(w.env.deps.now())
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7))
  return d.toISOString().slice(0, 10)
}

export async function approvedPlan(w: IaWorld, kind: "routine" | "diet") {
  const who = kind === "routine" ? w.trainer : w.nutri
  const res = await w.env.request("POST", "/api/ai/threads", {
    token: who.token,
    org: w.orgId,
    json: { kind, clientId: w.client.id, facts: kind === "routine" ? NO_INJURIES : NO_ALLERGIES },
  })
  expect(res.status).toBe(201)
  await w.env.deps.aiRuns.idle()
  const t = (await w.env.request("GET", `/api/ai/threads/${res.data.id}`, { token: who.token, org: w.orgId })).data
  expect(t.version).not.toBeNull()
  const ok = await w.env.request("POST", `/api/ai/threads/${t.id}/approve`, {
    token: who.token,
    org: w.orgId,
    json: { version: t.version.number, startDate: nextMonday(w), clientNote: "", idempotencyKey: `k-${t.id}` },
  })
  expect(ok.status).toBe(200)
  await w.env.deps.notifier.idle()
  return ok.data.plan
}
