import { beforeAll, describe, expect, it } from "vitest"
import { createTestEnv, imageForm, type TestEnv, testImage } from "./helpers"

let env: TestEnv
beforeAll(async () => {
  env = await createTestEnv()
})

describe("autenticación", () => {
  it("registra, entrega el token (cuerpo y cabecera) y lo acepta como Bearer", async () => {
    const u = await env.signUp("ana@test.pe", "Ana")
    expect(u.token).toBeTruthy()
    expect(u.headerToken).toBeTruthy()
    const me = await env.request("GET", "/api/me", { token: u.token })
    expect(me.status).toBe(200)
    expect(me.data.user).toMatchObject({ email: "ana@test.pe", name: "Ana", phone: null })
    expect(me.data.memberships).toEqual([])
  })

  it("sin sesión responde 401 con el formato de error", async () => {
    const res = await env.request("GET", "/api/me")
    expect(res.status).toBe(401)
    expect(res.data.error.code).toBe("unauthenticated")
    expect(typeof res.data.error.message).toBe("string")
  })

  it("inicia y cierra sesión", async () => {
    await env.signUp("beto@test.pe")
    const login = await env.request("POST", "/api/auth/sign-in/email", {
      json: { email: "beto@test.pe", password: "clave-segura-1" },
    })
    expect(login.status).toBe(200)
    const token = login.data.token as string
    expect((await env.request("GET", "/api/me", { token })).status).toBe(200)
    const bad = await env.request("POST", "/api/auth/sign-in/email", {
      json: { email: "beto@test.pe", password: "otra-clave" },
    })
    expect(bad.status).toBe(401)
    expect((await env.request("POST", "/api/auth/sign-out", { token, json: {} })).status).toBe(200)
    expect((await env.request("GET", "/api/me", { token })).status).toBe(401)
  })

  it("PATCH /api/me cambia nombre y teléfono", async () => {
    const u = await env.signUp("carla@test.pe")
    const res = await env.request("PATCH", "/api/me", {
      token: u.token,
      json: { name: "Carla Ruiz", phone: "+51 999 111 222" },
    })
    expect(res.status).toBe(200)
    expect(res.data).toMatchObject({ name: "Carla Ruiz", phone: "+51 999 111 222" })
  })

  it("valida con zod: 400 invalid con details", async () => {
    const u = await env.signUp("dani@test.pe")
    const res = await env.request("POST", "/api/onboarding/gym", { token: u.token, json: { name: "", teamSize: "50" } })
    expect(res.status).toBe(400)
    expect(res.data.error.code).toBe("invalid")
    expect(res.data.error.details.length).toBeGreaterThan(0)
  })
})

describe("aislamiento entre organizaciones", () => {
  it("un usuario de la org A nunca ve datos de la B, ni cambiando X-Org-Id", async () => {
    const ownerA = await env.signUp("duenoa@test.pe", "Dueño A")
    const ownerB = await env.signUp("duenob@test.pe", "Dueño B")
    const orgA = await env.createOrg(ownerA.token, "Gym A")
    const orgB = await env.createOrg(ownerB.token, "Gym B")
    expect(orgA.brand.color).toBe("#ff5a1f")
    expect(orgA.brand.palette.fillForeground).toBe("#ffffff")
    expect(orgA.brand.palette.fill).toMatch(/^#[0-9a-f]{6}$/)

    const clientB = await env.join(ownerB.token, orgB.id, "clienteb@test.pe", "client")
    const clientA = await env.join(ownerA.token, orgA.id, "clientea@test.pe", "client")

    // Sin cabecera o con una org ajena: 403.
    expect((await env.request("GET", "/api/clients", { token: ownerA.token })).status).toBe(403)
    const cross = await env.request("GET", "/api/clients", { token: ownerA.token, org: orgB.id })
    expect(cross.status).toBe(403)
    expect(cross.data.error.code).toBe("forbidden")
    expect((await env.request("GET", "/api/orgs/current", { token: ownerA.token, org: orgB.id })).status).toBe(403)
    expect((await env.request("GET", "/api/dashboard", { token: clientA.token, org: orgB.id })).status).toBe(403)

    // Con su propia org, el cliente de B no existe.
    const listA = await env.request("GET", "/api/clients", { token: ownerA.token, org: orgA.id })
    expect(listA.data.map((c: { person: { id: string } }) => c.person.id)).toEqual([clientA.id])
    expect((await env.request("GET", `/api/clients/${clientB.id}`, { token: ownerA.token, org: orgA.id })).status).toBe(
      404,
    )
    expect(
      (
        await env.request("PATCH", `/api/clients/${clientB.id}`, {
          token: ownerA.token,
          org: orgA.id,
          json: { notes: "x" },
        })
      ).status,
    ).toBe(404)
    expect(
      (
        await env.request("POST", `/api/threads/${clientB.id}/messages`, {
          token: ownerA.token,
          org: orgA.id,
          json: { body: "hola" },
        })
      ).status,
    ).toBe(404)
    expect(
      (await env.request("GET", `/api/progress?clientId=${clientB.id}`, { token: ownerA.token, org: orgA.id })).status,
    ).toBe(404)
    expect(
      (await env.request("GET", `/api/workouts?clientId=${clientB.id}`, { token: ownerA.token, org: orgA.id })).status,
    ).toBe(404)

    // Rutinas de B no se ven desde A aunque se conozca el id.
    const ex = await env.request("GET", "/api/exercises", { token: ownerB.token, org: orgB.id })
    const routine = await env.request("POST", "/api/routines", {
      token: ownerB.token,
      org: orgB.id,
      json: {
        name: "Secreta",
        isTemplate: true,
        days: [
          { name: "A", exercises: [{ exerciseId: ex.data[0].id, sets: 3, repsMin: 8, repsMax: 10, restSeconds: 60 }] },
        ],
      },
    })
    expect(routine.status).toBe(201)
    expect(
      (await env.request("GET", `/api/routines/${routine.data.id}`, { token: ownerA.token, org: orgA.id })).status,
    ).toBe(404)
    const tplA = await env.request("GET", "/api/routines?templates=true", { token: ownerA.token, org: orgA.id })
    expect(tplA.data).toEqual([])

    // Ejercicio propio de B no aparece en A.
    const own = await env.request("POST", "/api/exercises", {
      token: ownerB.token,
      org: orgB.id,
      json: { name: "Ejercicio de B", primaryMuscle: "pecho", equipment: "otro", level: "principiante" },
    })
    expect(own.status).toBe(201)
    const exA = await env.request("GET", "/api/exercises?q=Ejercicio de B", { token: ownerA.token, org: orgA.id })
    expect(exA.data).toEqual([])

    // Fotos (archivos privados) de B no se sirven a A.
    await env.setOrg(orgB.id, { dailyPhotoLimit: 6 })
    const photo = await env.request("POST", "/api/food-photos", {
      token: clientB.token,
      org: orgB.id,
      form: imageForm("image", await testImage(3), { mealName: "Almuerzo" }),
    })
    expect(photo.status).toBe(201)
    const path = new URL(photo.data.imageUrl).pathname
    expect((await env.request("GET", path, { token: clientB.token })).status).toBe(200)
    expect((await env.request("GET", path, { token: ownerB.token })).status).toBe(200)
    expect((await env.request("GET", path, { token: ownerA.token })).status).toBe(404)
    expect((await env.request("GET", path, { token: clientA.token })).status).toBe(404)
    expect((await env.request("GET", path)).status).toBe(401)
  })

  it("una persona en dos organizaciones ve cada una por separado", async () => {
    const gymOwner = await env.signUp("gym2@test.pe")
    const coach = await env.signUp("coach2@test.pe")
    const gym = await env.createOrg(gymOwner.token, "Gym 2")
    const coachOrg = await env.createOrg(coach.token, "Coach 2", "trainer")
    const lucia = await env.join(gymOwner.token, gym.id, "lucia2@test.pe", "client")
    await env.join(coach.token, coachOrg.id, "lucia2@test.pe", "client", lucia)
    const other = await env.join(coach.token, coachOrg.id, "otro2@test.pe", "client")
    const me = await env.request("GET", "/api/me", { token: lucia.token })
    expect(
      me.data.memberships.map((m: { org: { name: string }; role: string }) => `${m.org.name}:${m.role}`).sort(),
    ).toEqual(["Coach 2:client", "Gym 2:client"])
    // El dueño del gym no ve al otro cliente del coach.
    expect((await env.request("GET", `/api/clients/${other.id}`, { token: gymOwner.token, org: gym.id })).status).toBe(
      404,
    )
    // El cliente no ve a otro cliente aunque sea de su misma org.
    expect(
      (await env.request("GET", `/api/clients/${other.id}`, { token: lucia.token, org: coachOrg.id })).status,
    ).toBe(403)
  })
})
