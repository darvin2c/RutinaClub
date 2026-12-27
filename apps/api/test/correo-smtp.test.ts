import { describe, expect, it } from "vitest"
import { RC } from "../src/mail/templates"
import { checkMailEnv, normalizeSmtpUrl, SmtpMailer } from "../src/mailer"
import { createTestEnv } from "./helpers"

/**
 * El correo de verdad: los flujos mandan por SMTP a un mailpit (podman en local, servicio en la CI) y se leen
 * por su API. Sin MAILPIT_URL se salta (la suite de siempre usa el LogMailer).
 *   podman run -d --rm --name rc-mailpit -p 127.0.0.1:11025:1025 -p 127.0.0.1:18025:8025 axllent/mailpit
 *   MAILPIT_SMTP=smtp://127.0.0.1:11025 MAILPIT_URL=http://127.0.0.1:18025 pnpm vitest run test/correo-smtp.test.ts
 */
const SMTP = process.env.MAILPIT_SMTP
const API = process.env.MAILPIT_URL
const FROM = "Rutina Club <no-reply@rutinaclub.com>"

type Message = { ID: string; Subject: string; From: { Address: string; Name: string }; HTML: string; Text: string }

async function inbox(to: string, subject: RegExp): Promise<Message> {
  for (let i = 0; i < 50; i++) {
    const res = await fetch(`${API}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`)
    const list = (await res.json()) as { messages: { ID: string; Subject: string }[] }
    const hit = list.messages.find((m) => subject.test(m.Subject))
    if (hit) return (await (await fetch(`${API}/api/v1/message/${hit.ID}`)).json()) as Message
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error(`No llegó a ${to} un correo «${subject}»`)
}

const linkIn = (m: Message, re: RegExp) => {
  const url = m.Text.match(re)?.[0]
  expect(url, m.Text).toBeTruthy()
  // El mismo enlace va en el botón del HTML.
  expect(m.HTML).toContain((url as string).replaceAll("&", "&amp;"))
  return url as string
}

describe.skipIf(!SMTP || !API)("correo por SMTP (mailpit)", () => {
  const stamp = Date.now()
  const mail = (who: string) => `${who}-${stamp}@correo.test`

  it("verificar el correo: llega con la marca y el enlace confirma la cuenta", async () => {
    const env = await createTestEnv({ mailer: new SmtpMailer(SMTP as string, FROM) })
    await env.signUp(mail("ana"), "Ana Torres")
    const m = await inbox(mail("ana"), /^Confirma tu correo$/)
    expect(m.From).toEqual({ Name: "Rutina Club", Address: "no-reply@rutinaclub.com" })
    expect(m.Text).toMatch(/^Hola, Ana Torres:/)
    expect(m.HTML).toContain(RC.naranja)
    expect(m.HTML).toContain('lang="es"')
    const url = linkIn(m, /http:\/\/api\.test\/api\/auth\/verify-email\?token=[^\s]+/)
    const res = await env.app.request(url)
    expect(res.status).toBe(302)
    expect(res.headers.get("location")).toMatch(/^http:\/\/web\.test\/correo-verificado/)
    const signIn = await env.request("POST", "/api/auth/sign-in/email", {
      json: { email: mail("ana"), password: "clave-segura-1" },
    })
    expect(signIn.data.user.emailVerified).toBe(true)
  })

  it("restablecer la contraseña: el enlace del correo cambia la clave", async () => {
    const env = await createTestEnv({ mailer: new SmtpMailer(SMTP as string, FROM) })
    await env.signUp(mail("luis"), "Luis Quispe")
    expect(
      (await env.request("POST", "/api/auth/request-password-reset", { json: { email: mail("luis") } })).status,
    ).toBe(200)
    const m = await inbox(mail("luis"), /^Restablece tu contraseña$/)
    const url = linkIn(m, /http:\/\/web\.test\/restablecer\?token=[^\s]+/)
    const token = decodeURIComponent(new URL(url).searchParams.get("token") as string)
    const reset = await env.request("POST", "/api/auth/reset-password", {
      json: { token, newPassword: "otra-clave-nueva-2" },
    })
    expect(reset.status).toBe(200)
    expect(
      (
        await env.request("POST", "/api/auth/sign-in/email", {
          json: { email: mail("luis"), password: "otra-clave-nueva-2" },
        })
      ).status,
    ).toBe(200)
  })

  it("invitación: sale con el color y el nombre del gym, y el reenvío también llega", async () => {
    const env = await createTestEnv({ mailer: new SmtpMailer(SMTP as string, FROM) })
    const owner = await env.signUp(mail("marta"), "Marta Ríos")
    const org = (await env.createOrg(owner.token, "Gym Callao")).id
    await env.setOrg(org, { brandColor: "#2563EB" })
    const inv = await env.request("POST", "/api/invitations", {
      token: owner.token,
      org,
      json: { email: mail("rosa"), role: "client" },
    })
    expect(inv.status).toBe(201)
    const m = await inbox(mail("rosa"), /^Marta Ríos te invita a Gym Callao$/)
    expect(m.Text).toContain("como cliente")
    expect(m.HTML).toMatch(/Gym Callao/)
    expect(m.HTML).not.toContain(RC.naranja)
    linkIn(m, new RegExp(`http://web\\.test/invitacion/${inv.data.invitation.id}`))
    const again = await env.request("POST", `/api/invitations/${inv.data.invitation.id}/resend`, {
      token: owner.token,
      org,
    })
    expect(again.status).toBe(200)
    const list = await fetch(`${API}/api/v1/search?query=${encodeURIComponent(`to:"${mail("rosa")}"`)}`)
    expect(((await list.json()) as { messages: unknown[] }).messages.length).toBe(2)
  })
})

describe("si el SMTP falla", () => {
  it("la invitación queda guardada y quien invita sabe que el correo no salió", async () => {
    // Un puerto donde nadie escucha: la conexión se rechaza al instante.
    const env = await createTestEnv({ mailer: new SmtpMailer("smtp://127.0.0.1:9", FROM) })
    const owner = await env.signUp("smtp-caido@test.pe").catch(() => null)
    // El alta no depende del correo: la cuenta se crea igual y la verificación se vuelve a pedir desde la app.
    expect(owner).not.toBeNull()
    // Restablecer responde igual que siempre (no dice si la cuenta existe) y el fallo queda en el log.
    expect(
      (await env.request("POST", "/api/auth/request-password-reset", { json: { email: "smtp-caido@test.pe" } })).status,
    ).toBe(200)
    await new Promise((r) => setTimeout(r, 200))
    expect(env.logs.join("\n")).toMatch(/Correo «Confirma tu correo» a smtp-caido@test\.pe no salió/)
    expect(env.logs.join("\n")).toMatch(/Correo «Restablece tu contraseña» a smtp-caido@test\.pe no salió/)
    const org = (await env.createOrg(owner?.token as string, "Gym sin correo")).id
    const inv = await env.request("POST", "/api/invitations", {
      token: owner?.token,
      org,
      json: { email: "rosa-sin-correo@test.pe", role: "client" },
    })
    expect(inv.status).toBe(502)
    expect(inv.data.error.code).toBe("mail_failed")
    expect(inv.data.error.message).toMatch(/^Guardamos la invitación, pero el correo no salió/)
    const list = await env.request("GET", "/api/invitations", { token: owner?.token, org })
    expect(JSON.stringify(list.data)).toContain("rosa-sin-correo@test.pe")
    expect(env.logs.join("\n")).toMatch(/Correo de invitación a rosa-sin-correo@test\.pe no salió/)
  })
})

describe("SMTP_URL y MAIL_FROM al arrancar", () => {
  it("acepta las formas comunes y explica las que no", () => {
    for (const url of ["smtps://no-reply%40rutinaclub.com:clave@smtp.zoho.com:465", "smtp://u:p@smtp.test:587", ""])
      expect(checkMailEnv({ SMTP_URL: url }), url).toBeNull()
    expect(checkMailEnv({ MAIL_FROM: "Rutina Club <no-reply@rutinaclub.com>" })).toBeNull()
    expect(checkMailEnv({ MAIL_FROM: "no-reply@rutinaclub.com" })).toBeNull()
    expect(checkMailEnv({ SMTP_URL: "smtp.zoho.com:465" })).toMatch(/smtps:\/\//)
    expect(checkMailEnv({ SMTP_URL: "https://smtp.zoho.com" })).toMatch(/no con https:/)
    expect(checkMailEnv({ SMTP_URL: "no es url" })).toMatch(/no es una URL válida/)
    expect(checkMailEnv({ MAIL_FROM: "Rutina Club" })).toMatch(/MAIL_FROM/)
  })
})

describe("SMTP_URL con la clave tal cual la da el proveedor", () => {
  // Forma de una clave de ZeptoMail (inventada): base64 con / + y =.
  const key = "wSsV/R61x+rET2Da=Z0n2/Klc"
  const encoded = encodeURIComponent(key)

  it("convierte / + = de la clave y deja el resto igual", () => {
    const url = normalizeSmtpUrl(`smtps://emailapikey:${key}@smtp.zeptomail.com:465`)
    expect(url).toBe(`smtps://emailapikey:${encoded}@smtp.zeptomail.com:465`)
    const u = new URL(url)
    expect([u.hostname, u.port, u.username, decodeURIComponent(u.password)]).toEqual([
      "smtp.zeptomail.com",
      "465",
      "emailapikey",
      key,
    ])
    expect(checkMailEnv({ SMTP_URL: `smtps://emailapikey:${key}@smtp.zeptomail.com:465` })).toBeNull()
  })

  it("respeta una clave ya convertida y una con @", () => {
    expect(normalizeSmtpUrl(`smtps://emailapikey:${encoded}@smtp.zeptomail.com:465`)).toBe(
      `smtps://emailapikey:${encoded}@smtp.zeptomail.com:465`,
    )
    const u = new URL(normalizeSmtpUrl("smtp://u:a@b/c@smtp.test:587"))
    expect([u.hostname, decodeURIComponent(u.password)]).toEqual(["smtp.test", "a@b/c"])
  })

  it("no toca lo que no es una URL de SMTP con usuario y clave", () => {
    for (const raw of ["smtp.zoho.com:465", "https://smtp.zoho.com", "no es url", "smtp://smtp.test:587"])
      expect(normalizeSmtpUrl(raw)).toBe(raw)
  })
})
