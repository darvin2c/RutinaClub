import type { Db } from "@easygym/db"
import type { Decider } from "@easygym/shared/ai/decider"
import type { Author } from "./ai/author"
import type { FoodClassifier } from "./ai/classifier"
import type { Writer } from "./ai/writer"
import type { Auth } from "./auth"
import type { Config } from "./config"
import type { Mailer } from "./mailer"
import type { Pusher } from "./push"
import type { Realtime } from "./realtime"
import type { AuthLimits } from "./routes/auth"
import type { RunQueue } from "./services/ai-runs"
import type { Background } from "./services/background"
import type { Notifier } from "./services/notify"
import type { WatcherQueue } from "./services/watcher"
import type { Storage } from "./storage"

export type Deps = {
  db: Db
  auth: Auth
  config: Config
  storage: Storage
  mailer: Mailer
  classifier: FoodClassifier
  writer: Writer
  /** Jev o el simulado (docs/API-IA.md §1.5). Se usa envuelto con `trackDecider` para dejar `ai_usage`. */
  decider: Decider
  /** Luna o la plantilla. */
  author: Author
  /** Corridas de los hilos de IA (§4.6). */
  aiRuns: RunQueue
  /** Trabajo de fondo (detección de dolor, resúmenes, vigilante por evento). */
  background: Background
  /** Pasadas del vigilante por evento, con espera (§6.2). */
  watcher: WatcherQueue
  /** Reloj (las pruebas lo fijan). */
  now: () => Date
  pusher: Pusher
  realtime: Realtime
  notifier: Notifier
  authLimits: AuthLimits
  log: (message: string) => void
}
