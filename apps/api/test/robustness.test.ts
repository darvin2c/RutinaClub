import { clients, memberships, messages, user, workouts } from "@easygym/db"
import { uuidv7 } from "uuidv7"
import { beforeAll, describe, expect, it } from "vitest"
import { createTestEnv, imageForm, type TestEnv } from "./helpers"

let env: TestEnv
beforeAll(async () => {
  env = await createTestEnv({ ipFactor: 1 })
})

/** Recorre todas las páginas de una lista siguiendo `X-Next-Cursor`. */
async function allPages(path: string, opts: { token: string; org: string }, limit: number) {
  const items: { id?: string; person?: { id: string } }[] = []
  let cursor: string | null = null
  let pages = 0
  do {
    const sep = path.includes("?") ? "&" : "?"
    const res = await env.request(
      "GET",
      `${path}${sep}limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
      opts,
    )
    expect(res.status, JSON.stringify(res.data)).toBe(200)
    items.push(...res.data)
    cursor = res.headers.get("x-next-cursor")
    pages++
  } while (cursor && pages < 50)
  return { items, pages }
}

describe("listas largas", () => {
  it("clientes (210), entrenamientos y mensajes: páginas completas, sin repetidos ni saltos", async () => {
    const owner = await env.signUp("long-dueno@test.pe", "Dueño")
    const org = await env.createOrg(owner.token, "Gym largo")
    const O = { token: owner.token, org: org.id }
    const ids = Array.from({ length: 210 }, () => uuidv7())
    await env.db
      .insert(user)
      .values(ids.map((id, i) => ({ id, name: `Cliente ${String(i).padStart(3, "0")}`, email: `c${i}@largo.pe` })))
    await env.db.insert(memberships).values(ids.map((userId) => ({ orgId: org.id, userId, role: "client" as const })))
    await env.db.insert(clients).values(ids.map((userId) => ({ orgId: org.id, userId, status: "active" as const })))

    const first = await env.request("GET", "/api/clients", O)
    expect(first.data).toHaveLength(100)
    expect(first.headers.get("x-next-cursor")).toBeTruthy()
    const all = await allPages("/api/clients", O, 75)
    expect(all.pages).toBe(3)
    expect(new Set(all.items.map((x) => x.person?.id)).size).toBe(210)
    const search = await env.request("GET", "/api/clients?q=Cliente%2020", O)
    expect(search.data.map((x: { person: { name: string } }) => x.person.name)).toEqual(
      Array.from({ length: 10 }, (_, i) => `Cliente 20${i}`),
    )
    // Comodines de LIKE se buscan tal cual.
    expect((await env.request("GET", "/api/clients?q=%25", O)).data).toHaveLength(0)
    expect((await env.request("GET", "/api/clients?limit=0", O)).status).toBe(400)
    const badCursor = await env.request("GET", "/api/clients?cursor=xyz", O)
    expect(badCursor.status).toBe(400)
    expect(badCursor.data.error.message).toBe("El cursor de la página no es válido.")

    const clientId = ids[0] as string
    const base = Date.parse("2026-11-01T12:00:00Z")
    await env.db.insert(workouts).values(
      Array.from({ length: 45 }, (_, i) => ({
        orgId: org.id,
        clientId,
        routineDayId: "dia",
        dayName: `Día ${i}`,
        // Dos sesiones con la misma hora: el cursor desempata por id.
        startedAt: new Date(base + Math.floor(i / 2) * 3600_000),
      })),
    )
    const ws = await allPages(`/api/workouts?clientId=${clientId}`, O, 10)
    expect(ws.items).toHaveLength(45)
    expect(new Set(ws.items.map((x) => x.id)).size).toBe(45)

    await env.db.insert(messages).values(
      Array.from({ length: 130 }, (_, i) => ({
        orgId: org.id,
        clientId,
        authorId: owner.id,
        body: `Mensaje ${i}`,
        createdAt: new Date(base + Math.floor(i / 3) * 1000),
      })),
    )
    const ms = await allPages(`/api/threads/${clientId}/messages`, O, 50)
    expect(ms.items).toHaveLength(130)
    expect(new Set(ms.items.map((x) => x.id)).size).toBe(130)
  })

  it("alimentos: búsqueda por palabras en cualquier orden y paginada", async () => {
    const owner = await env.signUp("foods-dueno@test.pe")
    const org = await env.createOrg(owner.token, "Gym alimentos")
    const O = { token: owner.token, org: org.id }
    const res = await env.request("GET", "/api/foods?q=arroz%20pollo&limit=5", O)
    expect(res.status).toBe(200)
    expect(res.data.length).toBeGreaterThan(0)
    for (const f of res.data) expect(f.name.toLowerCase()).toMatch(/arroz.*pollo|pollo.*arroz/)
    const whole = (await env.request("GET", "/api/foods?q=arroz&limit=200", O)).data.length
    expect(whole).toBeGreaterThan(2)
    const all = await allPages("/api/foods?q=arroz", O, 2)
    expect(all.pages).toBe(Math.ceil(whole / 2))
    expect(new Set(all.items.map((x) => x.id)).size).toBe(whole)
    expect((await env.request("GET", "/api/foods?limit=500", O)).status).toBe(400)
  })
})

describe("límites", () => {
  it("login: 5 contraseñas malas por correo → 429 en español con Retry-After; la correcta luego también espera", async () => {
    await env.signUp("rl@test.pe")
    for (let i = 0; i < 5; i++)
      expect(
        (
          await env.request("POST", "/api/auth/sign-in/email", {
            json: { email: "rl@test.pe", password: "mala-clave" },
          })
        ).status,
      ).toBe(401)
    const blocked = await env.request("POST", "/api/auth/sign-in/email", {
      json: { email: "RL@test.pe", password: "clave-segura-1" },
    })
    expect(blocked.status).toBe(429)
    expect(blocked.data.error.message).toMatch(/^Demasiados intentos\. Intenta de nuevo en \d+ minutos?\.$/)
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0)
    // Otra cuenta no se ve afectada.
    await env.signUp("rl2@test.pe")
    expect(
      (
        await env.request("POST", "/api/auth/sign-in/email", {
          json: { email: "rl2@test.pe", password: "clave-segura-1" },
        })
      ).status,
    ).toBe(200)
  })

  it("cuerpo JSON de más de 1 MB → 413; imagen de más de 10 MB → 400 con el campo", async () => {
    const p = await env.signUp("big@test.pe")
    const big = await env.request("PATCH", "/api/me", { token: p.token, json: { name: "x".repeat(1_100_000) } })
    expect(big.status).toBe(413)
    expect(big.data.error).toEqual({
      code: "payload_too_large",
      message: "El envío es demasiado grande (máximo 1 MB).",
    })
    const org = await env.createOrg(p.token, "Gym pesado")
    const heavy = await env.request("POST", "/api/orgs/current/logo", {
      token: p.token,
      org: org.id,
      form: imageForm("file", new Uint8Array(10 * 1024 * 1024 + 10)),
    })
    expect(heavy.status).toBe(400)
    expect(heavy.data.error.message).toBe("La imagen pesa más de 10 MB.")
    const notImage = await env.request("POST", "/api/orgs/current/logo", {
      token: p.token,
      org: org.id,
      form: imageForm("file", new TextEncoder().encode("no soy una imagen")),
    })
    expect(notImage.status).toBe(400)
  })

  it("rutas que no existen y JSON roto responden en español", async () => {
    const p = await env.signUp("err@test.pe")
    const missing = await env.request("GET", "/api/no-existe", { token: p.token })
    expect(missing.status).toBe(404)
    expect(missing.data.error.message).toMatch(/[áéíóúñ]|no existe/i)
    const broken = await env.request("PATCH", "/api/me", {
      token: p.token,
      headers: { "content-type": "application/json" },
    })
    expect([400, 200]).toContain(broken.status)
  })
})

describe("avatar 3D (videos)", () => {
  type Angle = {
    name: string
    videoUrl: string
    verticalVideoUrl: string | null
    maskUrl: string | null
    posterUrl: string
  }
  type Ex = { id: string; demo3d: { durationS: number; muscles: string[]; angles: Angle[] } | null }
  const get = (url: string, headers: Record<string, string> = {}, method = "GET") =>
    env.app.request(`http://api.test${new URL(url, "http://api.test").pathname}`, { method, headers })

  it("la biblioteca trae los ángulos con sus videos; lo que falta viene en null; los propios no tienen", async () => {
    const p = await env.signUp("d3@test.pe")
    const org = await env.createOrg(p.token, "Gym 3D")
    const O = { token: p.token, org: org.id }
    const list = (await env.request("GET", "/api/exercises", O)).data as Ex[]
    const withDemo = list.filter((e) => e.demo3d)
    expect(withDemo).toHaveLength(1)
    const base = "http://api.test/api/public/exercise-3d/sentadilla-con-barra"
    expect(withDemo[0]?.demo3d).toEqual({
      durationS: 3.2,
      muscles: ["cuadriceps", "gluteos", "isquiotibiales"],
      angles: [
        {
          name: "front",
          videoUrl: `${base}/front.mp4`,
          verticalVideoUrl: `${base}/front-vertical.mp4`,
          maskUrl: `${base}/mask-front.mp4`,
          posterUrl: `${base}/poster-front.png`,
        },
        {
          name: "side",
          videoUrl: `${base}/side.mp4`,
          verticalVideoUrl: null,
          maskUrl: null,
          posterUrl: `${base}/poster-side.png`,
        },
      ],
    })
    const own = await env.request("POST", "/api/exercises", {
      ...O,
      json: {
        name: "Mi ejercicio",
        primaryMuscle: "pecho",
        equipment: "peso_corporal",
        level: "principiante",
        instructions: ["Paso 1"],
      },
    })
    expect(own.status, JSON.stringify(own.data)).toBe(201)
    expect(own.data.demo3d).toBeNull()
  })

  it("sirve el video entero y por rangos (206/416), con caché inmutable y ETag; el póster como PNG", async () => {
    const url = "/api/public/exercise-3d/sentadilla-con-barra/front.mp4"
    const full = await get(url)
    expect(full.status).toBe(200)
    expect(full.headers.get("content-type")).toBe("video/mp4")
    expect(full.headers.get("accept-ranges")).toBe("bytes")
    expect(full.headers.get("cache-control")).toBe("public, max-age=31536000, immutable")
    expect(full.headers.get("access-control-allow-origin")).toBe("*")
    const bytes = new Uint8Array(await full.arrayBuffer())
    expect(new TextDecoder().decode(bytes.slice(4, 8))).toBe("ftyp")
    expect(full.headers.get("content-length")).toBe(String(bytes.length))
    const size = bytes.length

    const part = await get(url, { range: "bytes=0-99" })
    expect(part.status).toBe(206)
    expect(part.headers.get("content-range")).toBe(`bytes 0-99/${size}`)
    expect(part.headers.get("content-length")).toBe("100")
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(bytes.slice(0, 100))
    const open = await get(url, { range: "bytes=100-" })
    expect(open.headers.get("content-range")).toBe(`bytes 100-${size - 1}/${size}`)
    expect(new Uint8Array(await open.arrayBuffer())).toEqual(bytes.slice(100))
    const tail = await get(url, { range: "bytes=-10" })
    expect(new Uint8Array(await tail.arrayBuffer())).toEqual(bytes.slice(size - 10))
    const past = await get(url, { range: "bytes=0-999999" })
    expect(past.status).toBe(206)
    expect(past.headers.get("content-range")).toBe(`bytes 0-${size - 1}/${size}`)
    const bad = await get(url, { range: `bytes=${size}-` })
    expect(bad.status).toBe(416)
    expect(bad.headers.get("content-range")).toBe(`bytes */${size}`)
    expect((await bad.json()).error.message).toBe("El rango pedido no es válido.")
    // If-Range con otro ETag: el archivo cambió, va entero.
    expect((await get(url, { range: "bytes=0-9", "if-range": '"otro"' })).status).toBe(200)

    const etag = full.headers.get("etag") as string
    expect((await get(url, { "if-none-match": etag })).status).toBe(304)
    const head = await get(url, { range: "bytes=0-9" }, "HEAD")
    expect(head.status).toBe(206)
    expect(head.headers.get("content-length")).toBe("10")

    const poster = await get("/api/public/exercise-3d/sentadilla-con-barra/poster-front.png")
    expect(poster.status).toBe(200)
    expect(poster.headers.get("content-type")).toBe("image/png")
  })

  it("nombres raros o que no existen → 404", async () => {
    for (const bad of [
      "sentadilla-con-barra/side-vertical.mp4",
      "sentadilla-con-barra/back.mp4",
      "sentadilla-con-barra/front.glb",
      "..%2F..%2F/front.mp4",
      "sentadilla-con-barra/..%2F..%2Fexercises.json",
      "no-existe/front.mp4",
      "Sentadilla/front.mp4",
    ]) {
      const res = await env.app.request(`http://api.test/api/public/exercise-3d/${bad}`)
      expect(res.status, bad).toBe(404)
    }
  })
})
