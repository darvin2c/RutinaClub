import { createDbFromEnv } from "./client"
import { loadRootEnv } from "./paths"

loadRootEnv()
const handle = createDbFromEnv()
await handle.migrate()
await handle.close()
console.log(`Migraciones aplicadas (${handle.driver}).`)
