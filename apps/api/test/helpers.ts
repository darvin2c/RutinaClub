import { createDb, type DbHandle, orgs } from "@easygym/db"
import { seedCatalog } from "@easygym/db/seed"
import type { Org } from "@easygym/shared/api-types"
import { eq } from "drizzle-orm"
import postgres from "postgres"
import sharp from "sharp"
import { SimulatedClassifier, SimulatedWriter } from "../src/ai/simulated"
import { createApp } from "../src/app"
import { createAuth } from "../src/auth"
import type { Config } from "../src/config"
import type { Deps } from "../src/deps"
import { LogMailer } from "../src/mailer"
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

export async function createTestEnv(options: { production?: boolean } = {}) {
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
  }
  const logs: string[] = []
  const mailer = new LogMailer((m) => logs.push(m))
  const storage = new MemoryStorage()
  const deps: Deps = {
    db: handle.db,
    auth: createAuth(handle.db, config),
    config,
    storage,
    mailer,
    classifier: new SimulatedClassifier(),
    writer: new SimulatedWriter(),
    log: (m) => logs.push(m),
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

  async function createOrg(token: string, name: string, kind: "gym" | "trainer" = "gym") {
    const res = await request("POST", "/api/orgs", { token, json: { name, kind } })
    if (res.status !== 201) throw new Error(`org: ${res.status} ${JSON.stringify(res.data)}`)
    return res.data as Org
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

  return { handle, deps, app, request, signUp, createOrg, join, setOrg, logs, mailer, storage, db: handle.db }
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
