// Asignar clientes desde Equipo en el panel (§12): la lista con sus profesionales y el filtro de los sin asignar.
import { beforeAll, describe, expect, it } from "vitest"
import { createTestEnv, type TestEnv } from "./helpers"

let env: TestEnv
beforeAll(async () => {
  env = await createTestEnv()
})

const ids = (rows: { person: { id: string } }[]) => rows.map((r) => r.person.id).sort()

describe("asignar clientes (panel)", () => {
  it("filtra los que no tienen entrenador o nutricionista; al asignar salen del filtro y al quitar al profesional vuelven", async () => {
    const owner = await env.signUp("asg-dueno@test.pe", "Dueña")
    const org = await env.createOrg(owner.token, "Gym Asigna")
    const O = { token: owner.token, org: org.id }
    const trainer = await env.join(owner.token, org.id, "asg-trainer@test.pe", "trainer")
    const nutri = await env.join(owner.token, org.id, "asg-nutri@test.pe", "nutritionist")
    const ana = await env.join(owner.token, org.id, "asg-ana@test.pe", "client")
    const beto = await env.join(owner.token, org.id, "asg-beto@test.pe", "client")
    const list = async (qs: string) => (await env.request("GET", `/api/clients?${qs}`, O)).data

    expect(ids(await list("missing=trainer"))).toEqual(ids([{ person: ana }, { person: beto }]))
    const res = await env.request("PATCH", `/api/clients/${ana.id}`, { ...O, json: { trainerId: trainer.id } })
    expect(res.status).toBe(200)
    expect(res.data).toMatchObject({ trainer: { id: trainer.id }, nutritionist: null })
    expect(ids(await list("missing=trainer"))).toEqual([beto.id])
    expect(ids(await list("missing=nutritionist"))).toEqual(ids([{ person: ana }, { person: beto }]))
    await env.request("PATCH", `/api/clients/${beto.id}`, { ...O, json: { nutritionistId: nutri.id } })
    expect(ids(await list(`staffId=${nutri.id}`))).toEqual([beto.id])

    // Quitar a la entrenadora del equipo deja a Ana sin entrenador: vuelve al filtro.
    expect((await env.request("DELETE", `/api/team/${trainer.id}`, O)).status).toBe(204)
    expect(ids(await list("missing=trainer"))).toEqual(ids([{ person: ana }, { person: beto }]))
    expect((await env.request("GET", "/api/clients?missing=otro", O)).status).toBe(400)
  })
})
