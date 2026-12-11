import { aiCache, orgs, todayInZone } from "@easygym/db"
import type { Deps } from "../deps"
import { expireHireRequests } from "../services/hire"
import { expireDue } from "../services/proposals"
import { localClock } from "../services/reminders"
import { watchOrg } from "../services/watcher"

const EVERY_MS = 10 * 60 * 1000
/** Hora local de la pasada completa (§6.2). */
export const WATCH_HOUR = 3

/**
 * Cada 10 minutos: vence lo que pasó de fecha y, si en la zona de un espacio son las 03:00 y hoy no corrió, hace la
 * pasada completa de ese espacio. La marca va en `ai_cache` para no repetir tras un reinicio.
 */
export async function runWatcherTick(deps: Deps, now = deps.now()) {
  await expireDue(deps)
  await expireHireRequests(deps)
  const list = await deps.db.select({ id: orgs.id, timezone: orgs.timezone }).from(orgs)
  let ran = 0
  for (const o of list) {
    const { minutes } = localClock(now, o.timezone)
    // Desde las 03:00 (una vez al día gracias a la marca): un reinicio a esa hora no se salta el día.
    if (Math.floor(minutes / 60) < WATCH_HOUR) continue
    const [mark] = await deps.db
      .insert(aiCache)
      .values({ key: `watcher:${o.id}:${todayInZone(o.timezone, now)}`, orgId: o.id, value: { at: now.toISOString() } })
      .onConflictDoNothing()
      .returning()
    if (!mark) continue
    ran += await watchOrg(deps, o.id)
  }
  return ran
}

export function scheduleWatcher(deps: Deps): () => void {
  let running = false
  const run = async () => {
    if (running) return
    running = true
    try {
      const n = await runWatcherTick(deps)
      if (n) deps.log(`Vigilante: ${n} propuestas nuevas.`)
    } catch (err) {
      deps.log(`Falló el vigilante: ${(err as Error).stack ?? err}`)
    } finally {
      running = false
    }
  }
  const timer = setInterval(run, EVERY_MS)
  timer.unref()
  return () => {
    clearInterval(timer)
    deps.watcher.stop()
  }
}
