import type { Deps } from "../deps"
import { runActiveClientsJob } from "../services/active-clients"
import { runProStatsJob } from "../services/reviews"

const DAY_MS = 24 * 60 * 60 * 1000

/** Corre el proceso de clientes activos al iniciar y luego cada 24 h. Devuelve cómo detenerlo. */
export function scheduleActiveClientsJob(deps: Deps): () => void {
  const run = async () => {
    try {
      const r = await runActiveClientsJob(deps.db)
      deps.log(`Clientes activos del mes: ${r.marked} en ${r.orgs} organizaciones.`)
      // Los números del catálogo (§9.1): una vez al día, junto con el cobro.
      const n = await runProStatsJob(deps)
      if (n) deps.log(`Números del catálogo: ${n} perfiles.`)
    } catch (err) {
      deps.log(`Falló el proceso de clientes activos: ${(err as Error).message}`)
    }
  }
  void run()
  const timer = setInterval(run, DAY_MS)
  timer.unref()
  return () => clearInterval(timer)
}
