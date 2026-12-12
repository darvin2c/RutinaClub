import { existsSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { createDbFromEnv, loadRootEnv } from "@easygym/db"
import { serve } from "@hono/node-server"
import { createApp } from "./app"
import { scheduleDailyJobs } from "./jobs/daily"
import { scheduleReminders } from "./jobs/reminders"
import { scheduleWatcher } from "./jobs/watcher"
import { depsFromEnv } from "./main"

loadRootEnv()
// Sin DATABASE_URL se usaría PGlite en un disco del contenedor: en producción es un error, no un respaldo.
if (process.env.NODE_ENV === "production" && !process.env.DATABASE_URL)
  throw new Error("Falta DATABASE_URL: en producción la API usa Postgres (docs/DESPLIEGUE.md).")
const handle = createDbFromEnv()
// En el build (dist/) las migraciones viajan en dist/drizzle; en desarrollo se leen de @easygym/db.
const bundled = fileURLToPath(new URL("./drizzle", import.meta.url))
await handle.migrate(existsSync(bundled) ? bundled : undefined)
const deps = depsFromEnv(handle)
const app = createApp(deps)
const stopJob = scheduleDailyJobs(deps)
const stopReminders = scheduleReminders(deps)
const stopWatcher = scheduleWatcher(deps)
// Corridas de IA que quedaron a medias por un reinicio: `failed` (§4.6). Eventos de más de 24 h: fuera.
await deps.aiRuns.recoverInterrupted()
const purgeTimer = setInterval(() => void deps.aiRuns.purgeOldEvents(deps.now()).catch(() => {}), 3600_000)
purgeTimer.unref()

const server = serve({ fetch: app.fetch, port: deps.config.port }, (info) => {
  // En el contenedor «localhost:8787» confunde: se dice el puerto y la dirección pública.
  console.log(
    `API de Rutina Club escuchando en el puerto ${info.port} · ${deps.config.publicUrl} (base de datos: ${handle.driver})`,
  )
})

const shutdown = async () => {
  stopJob()
  stopReminders()
  stopWatcher()
  clearInterval(purgeTimer)
  server.close()
  await deps.aiRuns.idle()
  await deps.background.idle()
  await deps.notifier.idle()
  await handle.close()
  process.exit(0)
}
process.on("SIGINT", shutdown)
process.on("SIGTERM", shutdown)
