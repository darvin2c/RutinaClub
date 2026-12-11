import { EventEmitter } from "node:events"
import type { AppNotification, Message, ThreadRead } from "@easygym/shared/api-types"

export type ThreadEvent = { type: "message"; message: Message } | { type: "read"; read: ThreadRead }
export type InboxPart = "proposals" | "attention" | "day" | "hireRequests"
export type UserEvent =
  | { type: "notification"; notification: AppNotification }
  /** La bandeja «Por aprobar» cambió (docs/API-IA.md §6.4): la app vuelve a pedir esas partes. */
  | { type: "inbox"; changed: InboxPart[] }

/**
 * Eventos en vivo dentro del proceso de la API (SSE de hilos y de notificaciones).
 * La API corre como un solo proceso; con varias réplicas haría falta un canal compartido (p. ej. LISTEN/NOTIFY).
 */
export class Realtime {
  private readonly bus = new EventEmitter()
  /** Quién tiene abierto cada hilo ahora (para no mandar push de un mensaje que ya está viendo). */
  private readonly watchers = new Map<string, Map<string, number>>()

  constructor() {
    this.bus.setMaxListeners(0)
  }

  private threadKey = (orgId: string, clientId: string) => `t:${orgId}:${clientId}`

  publishThread(orgId: string, clientId: string, event: ThreadEvent) {
    this.bus.emit(this.threadKey(orgId, clientId), event)
  }

  subscribeThread(orgId: string, clientId: string, userId: string, fn: (event: ThreadEvent) => void): () => void {
    const key = this.threadKey(orgId, clientId)
    this.bus.on(key, fn)
    const users = this.watchers.get(key) ?? new Map<string, number>()
    users.set(userId, (users.get(userId) ?? 0) + 1)
    this.watchers.set(key, users)
    let done = false
    return () => {
      if (done) return
      done = true
      this.bus.off(key, fn)
      const n = (users.get(userId) ?? 1) - 1
      if (n > 0) users.set(userId, n)
      else users.delete(userId)
      if (users.size === 0) this.watchers.delete(key)
    }
  }

  isWatching(orgId: string, clientId: string, userId: string): boolean {
    return (this.watchers.get(this.threadKey(orgId, clientId))?.get(userId) ?? 0) > 0
  }

  publishUser(userId: string, event: UserEvent) {
    this.bus.emit(`u:${userId}`, event)
  }

  subscribeUser(userId: string, fn: (event: UserEvent) => void): () => void {
    this.bus.on(`u:${userId}`, fn)
    return () => this.bus.off(`u:${userId}`, fn)
  }

  /** Conexiones abiertas (para pruebas y diagnóstico). */
  listenerCount(): number {
    return this.bus.eventNames().reduce((n, name) => n + this.bus.listenerCount(name), 0)
  }
}
