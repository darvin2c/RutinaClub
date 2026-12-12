import { describe, expect, it } from "vitest"
import { configFromEnv } from "../src/config"
import { createTestEnv, imageForm, testImage } from "./helpers"

/** Cabeceras de seguridad, CORS y la validación de los orígenes al arrancar (preparación para producción). */
const SECURE = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'; sandbox",
  "referrer-policy": "no-referrer",
}

function expectSecure(h: Headers, label: string) {
  for (const [k, v] of Object.entries(SECURE)) expect(h.get(k), `${label}: ${k}`).toBe(v)
}

describe("cabeceras de seguridad", () => {
  it("en JSON, errores, archivos y SSE; HSTS solo en producción", async () => {
    const env = await createTestEnv()
    const p = await env.signUp("cab@test.pe")
    const org = (await env.createOrg(p.token, "Gym cabeceras")).id
    expectSecure((await env.request("GET", "/api/health")).headers, "health")
    expectSecure((await env.request("GET", "/api/no-existe")).headers, "404")
    expectSecure((await env.request("GET", "/api/me")).headers, "401")
    expectSecure((await env.request("POST", "/api/orgs", { token: p.token, json: {} })).headers, "400")
    expect((await env.request("GET", "/api/health")).headers.get("strict-transport-security")).toBeNull()
    // Un archivo servido (el logo) también.
    const up = await env.request("POST", "/api/orgs/current/logo", {
      token: p.token,
      org,
      form: imageForm("file", await testImage(1)),
    })
    const url = JSON.stringify(up.data).match(/"(http[^"]+logos[^"]+)"/)?.[1] as string
    const res = await env.app.request(new URL(url).pathname)
    expect(res.status).toBe(200)
    expectSecure(res.headers, "logo")
    // Y la conexión en vivo.
    const ctrl = new AbortController()
    const sse = await env.app.request("http://api.test/api/notifications/stream", {
      headers: { authorization: `Bearer ${p.token}`, accept: "text/event-stream" },
      signal: ctrl.signal,
    })
    expect(sse.headers.get("content-type")).toMatch(/text\/event-stream/)
    expectSecure(sse.headers, "sse")
    ctrl.abort()

    const prod = await createTestEnv({ production: true })
    expect((await prod.request("GET", "/api/health")).headers.get("strict-transport-security")).toBe("max-age=31536000")
  })

  it("CORS: solo el origen del panel, exacto; otro origen no recibe permiso", async () => {
    const env = await createTestEnv()
    const pre = (origin: string) =>
      env.app.request("http://api.test/api/me", {
        method: "OPTIONS",
        headers: { origin, "access-control-request-method": "GET", "access-control-request-headers": "authorization" },
      })
    const ok = await pre("http://web.test")
    expect(ok.headers.get("access-control-allow-origin")).toBe("http://web.test")
    expect(ok.headers.get("access-control-allow-credentials")).toBe("true")
    expect(ok.headers.get("vary")).toMatch(/origin/i)
    for (const bad of ["http://evil.test", "http://web.test.evil.test", "null", "https://web.test"])
      expect((await pre(bad)).headers.get("access-control-allow-origin"), bad).toBeNull()
  })
})

describe("orígenes al arrancar en producción", () => {
  const base = {
    NODE_ENV: "production",
    BETTER_AUTH_SECRET: "x".repeat(40),
    PUBLIC_API_URL: "https://api.rutina.club",
    WEB_ORIGIN: "https://panel.rutina.club",
  }
  it("acepta https y localhost (el ensayo en local)", () => {
    expect(configFromEnv(base).webOrigin).toBe("https://panel.rutina.club")
    expect(configFromEnv({ ...base, WEB_ORIGIN: "https://panel.rutina.club/" }).webOrigin).toBe(
      "https://panel.rutina.club",
    )
    expect(
      configFromEnv({ ...base, WEB_ORIGIN: "http://localhost:3000", PUBLIC_API_URL: "http://localhost:8797" })
        .webOrigin,
    ).toBe("http://localhost:3000")
  })
  it("rechaza http fuera de localhost, comodines, rutas y URLs rotas", () => {
    for (const [k, v, msg] of [
      ["WEB_ORIGIN", "http://panel.rutina.club", /https/],
      ["WEB_ORIGIN", "*", /válida|comodines/],
      ["WEB_ORIGIN", "https://*.rutina.club", /válida|comodines/],
      ["WEB_ORIGIN", "https://panel.rutina.club/app", /sin ruta/],
      ["WEB_ORIGIN", "panel.rutina.club", /válida/],
      ["PUBLIC_API_URL", "http://api.rutina.club", /https/],
    ] as const)
      expect(() => configFromEnv({ ...base, [k]: v }), `${k}=${v}`).toThrow(msg)
  })
})
