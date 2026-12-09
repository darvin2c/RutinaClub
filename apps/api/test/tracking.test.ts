import { addMonths, clientActiveMonth, monthInZone } from "@easygym/db"
import { and, eq } from "drizzle-orm"
import { beforeAll, describe, expect, it } from "vitest"
import { runActiveClientsJob } from "../src/services/active-clients"
import { createTestEnv, type TestEnv, testImage } from "./helpers"

let env: TestEnv
beforeAll(async () => {
  env = await createTestEnv()
})

async function setup(prefix: string) {
  const owner = await env.signUp(`${prefix}-dueno@test.pe`, "Dueño")
  const org = await env.createOrg(owner.token, `Gym ${prefix}`)
  const trainer = await env.join(owner.token, org.id, `${prefix}-t@test.pe`, "trainer")
  const other = await env.join(owner.token, org.id, `${prefix}-t2@test.pe`, "trainer")
  const client = await env.join(trainer.token, org.id, `${prefix}-c@test.pe`, "client")
  return { owner, org, trainer, other, client }
}

describe("check-in y revisión", () => {
  it("el cliente sube check-in con fotos; su entrenador lo revisa", async () => {
    const { owner, org, trainer, other, client } = await setup("ck")
    const C = { token: client.token, org: org.id }
    const T = { token: trainer.token, org: org.id }
    const form = new FormData()
    form.append(
      "data",
      JSON.stringify({
        date: "2026-12-07",
        weightKg: 70.5,
        bodyFatPct: 24,
        measurements: { waistCm: 80, armCm: 30 },
        note: "Bien",
      }),
    )
    for (const s of [1, 2])
      form.append(
        "photos",
        new Blob([(await testImage(s, 600, 900)) as Uint8Array<ArrayBuffer>], { type: "image/png" }),
        `f${s}.png`,
      )
    const ck = await env.request("POST", "/api/checkins", { ...C, form })
    expect(ck.status).toBe(201)
    expect(ck.data).toMatchObject({
      clientId: client.id,
      date: "2026-12-07",
      weightKg: 70.5,
      measurements: { waistCm: 80, armCm: 30 },
      review: null,
    })
    expect(ck.data.photoUrls).toHaveLength(2)

    const tooMany = new FormData()
    tooMany.append("data", JSON.stringify({ date: "2026-12-07" }))
    for (let i = 0; i < 4; i++)
      tooMany.append("photos", new Blob([new Uint8Array([1])], { type: "image/png" }), "x.png")
    expect((await env.request("POST", "/api/checkins", { ...C, form: tooMany })).status).toBe(400)
    const badJson = new FormData()
    badJson.append("data", "{nope")
    expect((await env.request("POST", "/api/checkins", { ...C, form: badJson })).status).toBe(400)

    const pending = await env.request("GET", "/api/checkins?pending=true", T)
    expect(pending.data.map((x: { id: string }) => x.id)).toEqual([ck.data.id])
    expect((await env.request("GET", "/api/checkins?pending=true", { token: other.token, org: org.id })).data).toEqual(
      [],
    )
    expect((await env.request("GET", "/api/dashboard", { token: owner.token, org: org.id })).data.pendingCheckins).toBe(
      1,
    )
    // "Requiere atención" trae la foto del cliente (aquí no tiene: null).
    const attention = (await env.request("GET", "/api/dashboard", { token: owner.token, org: org.id })).data.attention
    expect(attention.find((x: { kind: string }) => x.kind === "checkin_pending").client).toMatchObject({ image: null })

    expect(
      (
        await env.request("POST", `/api/checkins/${ck.data.id}/review`, {
          token: other.token,
          org: org.id,
          json: { comment: "x" },
        })
      ).status,
    ).toBe(404)
    expect(
      (await env.request("POST", `/api/checkins/${ck.data.id}/review`, { ...C, json: { comment: "x" } })).status,
    ).toBe(403)
    const rev = await env.request("POST", `/api/checkins/${ck.data.id}/review`, {
      ...T,
      json: { comment: "Buen avance" },
    })
    expect(rev.status).toBe(200)
    expect(rev.data.review).toMatchObject({ comment: "Buen avance", by: { id: trainer.id } })
    expect((await env.request("GET", "/api/checkins?pending=true", T)).data).toEqual([])

    // Foto del check-in: el cliente y su entrenador sí, el otro entrenador no.
    const path = new URL(ck.data.photoUrls[0]).pathname
    expect((await env.request("GET", path, { token: client.token })).status).toBe(200)
    expect((await env.request("GET", path, { token: trainer.token })).status).toBe(200)
    expect((await env.request("GET", path, { token: other.token })).status).toBe(404)

    const progress = await env.request("GET", `/api/progress?clientId=${client.id}`, T)
    expect(progress.data.weight).toEqual([{ date: "2026-12-07", kg: 70.5 }])
    expect(progress.data.measurements[0]).toMatchObject({ date: "2026-12-07", waistCm: 80 })
    expect(progress.data.photos).toHaveLength(2)
    expect((await env.request("GET", `/api/clients/${client.id}`, T)).data.latestCheckin.id).toBe(ck.data.id)
  })
})

describe("mensajes", () => {
  it("hilo entre cliente y su equipo con no leídos y after", async () => {
    const { owner, org, trainer, other, client } = await setup("ms")
    const C = { token: client.token, org: org.id }
    const T = { token: trainer.token, org: org.id }
    const m1 = await env.request("POST", `/api/threads/${client.id}/messages`, {
      ...C,
      json: { body: "Hola, ¿cambio el arroz?" },
    })
    expect(m1.status).toBe(201)
    expect(m1.data.author).toMatchObject({ id: client.id, role: "client" })
    expect(
      (await env.request("POST", `/api/threads/${trainer.id}/messages`, { ...C, json: { body: "x" } })).status,
    ).toBe(403)
    // El cliente ve solo su propio hilo.
    const own = await env.request("GET", "/api/threads", C)
    expect(own.status).toBe(200)
    expect(own.data.map((t: { client: { id: string } }) => t.client.id)).toEqual([client.id])

    const threads = await env.request("GET", "/api/threads", T)
    expect(threads.data[0]).toMatchObject({
      client: { id: client.id },
      unread: 1,
      lastMessage: { body: "Hola, ¿cambio el arroz?" },
    })
    expect((await env.request("GET", "/api/threads", { token: other.token, org: org.id })).data).toEqual([])
    expect(
      (await env.request("GET", `/api/threads/${client.id}/messages`, { token: other.token, org: org.id })).status,
    ).toBe(404)

    expect((await env.request("POST", `/api/threads/${client.id}/read`, T)).status).toBe(204)
    expect((await env.request("GET", "/api/threads", T)).data[0].unread).toBe(0)
    const ownerThreads = await env.request("GET", "/api/threads", { token: owner.token, org: org.id })
    expect(ownerThreads.data[0].unread).toBe(1)

    const m2 = await env.request("POST", `/api/threads/${client.id}/messages`, {
      ...T,
      json: { body: "Sí, por camote." },
    })
    expect(m2.data.author.role).toBe("trainer")
    const all = await env.request("GET", `/api/threads/${client.id}/messages`, C)
    expect(all.data.map((m: { body: string }) => m.body)).toEqual(["Hola, ¿cambio el arroz?", "Sí, por camote."])
    const after = await env.request(
      "GET",
      `/api/threads/${client.id}/messages?after=${encodeURIComponent(m1.data.createdAt)}`,
      C,
    )
    expect(after.data.map((m: { id: string }) => m.id)).toEqual([m2.data.id])
    expect((await env.request("GET", `/api/threads/${client.id}/messages?after=ayer`, C)).status).toBe(400)
  })
})

describe("clientes activos por mes (cobro)", () => {
  it("cuenta al activar, con el proceso diario y por mes", async () => {
    const { owner, org, trainer, client } = await setup("bi")
    const O = { token: owner.token, org: org.id }
    const month = monthInZone(new Date(), "America/Lima")
    const usage = await env.request("GET", "/api/billing/usage?months=3", O)
    expect(usage.status).toBe(200)
    expect(usage.data).toEqual([
      { month: addMonths(month, -2), activeClients: 0 },
      { month: addMonths(month, -1), activeClients: 0 },
      { month, activeClients: 1 },
    ])
    expect((await env.request("GET", "/api/billing/usage", { token: trainer.token, org: org.id })).status).toBe(403)

    // Un segundo cliente que se da de baja con plazo sigue activo hasta esa fecha.
    const c2 = await env.join(owner.token, org.id, "bi-c2@test.pe", "client")
    await env.db.delete(clientActiveMonth).where(eq(clientActiveMonth.orgId, org.id))
    await env.request("PATCH", `/api/clients/${c2.id}`, { ...O, json: { status: "inactive", endsAt: "2099-01-01" } })
    const c2Row = await env.request("GET", `/api/clients/${c2.id}`, O)
    expect(c2Row.data).toMatchObject({ status: "active", endsAt: "2099-01-01" })
    await env.request("PATCH", `/api/clients/${client.id}`, { ...O, json: { status: "inactive" } })
    expect(
      (await env.request("GET", "/api/clients?status=inactive", O)).data.map(
        (c: { person: { id: string } }) => c.person.id,
      ),
    ).toEqual([client.id])
    expect((await env.request("GET", "/api/clients?status=expiring", O)).data).toEqual([])

    const r = await runActiveClientsJob(env.db)
    expect(r.marked).toBeGreaterThanOrEqual(1)
    const rows = await env.db
      .select()
      .from(clientActiveMonth)
      .where(and(eq(clientActiveMonth.orgId, org.id), eq(clientActiveMonth.month, month)))
    expect(rows.map((x) => x.clientUserId)).toEqual([c2.id])
    // Idempotente
    await runActiveClientsJob(env.db)
    expect((await env.request("GET", "/api/billing/usage?months=1", O)).data).toEqual([{ month, activeClients: 1 }])
    const dash = await env.request("GET", "/api/dashboard", O)
    expect(dash.data.activeClientsThisMonth).toBe(1)
    expect(dash.data.team).toMatchObject({ trainers: 2, nutritionists: 0 })

    // Reactivar lo vuelve a contar.
    await env.request("PATCH", `/api/clients/${client.id}`, {
      ...O,
      json: { status: "active", membershipEndsAt: "2026-12-10" },
    })
    expect((await env.request("GET", "/api/billing/usage?months=1", O)).data[0].activeClients).toBe(2)
  })
})
