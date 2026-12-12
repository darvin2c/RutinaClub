import { Hono } from "hono"
import { describe, expect, it } from "vitest"
import { configFromEnv } from "../src/config"
import { clientIp } from "../src/routes/auth"

const ipWith = async (header: string | null, headers: Record<string, string>) => {
  const app = new Hono()
  app.get("/", (c) => c.text(clientIp(c, header)))
  return (await app.request("/", { headers })).text()
}

describe("IP de quien pide", () => {
  it("detrás de Cloudflare Tunnel usa cf-connecting-ip y no la X-Forwarded-For que manda el cliente", async () => {
    const header = configFromEnv({ CLIENT_IP_HEADER: "CF-Connecting-IP" }).clientIpHeader
    expect(header).toBe("cf-connecting-ip")
    expect(await ipWith(header, { "cf-connecting-ip": "190.12.3.4", "x-forwarded-for": "1.1.1.1" })).toBe("190.12.3.4")
  })

  it("TRUST_PROXY=1 sigue leyendo X-Forwarded-For (proxy propio)", async () => {
    const header = configFromEnv({ TRUST_PROXY: "1" }).clientIpHeader
    expect(header).toBe("x-forwarded-for")
    expect(await ipWith(header, { "x-forwarded-for": "190.12.3.4, 10.0.0.2" })).toBe("190.12.3.4")
  })

  it("sin proxy de confianza no se cree ninguna cabecera", async () => {
    expect(configFromEnv({}).clientIpHeader).toBeNull()
    expect(await ipWith(null, { "cf-connecting-ip": "190.12.3.4", "x-forwarded-for": "1.1.1.1" })).toBe("local")
  })
})

describe("configuración de producción", () => {
  const ok = {
    NODE_ENV: "production",
    BETTER_AUTH_SECRET: "x".repeat(32),
    WEB_ORIGIN: "https://app.rutinaclub.com",
    PUBLIC_API_URL: "https://api.rutinaclub.com",
  }
  it("arranca con lo de infra/prod/.env.example y se niega sin origen ni dirección pública", () => {
    expect(configFromEnv(ok)).toMatchObject({ production: true, webOrigin: "https://app.rutinaclub.com" })
    expect(() => configFromEnv({ ...ok, BETTER_AUTH_SECRET: "corta" })).toThrow(/BETTER_AUTH_SECRET/)
    expect(() => configFromEnv({ ...ok, WEB_ORIGIN: "" })).toThrow(/WEB_ORIGIN/)
    expect(() => configFromEnv({ ...ok, PUBLIC_API_URL: "" })).toThrow(/PUBLIC_API_URL/)
    expect(configFromEnv({ ...ok, PUBLIC_API_URL: "", BETTER_AUTH_URL: "https://api.rutinaclub.com/" }).publicUrl).toBe(
      "https://api.rutinaclub.com",
    )
    // En desarrollo, todo tiene su valor de fábrica.
    expect(configFromEnv({}).webOrigin).toBe("http://localhost:3000")
  })
})
