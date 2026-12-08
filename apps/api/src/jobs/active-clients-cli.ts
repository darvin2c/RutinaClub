// pnpm --filter @easygym/api job:active-clients
import { createDbFromEnv, loadRootEnv } from "@easygym/db"
import { runActiveClientsJob } from "../services/active-clients"

loadRootEnv()
const handle = createDbFromEnv()
try {
  await handle.migrate()
  const r = await runActiveClientsJob(handle.db)
  console.log(`Clientes activos del mes: ${r.marked} en ${r.orgs} organizaciones.`)
} finally {
  await handle.close()
}
