import type { Deps } from "../deps"
import { runProStatsJob } from "../services/reviews"

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Pasada diaria al iniciar y luego cada 24 h: los números del catálogo (§9.1). El cobro ya no tiene pasada: lo marca
 * el uso en cada pedido (§10.1). Devuelve cómo detenerla.
 */
export function scheduleDailyJobs(deps: Deps): () => void {
  const run = async () => {
    try {
      const n = await runProStatsJob(deps)
      if (n) deps.log(`Números del catálogo: ${n} perfiles.`)
    } catch (err) {
      deps.log(`Falló la pasada diaria: ${(err as Error).message}`)
    }
  }
  void run()
  const timer = setInterval(run, DAY_MS)
  timer.unref()
  return () => clearInterval(timer)
}
