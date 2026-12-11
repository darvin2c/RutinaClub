// Calidad de los reemplazos en un pedido real (el de Sofía) y en el chat. La regla, con el catálogo completo, se
// prueba en packages/shared/src/ai/swap.test.ts; aquí, que la API la use de punta a punta.
import { changeRequests, proposals } from "@easygym/db"
import type { RoutineDraft } from "@easygym/shared/api-ia-types"
import { eq } from "drizzle-orm"
import { beforeAll, describe, expect, it } from "vitest"
import { approvedPlan, type IaWorld, iaWorld } from "./setup-ia"

let w: IaWorld
const client = () => ({ token: w.client.token, org: w.orgId })

beforeAll(async () => {
  w = await iaWorld("rz")
  await approvedPlan(w, "routine")
})

async function proposalFor(text: string, kind = "equipment") {
  await w.env.db.update(changeRequests).set({ status: "canceled" }).where(eq(changeRequests.clientId, w.client.id))
  const res = await w.env.request("POST", "/api/me/change-requests", { ...client(), json: { kind, text } })
  expect(res.status).toBe(201)
  await w.env.deps.background.idle()
  const [p] = await w.env.db.select().from(proposals).where(eq(proposals.requestId, res.data.id))
  if (!p) throw new Error("sin propuesta")
  return p
}

/** Cada fila cambiada conserva músculo principal y patrón. */
function expectSameMuscleAndPattern(before: RoutineDraft, after: RoutineDraft) {
  const old = new Map(before.days.flatMap((d) => d.rows.map((r) => [r.rowId, r])))
  let changed = 0
  for (const d of after.days)
    for (const r of d.rows) {
      const o = old.get(r.rowId)
      if (!o || o.exerciseId === r.exerciseId) continue
      changed++
      expect(r.exercise.primaryMuscle, `${o.exercise.name} → ${r.exercise.name}`).toBe(o.exercise.primaryMuscle)
      expect(r.exercise.pattern, `${o.exercise.name} → ${r.exercise.name}`).toBe(o.exercise.pattern)
    }
  return changed
}

describe("reemplazos en un pedido del cliente", () => {
  it("«en casa, sin máquinas, solo mancuernas»: mismo músculo y patrón, con mancuernas o sin equipo", async () => {
    const p = await proposalFor("Hoy entreno en casa, no tengo máquinas, solo mancuernas de 6 kg")
    const before = p.before as RoutineDraft
    const after = p.after as RoutineDraft
    expect((p.changes as unknown[]).length).toBeGreaterThan(0)
    expectSameMuscleAndPattern(before, after)
    const day = after.days.find((d) => d.key === p.scope.dayId)
    for (const r of day?.rows ?? []) expect(["mancuernas", "peso_corporal"]).toContain(r.exercise.equipment)
    // El porqué nombra el pedido y no se excusa por datos.
    expect(p.why).toMatch(/^Pidió entrenar con mancuernas/)
    expect(p.why).not.toMatch(/datos/i)
    // Borrador de la nota al cliente, para que el profesional lo edite.
    expect(p.clientNote).toMatch(/^Hola \S+, ajusté tu /)
  })

  it("«sin barra» y «solo peso corporal»: lo mismo", async () => {
    for (const text of ["Hoy no tengo barra", "Hoy solo con mi peso corporal, en casa sin nada"]) {
      const p = await proposalFor(text)
      expectSameMuscleAndPattern(p.before as RoutineDraft, p.after as RoutineDraft)
    }
  })

  it("dolor de hombro: lo que carga el hombro se cambia por algo del mismo músculo o se quita", async () => {
    const p = await proposalFor("me duele el hombro desde ayer al levantar el brazo", "pain")
    expectSameMuscleAndPattern(p.before as RoutineDraft, p.after as RoutineDraft)
    expect(p.why).toMatch(/molestia en el hombro/)
  })
})
