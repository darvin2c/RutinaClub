// El comando del moderador (src/moderador.ts) sobre la base: dar, quitar y listar el rol de equipo.
import { user } from "@easygym/db"
import { eq } from "drizzle-orm"
import { beforeAll, describe, expect, it } from "vitest"
import { listPlatformStaff, setPlatformStaff } from "../src/services/platform-staff"
import { createTestEnv, type TestEnv } from "./helpers"

let env: TestEnv

beforeAll(async () => {
  env = await createTestEnv()
})

describe("moderador de reseñas", () => {
  it("se da por correo (sin importar mayúsculas), entra a la revisión y se quita", async () => {
    const ana = await env.signUp("mod-ana@test.pe", "Ana Moderadora")
    expect(await listPlatformStaff(env.db)).toEqual([])

    const given = await setPlatformStaff(env.db, "  MOD-Ana@Test.pe ", true)
    expect(given).toEqual({ ok: true, email: "mod-ana@test.pe", name: "Ana Moderadora", was: null, now: "staff" })
    expect((await env.request("GET", "/api/me", { token: ana.token })).data.user.platformRole).toBe("staff")
    expect((await env.request("GET", "/api/admin/reviews", { token: ana.token })).status).toBe(200)
    expect(await listPlatformStaff(env.db)).toEqual([{ email: "mod-ana@test.pe", name: "Ana Moderadora" }])

    // Dos veces no cambia nada.
    expect(await setPlatformStaff(env.db, "mod-ana@test.pe", true)).toMatchObject({ was: "staff", now: "staff" })

    expect(await setPlatformStaff(env.db, "mod-ana@test.pe", false)).toMatchObject({ was: "staff", now: null })
    const [row] = await env.db.select({ role: user.platformRole }).from(user).where(eq(user.id, ana.id))
    expect(row?.role).toBeNull()
    expect((await env.request("GET", "/api/admin/reviews", { token: ana.token })).status).toBe(403)
  })

  it("un correo sin cuenta no crea nada", async () => {
    expect(await setPlatformStaff(env.db, "nadie@test.pe", true)).toEqual({ ok: false, reason: "NOT_FOUND" })
    expect(await listPlatformStaff(env.db)).toEqual([])
  })
})
