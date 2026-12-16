import { getConnInfo } from "@hono/node-server/conninfo"
import { type Context, Hono } from "hono"
import type { Deps } from "../deps"
import { translateAuthError } from "../lib/auth-errors"
import type { AppEnv } from "../lib/context"
import { minutesText, RateLimiter } from "../lib/rate-limit"

/** IP de quien pide: la de `header` solo si la API está detrás de un proxy de confianza (`CLIENT_IP_HEADER`). */
export function clientIp(c: Context, header: string | null): string {
  if (header) {
    const forwarded = c.req.header(header)?.split(",")[0]?.trim()
    if (forwarded) return forwarded
  }
  try {
    return getConnInfo(c).remote.address ?? "local"
  } catch {
    return "local"
  }
}

export type AuthLimits = ReturnType<typeof createAuthLimits>

/**
 * Límites de `/api/auth`. `ipFactor` multiplica los topes por IP (en pruebas todo sale de la misma IP).
 */
export function createAuthLimits(options: { now?: () => number; ipFactor?: number; off?: boolean } = {}) {
  const now = options.now ?? Date.now
  // Apagados: topes infinitos (solo desarrollo y pruebas, ver `authLimitsFromEnv`).
  const f = options.off ? Number.POSITIVE_INFINITY : (options.ipFactor ?? 1)
  const min = 60_000
  return {
    /** Contraseñas fallidas por correo. */
    signInEmail: new RateLimiter(options.off ? f : 5, 15 * min, now),
    signInIp: new RateLimiter(30 * f, 15 * min, now),
    signUpIp: new RateLimiter(10 * f, 60 * min, now),
    resetEmail: new RateLimiter(options.off ? f : 3, 60 * min, now),
    resetIp: new RateLimiter(10 * f, 60 * min, now),
    verifyEmail: new RateLimiter(options.off ? f : 3, 60 * min, now),
    tokenIp: new RateLimiter(10 * f, 15 * min, now),
    passwordIp: new RateLimiter(10 * f, 15 * min, now),
    /**
     * Ráfagas por persona en lo que llama al modelo y no tiene tope diario propio (entender el pedido, los
     * resúmenes, la respuesta sugerida, la nota al cliente, confirmar la foto). El tope diario de generaciones
     * y el de fotos siguen aparte.
     */
    aiUser: new RateLimiter(20 * f, min, now),
    aiUserHour: new RateLimiter(200 * f, 60 * min, now),
    /** Mensajes del chat por persona: cada uno pasa por la detección de dolor. */
    messageUser: new RateLimiter(30 * f, min, now),
    /** Buscar o aceptar una invitación por su código o su enlace, por IP (que no se adivinen). */
    codeIp: new RateLimiter(30 * f, 15 * min, now),
  }
}

/**
 * Límites según el entorno: `AUTH_RATE_LIMIT=off` los apaga para el e2e y el desarrollo local
 * (muchas cuentas desde la misma IP). En producción se ignora y se avisa en el log.
 */
export function authLimitsFromEnv(env: NodeJS.ProcessEnv = process.env, log: (m: string) => void = console.log) {
  if (env.AUTH_RATE_LIMIT !== "off") return createAuthLimits()
  if (env.NODE_ENV === "production") {
    log("AUTH_RATE_LIMIT=off se ignora en producción: los límites de intentos siguen activos.")
    return createAuthLimits()
  }
  log("Límites de intentos de /api/auth apagados (AUTH_RATE_LIMIT=off, solo fuera de producción).")
  return createAuthLimits({ off: true })
}

const tooMany = (c: Context, ms: number) => {
  c.header("Retry-After", String(Math.ceil(ms / 1000)))
  return c.json(
    {
      error: { code: "limit_reached", message: `Demasiados intentos. Intenta de nuevo en ${minutesText(ms)}.` },
    },
    429,
  )
}

async function emailOf(c: Context): Promise<string | null> {
  try {
    const data = (await c.req.raw.clone().json()) as { email?: unknown }
    return typeof data.email === "string" ? data.email.trim().toLowerCase() : null
  } catch {
    return null
  }
}

/**
 * `/api/auth/*` de Better Auth con límite de intentos (por correo y por IP) y errores en español.
 * Eliminar cuenta es el `delete-user` de Better Auth con el historial anónimo (ver `services/accounts.ts`).
 */
export function authRoutes(deps: Deps) {
  const limits = deps.authLimits
  const r = new Hono<AppEnv>()
  const handle = async (c: Context) => translateAuthError(await deps.auth.handler(c.req.raw))
  const check = (c: Context, ...rules: [RateLimiter, string][]) => {
    for (const [limiter, key] of rules) {
      const wait = limiter.retryAfter(key)
      if (wait) return tooMany(c, wait)
    }
    for (const [limiter, key] of rules) limiter.hit(key)
    return null
  }

  r.post("/sign-in/email", async (c) => {
    const ip = clientIp(c, deps.config.clientIpHeader)
    const email = (await emailOf(c)) ?? ""
    const wait = limits.signInEmail.retryAfter(email) || limits.signInIp.retryAfter(ip)
    if (wait) return tooMany(c, wait)
    limits.signInIp.hit(ip)
    const res = await handle(c)
    if (res.status === 401) limits.signInEmail.hit(email)
    else if (res.ok) limits.signInEmail.reset(email)
    return res
  })

  r.post(
    "/sign-up/email",
    async (c) => check(c, [limits.signUpIp, clientIp(c, deps.config.clientIpHeader)]) ?? handle(c),
  )

  r.post("/request-password-reset", async (c) => {
    const email = (await emailOf(c)) ?? ""
    return check(c, [limits.resetEmail, email], [limits.resetIp, clientIp(c, deps.config.clientIpHeader)]) ?? handle(c)
  })

  r.post("/send-verification-email", async (c) => {
    const email = (await emailOf(c)) ?? ""
    return check(c, [limits.verifyEmail, email], [limits.resetIp, clientIp(c, deps.config.clientIpHeader)]) ?? handle(c)
  })

  r.post(
    "/reset-password",
    async (c) => check(c, [limits.tokenIp, clientIp(c, deps.config.clientIpHeader)]) ?? handle(c),
  )
  r.post("/change-password", async (c) => {
    const ip = clientIp(c, deps.config.clientIpHeader)
    const wait = limits.passwordIp.retryAfter(ip)
    if (wait) return tooMany(c, wait)
    const res = await handle(c)
    if (res.status === 400 || res.status === 401) limits.passwordIp.hit(ip)
    return res
  })

  r.post("/delete-user", async (c) => {
    const ip = clientIp(c, deps.config.clientIpHeader)
    const wait = limits.passwordIp.retryAfter(ip)
    if (wait) return tooMany(c, wait)
    const res = await handle(c)
    if (res.status === 400 || res.status === 401) limits.passwordIp.hit(ip)
    return res
  })
  // Sin correo de confirmación para eliminar: el enlace con token no se usa.
  r.on(["GET", "POST"], "/delete-user/*", (c) =>
    c.json(
      { error: { code: "not_found", message: "Para eliminar tu cuenta usa la opción de la app o del panel." } },
      404,
    ),
  )
  r.on(["GET", "POST"], "/change-email", (c) =>
    c.json({ error: { code: "not_found", message: "Por ahora el correo de la cuenta no se puede cambiar." } }, 404),
  )

  r.on(["GET", "POST"], "/*", handle)
  return r
}
