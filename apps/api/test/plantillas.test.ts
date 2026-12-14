import { beforeAll, describe, expect, it } from "vitest"
import { createTestEnv, type TestEnv } from "./helpers"

// Las plantillas a mano en la biblioteca: renombrar, duplicar y borrar, sin pasar por la IA.

let env: TestEnv
beforeAll(async () => {
  env = await createTestEnv()
})

async function setup(prefix: string) {
  const owner = await env.signUp(`${prefix}-dueno@test.pe`)
  const org = await env.createOrg(owner.token, `Gym ${prefix}`)
  const trainer = await env.join(owner.token, org.id, `${prefix}-t@test.pe`, "trainer")
  const nutri = await env.join(owner.token, org.id, `${prefix}-n@test.pe`, "nutritionist")
  const client = await env.join(trainer.token, org.id, `${prefix}-c@test.pe`, "client")
  return { org, trainer, nutri, client }
}

describe("plantillas de rutina", () => {
  it("renombrar, duplicar (una copia aparte) y borrar, también una ya usada", async () => {
    const { org, trainer, nutri, client } = await setup("pl")
    const T = { token: trainer.token, org: org.id }
    const bench = (await env.request("GET", "/api/exercises?muscle=pecho", T)).data[0]
    const tpl = await env.request("POST", "/api/routines", {
      ...T,
      json: {
        name: "Fuerza básica",
        description: "Dos días",
        isTemplate: true,
        days: [
          { name: "Día A", exercises: [{ exerciseId: bench.id, sets: 3, repsMin: 8, repsMax: 10, restSeconds: 90 }] },
        ],
      },
    })
    const id = tpl.data.id as string

    const renamed = await env.request("PATCH", `/api/routines/${id}`, { ...T, json: { name: "  Fuerza en casa  " } })
    expect(renamed.status).toBe(200)
    expect(renamed.data).toMatchObject({ id, name: "Fuerza en casa", isTemplate: true })
    // Renombrar es otra versión: un ajuste abierto sobre la anterior no le devuelve el nombre viejo.
    expect(renamed.data.version).toBe(tpl.data.version + 1)
    expect((await env.request("PATCH", `/api/routines/${id}`, { ...T, json: { name: " " } })).status).toBe(400)
    expect((await env.request("PATCH", `/api/routines/${id}`, { ...T, json: { name: "X", days: [] } })).status).toBe(
      400,
    )
    // El nutricionista no toca rutinas.
    const N = { token: nutri.token, org: org.id }
    expect((await env.request("PATCH", `/api/routines/${id}`, { ...N, json: { name: "Otra" } })).status).toBe(403)
    expect((await env.request("POST", `/api/routines/${id}/duplicate`, N)).status).toBe(403)

    const dup = await env.request("POST", `/api/routines/${id}/duplicate`, T)
    expect(dup.status).toBe(201)
    expect(dup.data).toMatchObject({
      name: "Fuerza en casa (copia)",
      isTemplate: true,
      clientId: null,
      description: "Dos días",
    })
    expect(dup.data.id).not.toBe(id)
    expect(dup.data.days[0].exercises[0]).toMatchObject({
      sets: 3,
      repsMin: 8,
      repsMax: 10,
      exercise: { id: bench.id },
    })
    // La copia es aparte: renombrar una no cambia la otra.
    await env.request("PATCH", `/api/routines/${dup.data.id}`, { ...T, json: { name: "Fuerza en el gym" } })
    const all = (await env.request("GET", "/api/routines?templates=true", T)).data.map((r: { name: string }) => r.name)
    expect(all).toEqual(expect.arrayContaining(["Fuerza en casa", "Fuerza en el gym"]))

    // El plan de un cliente no es una plantilla: no se duplica desde aquí.
    const assigned = await env.request("POST", `/api/routines/${id}/assign`, {
      ...T,
      json: { clientId: client.id, startDate: "2026-12-14" },
    })
    expect(assigned.status).toBe(201)
    expect((await env.request("POST", `/api/routines/${assigned.data.id}/duplicate`, T)).status).toBe(400)
    // Ni se renombra desde la biblioteca: su nombre se cambia editándolo, con aviso al cliente.
    expect(
      (await env.request("PATCH", `/api/routines/${assigned.data.id}`, { ...T, json: { name: "Otra" } })).status,
    ).toBe(400)
    // Borrar la que ya se asignó: el plan del cliente sigue.
    expect((await env.request("DELETE", `/api/routines/${id}`, T)).status).toBe(204)
    expect((await env.request("GET", `/api/routines/${assigned.data.id}`, T)).status).toBe(200)
    const left = (await env.request("GET", "/api/routines?templates=true", T)).data.map((r: { id: string }) => r.id)
    expect(left).not.toContain(id)
  })
})

describe("plantillas de dieta", () => {
  it("renombrar y duplicar con sus comidas; el entrenador no", async () => {
    const { org, trainer, nutri } = await setup("pd")
    const N = { token: nutri.token, org: org.id }
    const tpl = await env.request("POST", "/api/diets", {
      ...N,
      json: {
        name: "Déficit 1800",
        isTemplate: true,
        kcalTarget: 1800,
        proteinG: 120,
        carbsG: 200,
        fatG: 55,
        notes: "Agua 2 L",
        meals: [{ name: "Desayuno", time: "07:30", exchanges: { cereales: 2 }, exampleMenu: "Avena con leche" }],
      },
    })
    expect(tpl.status).toBe(201)
    const id = tpl.data.id as string
    const renamed = await env.request("PATCH", `/api/diets/${id}`, { ...N, json: { name: "Déficit suave" } })
    expect(renamed.data).toMatchObject({ id, name: "Déficit suave", kcalTarget: 1800, version: tpl.data.version + 1 })
    const dup = await env.request("POST", `/api/diets/${id}/duplicate`, N)
    expect(dup.status).toBe(201)
    expect(dup.data).toMatchObject({
      name: "Déficit suave (copia)",
      kcalTarget: 1800,
      notes: "Agua 2 L",
      clientId: null,
    })
    expect(dup.data.meals[0]).toMatchObject({ name: "Desayuno", exampleMenu: "Avena con leche" })
    const T = { token: trainer.token, org: org.id }
    expect((await env.request("PATCH", `/api/diets/${id}`, { ...T, json: { name: "X" } })).status).toBe(403)
    expect((await env.request("DELETE", `/api/diets/${dup.data.id}`, N)).status).toBe(204)
  })

  it("el nombre de la copia no pasa de 120", async () => {
    const { copyName } = await import("../src/services/plan-insert")
    const long = "a".repeat(118)
    expect(copyName(long)).toHaveLength(120)
    expect(copyName(long).endsWith(" (copia)")).toBe(true)
    expect(copyName("Torso / Pierna")).toBe("Torso / Pierna (copia)")
  })
})
