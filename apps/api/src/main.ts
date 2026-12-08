import { join } from "node:path"
import { createDbFromEnv, type DbHandle, dataDir } from "@easygym/db"
import { aiFromEnv } from "./ai"
import { createApp } from "./app"
import { createAuth } from "./auth"
import { configFromEnv } from "./config"
import type { Deps } from "./deps"
import { mailerFromEnv } from "./mailer"
import { LocalStorage } from "./storage"

/** Arma todas las dependencias desde el entorno. */
export function depsFromEnv(handle: DbHandle): Deps {
  const config = configFromEnv()
  const log = (m: string) => console.log(m)
  const { classifier, writer } = aiFromEnv(log)
  return {
    db: handle.db,
    auth: createAuth(handle.db, config),
    config,
    storage: new LocalStorage(process.env.UPLOADS_DIR || join(dataDir(), "uploads")),
    mailer: mailerFromEnv(log),
    classifier,
    writer,
    log,
  }
}

export { createApp, createDbFromEnv }
