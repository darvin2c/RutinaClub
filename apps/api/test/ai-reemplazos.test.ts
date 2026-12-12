// Calidad de los reemplazos en un pedido real (el de Sofía) y en el chat. La regla, con el catálogo completo, se
// prueba en packages/shared/src/ai/swap.test.ts; aquí, que la API la use de punta a punta.
import { changeRequests, proposals } from "@easygym/db"
import { COMPATIBLE } from "@easygym/shared/ai/swap"
import type { RoutineDraft } from "@easygym/shared/api-ia-types"
import { eq } from "drizzle-orm"
import { beforeAll, describe, expect, it } from "vitest"
import { approvedPlan, type IaWorld, iaWorld } from "./setup-ia"

let w: IaWorld
const client = () => ({ token: w.client.token, org: w.orgId })

// Los pedidos son «para hoy», así que el día de la semana decide qué ejercicios entran. Reloj fijo en un viernes a
// mediodía de Lima: con el reloj real, un sábado o domingo la prueba del hombro no tenía qué revisar.
const FRIDAY_NOON = new Date("2026-12-11T17:00:00Z").getTime()
const started = Date.now()

beforeAll(async () => {
  w = await iaWorld("rz")
  w.env.deps.now = () => new Date(FRIDAY_NOON + (Date.now() - started))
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

/** Cada fila cambiada conserva el músculo principal; el patrón es el mismo o uno compatible, y entonces el porqué lo dice. */
function expectSameMuscleAndPattern(before: RoutineDraft, after: RoutineDraft, why = "") {
  const old = new Map(before.days.flatMap((d) => d.rows.map((r) => [r.rowId, r])))
  let changed = 0
  for (const d of after.days)
    for (const r of d.rows) {
      const o = old.get(r.rowId)
      if (!o || o.exerciseId === r.exerciseId) continue
      changed++
      expect(r.exercise.primaryMuscle, `${o.exercise.name} → ${r.exercise.name}`).toBe(o.exercise.primaryMuscle)
      if (r.exercise.pattern !== o.exercise.pattern) {
        expect(COMPATIBLE[o.exercise.pattern], `${o.exercise.name} → ${r.exercise.name}`).toContain(r.exercise.pattern)
        expect(why).toContain(`${r.exercise.name.toLowerCase()} (parecido, no igual)`)
      }
    }
  return changed
}

describe("reemplazos en un pedido del cliente", () => {
  it("«en casa, sin máquinas, solo mancuernas»: mismo músculo y patrón, con mancuernas o sin equipo", async () => {
    const p = await proposalFor("Hoy entreno en casa, no tengo máquinas, solo mancuernas de 6 kg")
    const before = p.before as RoutineDraft
    const after = p.after as RoutineDraft
    expect((p.changes as unknown[]).length).toBeGreaterThan(0)
    expectSameMuscleAndPattern(before, after, p.why)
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
      expectSameMuscleAndPattern(p.before as RoutineDraft, p.after as RoutineDraft, p.why)
    }
  })

  it("dolor de hombro: lo que carga el hombro se cambia por algo del mismo músculo o se quita", async () => {
    const p = await proposalFor("me duele el hombro desde ayer al levantar el brazo", "pain")
    expectSameMuscleAndPattern(p.before as RoutineDraft, p.after as RoutineDraft, p.why)
    expect(p.why).toMatch(/molestia en el hombro/)
    // Lo que todavía usa el hombro queda con aviso al profesional, y un pedido por dolor nunca se aprueba solo.
    const after = p.after as RoutineDraft
    const loaded = (p.warnings as { code: string; message: string; rowId: string | null }[]).filter(
      (x) => x.code === "PAIN_REVIEW",
    )
    for (const wr of loaded) {
      expect(wr.message).toMatch(/^Revisa: dolor de hombro\./)
      expect(after.days.some((d) => d.rows.some((r) => r.rowId === wr.rowId))).toBe(true)
    }
    expect(p.status).toBe("pending")
  })
  it("dolor de hombro con un reemplazo que todavía usa el hombro: queda, con aviso «Revisa» al profesional", async () => {
    // Un empuje con banda que carga poco el hombro (1), del mismo músculo y patrón que fondos en banco.
    const made = await w.env.request("POST", "/api/exercises", {
      token: w.trainer.token,
      org: w.orgId,
      json: {
        name: "Press de tríceps con banda",
        primaryMuscle: "triceps",
        equipment: "banda",
        level: "principiante",
        safety: { pattern: "empuje_h", jointLoad: { hombro: 1 }, impact: false, timed: false, stance: "de_pie" },
      },
    })
    expect(made.status).toBe(201)
    const p = await proposalFor("me duele el hombro desde ayer al levantar el brazo", "pain")
    const review = (p.warnings as { code: string; severity: string; message: string }[]).filter(
      (x) => x.code === "PAIN_REVIEW",
    )
    expect(review.length).toBeGreaterThan(0)
    expect(review[0]).toMatchObject({ severity: "warn" })
    expect(review[0]?.message).toMatch(/^Revisa: dolor de hombro\. Press de tríceps con banda todavía usa esa zona/)
    expect(p.status).toBe("pending")
  })
})
