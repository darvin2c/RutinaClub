import { Hono } from "hono"
import { cors } from "hono/cors"
import type { Deps } from "./deps"
import type { AppEnv } from "./lib/context"
import { errorBody, HttpError } from "./lib/http"
import { clientRoutes } from "./routes/clients"
import { fileRoutes } from "./routes/files"
import { nutritionRoutes } from "./routes/nutrition"
import { orgRoutes } from "./routes/orgs"
import { routineRoutes } from "./routes/routines"
import { teamRoutes } from "./routes/team"
import { trackingRoutes } from "./routes/tracking"
import { workoutRoutes } from "./routes/workouts"

export function createApp(deps: Deps) {
  const app = new Hono<AppEnv>()

  app.use(
    "/api/*",
    cors({
      origin: (origin) => (origin === deps.config.webOrigin ? origin : null),
      credentials: true,
      allowHeaders: ["Content-Type", "Authorization", "X-Org-Id"],
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      exposeHeaders: ["set-auth-token"],
      maxAge: 600,
    }),
  )

  app.on(["GET", "POST"], "/api/auth/*", (c) => deps.auth.handler(c.req.raw))
  app.get("/api/health", (c) => c.json({ ok: true }))

  const api = new Hono<AppEnv>()
  api.route("/", orgRoutes(deps))
  api.route("/", teamRoutes(deps))
  api.route("/", clientRoutes(deps))
  api.route("/", routineRoutes(deps))
  api.route("/", workoutRoutes(deps))
  api.route("/", nutritionRoutes(deps))
  api.route("/", trackingRoutes(deps))
  api.route("/", fileRoutes(deps))
  app.route("/api", api)

  app.notFound((c) => c.json({ error: { code: "not_found", message: "Esta ruta no existe." } }, 404))
  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json(errorBody(err), err.status)
    deps.log(`Error: ${err.stack ?? err.message}`)
    return c.json({ error: { code: "internal", message: "Algo salió mal. Intenta de nuevo." } }, 500)
  })
  return app
}
