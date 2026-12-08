import { useEffect, useRef, useState } from "react"
import { API_URL } from "./api"

/** Hay tiempo real si el navegador tiene EventSource y no es la API simulada (que no lo sirve). */
export const liveAvailable = () => typeof EventSource !== "undefined" && import.meta.env.VITE_MOCK !== "1"

export type LiveState = "off" | "connecting" | "open"

/**
 * Escucha un stream SSE de la API (con la cookie de sesión). El navegador reconecta solo
 * (`retry` que manda la API); si la API manda `closed` (sesión terminada o sin acceso) se
 * deja de escuchar y `onClosed` decide qué hacer.
 */
export function useEventStream(
  path: string | null,
  handlers: Record<string, (data: unknown, event: MessageEvent) => void>,
  onClosed?: () => void,
): LiveState {
  const [state, setState] = useState<LiveState>("off")
  const ref = useRef(handlers)
  ref.current = handlers
  const closedRef = useRef(onClosed)
  closedRef.current = onClosed

  useEffect(() => {
    if (!path || !liveAvailable()) {
      setState("off")
      return
    }
    const source = new EventSource(`${API_URL}${path}`, { withCredentials: true })
    setState("connecting")
    const listeners: [string, (e: MessageEvent) => void][] = []
    const on = (name: string, fn: (e: MessageEvent) => void) => {
      source.addEventListener(name, fn as EventListener)
      listeners.push([name, fn])
    }
    source.onopen = () => setState("open")
    source.onerror = () => setState(source.readyState === EventSource.CLOSED ? "off" : "connecting")
    for (const name of Object.keys(ref.current)) {
      on(name, (e) => {
        let data: unknown
        try {
          data = e.data ? JSON.parse(e.data) : undefined
        } catch {
          return
        }
        ref.current[name]?.(data, e)
      })
    }
    on("closed", () => {
      source.close()
      setState("off")
      closedRef.current?.()
    })
    return () => {
      for (const [name, fn] of listeners) source.removeEventListener(name, fn as EventListener)
      source.close()
    }
  }, [path])

  return state
}
