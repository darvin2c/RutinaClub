import { checkins, clients, memberships, messages, user, workouts } from "@easygym/db"
import { and, eq } from "drizzle-orm"
import sharp from "sharp"
import { beforeAll, describe, expect, it } from "vitest"
import { DELETED_NAME } from "../src/services/accounts"
import { createTestEnv, imageForm, type TestEnv, testImage } from "./helpers"

let env: TestEnv
beforeAll(async () => {
  env = await createTestEnv()
})

const PASSWORD = "clave-segura-1"
const lastMail = (to: string) => [...env.mailer.sent].reverse().find((m) => m.to === to)
const tokenIn = (text: string) => /token=([^&\s]+)/.exec(text)?.[1] as string

async function setup(prefix: string) {
  const owner = await env.signUp(`${prefix}-dueno@test.pe`, "Dueño")
  const org = await env.createOrg(owner.token, `Gym ${prefix}`)
  const trainer = await env.join(owner.token, org.id, `${prefix}-t@test.pe`, "trainer")
  const client = await env.join(trainer.token, org.id, `${prefix}-c@test.pe`, "client")
  return { owner, org, trainer, client }
}

describe("contraseña y correo", () => {
  it("restablecer contraseña por correo con la marca; el enlace sirve una vez y cierra las sesiones", async () => {
    const { org, client } = await setup("rp")
    await env.request("PATCH", "/api/orgs/current", {
      token: (
        await env.request("POST", "/api/auth/sign-in/email", {
          json: { email: "rp-dueno@test.pe", password: PASSWORD },
        })
      ).data.token,
      org: org.id,
      json: { brandColor: "#e11d48" },
    })
    const ask = await env.request("POST", "/api/auth/request-password-reset", {
      json: { email: "rp-c@test.pe", redirectTo: "http://web.test/restablecer" },
    })
    expect(ask.status).toBe(200)
    const mail = lastMail("rp-c@test.pe")
    expect(mail?.subject).toBe("Restablece tu contraseña")
    expect(mail?.html).toContain("#e11d48")
    expect(mail?.text).toContain("Gym rp")
    const token = tokenIn(mail?.text ?? "")
    expect(token).toBeTruthy()
    // Correo que no existe: misma respuesta (no revela cuentas), sin correo.
    const sentBefore = env.mailer.sent.length
    expect(
      (await env.request("POST", "/api/auth/request-password-reset", { json: { email: "nadie@test.pe" } })).status,
    ).toBe(200)
    expect(env.mailer.sent.length).toBe(sentBefore)

    const short = await env.request("POST", "/api/auth/reset-password", { json: { token, newPassword: "corta" } })
    expect(short.status).toBe(400)
    expect(short.data.error.message).toBe("La contraseña debe tener al menos 8 caracteres.")
    const ok = await env.request("POST", "/api/auth/reset-password", { json: { token, newPassword: "otra-clave-99" } })
    expect(ok.status).toBe(200)
    const again = await env.request("POST", "/api/auth/reset-password", {
      json: { token, newPassword: "otra-clave-98" },
    })
    expect(again.status).toBe(400)
    expect(again.data.error.message).toBe("El enlace no es válido o ya se usó. Pide uno nuevo.")
    // La sesión anterior se cerró; la clave nueva entra.
    expect((await env.request("GET", "/api/me", { token: client.token })).status).toBe(401)
    expect(
      (
        await env.request("POST", "/api/auth/sign-in/email", {
          json: { email: "rp-c@test.pe", password: "otra-clave-99" },
        })
      ).status,
    ).toBe(200)
  })

  it("verificar correo: llega al crear la cuenta, se puede reenviar y queda verificado", async () => {
    const p = await env.signUp("vf@test.pe", "Vero")
    const mail = lastMail("vf@test.pe")
    expect(mail?.subject).toBe("Confirma tu correo")
    expect((await env.request("GET", "/api/me", { token: p.token })).data.user.emailVerified).toBe(false)
    const resend = await env.request("POST", "/api/auth/send-verification-email", { json: { email: "vf@test.pe" } })
    expect(resend.status).toBe(200)
    const token = tokenIn(lastMail("vf@test.pe")?.text ?? "")
    const res = await env.request("GET", `/api/auth/verify-email?token=${token}`)
    expect(res.status).toBe(200)
    expect((await env.request("GET", "/api/me", { token: p.token })).data.user.emailVerified).toBe(true)
  })

  it("cambiar contraseña cerrando las otras sesiones, y cerrar todas las sesiones", async () => {
    const p = await env.signUp("cp@test.pe")
    const other = (
      await env.request("POST", "/api/auth/sign-in/email", { json: { email: "cp@test.pe", password: PASSWORD } })
    ).data.token as string
    const wrong = await env.request("POST", "/api/auth/change-password", {
      token: p.token,
      json: { currentPassword: "no-es", newPassword: "nueva-clave-1", revokeOtherSessions: true },
    })
    expect(wrong.status).toBe(400)
    expect(wrong.data.error.message).toBe("La contraseña no es correcta.")
    const ok = await env.request("POST", "/api/auth/change-password", {
      token: p.token,
      json: { currentPassword: PASSWORD, newPassword: "nueva-clave-1", revokeOtherSessions: true },
    })
    expect(ok.status).toBe(200)
    const fresh = ok.data.token as string
    expect((await env.request("GET", "/api/me", { token: other })).status).toBe(401)
    expect((await env.request("GET", "/api/me", { token: fresh })).status).toBe(200)

    const another = (
      await env.request("POST", "/api/auth/sign-in/email", { json: { email: "cp@test.pe", password: "nueva-clave-1" } })
    ).data.token as string
    expect((await env.request("POST", "/api/auth/revoke-sessions", { token: fresh, json: {} })).status).toBe(200)
    expect((await env.request("GET", "/api/me", { token: fresh })).status).toBe(401)
    expect((await env.request("GET", "/api/me", { token: another })).status).toBe(401)
  })
})

describe("foto de perfil", () => {
  it("sube cuadrada, reemplaza la anterior y solo la ve quien comparte organización", async () => {
    const { org, trainer, client } = await setup("av")
    const outsider = await env.signUp("av-otro@test.pe", "Otro")
    const up = await env.request("PUT", "/api/me/photo", {
      token: client.token,
      form: imageForm("file", await testImage(7, 900, 600)),
    })
    expect(up.status, JSON.stringify(up.data)).toBe(200)
    const url = up.data.image as string
    expect(url).toMatch(new RegExp(`/api/avatars/${client.id}/[0-9a-z-]+\\.jpg$`))
    const path = url.slice(url.indexOf("/api/avatars/"))
    const key = path.slice("/api/".length)
    const meta = await sharp(Buffer.from((await env.storage.get(key)) as Uint8Array)).metadata()
    expect([meta.width, meta.height, meta.format]).toEqual([512, 512, "jpeg"])
    expect((await env.request("GET", "/api/me", { token: client.token })).data.user.image).toBe(url)

    // La ven ella y su equipo; alguien de afuera, no (404, sin revelar que existe).
    expect((await env.request("GET", path, { token: client.token })).status).toBe(200)
    const seen = await env.request("GET", path, { token: trainer.token, org: org.id })
    expect(seen.status).toBe(200)
    expect(seen.headers.get("content-type")).toBe("image/jpeg")
    expect((await env.request("GET", path, { token: outsider.token })).status).toBe(404)
    expect((await env.request("GET", path)).status).toBe(401)
    expect((await env.request("GET", `/api/avatars/${client.id}/..%2Fx.jpg`, { token: client.token })).status).toBe(404)

    // Otra foto reemplaza y borra la anterior; quitarla la borra también.
    const again = await env.request("PUT", "/api/me/photo", {
      token: client.token,
      form: imageForm("file", await testImage(8)),
    })
    expect(again.data.image).not.toBe(url)
    expect(await env.storage.get(key)).toBeNull()
    const secondKey = (again.data.image as string).split("/api/")[1] as string
    const removed = await env.request("DELETE", "/api/me/photo", { token: client.token })
    expect(removed.status).toBe(200)
    expect(removed.data.image).toBeNull()
    expect(await env.storage.get(secondKey)).toBeNull()

    const bad = await env.request("PUT", "/api/me/photo", { token: client.token, form: new FormData() })
    expect(bad.status).toBe(400)
    expect(bad.data.error.message).toBe("Adjunta una imagen.")
  })

  it("se borra con la cuenta", async () => {
    const p = await env.signUp("av-del@test.pe", "Ada")
    const up = await env.request("PUT", "/api/me/photo", {
      token: p.token,
      form: imageForm("file", await testImage(9)),
    })
    const key = (up.data.image as string).split("/api/")[1] as string
    expect(await env.storage.get(key)).not.toBeNull()
    const res = await env.request("POST", "/api/auth/delete-user", { token: p.token, json: { password: PASSWORD } })
    expect(res.status).toBe(200)
    expect(await env.storage.get(key)).toBeNull()
  })
})

describe("eliminar cuenta", () => {
  it("cliente: borra lo personal y deja el historial anónimo en la organización", async () => {
    const { owner, org, trainer, client } = await setup("del")
    const C = { token: client.token, org: org.id }
    // Historial: un entrenamiento, un check-in con foto y un mensaje con foto.
    await env.db
      .insert(workouts)
      .values({ orgId: org.id, clientId: client.id, routineDayId: "dia-a", dayName: "Día A", startedAt: new Date() })
    const ck = await env.request("POST", "/api/checkins", {
      ...C,
      form: imageForm("photos", await testImage(3), { data: JSON.stringify({ date: "2026-12-07", weightKg: 70 }) }),
    })
    expect(ck.status).toBe(201)
    const [ckRow] = await env.db.select().from(checkins).where(eq(checkins.id, ck.data.id))
    const photoKey = ckRow?.photoKeys[0] as string
    expect(await env.storage.get(photoKey)).not.toBeNull()
    const msg = await env.request("POST", `/api/threads/${client.id}/messages`, {
      ...C,
      form: imageForm("photos", await testImage(4), { body: "Hola coach" }),
    })
    expect(msg.status).toBe(201)
    await env.request("POST", "/api/devices", { token: client.token, json: { token: "tok-del", platform: "android" } })

    const wrong = await env.request("POST", "/api/auth/delete-user", {
      token: client.token,
      json: { password: "mala" },
    })
    expect(wrong.status).toBe(400)
    expect(wrong.data.error.message).toBe("La contraseña no es correcta.")
    const res = await env.request("POST", "/api/auth/delete-user", {
      token: client.token,
      json: { password: PASSWORD },
    })
    expect(res.status, JSON.stringify(res.data)).toBe(200)

    // No puede entrar ni la sesión sirve; el correo queda libre para una cuenta nueva.
    expect((await env.request("GET", "/api/me", { token: client.token })).status).toBe(401)
    expect(
      (await env.request("POST", "/api/auth/sign-in/email", { json: { email: "del-c@test.pe", password: PASSWORD } }))
        .status,
    ).toBe(401)
    const [gone] = await env.db.select().from(user).where(eq(user.id, client.id))
    expect(gone).toBeUndefined()

    // El equipo ve al cliente como "Cuenta eliminada", inactivo, con su historial.
    const list = await env.request("GET", "/api/clients?status=all", { token: owner.token, org: org.id })
    const anon = (list.data.items ?? list.data).find(
      (x: { person: { name: string } }) => x.person.name === DELETED_NAME,
    )
    expect(anon).toBeTruthy()
    expect(anon.status).toBe("inactive")
    expect(anon.person.email).toMatch(/@rutinaclub\.invalid$/)
    const [row] = await env.db.select().from(clients).where(eq(clients.userId, anon.person.id))
    expect(row?.trainerId).toBe(trainer.id)
    expect(await env.db.select().from(workouts).where(eq(workouts.clientId, anon.person.id))).toHaveLength(1)
    const [m] = await env.db.select().from(messages).where(eq(messages.clientId, anon.person.id))
    expect(m).toMatchObject({ body: "Hola coach", photoKeys: [] })
    const checks = await env.request("GET", `/api/checkins?clientId=${anon.person.id}`, {
      token: owner.token,
      org: org.id,
    })
    expect((checks.data.items ?? checks.data)[0]).toMatchObject({ weightKg: 70, photoUrls: [] })
    expect(await env.storage.get(photoKey)).toBeNull()
    // El mismo correo puede crear una cuenta nueva desde cero.
    const again = await env.signUp("del-c@test.pe")
    expect((await env.request("GET", "/api/me", { token: again.token })).data.memberships).toEqual([])
  })

  it("equipo: sale de la organización y sus clientes quedan sin asignar; lo que creó queda", async () => {
    const { owner, org, trainer, client } = await setup("delt")
    const ex = (await env.request("GET", "/api/exercises", { token: trainer.token, org: org.id })).data[0]
    const routine = await env.request("POST", "/api/routines", {
      token: trainer.token,
      org: org.id,
      json: {
        name: "Base",
        isTemplate: true,
        days: [{ name: "A", exercises: [{ exerciseId: ex.id, sets: 3, repsMin: 8, repsMax: 10, restSeconds: 60 }] }],
      },
    })
    expect(routine.status).toBe(201)
    expect(
      (await env.request("POST", "/api/auth/delete-user", { token: trainer.token, json: { password: PASSWORD } }))
        .status,
    ).toBe(200)
    const [c] = await env.db.select().from(clients).where(eq(clients.userId, client.id))
    expect(c?.trainerId).toBeNull()
    const team = await env.request("GET", "/api/team", { token: owner.token, org: org.id })
    expect(team.data.map((t: { person: { email: string } }) => t.person.email)).not.toContain("delt-t@test.pe")
    const r = await env.request("GET", `/api/routines/${routine.data.id}`, { token: owner.token, org: org.id })
    expect(r.status).toBe(200)
  })

  it("dueño: 409 con sus organizaciones hasta que la pasa o la elimina", async () => {
    const { owner, org, trainer } = await setup("own")
    const solo = await env.createOrg(owner.token, "Mi marca personal", "trainer")
    const res = await env.request("POST", "/api/auth/delete-user", { token: owner.token, json: { password: PASSWORD } })
    expect(res.status).toBe(409)
    expect(res.data.error).toMatchObject({
      code: "conflict",
      message: "Antes de eliminar tu cuenta, pasa la organización a otra persona o elimínala.",
      details: {
        orgs: [
          { id: org.id, name: "Gym own" },
          { id: solo.id, name: "Mi marca personal" },
        ],
      },
    })
    expect((await env.request("GET", "/api/me", { token: owner.token })).status).toBe(200)

    expect(
      (
        await env.request("POST", "/api/orgs/current/transfer", {
          token: owner.token,
          org: org.id,
          json: { userId: trainer.id },
        })
      ).status,
    ).toBe(200)
    expect(
      (
        await env.request("DELETE", "/api/orgs/current", {
          token: owner.token,
          org: solo.id,
          json: { confirmName: "Mi marca personal" },
        })
      ).status,
    ).toBe(204)
    expect(
      (await env.request("POST", "/api/auth/delete-user", { token: owner.token, json: { password: PASSWORD } })).status,
    ).toBe(200)
    const [m] = await env.db
      .select()
      .from(memberships)
      .where(and(eq(memberships.orgId, org.id), eq(memberships.userId, trainer.id)))
    expect(m?.role).toBe("owner")
  })
})

describe("pasar y eliminar la organización", () => {
  it("pasar: solo el dueño, solo a alguien del equipo; el anterior queda como administrador", async () => {
    const { owner, org, trainer, client } = await setup("tr")
    const T = { token: trainer.token, org: org.id }
    const O = { token: owner.token, org: org.id }
    expect(
      (await env.request("POST", "/api/orgs/current/transfer", { ...T, json: { userId: trainer.id } })).status,
    ).toBe(403)
    const toClient = await env.request("POST", "/api/orgs/current/transfer", { ...O, json: { userId: client.id } })
    expect(toClient.status).toBe(404)
    expect(toClient.data.error.message).toContain("no a un cliente")
    expect((await env.request("POST", "/api/orgs/current/transfer", { ...O, json: { userId: owner.id } })).status).toBe(
      400,
    )
    expect(
      (await env.request("POST", "/api/orgs/current/transfer", { ...O, json: { userId: trainer.id } })).status,
    ).toBe(200)
    const roles = Object.fromEntries(
      (await env.request("GET", "/api/team", O)).data.map((t: { person: { id: string }; role: string }) => [
        t.person.id,
        t.role,
      ]),
    )
    expect(roles).toMatchObject({ [owner.id]: "admin", [trainer.id]: "owner" })
    // El nuevo dueño puede eliminarla; el administrador no.
    expect((await env.request("DELETE", "/api/orgs/current", { ...O, json: { confirmName: "Gym tr" } })).status).toBe(
      403,
    )
  })

  it("eliminar: pide el nombre exacto, borra todo, avisa por correo y nadie entra más", async () => {
    const { owner, org, trainer, client } = await setup("bo")
    const O = { token: owner.token, org: org.id }
    const logo = await env.request("POST", "/api/orgs/current/logo", {
      ...O,
      form: imageForm("file", await testImage(5)),
    })
    expect(logo.status).toBe(200)
    const logoKey = logo.data.brand.logoUrl.split("/public/logos/")[1]
    const bad = await env.request("DELETE", "/api/orgs/current", { ...O, json: { confirmName: "gym bo" } })
    expect(bad.status).toBe(400)
    expect(bad.data.error.message).toBe("Escribe el nombre exacto de la organización para confirmar.")
    expect((await env.request("DELETE", "/api/orgs/current", { ...O, json: { confirmName: "Gym bo" } })).status).toBe(
      204,
    )

    for (const [p, email] of [
      [trainer, "bo-t@test.pe"],
      [client, "bo-c@test.pe"],
    ] as const) {
      const mail = lastMail(email)
      expect(mail?.subject).toBe("Gym bo ya no está en Rutina Club")
      expect((await env.request("GET", "/api/me", { token: p.token })).data.memberships).toEqual([])
      expect((await env.request("GET", "/api/clients", { token: p.token, org: org.id })).status).toBe(403)
    }
    expect(lastMail(owner.email)?.subject).not.toBe("Gym bo ya no está en Rutina Club")
    expect(await env.storage.get(decodeURIComponent(logoKey))).toBeNull()
    expect(await env.db.select().from(clients).where(eq(clients.orgId, org.id))).toHaveLength(0)
  })
})
