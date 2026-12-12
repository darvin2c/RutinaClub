import { Hono } from "hono"
import { bodyLimit } from "hono/body-limit"
import { cors } from "hono/cors"
import type { Deps } from "./deps"
import type { AppEnv } from "./lib/context"
import { errorBody, HttpError } from "./lib/http"
import { aiRoutes } from "./routes/ai"
import { aiApproveRoutes } from "./routes/ai-approve"
import { aiDraftRoutes } from "./routes/ai-drafts"
import { authRoutes } from "./routes/auth"
import { catalogRoutes } from "./routes/catalog"
import { changeRequestRoutes } from "./routes/change-requests"
import { clientRoutes } from "./routes/clients"
import { coachRoutes } from "./routes/coach"
import { fileRoutes } from "./routes/files"
import { notificationRoutes } from "./routes/notifications"
import { nutritionRoutes } from "./routes/nutrition"
import { onboardingRoutes } from "./routes/onboarding"
import { orgRoutes } from "./routes/orgs"
import { profileRoutes } from "./routes/profile"
import { proposalRoutes } from "./routes/proposals"
import { publicRoutes } from "./routes/public"
import { reportsRoutes } from "./routes/reports"
import { routineRoutes } from "./routes/routines"
import { teamRoutes } from "./routes/team"
import { trackingRoutes } from "./routes/tracking"
import { workoutRoutes } from "./routes/workouts"

export function createApp(deps: Deps) {
  const app = new Hono<AppEnv>()

  // Cabeceras de seguridad en todo: la API solo sirve JSON, SSE e imágenes ya normalizadas, nada que se
  // ejecute ni se enmarque. Sin Cross-Origin-Resource-Policy: el panel puede vivir en otro sitio y muestra
  // las fotos de la API.
  app.use("*", async (c, next) => {
    await next()
    c.header("X-Content-Type-Options", "nosniff")
    c.header("X-Frame-Options", "DENY")
    c.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; sandbox")
    c.header("Referrer-Policy", "no-referrer")
    c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if (deps.config.production) c.header("Strict-Transport-Security", "max-age=31536000")
  })

  app.use(
    "/api/*",
    cors({
      origin: (origin) => (origin === deps.config.webOrigin ? origin : null),
      credentials: true,
      allowHeaders: ["Content-Type", "Authorization", "X-Org-Id", "Last-Event-ID", "If-Match"],
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      exposeHeaders: ["set-auth-token", "X-Next-Cursor", "X-Total-Count", "Retry-After", "X-Run-Id"],
      maxAge: 600,
    }),
  )

  // Las rutas que reciben fotos (multipart): check-in y chat hasta 3, el resto una.
  const UPLOADS: [string, RegExp][] = [
    ["POST", /^\/api\/checkins$/],
    ["POST", /^\/api\/threads\/[^/]+\/messages$/],
    ["POST", /^\/api\/food-photos$/],
    ["PUT", /^\/api\/me\/photo$/],
    ["POST", /^\/api\/orgs\/current\/logo$/],
  ]
  // Tamaño máximo del cuerpo: JSON 1 MB; multipart hasta 3 imágenes de 10 MB.
  const tooLarge = (max: number) =>
    bodyLimit({
      maxSize: max,
      onError: (c) =>
        c.json(
          {
            error: {
              code: "payload_too_large",
              message: `El envío es demasiado grande (máximo ${Math.round(max / 1024 / 1024)} MB).`,
            },
          },
          413,
        ),
    })
  const jsonLimit = tooLarge(deps.config.maxJsonBytes)
  const formLimit = tooLarge(deps.config.maxUploadBytes * 3 + 1024 * 1024)
  app.use("/api/*", async (c, next) => {
    if (c.req.method === "GET" || c.req.method === "HEAD" || c.req.method === "OPTIONS") return next()
    // El tope grande solo en las rutas que reciben fotos: en cualquier otra, declarar multipart no lo abre.
    const upload = UPLOADS.some(([m, re]) => m === c.req.method && re.test(c.req.path))
    return (upload ? formLimit : jsonLimit)(c, next)
  })

  app.route("/api/auth", authRoutes(deps))
  app.get("/api/health", (c) => c.json({ ok: true }))

  const api = new Hono<AppEnv>()
  api.route("/", publicRoutes())
  api.route("/", notificationRoutes(deps))
  api.route("/", orgRoutes(deps))
  api.route("/", onboardingRoutes(deps))
  api.route("/", profileRoutes(deps))
  api.route("/", teamRoutes(deps))
  api.route("/", clientRoutes(deps))
  api.route("/", routineRoutes(deps))
  api.route("/", workoutRoutes(deps))
  api.route("/", nutritionRoutes(deps))
  api.route("/", trackingRoutes(deps))
  api.route("/", fileRoutes(deps))
  api.route("/", aiRoutes(deps))
  api.route("/", coachRoutes(deps))
  api.route("/", reportsRoutes(deps))
  api.route("/", aiDraftRoutes(deps))
  api.route("/", aiApproveRoutes(deps))
  api.route("/", proposalRoutes(deps))
  api.route("/", changeRequestRoutes(deps))
  api.route("/", catalogRoutes(deps))
  app.route("/api", api)

  app.notFound((c) => c.json({ error: { code: "not_found", message: "Esta ruta no existe." } }, 404))
  app.onError((err, c) => {
    if (err instanceof HttpError) {
      const retryAfter = (err as HttpError & { retryAfter?: number }).retryAfter
      if (retryAfter) c.header("Retry-After", String(retryAfter))
      return c.json(errorBody(err), err.status)
    }
    deps.log(`Error: ${err.stack ?? err.message}`)
    return c.json({ error: { code: "internal", message: "Algo salió mal. Intenta de nuevo." } }, 500)
  })
  return app
}
