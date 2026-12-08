import { existsSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

/** La raíz del monorepo (donde está `pnpm-workspace.yaml`), para que `.data/` sea una sola para todos. */
export function repoRoot(from = process.cwd()): string {
  let dir = resolve(from)
  while (true) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir
    const parent = dirname(dir)
    if (parent === dir) return resolve(from)
    dir = parent
  }
}

export function dataDir(): string {
  return process.env.DATA_DIR ? resolve(process.env.DATA_DIR) : join(repoRoot(), ".data")
}

/** Carga el `.env` de la raíz si existe (sin pisar lo que ya venga del entorno). */
export function loadRootEnv(): void {
  const file = join(repoRoot(), ".env")
  if (existsSync(file)) process.loadEnvFile(file)
}

/** Carpeta de migraciones de drizzle-kit. */
export const defaultMigrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url))
