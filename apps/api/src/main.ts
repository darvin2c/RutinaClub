import { join } from "node:path"
import { createDbFromEnv, type DbHandle, dataDir } from "@easygym/db"
import { aiFromEnv } from "./ai"
import { createApp } from "./app"
import { createAuth } from "./auth"
import { configFromEnv } from "./config"
import type { Deps } from "./deps"
import { redactor } from "./lib/redact"
import { mailerFromEnv } from "./mailer"
import { pusherFromEnv } from "./push"
import { Realtime } from "./realtime"
import { authLimitsFromEnv } from "./routes/auth"
import { RunQueue } from "./services/ai-runs"
import { Background } from "./services/background"
import { Notifier } from "./services/notify"
import { WatcherQueue } from "./services/watcher"
import { LocalStorage } from "./storage"

/** Arma todas las dependencias desde el entorno. */
export function depsFromEnv(handle: DbHandle): Deps {
  const config = configFromEnv()
  // Ningún secreto al log, venga de donde venga el mensaje (lib/redact.ts).
  const redact = redactor(process.env, { production: config.production })
  const log = (m: string) => console.log(redact(m))
  const { classifier, writer, decider, author } = aiFromEnv(log)
  const mailer = mailerFromEnv(log)
  const pusher = pusherFromEnv(log)
  const realtime = new Realtime()
  const storage = new LocalStorage(process.env.UPLOADS_DIR || join(dataDir(), "uploads"))
  return {
    db: handle.db,
    auth: createAuth(handle.db, config, mailer, { storage, log }),
    config,
    storage,
    mailer,
    classifier,
    writer,
    decider,
    author,
    aiRuns: new RunQueue({ db: handle.db, log, concurrency: Number(process.env.AI_RUN_CONCURRENCY ?? 2) || 2 }),
    background: new Background(log),
    watcher: new WatcherQueue(),
    now: () => new Date(),
    pusher,
    realtime,
    notifier: new Notifier({ db: handle.db, pusher, realtime, log }),
    authLimits: authLimitsFromEnv(process.env, log),
    log,
  }
}

export { createApp, createDbFromEnv }
