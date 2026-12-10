import { messages, notifications } from "@easygym/db"
import { and, eq } from "drizzle-orm"
import { beforeAll, describe, expect, it } from "vitest"
import { createTestEnv, imageForm, openStream, type TestEnv, testImage } from "./helpers"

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
  return {
    owner,
    org,
    trainer,
    other,
    client,
    C: { token: client.token, org: org.id },
    T: { token: trainer.token, org: org.id },
  }
}

const photoForm = async (bodyText: string, count: number) => {
  const form = new FormData()
  if (bodyText) form.append("body", bodyText)
  for (let i = 0; i < count; i++)
    form.append(
      "photos",
      new Blob([(await testImage(i + 3, 800, 600)) as Uint8Array<ArrayBuffer>], { type: "image/png" }),
    )
  return form
}

describe("mensajes con fotos, leído y paginación", () => {
  it("envía fotos por multipart, las sirve solo a quien tiene acceso y marca leído por persona", async () => {
    const { org, trainer, other, client, C, T } = await setup("mf")
    const sent = await env.request("POST", `/api/threads/${client.id}/messages`, {
      ...C,
      form: await photoForm("Mi almuerzo", 2),
    })
    expect(sent.status).toBe(201)
    expect(sent.data.body).toBe("Mi almuerzo")
    expect(sent.data.photoUrls).toHaveLength(2)
    expect(sent.data.readBy).toEqual([])
    const path = new URL(sent.data.photoUrls[0]).pathname
    expect((await env.request("GET", path, { token: trainer.token })).status).toBe(200)
    expect((await env.request("GET", path, { token: other.token })).status).toBe(404)

    // Solo fotos, sin texto.
    const onlyPhoto = await env.request("POST", `/api/threads/${client.id}/messages`, {
      ...T,
      form: await photoForm("", 1),
    })
    expect(onlyPhoto.status).toBe(201)
    expect(onlyPhoto.data.body).toBe("")
    // Vacío o demasiadas fotos.
    const empty = await env.request("POST", `/api/threads/${client.id}/messages`, { ...T, json: { body: "   " } })
    expect(empty.status).toBe(400)
    expect(empty.data.error.message).toBe("Escribe un mensaje o adjunta una foto.")
    const four = await env.request("POST", `/api/threads/${client.id}/messages`, {
      ...C,
      form: await photoForm("x", 4),
    })
    expect(four.status).toBe(400)
    const long = await env.request("POST", `/api/threads/${client.id}/messages`, {
      ...C,
      json: { body: "a".repeat(4001) },
    })
    expect(long.status).toBe(400)

    // Leído por persona: el entrenador lee; el mensaje del cliente queda leído por él.
    expect((await env.request("POST", `/api/threads/${client.id}/read`, T)).status).toBe(204)
    const list = await env.request("GET", `/api/threads/${client.id}/messages`, C)
    const mine = list.data.find((m: { id: string }) => m.id === sent.data.id)
    expect(mine.readBy).toEqual([{ id: trainer.id, name: "mf-t", image: null }])
    const theirs = list.data.find((m: { id: string }) => m.id === onlyPhoto.data.id)
    expect(theirs.readBy).toEqual([])
    expect((await env.request("GET", "/api/threads", T)).data[0].unread).toBe(0)
    expect((await env.request("GET", "/api/threads", C)).data[0].unread).toBe(1)
    expect(org.id).toBeTruthy()
  })

  it("pagina hacia atrás con X-Next-Cursor sin saltar ni repetir", async () => {
    const { trainer, client, C, T } = await setup("mp")
    const base = Date.now() - 3600_000
    // 125 mensajes, algunos con la misma hora para probar el desempate por id.
    await env.db.insert(messages).values(
      Array.from({ length: 125 }, (_, i) => ({
        orgId: C.org,
        clientId: client.id,
        authorId: i % 2 ? client.id : trainer.id,
        body: `m${i}`,
        createdAt: new Date(base + Math.floor(i / 3) * 1000),
      })),
    )
    const seen: string[] = []
    let cursor: string | null = null
    let pages = 0
    do {
      const res = await env.request(
        "GET",
        `/api/threads/${client.id}/messages?limit=50${cursor ? `&cursor=${cursor}` : ""}`,
        T,
      )
      expect(res.status).toBe(200)
      seen.unshift(...res.data.map((m: { body: string }) => m.body))
      cursor = res.headers.get("x-next-cursor")
      pages++
    } while (cursor && pages < 10)
    expect(pages).toBe(3)
    expect(seen).toHaveLength(125)
    expect(new Set(seen).size).toBe(125)
    expect((await env.request("GET", `/api/threads/${client.id}/messages?limit=500`, T)).status).toBe(400)
    expect((await env.request("GET", `/api/threads/${client.id}/messages?cursor=basura`, T)).status).toBe(400)
  })
})

describe("fotos de perfil en mensajes y avisos", () => {
  it("autor, hilos, visto, SSE, avisos y panel traen image", async () => {
    const { org, trainer, client, C, T } = await setup("mi")
    const putPhoto = async (token: string, seed: number) =>
      (await env.request("PUT", "/api/me/photo", { token, form: imageForm("file", await testImage(seed)) })).data
        .image as string
    const clientImg = await putPhoto(client.token, 11)
    const trainerImg = await putPhoto(trainer.token, 12)

    const stream = await openStream(env.app, `/api/threads/${client.id}/stream`, C)
    await stream.next((e) => e.event === "ready")
    const sent = await env.request("POST", `/api/threads/${client.id}/messages`, { ...T, json: { body: "Hola" } })
    expect(sent.data.author).toEqual({ id: trainer.id, name: "mi-t", role: "trainer", image: trainerImg })
    const ev = await stream.next((e) => e.event === "message")
    expect(JSON.parse(ev.data).author.image).toBe(trainerImg)

    await env.request("POST", `/api/threads/${client.id}/read`, C)
    const read = await stream.next((e) => e.event === "read")
    expect(JSON.parse(read.data).person).toEqual({ id: client.id, name: "mi-c", image: clientImg })
    stream.close()

    const list = await env.request("GET", `/api/threads/${client.id}/messages`, T)
    expect(list.data.at(-1).readBy).toEqual([{ id: client.id, name: "mi-c", image: clientImg }])
    const threads = await env.request("GET", "/api/threads", T)
    expect(threads.data[0].client).toEqual({ id: client.id, name: "mi-c", image: clientImg })

    // Aviso del mensaje: al cliente le muestra quién escribió; al equipo, el cliente que escribió.
    await env.request("POST", `/api/threads/${client.id}/messages`, { ...C, json: { body: "Gracias" } })
    await env.deps.notifier.idle()
    const mine = await env.request("GET", "/api/notifications", { token: client.token })
    expect(mine.data.items[0].person).toEqual({ id: trainer.id, name: "mi-t", image: trainerImg })
    const staff = await env.request("GET", `/api/notifications?orgId=${org.id}`, { token: trainer.token })
    expect(staff.data.items[0].person).toEqual({ id: client.id, name: "mi-c", image: clientImg })

    // Sin foto: image null.
    await env.request("DELETE", "/api/me/photo", { token: client.token })
    const after = await env.request("GET", "/api/threads", T)
    expect(after.data[0].client.image).toBeNull()
  })
})

describe("tiempo real (SSE)", () => {
  it("entrega mensajes y lecturas en vivo, reenvía con Last-Event-ID y acepta ?orgId=", async () => {
    const { org, trainer, client, C, T } = await setup("sse")
    // El cliente abre su hilo con ?orgId= (como EventSource del navegador).
    const stream = await openStream(env.app, `/api/threads/${client.id}/stream?orgId=${org.id}`, {
      token: client.token,
    })
    expect(stream.res.status).toBe(200)
    expect(stream.res.headers.get("content-type")).toContain("text/event-stream")
    await stream.next((e) => e.event === "ready")

    const sent = await env.request("POST", `/api/threads/${client.id}/messages`, {
      ...T,
      json: { body: "¿Cómo te fue?" },
    })
    const ev = await stream.next((e) => e.event === "message")
    expect(ev.id).toBe(sent.data.id)
    expect(JSON.parse(ev.data)).toMatchObject({ body: "¿Cómo te fue?", author: { id: trainer.id, role: "trainer" } })

    await env.request("POST", `/api/threads/${client.id}/read`, T)
    const read = await stream.next((e) => e.event === "read")
    expect(JSON.parse(read.data)).toMatchObject({ person: { id: trainer.id } })
    stream.close()

    // Reconexión: con Last-Event-ID recibe lo que se perdió mientras no estaba.
    const missed = await env.request("POST", `/api/threads/${client.id}/messages`, {
      ...T,
      json: { body: "Te escribí mientras no estabas" },
    })
    const again = await openStream(env.app, `/api/threads/${client.id}/stream`, {
      ...C,
      headers: { "last-event-id": sent.data.id },
    })
    const replay = await again.next((e) => e.event === "message")
    expect(replay.id).toBe(missed.data.id)
    again.close()
    await new Promise((r) => setTimeout(r, 20))
    expect(env.realtime.listenerCount()).toBe(0)
  })

  it("sin acceso no abre; si le quitan la membresía, el stream se cierra", async () => {
    const { owner, org, trainer, other, client, T } = await setup("ssx")
    expect(
      (await openStream(env.app, `/api/threads/${client.id}/stream`, { token: other.token, org: org.id })).res.status,
    ).toBe(404)
    expect((await openStream(env.app, `/api/threads/${client.id}/stream`, { token: client.token })).res.status).toBe(
      403,
    )
    expect((await openStream(env.app, `/api/threads/${client.id}/stream`, { org: org.id })).res.status).toBe(401)

    const stream = await openStream(env.app, `/api/threads/${client.id}/stream`, T)
    await stream.next((e) => e.event === "ready")
    expect((await env.request("DELETE", `/api/team/${trainer.id}`, { token: owner.token, org: org.id })).status).toBe(
      204,
    )
    const closed = await stream.next((e) => e.event === "closed")
    expect(JSON.parse(closed.data).message).toBe("Ya no tienes acceso a este hilo.")
    expect(await stream.closedByServer()).toBe(true)
  })
})

describe("avisos de mensajes", () => {
  it("avisa al otro lado del hilo; si ya lo tiene abierto, queda leído y sin push", async () => {
    const { trainer, client, C, T } = await setup("ma")
    await env.request("POST", "/api/devices", {
      token: trainer.token,
      json: { token: "tok-entrenador-123", platform: "android" },
    })
    await env.request("POST", `/api/threads/${client.id}/messages`, { ...C, json: { body: "Hola profe" } })
    await env.deps.notifier.idle()
    const [n] = await env.db.select().from(notifications).where(eq(notifications.userId, trainer.id))
    expect(n).toMatchObject({ kind: "message", title: "Mensaje de ma-c", body: "Hola profe", readAt: null })
    expect(env.pusher.sent.some((p) => p.token === "tok-entrenador-123" && p.message.body === "Hola profe")).toBe(true)

    // Leer el hilo marca leídos sus avisos.
    await env.request("POST", `/api/threads/${client.id}/read`, T)
    const [after] = await env.db
      .select()
      .from(notifications)
      .where(eq(notifications.id, (n as { id: string }).id))
    expect(after?.readAt).not.toBeNull()

    // Con el hilo abierto: aviso ya leído y sin push.
    const stream = await openStream(env.app, `/api/threads/${client.id}/stream`, T)
    await stream.next((e) => e.event === "ready")
    const pushes = env.pusher.sent.length
    await env.request("POST", `/api/threads/${client.id}/messages`, { ...C, json: { body: "¿Me ves?" } })
    await env.deps.notifier.idle()
    const rows = await env.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, trainer.id), eq(notifications.body, "¿Me ves?")))
    expect(rows[0]?.readAt).not.toBeNull()
    expect(env.pusher.sent.length).toBe(pushes)
    stream.close()
  })
})
