// Editar a mano una plantilla con la mesa de trabajo: se abre un ajuste sin cliente sobre la plantilla, se edita con
// las rutas de siempre del borrador y al aprobar se guarda en el sitio (mismo id, otra versión).
import { routines } from "@easygym/db"
import type { RoutineDraft } from "@easygym/shared/api-ia-types"
import { eq } from "drizzle-orm"
import { beforeAll, describe, expect, it } from "vitest"
import { approvedPlan, type IaWorld, iaWorld, type Who } from "./setup-ia"

let w: IaWorld
let other: IaWorld
const today = () => new Date().toISOString().slice(0, 10)
const as = (who: { token: string }, world = w) => ({ token: who.token, org: world.orgId })

beforeAll(async () => {
  w = await iaWorld("pte")
  other = await iaWorld("pto", { env: w.env })
})

async function approved(who: Who, json: Record<string, unknown>) {
  const res = await w.env.request("POST", "/api/ai/threads", { ...as(who), json })
  expect(res.status).toBe(201)
  await w.env.deps.aiRuns.idle()
  const t = (await w.env.request("GET", `/api/ai/threads/${res.data.id}`, as(who))).data
  const ok = await w.env.request("POST", `/api/ai/threads/${t.id}/approve`, {
    ...as(who),
    json: { version: t.version.number, startDate: today(), idempotencyKey: `k-${t.id}` },
  })
  expect(ok.status, JSON.stringify(ok.data)).toBe(200)
  return ok.data.plan as { id: string; name: string; version: number }
}

describe("editar a mano una plantilla", () => {
  it("rutina: abre la mesa sobre la plantilla, se edita y al aprobar se guarda en el sitio", async () => {
    const tpl = await approved(w.trainer, { kind: "routine", clientId: null, request: "Fuerza 3 días" })
    const open = await w.env.request("POST", `/api/routines/${tpl.id}/edit`, as(w.trainer))
    expect(open.status).toBe(201)
    const thread = open.data.thread
    expect(thread).toMatchObject({ kind: "adjust_routine", client: null, status: "open" })
    // Volver a abrir retoma la misma edición.
    const again = await w.env.request("POST", `/api/routines/${tpl.id}/edit`, as(w.trainer))
    expect(again.status).toBe(200)
    expect(again.data.thread.id).toBe(thread.id)

    const t = (await w.env.request("GET", `/api/ai/threads/${thread.id}`, as(w.trainer))).data
    const v1 = t.version as { draftId: string; number: number; content: RoutineDraft }
    expect(v1.number).toBe(1)
    const day = v1.content.days[0]
    const gone = day?.rows[0]
    const del = await w.env.request("DELETE", `/api/ai/drafts/${v1.draftId}/rows/${gone?.rowId}`, {
      ...as(w.trainer),
      headers: { "if-match": "1" },
    })
    expect(del.status, JSON.stringify(del.data)).toBe(200)

    const ok = await w.env.request("POST", `/api/ai/threads/${thread.id}/approve`, {
      ...as(w.trainer),
      json: { version: 2, startDate: today(), idempotencyKey: `k-edit-${thread.id}` },
    })
    expect(ok.status, JSON.stringify(ok.data)).toBe(200)
    expect(ok.data.plan.id).toBe(tpl.id)
    expect(ok.data.message.body).toBe("Guardado como plantilla.")
    const [row] = await w.env.db.select().from(routines).where(eq(routines.id, tpl.id))
    expect(row).toMatchObject({ isTemplate: true, clientId: null, version: tpl.version + 1 })
    const after = (await w.env.request("GET", `/api/routines/${tpl.id}`, as(w.trainer))).data
    const rows = after.days.flatMap((d: { exercises: { id: string }[] }) => d.exercises)
    expect(rows.some((r: { id: string }) => r.id === gone?.rowId)).toBe(false)

    // Cambiada la plantilla, una nueva edición parte de la versión de hoy.
    const next = await w.env.request("POST", `/api/routines/${tpl.id}/edit`, as(w.trainer))
    expect(next.status).toBe(201)
    expect(next.data.thread.id).not.toBe(thread.id)
  })

  it("dieta: la nutricionista la edita y se guarda en el sitio", async () => {
    const tpl = await approved(w.nutri, { kind: "diet", clientId: null, request: "Para bajar, 1800 kcal" })
    const open = await w.env.request("POST", `/api/diets/${tpl.id}/edit`, as(w.nutri))
    expect(open.status).toBe(201)
    expect(open.data.thread).toMatchObject({ kind: "adjust_diet", client: null })
    const t = (await w.env.request("GET", `/api/ai/threads/${open.data.thread.id}`, as(w.nutri))).data
    // Sin tocar nada, aprobar igual deja la plantilla en su sitio.
    const ok = await w.env.request("POST", `/api/ai/threads/${t.id}/approve`, {
      ...as(w.nutri),
      json: { version: t.version.number, startDate: today(), idempotencyKey: `k-edit-${t.id}` },
    })
    expect(ok.status, JSON.stringify(ok.data)).toBe(200)
    expect(ok.data.plan.id).toBe(tpl.id)
  })

  it("la nutricionista no edita rutinas; una plantilla de otro espacio o un plan de cliente no se abren", async () => {
    const tpl = await approved(w.trainer, { kind: "routine", clientId: null, request: "Full body 2 días" })
    expect((await w.env.request("POST", `/api/routines/${tpl.id}/edit`, as(w.nutri))).status).toBe(403)
    expect((await w.env.request("POST", `/api/routines/${tpl.id}/edit`, as(other.owner, other))).status).toBe(404)
    const plan = await approvedPlan(w, "routine")
    expect((await w.env.request("POST", `/api/routines/${plan.id}/edit`, as(w.trainer))).status).toBe(404)
  })
})
