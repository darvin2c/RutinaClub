import type { Deps } from "../deps"
import { runActiveClientsJob } from "../services/active-clients"

const DAY_MS = 24 * 60 * 60 * 1000

/** Corre el proceso de clientes activos al iniciar y luego cada 24 h. Devuelve cómo detenerlo. */
export function scheduleActiveClientsJob(deps: Deps): () => void {
  const run = async () => {
    try {
      const r = await runActiveClientsJob(deps.db)
      deps.log(`Clientes activos del mes: ${r.marked} en ${r.orgs} organizaciones.`)
    } catch (err) {
      deps.log(`Falló el proceso de clientes activos: ${(err as Error).message}`)
    }
  }
  void run()
  const timer = setInterval(run, DAY_MS)
  timer.unref()
  return () => clearInterval(timer)
}
