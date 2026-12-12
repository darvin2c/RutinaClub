// pnpm db:seed            → catálogo (ejercicios, alimentos, grupos de intercambio)
// pnpm db:seed --demo     → catálogo + organizaciones y personas de demostración
import { createDbFromEnv } from "../src/client"
import { loadRootEnv } from "../src/paths"
import { seedCatalog } from "./catalog"
import { assertNotProduction, seedDemo } from "./demo"

loadRootEnv()
const args = process.argv.slice(2)
// Antes de tocar la base: con --demo en producción no se migra ni se carga nada.
if (args.includes("--demo")) assertNotProduction()
const handle = createDbFromEnv()
try {
  await handle.migrate()
  await seedCatalog(handle.db, { log: console.log })
  if (args.includes("--demo")) await seedDemo(handle.db, { log: console.log })
} finally {
  await handle.close()
}
