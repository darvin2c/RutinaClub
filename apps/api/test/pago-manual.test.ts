// El pago a mano (src/pago-manual.ts) sobre la base: suma meses, reactiva al entrenador IA y se puede quitar.
import { beforeAll, describe, expect, it } from "vitest"
import { recordManualPayment } from "../src/services/manual-payment"
import { createTestEnv, type TestEnv } from "./helpers"

const NO_PARQ = {
  heart: false,
  chestPain: false,
  dizziness: false,
  bloodPressure: false,
  joints: false,
  pregnancy: false,
}
const DAY = 86_400_000
let env: TestEnv

beforeAll(async () => {
  env = await createTestEnv()
})

describe("pago a mano del espacio personal", () => {
  it("vencida → pagada un mes: activa y el entrenador responde; otro mes se suma; 0 lo quita", async () => {
    const start = new Date("2026-12-01T15:00:00Z")
    env.deps.now = () => start
    const p = await env.signUp("pago-lu@test.pe", "Lu Paga")
    const res = await env.request("POST", "/api/onboarding/direct", {
      token: p.token,
      json: { profile: { goal: "bajar_grasa" }, parq: NO_PARQ },
    })
    const as = { token: p.token, org: res.data.org.id as string }
    await env.request("POST", "/api/me/subscription/trial", as)

    const later = new Date(start.getTime() + 20 * DAY)
    env.deps.now = () => later
    expect((await env.request("GET", "/api/me/subscription", as)).data.status).toBe("lapsed")
    expect((await env.request("POST", "/api/me/coach/messages", { ...as, json: { body: "hola" } })).status).toBe(409)

    const one = await recordManualPayment(env.db, "PAGO-lu@test.pe", 1, later)
    expect(one).toMatchObject({ ok: true, before: null, paidUntil: new Date("2027-01-21T15:00:00Z") })
    expect((await env.request("GET", "/api/me/subscription", as)).data.status).toBe("active")
    expect((await env.request("POST", "/api/me/coach/messages", { ...as, json: { body: "hola" } })).status).toBe(202)

    // Paga otro mes antes de que venza: se suma a lo que ya tenía, no a hoy.
    const two = await recordManualPayment(env.db, "pago-lu@test.pe", 1, later)
    expect(two).toMatchObject({ ok: true, paidUntil: new Date("2027-02-21T15:00:00Z") })

    expect(await recordManualPayment(env.db, "pago-lu@test.pe", 0, later)).toMatchObject({ ok: true, paidUntil: null })
    expect((await env.request("GET", "/api/me/subscription", as)).data.status).toBe("lapsed")
  })

  it("sin cuenta, o sin espacio personal, no cambia nada", async () => {
    expect(await recordManualPayment(env.db, "nadie@test.pe", 1, new Date())).toEqual({
      ok: false,
      reason: "NOT_FOUND",
    })
    const owner = await env.signUp("pago-gym@test.pe", "Dueño Gym")
    await env.createOrg(owner.token, "Gym Pago")
    expect(await recordManualPayment(env.db, "pago-gym@test.pe", 1, new Date())).toEqual({
      ok: false,
      reason: "NO_PERSONAL",
    })
  })
})
