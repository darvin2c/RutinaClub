import { setupWorker } from "msw/browser"
import { API_URL } from "@/lib/api"
import { createDb } from "./db"
import { createHandlers, type MockSession } from "./handlers"

const KEY = "easygym.mock.session"

/** API simulada en el navegador: datos en memoria (se reinician al recargar), sesión en localStorage. */
export async function startMockWorker() {
  const stored = (() => {
    try {
      return localStorage.getItem(KEY)
    } catch {
      return null
    }
  })()
  const state = { userId: stored }
  const session: MockSession = {
    get userId() {
      return state.userId
    },
    set userId(v) {
      state.userId = v
      try {
        if (v) localStorage.setItem(KEY, v)
        else localStorage.removeItem(KEY)
      } catch {
        // sin almacenamiento
      }
    },
  }
  const worker = setupWorker(...createHandlers(createDb(), session, API_URL))
  await worker.start({ onUnhandledFrame: "bypass", quiet: true })
  console.info("[Rutina Club] API simulada activa (VITE_MOCK=1). Entra con dueno@demo.pe / demo1234.")
}
