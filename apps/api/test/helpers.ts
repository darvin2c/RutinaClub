import { createDb, type DbHandle, orgs } from "@easygym/db"
import { seedCatalog } from "@easygym/db/seed"
import { SimulatedDecider } from "@easygym/shared/ai/decider"
import type { Org } from "@easygym/shared/api-types"
import { eq } from "drizzle-orm"
import postgres from "postgres"
import sharp from "sharp"
import { TemplateAuthor } from "../src/ai/author"
import { SimulatedClassifier, SimulatedWriter } from "../src/ai/simulated"
import { createApp } from "../src/app"
import { createAuth } from "../src/auth"
import type { Config } from "../src/config"
import type { Deps } from "../src/deps"
import { LogMailer, type Mailer } from "../src/mailer"
import { LogPusher } from "../src/push"
import { Realtime } from "../src/realtime"
import { createAuthLimits } from "../src/routes/auth"
import { RunQueue } from "../src/services/ai-runs"
import { Background } from "../src/services/background"
import { Notifier } from "../src/services/notify"
import { WatcherQueue } from "../src/services/watcher"
import { MemoryStorage } from "../src/storage"

export type TestEnv = Awaited<ReturnType<typeof createTestEnv>>

const openEnvs: { close: () => Promise<void> }[] = []

/** Cierra las bases de las pruebas (lo llama `test/setup.ts` al terminar cada archivo). */
export async function closeTestEnvs() {
  await Promise.all(openEnvs.splice(0).map((e) => e.close()))
}

/**
 * Base de pruebas: PGlite en memoria o, si hay `TEST_DATABASE_URL`, una base Postgres nueva
 * (se crea con nombre único y se borra al terminar).
 */
async function testDb(): Promise<{ handle: DbHandle; close: () => Promise<void> }> {
  const adminUrl = process.env.TEST_DATABASE_URL
  if (!adminUrl) {
    const handle = createDb({ memory: true })
    return { handle, close: () => handle.close() }
  }
  const name = `easygym_t_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
  const admin = postgres(adminUrl, { max: 1, onnotice: () => {} })
  await admin.unsafe(`create database ${name}`)
  const url = new URL(adminUrl)
  url.pathname = `/${name}`
  const handle = createDb({ url: url.toString() })
  return {
    handle,
    close: async () => {
      await handle.close()
      await admin.unsafe(`drop database if exists ${name} with (force)`)
      await admin.end()
    },
  }
}

export async function createTestEnv(options: { production?: boolean; ipFactor?: number; mailer?: Mailer } = {}) {
  const { handle, close } = await testDb()
  openEnvs.push({ close })
  await handle.migrate()
  await seedCatalog(handle.db, { fixturesOnly: true })
  const config: Config = {
    port: 0,
    publicUrl: "http://api.test",
    webOrigin: "http://web.test",
    production: options.production ?? false,
    authSecret: "secreto-de-pruebas-con-mas-de-32-caracteres",
    maxUploadBytes: 10 * 1024 * 1024,
    maxJsonBytes: 1024 * 1024,
    clientIpHeader: null,
    sseHeartbeatMs: 50,
  }
  const logs: string[] = []
  // Con `mailer` (p. ej. SMTP a mailpit) `sent` no existe: lo usan solo las pruebas con el LogMailer.
  const mailer = (options.mailer ?? new LogMailer((m) => logs.push(m))) as LogMailer
  const storage = new MemoryStorage()
  const log = (m: string) => logs.push(m)
  const pusher = new LogPusher(log)
  const realtime = new Realtime()
  const deps: Deps = {
    db: handle.db,
    auth: createAuth(handle.db, config, mailer, { storage, log }),
    config,
    storage,
    mailer,
    classifier: new SimulatedClassifier(),
    writer: new SimulatedWriter(),
    // Siempre simulado, aunque haya claves en el entorno.
    decider: new SimulatedDecider(),
    author: new TemplateAuthor(),
    aiRuns: new RunQueue({ db: handle.db, log, concurrency: 2 }),
    background: new Background(log),
    // Apagado: las pruebas del vigilante lo llaman directo.
    watcher: new WatcherQueue(-1),
    now: () => new Date(),
    pusher,
    realtime,
    notifier: new Notifier({ db: handle.db, pusher, realtime, log }),
    // Todas las pruebas salen de la misma IP: los topes por IP se amplían (los de correo no).
    authLimits: createAuthLimits({ ipFactor: options.ipFactor ?? 1000 }),
    log,
  }
  const app = createApp(deps)

  async function request(
    method: string,
    path: string,
    opts: { token?: string; org?: string; json?: unknown; form?: FormData; headers?: Record<string, string> } = {},
  ) {
    const headers: Record<string, string> = { ...opts.headers }
    if (opts.token) headers.authorization = `Bearer ${opts.token}`
    if (opts.org) headers["x-org-id"] = opts.org
    let body: BodyInit | undefined
    if (opts.json !== undefined) {
      headers["content-type"] = "application/json"
      body = JSON.stringify(opts.json)
    } else if (opts.form) body = opts.form
    const res = await app.request(`http://api.test${path}`, { method, headers, body })
    const text = await res.text()
    // biome-ignore lint/suspicious/noExplicitAny: las pruebas leen respuestas JSON libres
    let data: any = null
    try {
      data = text ? JSON.parse(text) : null
    } catch {
      data = text
    }
    return { status: res.status, data, headers: res.headers }
  }

  /** Crea una cuenta y devuelve su token y su id. */
  async function signUp(email: string, name = email.split("@")[0] as string, password = "clave-segura-1") {
    const res = await request("POST", "/api/auth/sign-up/email", { json: { email, password, name } })
    if (res.status !== 200) throw new Error(`sign-up ${email}: ${res.status} ${JSON.stringify(res.data)}`)
    return {
      token: res.data.token as string,
      id: res.data.user.id as string,
      email,
      headerToken: res.headers.get("set-auth-token"),
    }
  }

  /** Crea la organización por el alta (§2.2): un gym, o el espacio de un profesional con las dos disciplinas. */
  async function createOrg(token: string, name: string, kind: "gym" | "trainer" = "gym") {
    const res =
      kind === "gym"
        ? await request("POST", "/api/onboarding/gym", {
            token,
            json: { name, district: "Miraflores" },
          })
        : await request("POST", "/api/onboarding/professional", {
            token,
            json: { spaceName: name, disciplines: ["training", "nutrition"] },
          })
    if (res.status !== 201) throw new Error(`org: ${res.status} ${JSON.stringify(res.data)}`)
    return res.data.org as Org
  }

  /** Invita y acepta: devuelve la persona ya dentro de la organización. */
  async function join(
    inviterToken: string,
    orgId: string,
    email: string,
    role: string,
    existing?: { token: string; id: string },
  ) {
    const inv = await request("POST", "/api/invitations", { token: inviterToken, org: orgId, json: { email, role } })
    if (inv.status !== 201) throw new Error(`invitación: ${inv.status} ${JSON.stringify(inv.data)}`)
    const person = existing ?? (await signUp(email))
    const acc = await request("POST", `/api/invitations/${inv.data.invitation.id}/accept`, { token: person.token })
    if (acc.status !== 200) throw new Error(`aceptar: ${acc.status} ${JSON.stringify(acc.data)}`)
    return person
  }

  async function setOrg(orgId: string, patch: Partial<typeof orgs.$inferInsert>) {
    await handle.db.update(orgs).set(patch).where(eq(orgs.id, orgId))
  }

  return {
    handle,
    deps,
    app,
    request,
    signUp,
    createOrg,
    join,
    setOrg,
    logs,
    mailer,
    storage,
    pusher,
    realtime,
    db: handle.db,
  }
}

/** Una foto de prueba (PNG con un "plato"). */
export async function testImage(seed = 1, width = 900, height = 700) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="100%" height="100%" fill="rgb(${(seed * 40) % 255},200,180)"/>
    <circle cx="${width / 2}" cy="${height / 2}" r="${Math.min(width, height) / 3}" fill="#f4f4f4"/>
    <circle cx="${width / 2 + seed}" cy="${height / 2}" r="${Math.min(width, height) / 6}" fill="#a0522d"/></svg>`
  return new Uint8Array(await sharp(Buffer.from(svg)).png().toBuffer())
}

export function imageForm(field: string, data: Uint8Array, extra: Record<string, string> = {}, type = "image/png") {
  const form = new FormData()
  form.append(field, new Blob([data as Uint8Array<ArrayBuffer>], { type }), "foto.png")
  for (const [k, v] of Object.entries(extra)) form.append(k, v)
  return form
}

export type SseEvent = { event: string; data: string; id: string | null }

/** Abre un stream SSE de la app y permite esperar eventos. */
export async function openStream(
  app: { request: (url: string, init?: RequestInit) => Response | Promise<Response> },
  path: string,
  opts: { token?: string; org?: string; headers?: Record<string, string> } = {},
) {
  const headers: Record<string, string> = { accept: "text/event-stream", ...opts.headers }
  if (opts.token) headers.authorization = `Bearer ${opts.token}`
  if (opts.org) headers["x-org-id"] = opts.org
  const ctrl = new AbortController()
  const res = await app.request(`http://api.test${path}`, { headers, signal: ctrl.signal })
  const reader = res.body?.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  const queue: SseEvent[] = []
  let ended = false

  const parse = () => {
    let i = buffer.indexOf("\n\n")
    while (i >= 0) {
      const block = buffer.slice(0, i)
      buffer = buffer.slice(i + 2)
      const ev: SseEvent = { event: "message", data: "", id: null }
      let has = false
      for (const line of block.split("\n")) {
        if (!line || line.startsWith(":")) continue
        const [field, ...rest] = line.split(":")
        const value = rest.join(":").replace(/^ /, "")
        if (field === "event") ev.event = value
        else if (field === "data") ev.data += (ev.data ? "\n" : "") + value
        else if (field === "id") ev.id = value
        else continue
        has = true
      }
      if (has) queue.push(ev)
      i = buffer.indexOf("\n\n")
    }
  }

  /** Espera el próximo evento que cumpla `pred` (los demás se descartan). */
  async function next(pred: (e: SseEvent) => boolean = () => true, timeoutMs = 4000): Promise<SseEvent> {
    const deadline = Date.now() + timeoutMs
    for (;;) {
      const idx = queue.findIndex(pred)
      if (idx >= 0) return queue.splice(idx, 1)[0] as SseEvent
      queue.length = 0
      if (ended || !reader) throw new Error("El stream terminó sin el evento esperado.")
      const left = deadline - Date.now()
      if (left <= 0) throw new Error("No llegó el evento esperado a tiempo.")
      const chunk = await Promise.race([
        reader.read(),
        new Promise<"timeout">((r) => setTimeout(() => r("timeout"), left)),
      ])
      if (chunk === "timeout") throw new Error("No llegó el evento esperado a tiempo.")
      if (chunk.done) ended = true
      else buffer += decoder.decode(chunk.value, { stream: true })
      parse()
    }
  }

  /** Espera a que el servidor cierre el stream. */
  async function closedByServer(timeoutMs = 4000) {
    const deadline = Date.now() + timeoutMs
    while (!ended && reader) {
      const left = deadline - Date.now()
      if (left <= 0) return false
      const chunk = await Promise.race([
        reader.read(),
        new Promise<"timeout">((r) => setTimeout(() => r("timeout"), left)),
      ])
      if (chunk === "timeout") return false
      if (chunk.done) ended = true
      else {
        buffer += decoder.decode(chunk.value, { stream: true })
        parse()
      }
    }
    return true
  }

  return {
    res,
    next,
    closedByServer,
    queue,
    close: () => {
      ctrl.abort()
      reader?.cancel().catch(() => {})
    },
  }
}
