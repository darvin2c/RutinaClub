import type { Db } from "@easygym/db"
import type { FoodClassifier } from "./ai/classifier"
import type { Writer } from "./ai/writer"
import type { Auth } from "./auth"
import type { Config } from "./config"
import type { Mailer } from "./mailer"
import type { Pusher } from "./push"
import type { Realtime } from "./realtime"
import type { AuthLimits } from "./routes/auth"
import type { Notifier } from "./services/notify"
import type { Storage } from "./storage"

export type Deps = {
  db: Db
  auth: Auth
  config: Config
  storage: Storage
  mailer: Mailer
  classifier: FoodClassifier
  writer: Writer
  pusher: Pusher
  realtime: Realtime
  notifier: Notifier
  authLimits: AuthLimits
  log: (message: string) => void
}
