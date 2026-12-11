import {
  type Db,
  devices,
  isoInZone,
  messages,
  type NotificationKind,
  type NotificationPrefsData,
  notificationPrefs,
  notifications,
  orgs,
  user,
} from "@easygym/db"
import type { AppNotification, PersonFace } from "@easygym/shared/api-types"
import { eq, inArray } from "drizzle-orm"
import type { Pusher } from "../push"
import type { Realtime } from "../realtime"

export const DEFAULT_PREFS: NotificationPrefsData = {
  push: true,
  messages: true,
  checkins: true,
  plan: true,
  membership: true,
  workoutReminder: { enabled: true, time: "18:00" },
  mealReminder: { enabled: true, time: "20:30" },
  weeklyCheckin: { enabled: true, weekday: 1, time: "09:00" },
}

/** Preferencia que decide si un aviso se manda. */
export type PrefCategory =
  | "messages"
  | "checkins"
  | "plan"
  | "membership"
  | "workoutReminder"
  | "mealReminder"
  | "weeklyCheckin"
  /** No se puede apagar (`risk_flag`, docs/API-IA.md §19). */
  | "always"

export function prefEnabled(prefs: NotificationPrefsData, category: PrefCategory): boolean {
  if (category === "always") return true
  const value = prefs[category]
  return typeof value === "boolean" ? value : value.enabled
}

/** Completa con las de fábrica lo que falte (preferencias guardadas por una versión anterior). */
export function withDefaults(saved: Partial<NotificationPrefsData> | null | undefined): NotificationPrefsData {
  return {
    ...DEFAULT_PREFS,
    ...saved,
    workoutReminder: { ...DEFAULT_PREFS.workoutReminder, ...saved?.workoutReminder },
    mealReminder: { ...DEFAULT_PREFS.mealReminder, ...saved?.mealReminder },
    weeklyCheckin: { ...DEFAULT_PREFS.weeklyCheckin, ...saved?.weeklyCheckin },
  }
}

export async function prefsOf(db: Db, userIds: string[]): Promise<Map<string, NotificationPrefsData>> {
  const out = new Map<string, NotificationPrefsData>()
  if (userIds.length === 0) return out
  const rows = await db.select().from(notificationPrefs).where(inArray(notificationPrefs.userId, userIds))
  const saved = new Map(rows.map((r) => [r.userId, r.prefs]))
  for (const id of userIds) out.set(id, withDefaults(saved.get(id)))
  return out
}

type NotificationRow = typeof notifications.$inferSelect

export function notificationOut(
  row: NotificationRow,
  org: { id: string; name: string; timezone: string } | null | undefined,
  person: PersonFace | null = null,
): AppNotification {
  const tz = org?.timezone ?? "America/Lima"
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    data: row.data,
    org: org ? { id: org.id, name: org.name } : null,
    person,
    createdAt: isoInZone(row.createdAt, tz),
    readAt: row.readAt ? isoInZone(row.readAt, tz) : null,
  }
}

/**
 * De quién trata cada aviso, para mostrar su foto: quien escribió el mensaje, o el cliente del aviso
 * (`data.clientId`) cuando no es quien lo recibe. Sin persona → `null` (recordatorios, cambios al propio plan).
 */
export async function notificationPeople(
  db: Db,
  rows: Pick<NotificationRow, "id" | "userId" | "data">[],
): Promise<Map<string, PersonFace>> {
  const out = new Map<string, PersonFace>()
  const messageIds = [...new Set(rows.map((r) => r.data.messageId).filter((x): x is string => !!x))]
  const authorOf = new Map<string, string>()
  if (messageIds.length) {
    const ms = await db
      .select({ id: messages.id, authorId: messages.authorId })
      .from(messages)
      .where(inArray(messages.id, messageIds))
    for (const m of ms) authorOf.set(m.id, m.authorId)
  }
  const personOf = new Map<string, string>()
  for (const r of rows) {
    const author = r.data.messageId ? authorOf.get(r.data.messageId) : undefined
    const id = author ?? r.data.clientId
    if (id && id !== r.userId) personOf.set(r.id, id)
  }
  const ids = [...new Set(personOf.values())]
  if (ids.length === 0) return out
  const people = await db
    .select({ id: user.id, name: user.name, image: user.image })
    .from(user)
    .where(inArray(user.id, ids))
  const byId = new Map(people.map((p) => [p.id, { id: p.id, name: p.name, image: p.image ?? null }]))
  for (const [notificationId, personId] of personOf) {
    const p = byId.get(personId)
    if (p) out.set(notificationId, p)
  }
  return out
}

export type NotifyInput = {
  userIds: string[]
  orgId: string | null
  kind: NotificationKind
  category: PrefCategory
  title: string
  body: string
  data?: Record<string, string>
  /** Clave única por persona para no repetir (recordatorios). */
  dedupeKey?: (userId: string) => string
  /** La persona ya lo está viendo (p. ej. tiene el hilo abierto): queda leído y sin push. */
  alreadySeen?: (userId: string) => boolean
}

type NotifierDeps = { db: Db; pusher: Pusher; realtime: Realtime; log: (message: string) => void }

/**
 * Crea avisos en la bandeja, los publica en vivo y manda push (FCM) según las preferencias de cada persona.
 * `emit` no bloquea el pedido que lo origina; `idle()` espera a que terminen (pruebas y apagado).
 */
export class Notifier {
  private readonly pending = new Set<Promise<unknown>>()

  constructor(private readonly deps: NotifierDeps) {}

  emit(input: NotifyInput): void {
    const p = this.send(input)
      .catch((err) => this.deps.log(`Avisos: ${(err as Error).stack ?? err}`))
      .finally(() => this.pending.delete(p))
    this.pending.add(p)
  }

  async idle(): Promise<void> {
    while (this.pending.size) await Promise.all([...this.pending])
  }

  /** Crea y entrega los avisos. Devuelve cuántos se crearon. */
  async send(input: NotifyInput): Promise<number> {
    const userIds = [...new Set(input.userIds)]
    if (userIds.length === 0) return 0
    const { db } = this.deps
    const prefs = await prefsOf(db, userIds)
    const [org] = input.orgId
      ? await db
          .select({ id: orgs.id, name: orgs.name, timezone: orgs.timezone })
          .from(orgs)
          .where(eq(orgs.id, input.orgId))
      : []
    let created = 0
    for (const userId of userIds) {
      const p = prefs.get(userId) ?? DEFAULT_PREFS
      if (!prefEnabled(p, input.category)) continue
      const seen = input.alreadySeen?.(userId) ?? false
      const [row] = await db
        .insert(notifications)
        .values({
          userId,
          orgId: input.orgId,
          kind: input.kind,
          title: input.title,
          body: input.body,
          data: input.data ?? {},
          dedupeKey: input.dedupeKey?.(userId) ?? null,
          readAt: seen ? new Date() : null,
        })
        .onConflictDoNothing()
        .returning()
      if (!row) continue
      created++
      const person = (await notificationPeople(db, [row])).get(row.id) ?? null
      this.deps.realtime.publishUser(userId, { type: "notification", notification: notificationOut(row, org, person) })
      // `always` (risk_flag) sale por push aunque la persona haya apagado el push.
      if ((!p.push && input.category !== "always") || seen) continue
      await this.push(row, userId)
    }
    return created
  }

  private async push(row: NotificationRow, userId: string) {
    const { db, pusher } = this.deps
    const list = await db.select().from(devices).where(eq(devices.userId, userId))
    if (list.length === 0) return
    let sent = false
    for (const device of list) {
      const result = await pusher.send(device.token, {
        title: row.title,
        body: row.body,
        data: { ...row.data, kind: row.kind, notificationId: row.id, ...(row.orgId ? { orgId: row.orgId } : {}) },
      })
      if (result === "invalid_token") await db.delete(devices).where(eq(devices.id, device.id))
      if (result === "sent") sent = true
    }
    if (sent) await db.update(notifications).set({ pushedAt: new Date() }).where(eq(notifications.id, row.id))
  }
}

/** Recorta un texto para el cuerpo de un aviso. */
export function snippet(text: string, max = 140): string {
  const clean = text.replace(/\s+/g, " ").trim()
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean
}
