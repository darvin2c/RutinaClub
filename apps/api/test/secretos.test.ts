import { describe, expect, it } from "vitest"
import { redactor } from "../src/lib/redact"
import { createTestEnv } from "./helpers"

/** Ningún secreto en el log ni en las respuestas de error (preparación para producción). */
const ENV = {
  BETTER_AUTH_SECRET: "canario-auth-secret-0123456789abcdef",
  OPENAI_API_KEY: "sk-canarioOpenAiKey0123456789",
  TYPESAFE_API_KEY: "ts_canario_typesafe_9876543210",
  DATABASE_URL: "postgres://rutina:canario-db-clave@db:5432/rutina",
  SMTP_URL: "smtps://no-reply%40rutina.club:canario-smtp-clave@smtp.test:465",
  FCM_SERVICE_ACCOUNT_JSON: "/run/secrets/fcm.json",
  PORT: "8787",
}
const CANARY = /canario/

describe("el log no deja salir secretos", () => {
  const prod = redactor(ENV, { production: true })
  const dev = redactor(ENV, { production: false })

  it("los valores de las variables con secretos, aunque vengan dentro de un error de terceros", () => {
    for (const r of [prod, dev]) {
      const text = r(
        `Error: fallo con ${ENV.BETTER_AUTH_SECRET} · key=${ENV.OPENAI_API_KEY} · ${ENV.TYPESAFE_API_KEY}\n    at x (y.ts:1)`,
      )
      expect(text).not.toMatch(CANARY)
      expect(text).toContain("at x (y.ts:1)")
    }
  })

  it("contraseñas en URLs, Bearer, claves privadas y claves con forma de API key", () => {
    const text = prod(
      [
        "connect ECONNREFUSED postgres://rutina:canario-db-clave@db:5432/rutina",
        "Invalid login: smtps://no-reply%40rutina.club:canario-smtp-clave@smtp.test:465",
        "redis://u:otra-clave-cualquiera@cache:6379",
        "authorization: Bearer eyJhbGciOiJIUzI1NiJ9.canario.firma",
        '{"private_key": "-----BEGIN PRIVATE KEY-----\\nMIIcanario\\n-----END PRIVATE KEY-----\\n", "client_email": "x"}',
        "-----BEGIN PRIVATE KEY-----\nMIIEvcanario\n-----END PRIVATE KEY-----",
        "sk-proj-canarioDesconocido0123456789",
      ].join("\n"),
    )
    expect(text).not.toMatch(CANARY)
    expect(text).not.toContain("otra-clave-cualquiera")
    // Lo que no es secreto queda para poder diagnosticar.
    expect(text).toContain("db:5432")
    expect(text).toContain('"client_email": "x"')
  })

  it("en producción, los enlaces que dan acceso salen sin su token; en desarrollo se dejan (el e2e los lee)", () => {
    const mail = [
      "[correo] Para: ana@test.pe · Restablece tu contraseña",
      "https://app.rutina.club/restablecer?token=canarioReset123",
      "https://api.rutina.club/api/auth/verify-email?token=canarioVerify456&callbackURL=%2Fcorreo-verificado",
      "https://app.rutina.club/invitacion/canario-0193a1b2-uuid",
    ].join("\n")
    const out = prod(mail)
    expect(out).not.toMatch(CANARY)
    expect(out).toContain("restablecer?token=***")
    expect(out).toContain("verify-email?token=***&callbackURL=")
    expect(out).toContain("/invitacion/***")
    expect(out).toContain("Para: ana@test.pe")
    expect(dev(mail)).toBe(mail)
  })

  it("un valor corto o una variable que no es secreta no se borra de los mensajes", () => {
    const r = redactor(
      { PORT: "8787", NODE_ENV: "production", AUTH_RATE_LIMIT: "off", X_TOKEN: "corto" },
      { production: true },
    )
    expect(r("Escuchando en 8787 (production), off, corto")).toBe("Escuchando en 8787 (production), off, corto")
  })
})

describe("los errores no le muestran nada interno al que llama", () => {
  it("un fallo interno con un secreto adentro responde 500 genérico, sin stack ni secreto", async () => {
    const env = await createTestEnv()
    const p = await env.signUp("canario@test.pe")
    env.deps.db.select = (() => {
      throw new Error(`conexión rota: ${ENV.DATABASE_URL} con ${env.deps.config.authSecret}`)
    }) as never
    const res = await env.request("GET", "/api/me", { token: p.token })
    expect(res.status).toBe(500)
    expect(res.data).toEqual({ error: { code: "internal", message: "Algo salió mal. Intenta de nuevo." } })
    expect(JSON.stringify(res.data)).not.toMatch(/canario|secreto-de-pruebas|at /)
  })
})
