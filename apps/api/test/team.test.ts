import { invitations } from "@easygym/db"
import { eq } from "drizzle-orm"
import { beforeAll, describe, expect, it } from "vitest"
import { createTestEnv, imageForm, type TestEnv, testImage } from "./helpers"

let env: TestEnv
beforeAll(async () => {
  env = await createTestEnv()
})

const ids = (rows: { person: { id: string } }[]) => rows.map((r) => r.person.id).sort()

describe("invitaciones", () => {
  it("el dueño invita, el enlace sale en la respuesta y en el log, y se acepta", async () => {
    const owner = await env.signUp("inv-dueno@test.pe", "Dueña")
    const org = await env.createOrg(owner.token, "Gym Inv")
    const inv = await env.request("POST", "/api/invitations", {
      token: owner.token,
      org: org.id,
      json: { email: "Nuevo@Test.pe", role: "trainer" },
    })
    expect(inv.status).toBe(201)
    expect(inv.data.invitation).toMatchObject({
      email: "nuevo@test.pe",
      role: "trainer",
      status: "pending",
      invitedBy: { name: "Dueña" },
    })
    expect(inv.data.link).toBe(`http://web.test/invitacion/${inv.data.invitation.id}`)
    expect(env.mailer.sent.at(-1)?.text).toContain(inv.data.link)

    const pub = await env.request("GET", `/api/public/invitations/${inv.data.invitation.id}`)
    expect(pub.status).toBe(200)
    expect(pub.data).toMatchObject({
      email: "nuevo@test.pe",
      role: "trainer",
      status: "pending",
      org: { name: "Gym Inv", kind: "gym" },
    })
    expect(pub.data.org.brand.palette.primary).toBeTruthy()

    const list = await env.request("GET", "/api/invitations", { token: owner.token, org: org.id })
    expect(list.data).toHaveLength(1)

    const intruder = await env.signUp("otro-correo@test.pe")
    const wrong = await env.request("POST", `/api/invitations/${inv.data.invitation.id}/accept`, {
      token: intruder.token,
    })
    expect(wrong.status).toBe(403)

    const person = await env.signUp("nuevo@test.pe")
    const ok = await env.request("POST", `/api/invitations/${inv.data.invitation.id}/accept`, { token: person.token })
    expect(ok.status).toBe(200)
    expect(ok.data).toMatchObject({ role: "trainer", org: { id: org.id } })
    const again = await env.request("POST", `/api/invitations/${inv.data.invitation.id}/accept`, {
      token: person.token,
    })
    expect(again.status).toBe(409)
    expect((await env.request("GET", `/api/public/invitations/${inv.data.invitation.id}`)).data.status).toBe("accepted")
    const me = await env.request("GET", "/api/me", { token: person.token })
    expect(me.data.memberships[0]).toMatchObject({ role: "trainer", clientStatus: null })
    // Ya es parte: no se puede volver a invitar.
    expect(
      (
        await env.request("POST", "/api/invitations", {
          token: owner.token,
          org: org.id,
          json: { email: "nuevo@test.pe", role: "admin" },
        })
      ).status,
    ).toBe(409)
  })

  it("en producción no devuelve el enlace", async () => {
    const prod = await createTestEnv({ production: true })
    const owner = await prod.signUp("prod@test.pe")
    const org = await prod.createOrg(owner.token, "Prod")
    const inv = await prod.request("POST", "/api/invitations", {
      token: owner.token,
      org: org.id,
      json: { email: "x@test.pe", role: "client" },
    })
    expect(inv.status).toBe(201)
    expect(inv.data.link).toBeNull()
  })

  it("permisos: trainer solo invita clientes (quedan asignados a él), cliente no invita", async () => {
    const owner = await env.signUp("perm-dueno@test.pe")
    const org = await env.createOrg(owner.token, "Gym Perm")
    const trainer = await env.join(owner.token, org.id, "perm-trainer@test.pe", "trainer")
    const admin = await env.join(owner.token, org.id, "perm-admin@test.pe", "admin")
    expect(
      (
        await env.request("POST", "/api/invitations", {
          token: trainer.token,
          org: org.id,
          json: { email: "a@x.pe", role: "admin" },
        })
      ).status,
    ).toBe(403)
    expect(
      (
        await env.request("POST", "/api/invitations", {
          token: admin.token,
          org: org.id,
          json: { email: "o@x.pe", role: "owner" },
        })
      ).status,
    ).toBe(403)
    const client = await env.join(trainer.token, org.id, "perm-cliente@test.pe", "client")
    const detail = await env.request("GET", `/api/clients/${client.id}`, { token: owner.token, org: org.id })
    expect(detail.data.trainer).toMatchObject({ id: trainer.id })
    expect(detail.data.status).toBe("active")
    expect(
      (
        await env.request("POST", "/api/invitations", {
          token: client.token,
          org: org.id,
          json: { email: "c@x.pe", role: "client" },
        })
      ).status,
    ).toBe(403)
  })

  it("invitación vencida → 409; cancelada → no aparece", async () => {
    const owner = await env.signUp("venc-dueno@test.pe")
    const org = await env.createOrg(owner.token, "Gym Venc")
    const inv = await env.request("POST", "/api/invitations", {
      token: owner.token,
      org: org.id,
      json: { email: "tarde@test.pe", role: "client" },
    })
    await env.db
      .update(invitations)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(invitations.id, inv.data.invitation.id))
    expect((await env.request("GET", `/api/public/invitations/${inv.data.invitation.id}`)).data.status).toBe("expired")
    const late = await env.signUp("tarde@test.pe")
    expect(
      (await env.request("POST", `/api/invitations/${inv.data.invitation.id}/accept`, { token: late.token })).status,
    ).toBe(409)

    const inv2 = await env.request("POST", "/api/invitations", {
      token: owner.token,
      org: org.id,
      json: { email: "cancel@test.pe", role: "client" },
    })
    expect(
      (await env.request("DELETE", `/api/invitations/${inv2.data.invitation.id}`, { token: owner.token, org: org.id }))
        .status,
    ).toBe(204)
    expect((await env.request("GET", "/api/invitations", { token: owner.token, org: org.id })).data).toEqual([])
    expect((await env.request("GET", `/api/public/invitations/${inv2.data.invitation.id}`)).data.status).toBe(
      "canceled",
    )
  })
})

describe("mis invitaciones (aceptar dentro de la app)", () => {
  it("lista solo las pendientes por correo de esta cuenta, sin importar mayúsculas; aceptada o vencida, sale", async () => {
    const owner = await env.signUp("mi-dueno@test.pe", "Karla Mendoza")
    const org = await env.createOrg(owner.token, "Gym Mis")
    const other = await env.createOrg(owner.token, "Gym Otro")
    const invite = async (orgId: string, email: string, role: string) =>
      (await env.request("POST", "/api/invitations", { token: owner.token, org: orgId, json: { email, role } })).data
        .invitation.id as string
    const toMe = await invite(org.id, "Mia@Test.pe", "trainer")
    const old = await invite(other.id, "mia@test.pe", "client")
    await invite(org.id, "otra@test.pe", "client")
    await env.db
      .update(invitations)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(invitations.id, old))
    const link = await env.request("POST", "/api/invitations", {
      token: owner.token,
      org: org.id,
      json: { channel: "link", name: "Mia", role: "client" },
    })
    expect(link.status).toBe(201)

    const mia = await env.signUp("mia@test.pe")
    expect((await env.request("GET", "/api/me/invitations")).status).toBe(401)
    const mine = await env.request("GET", "/api/me/invitations", { token: mia.token })
    expect(mine.status).toBe(200)
    expect(mine.data).toHaveLength(1)
    expect(mine.data[0]).toMatchObject({
      id: toMe,
      role: "trainer",
      status: "pending",
      org: { name: "Gym Mis", kind: "gym" },
      invitedBy: { name: "Karla Mendoza" },
    })

    expect((await env.request("POST", `/api/invitations/${toMe}/accept`, { token: mia.token })).status).toBe(200)
    expect((await env.request("GET", "/api/me/invitations", { token: mia.token })).data).toEqual([])
  })
})

describe("quién invita en el enlace público", () => {
  const pub = (id: string) => env.request("GET", `/api/public/invitations/${id}`)
  const photoPath = (url: string) => url.slice(url.indexOf("/api/"))

  it("pendiente: nombre y foto sin sesión; aceptada, vencida o cancelada: nada", async () => {
    const owner = await env.signUp("qi-dueno@test.pe", "Karla Mendoza")
    const org = await env.createOrg(owner.token, "Gym Qi")
    const invite = async (email: string) =>
      (
        await env.request("POST", "/api/invitations", {
          token: owner.token,
          org: org.id,
          json: { email, role: "client" },
        })
      ).data.invitation.id as string

    // Sin foto: solo el nombre.
    const plain = await invite("qi-sin@test.pe")
    expect((await pub(plain)).data.invitedBy).toEqual({ name: "Karla Mendoza", image: null })
    expect((await env.request("GET", `/api/public/invitations/${plain}/foto`)).status).toBe(404)

    const up = await env.request("PUT", "/api/me/photo", {
      token: owner.token,
      form: imageForm("file", await testImage(3)),
    })
    expect(up.status).toBe(200)

    const pending = await invite("qi-pend@test.pe")
    const shown = (await pub(pending)).data.invitedBy
    expect(shown.name).toBe("Karla Mendoza")
    expect(shown.image).toMatch(new RegExp(`/api/public/invitations/${pending}/foto\\?v=`))
    const photo = await env.request("GET", photoPath(shown.image))
    expect(photo.status).toBe(200)
    expect(photo.headers.get("content-type")).toBe("image/jpeg")
    expect(photo.headers.get("cache-control")).toBe("private, max-age=300")
    // La ruta general de fotos sigue cerrada.
    expect((await env.request("GET", photoPath(up.data.image))).status).toBe(401)

    // Aceptada.
    const person = await env.signUp("qi-pend@test.pe")
    await env.request("POST", `/api/invitations/${pending}/accept`, { token: person.token })
    expect((await pub(pending)).data.invitedBy).toBeUndefined()
    expect((await env.request("GET", photoPath(shown.image))).status).toBe(404)

    // Vencida.
    const late = await invite("qi-venc@test.pe")
    await env.db
      .update(invitations)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(invitations.id, late))
    expect((await pub(late)).data).not.toHaveProperty("invitedBy")
    expect((await env.request("GET", `/api/public/invitations/${late}/foto`)).status).toBe(404)

    // Cancelada.
    const gone = await invite("qi-canc@test.pe")
    await env.request("DELETE", `/api/invitations/${gone}`, { token: owner.token, org: org.id })
    expect((await pub(gone)).data).not.toHaveProperty("invitedBy")
    expect((await env.request("GET", `/api/public/invitations/${gone}/foto`)).status).toBe(404)

    expect((await env.request("GET", "/api/public/invitations/no-existe/foto")).status).toBe(404)
  })
})

describe("visibilidad de entrenador vs dueño y equipo", () => {
  it("trainer ve solo a sus clientes; con staffSeesAllClients ve todos; dueño siempre todos", async () => {
    const owner = await env.signUp("vis-dueno@test.pe")
    const org = await env.createOrg(owner.token, "Gym Vis")
    const t1 = await env.join(owner.token, org.id, "vis-t1@test.pe", "trainer")
    const t2 = await env.join(owner.token, org.id, "vis-t2@test.pe", "trainer")
    const nutri = await env.join(owner.token, org.id, "vis-n@test.pe", "nutritionist")
    const c1 = await env.join(t1.token, org.id, "vis-c1@test.pe", "client")
    const c2 = await env.join(t2.token, org.id, "vis-c2@test.pe", "client")
    const c3 = await env.join(owner.token, org.id, "vis-c3@test.pe", "client")

    const all = await env.request("GET", "/api/clients", { token: owner.token, org: org.id })
    expect(ids(all.data)).toEqual([c1.id, c2.id, c3.id].sort())
    const mine = await env.request("GET", "/api/clients", { token: t1.token, org: org.id })
    expect(ids(mine.data)).toEqual([c1.id])
    expect((await env.request("GET", `/api/clients/${c2.id}`, { token: t1.token, org: org.id })).status).toBe(404)
    expect((await env.request("GET", "/api/clients", { token: nutri.token, org: org.id })).data).toEqual([])

    // Dueño asigna nutricionista y entrenador; valida roles.
    const assign = await env.request("PATCH", `/api/clients/${c3.id}`, {
      token: owner.token,
      org: org.id,
      json: { trainerId: t1.id, nutritionistId: nutri.id, membershipEndsAt: "2030-01-01" },
    })
    expect(assign.status).toBe(200)
    expect(assign.data.trainer.id).toBe(t1.id)
    expect(assign.data.nutritionist.id).toBe(nutri.id)
    const bad = await env.request("PATCH", `/api/clients/${c3.id}`, {
      token: owner.token,
      org: org.id,
      json: { nutritionistId: t2.id },
    })
    expect(bad.status).toBe(400)
    expect(ids((await env.request("GET", "/api/clients", { token: nutri.token, org: org.id })).data)).toEqual([c3.id])
    expect(
      ids((await env.request("GET", `/api/clients?staffId=${t1.id}`, { token: owner.token, org: org.id })).data),
    ).toEqual([c1.id, c3.id].sort())

    // Trainer: solo goal/notes/datos físicos de sus clientes.
    expect(
      (
        await env.request("PATCH", `/api/clients/${c1.id}`, {
          token: t1.token,
          org: org.id,
          json: { status: "inactive" },
        })
      ).status,
    ).toBe(403)
    const goal = await env.request("PATCH", `/api/clients/${c1.id}`, {
      token: t1.token,
      org: org.id,
      json: { goal: "Ganar fuerza", heightCm: 170, sex: "f", birthDate: "1995-01-02" },
    })
    expect(goal.status).toBe(200)
    expect(goal.data).toMatchObject({ goal: "Ganar fuerza", heightCm: 170, sex: "f", birthDate: "1995-01-02" })

    // El cliente puede pedir solo el suyo (con teléfono del entrenador).
    await env.request("PATCH", "/api/me", { token: t1.token, json: { phone: "+51911111111" } })
    const self = await env.request("GET", `/api/clients/${c1.id}`, { token: c1.token, org: org.id })
    expect(self.status).toBe(200)
    expect(self.data.trainer).toMatchObject({ id: t1.id, phone: "+51911111111" })
    expect((await env.request("GET", `/api/clients/${c2.id}`, { token: c1.token, org: org.id })).status).toBe(403)
    expect((await env.request("GET", "/api/clients", { token: c1.token, org: org.id })).data).toHaveLength(1)

    // staffSeesAllClients
    await env.request("PATCH", "/api/orgs/current", {
      token: owner.token,
      org: org.id,
      json: { staffSeesAllClients: true },
    })
    expect(ids((await env.request("GET", "/api/clients", { token: t1.token, org: org.id })).data)).toEqual(
      [c1.id, c2.id, c3.id].sort(),
    )
    await env.request("PATCH", "/api/orgs/current", {
      token: owner.token,
      org: org.id,
      json: { staffSeesAllClients: false },
    })

    // Equipo: conteo de clientes y quitar a un entrenador desasigna a sus clientes.
    const team = await env.request("GET", "/api/team", { token: owner.token, org: org.id })
    const t1Row = team.data.find((m: { person: { id: string } }) => m.person.id === t1.id)
    expect(t1Row).toMatchObject({ role: "trainer", clientsCount: 2 })
    expect(team.data.some((m: { role: string }) => m.role === "client")).toBe(false)
    expect((await env.request("DELETE", `/api/team/${owner.id}`, { token: owner.token, org: org.id })).status).toBe(403)
    expect((await env.request("DELETE", `/api/team/${t1.id}`, { token: t2.token, org: org.id })).status).toBe(403)
    expect((await env.request("DELETE", `/api/team/${t1.id}`, { token: owner.token, org: org.id })).status).toBe(204)
    expect((await env.request("GET", "/api/clients", { token: t1.token, org: org.id })).status).toBe(403)
    const c1After = await env.request("GET", `/api/clients/${c1.id}`, { token: owner.token, org: org.id })
    expect(c1After.data.trainer).toBeNull()

    // Cambiar rol
    expect(
      (await env.request("PATCH", `/api/team/${t2.id}`, { token: owner.token, org: org.id, json: { role: "admin" } }))
        .status,
    ).toBe(200)
    expect(ids((await env.request("GET", "/api/clients", { token: t2.token, org: org.id })).data)).toHaveLength(3)
  })

  it("ajustes y marca: solo owner/admin, color inválido 400, logo público", async () => {
    const owner = await env.signUp("marca@test.pe")
    const org = await env.createOrg(owner.token, "Gym Marca")
    const t = await env.join(owner.token, org.id, "marca-t@test.pe", "trainer")
    expect(
      (await env.request("PATCH", "/api/orgs/current", { token: t.token, org: org.id, json: { name: "X" } })).status,
    ).toBe(403)
    const bad = await env.request("PATCH", "/api/orgs/current", {
      token: owner.token,
      org: org.id,
      json: { brandColor: "azul" },
    })
    expect(bad.status).toBe(400)
    const ok = await env.request("PATCH", "/api/orgs/current", {
      token: owner.token,
      org: org.id,
      json: { brandColor: "#F97316", appTheme: "dark", dailyPhotoLimit: 3, timezone: "America/Bogota" },
    })
    expect(ok.status).toBe(200)
    expect(ok.data).toMatchObject({
      dailyPhotoLimit: 3,
      timezone: "America/Bogota",
      brand: { color: "#f97316", appTheme: "dark" },
    })
    const { imageForm, testImage } = await import("./helpers")
    const logo = await env.request("POST", "/api/orgs/current/logo", {
      token: owner.token,
      org: org.id,
      form: imageForm("file", await testImage(1, 300, 300)),
    })
    expect(logo.status).toBe(200)
    const url = new URL(logo.data.brand.logoUrl)
    const pub = await env.app.request(url.pathname)
    expect(pub.status).toBe(200)
    expect(pub.headers.get("content-type")).toBe("image/png")
    const del = await env.request("DELETE", "/api/orgs/current/logo", { token: owner.token, org: org.id })
    expect(del.data.brand.logoUrl).toBeNull()
    expect((await env.app.request(url.pathname)).status).toBe(404)
  })
})

describe("asignar clientes (panel, §12)", () => {
  it("solo el dueño o un administrador asigna, y a alguien con el rol que corresponde; la ficha por aquí se retira", async () => {
    const owner = await env.signUp("asig-dueno@test.pe", "Dueña")
    const org = await env.createOrg(owner.token, "Gym Asigna")
    const trainer = await env.join(owner.token, org.id, "asig-trainer@test.pe", "trainer")
    const nutri = await env.join(owner.token, org.id, "asig-nutri@test.pe", "nutritionist")
    const client = await env.join(owner.token, org.id, "asig-cliente@test.pe", "client")
    const O = { token: owner.token, org: org.id }
    const path = `/api/clients/${client.id}`

    // La nutricionista no va como entrenadora.
    expect((await env.request("PATCH", path, { ...O, json: { trainerId: nutri.id } })).status).toBe(400)

    const ok = await env.request("PATCH", path, { ...O, json: { trainerId: trainer.id, nutritionistId: nutri.id } })
    expect(ok.status).toBe(200)
    expect(ok.headers.get("deprecation")).toBeNull()
    const list = await env.request("GET", "/api/clients", O)
    const row = list.data.find((r: { person: { id: string } }) => r.person.id === client.id)
    expect(row).toMatchObject({ trainer: { id: trainer.id }, nutritionist: { id: nutri.id } })
    // Ahora el entrenador lo ve entre los suyos.
    const mine = await env.request("GET", "/api/clients", { token: trainer.token, org: org.id })
    expect(ids(mine.data)).toContain(client.id)
    // Un entrenador no reparte clientes, ni los suyos (a uno ajeno ni lo ve: 404).
    const byTrainer = await env.request("PATCH", path, { token: trainer.token, org: org.id, json: { trainerId: null } })
    expect(byTrainer.status).toBe(403)

    // Cambiar la ficha por esta ruta todavía funciona, pero avisa que se retira (§13).
    const old = await env.request("PATCH", path, { ...O, json: { goal: "Bajar grasa" } })
    expect(old.status).toBe(200)
    expect(old.headers.get("deprecation")).toBe("true")
  })
})
