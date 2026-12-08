import type { Deps } from "../deps"
import { runReminders } from "../services/reminders"

const EVERY_MS = 5 * 60 * 1000

/** Revisa los recordatorios al iniciar y cada 5 minutos. Devuelve cómo detenerlo. */
export function scheduleReminders(deps: Deps): () => void {
  let running = false
  const run = async () => {
    if (running) return
    running = true
    try {
      const r = await runReminders(deps)
      const total = r.workout + r.meal + r.checkin + r.membership
      if (total)
        deps.log(
          `Recordatorios: ${r.workout} entrenar, ${r.meal} comidas, ${r.checkin} check-in, ${r.membership} membresía.`,
        )
    } catch (err) {
      deps.log(`Falló el envío de recordatorios: ${(err as Error).stack ?? err}`)
    } finally {
      running = false
    }
  }
  void run()
  const timer = setInterval(run, EVERY_MS)
  timer.unref()
  return () => clearInterval(timer)
}
