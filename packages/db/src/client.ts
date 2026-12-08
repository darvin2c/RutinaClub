import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeSync } from "node:fs"
import { join } from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle as drizzlePglite, type PgliteDatabase } from "drizzle-orm/pglite"
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator"
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js"
import { migrate as migratePostgres } from "drizzle-orm/postgres-js/migrator"
import postgres from "postgres"
import { dataDir, defaultMigrationsFolder } from "./paths"
import * as schema from "./schema"

export type Schema = typeof schema
/** Ambos drivers exponen la misma API de consultas; se tipa con el de PGlite. */
export type Db = PgliteDatabase<Schema>

export type DbHandle = {
  db: Db
  driver: "pglite" | "postgres"
  migrate: (migrationsFolder?: string) => Promise<void>
  close: () => Promise<void>
}

export type CreateDbOptions = {
  /** Postgres real. Vacío: PGlite. */
  url?: string | null
  /** PGlite en memoria (pruebas). */
  memory?: boolean
  /** Carpeta de PGlite; por defecto `.data/pglite` en la raíz. */
  pgliteDir?: string
}

export function createDb(options: CreateDbOptions = {}): DbHandle {
  const url = options.url ?? null
  if (url) {
    const sql = postgres(url, { max: 10, onnotice: () => {} })
    const db = drizzlePostgres(sql, { schema }) as unknown as Db
    return {
      db,
      driver: "postgres",
      migrate: (folder = defaultMigrationsFolder) =>
        migratePostgres(drizzlePostgres(sql, { schema }), { migrationsFolder: folder }),
      close: () => sql.end(),
    }
  }
  let client: PGlite
  let release = () => {}
  if (options.memory) {
    client = new PGlite()
  } else {
    const dir = options.pgliteDir ?? join(dataDir(), "pglite")
    mkdirSync(dir, { recursive: true })
    release = lockPglite(`${dir}.lock`)
    client = new PGlite(dir)
  }
  const db = drizzlePglite(client, { schema })
  return {
    db,
    driver: "pglite",
    migrate: (folder = defaultMigrationsFolder) => migratePglite(db, { migrationsFolder: folder }),
    close: async () => {
      await client.close()
      release()
    },
  }
}

/** Conexión según el entorno (`DATABASE_URL` o PGlite en `.data/pglite`). */
export function createDbFromEnv(): DbHandle {
  return createDb({ url: process.env.DATABASE_URL || null })
}

/**
 * PGlite es de un solo proceso: dos procesos sobre la misma carpeta la corrompen.
 * Un archivo de candado con el pid lo evita (si el proceso dueño ya no existe, se reemplaza).
 */
function lockPglite(path: string): () => void {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(path, "wx")
      writeSync(fd, String(process.pid))
      closeSync(fd)
      const release = () => {
        try {
          if (readFileSync(path, "utf8") === String(process.pid)) rmSync(path, { force: true })
        } catch {}
      }
      process.once("exit", release)
      return release
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err
      const pid = Number(readFileSync(path, "utf8"))
      if (pid && pid !== process.pid && isAlive(pid)) {
        throw new Error(
          `La base PGlite (${path.replace(/\.lock$/, "")}) está en uso por otro proceso (pid ${pid}). ` +
            "Detén la API antes de correr migraciones, seed o procesos, o usa DATABASE_URL con Postgres.",
        )
      }
      rmSync(path, { force: true })
    }
  }
  throw new Error("No se pudo tomar el candado de PGlite.")
}

function isAlive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM"
  }
}
