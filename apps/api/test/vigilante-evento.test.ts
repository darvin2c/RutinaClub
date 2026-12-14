import { proposals, riskSignals } from "@easygym/db"
import { and, eq } from "drizzle-orm"
import { beforeAll, describe, expect, it } from "vitest"
import type { Deps } from "../src/deps"
import { orgRow } from "../src/services/proposals"
import { WatcherQueue, watchClient } from "../src/services/watcher"
import { approvedPlan, type IaWorld, iaWorld } from "./setup-ia"

// La pasada del vigilante por evento (docs/API-IA.md §5): al registrar algo, sin esperar a la de la noche.
// En las demás pruebas está apagada (`WatcherQueue(-1)`); aquí se enciende con espera cero.

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const tick = () => new Promise((r) => setTimeout(r, 20))

describe("WatcherQueue", () => {
  function fakeDeps() {
    const runs: string[] = []
    const deps = { background: { run: (label: string) => runs.push(label) } } as unknown as Deps
    return { deps, runs }
  }

  it("junta los avisos del mismo cliente en una sola pasada; otro cliente tiene la suya", async () => {
    const q = new WatcherQueue(0)
    const { deps, runs } = fakeDeps()
    q.poke(deps, "org1", "c1")
    q.poke(deps, "org1", "c1")
    q.poke(deps, "org1", "c2")
    await tick()
    expect(runs).toEqual(["Vigilante", "Vigilante"])
    // Pasada la espera, un aviso nuevo vuelve a programar otra.
    q.poke(deps, "org1", "c1")
    await tick()
    expect(runs).toHaveLength(3)
  })

  it("apagada (-1) no programa nada, y stop() cancela lo pendiente", async () => {
    const { deps, runs } = fakeDeps()
    new WatcherQueue(-1).poke(deps, "org1", "c1")
    const q = new WatcherQueue(50)
    q.poke(deps, "org1", "c1")
    q.stop()
    await new Promise((r) => setTimeout(r, 80))
    expect(runs).toEqual([])
  })
})

describe("la pasada por evento, de punta a punta", () => {
  let w: IaWorld
  beforeAll(async () => {
    w = await iaWorld("ve")
    await approvedPlan(w, "routine")
    await approvedPlan(w, "diet")
  })

  it("dos check-ins con una bajada rápida abren la señal perdida_rapida sin llamar al vigilante a mano", async () => {
    Object.assign(w.env.deps, { watcher: new WatcherQueue(0) })
    const form = (date: string, weightKg: number) => {
      const f = new FormData()
      f.set("data", JSON.stringify({ date, weightKg }))
      return f
    }
    const as = { token: w.client.token, org: w.orgId }
    expect((await w.env.request("POST", "/api/checkins", { ...as, form: form(day(-14), 70) })).status).toBe(201)
    expect((await w.env.request("POST", "/api/checkins", { ...as, form: form(day(0), 67.6) })).status).toBe(201)
    await tick()
    await w.env.deps.background.idle()
    const open = await w.env.db
      .select()
      .from(riskSignals)
      .where(and(eq(riskSignals.userId, w.client.id), eq(riskSignals.kind, "perdida_rapida")))
    expect(open).toHaveLength(1)
    expect(open[0]?.sourceType).toBe("watcher")
  })

  it("dos pasadas a la vez del mismo cliente van en fila: ni la señal ni la propuesta se duplican", async () => {
    // Después de la prueba anterior: la señal y la propuesta weight_fast ya están abiertas. Se cierran para empezar de cero.
    await w.env.db.delete(riskSignals).where(eq(riskSignals.userId, w.client.id))
    await w.env.db.delete(proposals).where(eq(proposals.clientId, w.client.id))
    const org = await orgRow(w.env.deps, w.orgId)
    await Promise.all([1, 2, 3].map(() => watchClient(w.env.deps, org, w.client.id)))
    const open = await w.env.db
      .select()
      .from(riskSignals)
      .where(and(eq(riskSignals.userId, w.client.id), eq(riskSignals.kind, "perdida_rapida")))
    expect(open).toHaveLength(1)
    const fast = await w.env.db
      .select()
      .from(proposals)
      .where(and(eq(proposals.clientId, w.client.id), eq(proposals.rule, "weight_fast")))
    expect(fast).toHaveLength(1)
  })
})
