import { cpSync } from "node:fs"
import { defineConfig } from "tsup"

export default defineConfig({
  entry: {
    index: "src/index.ts",
    "probar-correo": "src/probar-correo.ts",
    moderador: "src/moderador.ts",
    "pago-manual": "src/pago-manual.ts",
  },
  format: "esm",
  target: "node24",
  platform: "node",
  outDir: "dist",
  clean: true,
  // Los paquetes del monorepo se publican como TS: se empaquetan; el resto queda en node_modules.
  noExternal: [/^@easygym\//],
  onSuccess: async () => {
    cpSync("../../packages/db/drizzle", "dist/drizzle", { recursive: true })
  },
})
