import { describe, expect, it } from "vitest"
import { authLimitsFromEnv } from "../src/routes/auth"

const exhaust = (limits: ReturnType<typeof authLimitsFromEnv>, times: number) => {
  for (let i = 0; i < times; i++) limits.signUpIp.hit("127.0.0.1")
  for (let i = 0; i < times; i++) limits.signInEmail.hit("ana@demo.pe")
}

describe("AUTH_RATE_LIMIT", () => {
  it("por defecto los límites están activos", () => {
    const limits = authLimitsFromEnv({ NODE_ENV: "development" }, () => {})
    exhaust(limits, 10)
    expect(limits.signUpIp.retryAfter("127.0.0.1")).toBeGreaterThan(0)
    expect(limits.signInEmail.retryAfter("ana@demo.pe")).toBeGreaterThan(0)
  })

  it("con AUTH_RATE_LIMIT=off fuera de producción no hay tope", () => {
    const logs: string[] = []
    const limits = authLimitsFromEnv({ NODE_ENV: "development", AUTH_RATE_LIMIT: "off" }, (m) => logs.push(m))
    exhaust(limits, 500)
    expect(limits.signUpIp.retryAfter("127.0.0.1")).toBe(0)
    expect(limits.signInEmail.retryAfter("ana@demo.pe")).toBe(0)
    expect(limits.resetEmail.retryAfter("ana@demo.pe")).toBe(0)
    expect(logs.join(" ")).toMatch(/apagados/)
  })

  it("en producción se ignora y avisa en el log", () => {
    const logs: string[] = []
    const limits = authLimitsFromEnv({ NODE_ENV: "production", AUTH_RATE_LIMIT: "off" }, (m) => logs.push(m))
    exhaust(limits, 10)
    expect(limits.signUpIp.retryAfter("127.0.0.1")).toBeGreaterThan(0)
    expect(logs.join(" ")).toMatch(/se ignora en producción/)
  })
})
