import { generateKeyPairSync } from "node:crypto"
import { devices, notifications } from "@easygym/db"
import { and, eq } from "drizzle-orm"
import { beforeAll, describe, expect, it } from "vitest"
import { FcmPusher } from "../src/push"
import { Realtime } from "../src/realtime"
import { DEFAULT_PREFS, Notifier } from "../src/services/notify"
import { createTestEnv, openStream, type TestEnv } from "./helpers"

let env: TestEnv
beforeAll(async () => {
  env = await createTestEnv()
})

async function setup(prefix: string) {
  const owner = await env.signUp(`${prefix}-dueno@test.pe`, "Dueño")
  const org = await env.createOrg(owner.token, `Gym ${prefix}`)
  const trainer = await env.join(owner.token, org.id, `${prefix}-t@test.pe`, "trainer")
  const nutri = await env.join(owner.token, org.id, `${prefix}-n@test.pe`, "nutritionist")
  const client = await env.join(trainer.token, org.id, `${prefix}-c@test.pe`, "client")
  return { owner, org, trainer, nutri, client }
}

const inbox = async (token: string, query = "") =>
  (await env.request("GET", `/api/notifications${query}`, { token })).data

describe("dispositivos y preferencias", () => {
  it("registra y borra tokens; un token pasa a quien inicia sesión en ese teléfono", async () => {
    const a = await env.signUp("dev-a@test.pe")
    const b = await env.signUp("dev-b@test.pe")
    const res = await env.request("POST", "/api/devices", {
      token: a.token,
      json: { token: "fcm-token-compartido", platform: "android" },
    })
    expect(res.status).toBe(201)
    expect(res.data).toMatchObject({ platform: "android" })
    expect(
      (await env.request("POST", "/api/devices", { token: a.token, json: { token: "x", platform: "android" } })).status,
    ).toBe(400)
    expect(
      (
        await env.request("POST", "/api/devices", {
          token: a.token,
          json: { token: "fcm-token-otro", platform: "nokia" },
        })
      ).status,
    ).toBe(400)
    await env.request("POST", "/api/devices", {
      token: b.token,
      json: { token: "fcm-token-compartido", platform: "android" },
    })
    const rows = await env.db.select().from(devices).where(eq(devices.token, "fcm-token-compartido"))
    expect(rows.map((r) => r.userId)).toEqual([b.id])
    // Solo borra los suyos.
    expect((await env.request("DELETE", "/api/devices/fcm-token-compartido", { token: a.token })).status).toBe(204)
    expect(await env.db.select().from(devices).where(eq(devices.token, "fcm-token-compartido"))).toHaveLength(1)
    expect((await env.request("DELETE", "/api/devices/fcm-token-compartido", { token: b.token })).status).toBe(204)
    expect(await env.db.select().from(devices).where(eq(devices.token, "fcm-token-compartido"))).toHaveLength(0)
    expect(
      (await env.request("POST", "/api/devices", { json: { token: "sin-sesion-123", platform: "ios" } })).status,
    ).toBe(401)
  })

  it("preferencias: de fábrica, guardar y validar en español", async () => {
    const a = await env.signUp("prefs@test.pe")
    const got = await env.request("GET", "/api/me/notification-prefs", { token: a.token })
    expect(got.data).toEqual(DEFAULT_PREFS)
    const next = { ...DEFAULT_PREFS, push: false, workoutReminder: { enabled: true, time: "06:30" } }
    expect((await env.request("PUT", "/api/me/notification-prefs", { token: a.token, json: next })).data).toEqual(next)
    expect((await env.request("GET", "/api/me/notification-prefs", { token: a.token })).data).toEqual(next)
    const bad = await env.request("PUT", "/api/me/notification-prefs", {
      token: a.token,
      json: { ...next, mealReminder: { enabled: true, time: "25:00" } },
    })
    expect(bad.status).toBe(400)
    expect(bad.data.error.details[0]).toEqual({ path: "mealReminder.time", message: "Escribe la hora como 08:00." })
    const partial = await env.request("PUT", "/api/me/notification-prefs", { token: a.token, json: { push: true } })
    expect(partial.status).toBe(400)
  })
})

describe("bandeja y eventos", () => {
  it("rutina y dieta asignadas o cambiadas, check-in nuevo y revisado; leer y paginar", async () => {
    const { owner, org, trainer, nutri, client } = await setup("ev")
    const T = { token: trainer.token, org: org.id }
    const N = { token: owner.token, org: org.id }
    const C = { token: client.token, org: org.id }
    await env.request("POST", "/api/devices", {
      token: client.token,
      json: { token: "tok-cliente-ev", platform: "android" },
    })
    const live = await openStream(env.app, "/api/notifications/stream", { token: client.token })
    await live.next((e) => e.event === "ready")

    const ex = (await env.request("GET", "/api/exercises", T)).data[0]
    const routine = await env.request("POST", "/api/routines", {
      ...T,
      json: {
        name: "Base",
        isTemplate: true,
        days: [
          { name: "Día A", exercises: [{ exerciseId: ex.id, sets: 3, repsMin: 8, repsMax: 10, restSeconds: 90 }] },
        ],
      },
    })
    const assigned = await env.request("POST", `/api/routines/${routine.data.id}/assign`, {
      ...T,
      json: { clientId: client.id, startDate: "2026-12-01" },
    })
    const pushed = await live.next((e) => e.event === "notification")
    expect(JSON.parse(pushed.data)).toMatchObject({
      kind: "routine_assigned",
      title: "Tienes una rutina nueva",
      body: "ev-t te asignó Base.",
      data: { clientId: client.id, routineId: assigned.data.id },
      org: { id: org.id, name: "Gym ev" },
      readAt: null,
    })
    // Cambiar la plantilla no avisa; cambiar la rutina del cliente sí.
    await env.request("PUT", `/api/routines/${routine.data.id}`, {
      ...T,
      json: { name: "Base 2", isTemplate: true, days: [] },
    })
    const changed = await env.request("PUT", `/api/routines/${assigned.data.id}`, {
      ...T,
      json: {
        name: "Base",
        isTemplate: false,
        days: assigned.data.days.map((d: { name: string }) => ({ name: d.name, exercises: [] })),
      },
    })
    expect(changed.status, JSON.stringify(changed.data)).toBe(200)
    const diet = await env.request("POST", "/api/diets", {
      ...N,
      json: {
        name: "Plan 1800",
        isTemplate: true,
        kcalTarget: 1800,
        proteinG: 120,
        carbsG: 200,
        fatG: 55,
        meals: [{ name: "Desayuno", time: "07:30", exchanges: { cereales: 2 }, exampleMenu: "Avena" }],
      },
    })
    expect(diet.status, JSON.stringify(diet.data)).toBe(201)
    const dietAssigned = await env.request("POST", `/api/diets/${diet.data.id}/assign`, {
      ...N,
      json: { clientId: client.id, startDate: "2026-12-01" },
    })
    expect(dietAssigned.status).toBe(201)

    const form = new FormData()
    form.append("data", JSON.stringify({ date: "2026-12-07", weightKg: 71 }))
    const ck = await env.request("POST", "/api/checkins", { ...C, form })
    await env.request("POST", `/api/checkins/${ck.data.id}/review`, { ...T, json: { comment: "¡Bien! Sigue así." } })
    await env.deps.notifier.idle()
    live.close()

    const page = await inbox(client.token)
    expect(page.items.map((n: { kind: string }) => n.kind)).toEqual([
      "checkin_reviewed",
      "diet_assigned",
      "routine_changed",
      "routine_assigned",
    ])
    expect(page.items[0]).toMatchObject({
      title: "ev-t revisó tu check-in",
      body: "¡Bien! Sigue así.",
      data: { checkinId: ck.data.id },
    })
    expect(page.unreadCount).toBe(4)
    expect(env.pusher.sent.filter((p) => p.token === "tok-cliente-ev")).toHaveLength(4)
    // El equipo a cargo recibe el check-in nuevo (entrenador asignado; el nutricionista no está asignado).
    const staff = await inbox(trainer.token)
    expect(staff.items[0]).toMatchObject({ kind: "checkin_submitted", title: "Nuevo check-in de ev-c" })
    expect((await inbox(nutri.token)).items).toHaveLength(0)

    // Paginación y marcar leído.
    const p1 = await inbox(client.token, "?limit=3")
    expect(p1.items).toHaveLength(3)
    const p2 = await inbox(client.token, `?limit=3&cursor=${p1.nextCursor}`)
    expect(p2.items).toHaveLength(1)
    expect(p2.nextCursor).toBeNull()
    const r1 = await env.request("POST", "/api/notifications/read", {
      token: client.token,
      json: { ids: [page.items[0].id] },
    })
    expect(r1.data).toEqual({ unreadCount: 3 })
    expect((await inbox(client.token, "?unread=true")).items).toHaveLength(3)
    expect((await env.request("POST", "/api/notifications/read", { token: client.token, json: {} })).data).toEqual({
      unreadCount: 0,
    })
    // Nadie lee los de otro.
    const other = await env.request("POST", "/api/notifications/read", {
      token: trainer.token,
      json: { ids: [page.items[1].id] },
    })
    expect(other.data.unreadCount).toBe(1)
  })

  it("respeta preferencias: categoría apagada no avisa; push apagado deja solo la bandeja", async () => {
    const { org, trainer, client } = await setup("pr")
    const T = { token: trainer.token, org: org.id }
    await env.request("POST", "/api/devices", {
      token: client.token,
      json: { token: "tok-cliente-pr", platform: "ios" },
    })
    await env.request("PUT", "/api/me/notification-prefs", {
      token: client.token,
      json: { ...DEFAULT_PREFS, messages: false, push: false },
    })
    await env.request("POST", `/api/threads/${client.id}/messages`, { ...T, json: { body: "hola" } })
    const ex = (await env.request("GET", "/api/exercises", T)).data[0]
    const r = await env.request("POST", "/api/routines", {
      ...T,
      json: {
        name: "R",
        isTemplate: true,
        days: [{ name: "A", exercises: [{ exerciseId: ex.id, sets: 1, repsMin: 1, repsMax: 2, restSeconds: 30 }] }],
      },
    })
    await env.request("POST", `/api/routines/${r.data.id}/assign`, {
      ...T,
      json: { clientId: client.id, startDate: "2026-12-01" },
    })
    await env.deps.notifier.idle()
    expect((await inbox(client.token)).items.map((n: { kind: string }) => n.kind)).toEqual(["routine_assigned"])
    expect(env.pusher.sent.filter((p) => p.token === "tok-cliente-pr")).toHaveLength(0)
  })
})

describe("FCM HTTP v1", () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 })
  const account = {
    project_id: "easygym-prueba",
    client_email: "push@easygym-prueba.iam.gserviceaccount.com",
    private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  }

  it("pide el token OAuth con JWT firmado, lo reutiliza y manda el mensaje", async () => {
    const calls: { url: string; init: RequestInit }[] = []
    const fetchFn = (async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      if (url.includes("oauth2")) return Response.json({ access_token: "ya29.token", expires_in: 3600 })
      return Response.json({ name: "projects/easygym-prueba/messages/1" })
    }) as unknown as typeof fetch
    const logs: string[] = []
    const fcm = new FcmPusher(account, (m) => logs.push(m), fetchFn)
    expect(await fcm.send("tok-1", { title: "Hola", body: "Cuerpo", data: { clientId: "c1" } })).toBe("sent")
    expect(await fcm.send("tok-2", { title: "Otra", body: "Más", data: {} })).toBe("sent")
    expect(calls.map((c) => c.url)).toEqual([
      "https://oauth2.googleapis.com/token",
      "https://fcm.googleapis.com/v1/projects/easygym-prueba/messages:send",
      "https://fcm.googleapis.com/v1/projects/easygym-prueba/messages:send",
    ])
    const form = new URLSearchParams(String(calls[0]?.init.body))
    expect(form.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:jwt-bearer")
    const [header, claims] = (form.get("assertion") as string)
      .split(".")
      .slice(0, 2)
      .map((p) => JSON.parse(Buffer.from(p, "base64url").toString() || "{}"))
    expect(header).toEqual({ alg: "RS256", typ: "JWT" })
    expect(claims).toMatchObject({
      iss: account.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
    })
    expect((calls[1]?.init.headers as Record<string, string>).authorization).toBe("Bearer ya29.token")
    expect(JSON.parse(String(calls[1]?.init.body))).toMatchObject({
      message: { token: "tok-1", notification: { title: "Hola", body: "Cuerpo" }, data: { clientId: "c1" } },
    })
    // El log deja constancia de cada envío real, con el id que devuelve FCM.
    expect(logs).toEqual(["FCM envió tok-1… · Hola (1)", "FCM envió tok-2… · Otra (1)"])
  })

  it("un token dado de baja se borra del dispositivo; otros errores no", async () => {
    const fetchFn = (async (url: string, init: RequestInit) => {
      if (url.includes("oauth2")) return Response.json({ access_token: "t", expires_in: 3600 })
      const token = JSON.parse(String(init.body)).message.token
      if (token === "tok-muerto")
        return Response.json(
          { error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } },
          { status: 404 },
        )
      return new Response("caído", { status: 503 })
    }) as unknown as typeof fetch
    const logs: string[] = []
    const pusher = new FcmPusher(account, (m) => logs.push(m), fetchFn)
    const notifier = new Notifier({ db: env.db, pusher, realtime: new Realtime(), log: (m) => logs.push(m) })
    const u = await env.signUp("fcm-baja@test.pe")
    await env.request("POST", "/api/devices", { token: u.token, json: { token: "tok-muerto", platform: "android" } })
    await env.request("POST", "/api/devices", {
      token: u.token,
      json: { token: "tok-vivo-pero-falla", platform: "android" },
    })
    const n = await notifier.send({
      userIds: [u.id],
      orgId: null,
      kind: "message",
      category: "messages",
      title: "Hola",
      body: "x",
    })
    expect(n).toBe(1)
    const left = await env.db.select({ token: devices.token }).from(devices).where(eq(devices.userId, u.id))
    expect(left.map((d) => d.token)).toEqual(["tok-vivo-pero-falla"])
    expect(logs.some((l) => l.includes("FCM respondió 503"))).toBe(true)
    const [row] = await env.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, u.id)))
    expect(row?.pushedAt).toBeNull()
  })
})
