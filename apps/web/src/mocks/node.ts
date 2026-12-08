import { setupServer } from "msw/node"
import { createDb, type Db } from "./db"
import { createHandlers, type MockSession } from "./handlers"

/** Servidor simulado para vitest: cada prueba puede reiniciar datos y sesión. */
export function createMockServer() {
  const ref: { db: Db; session: MockSession } = { db: createDb(), session: { userId: null } }
  const server = setupServer(...createHandlers(ref.db, ref.session))
  return {
    server,
    ref,
    reset(userId: string | null = "u_owner") {
      ref.session.userId = userId
      ref.db = createDb()
      server.resetHandlers(...createHandlers(ref.db, ref.session))
    },
  }
}
