import { devices, isoInZone, notificationPrefs, notifications, orgs } from "@easygym/db"
import type { Device, NotificationPage, NotificationPrefs } from "@easygym/shared/api-types"
import { and, count, desc, eq, inArray, isNull, lt, or } from "drizzle-orm"
import { Hono } from "hono"
import { streamSSE } from "hono/streaming"
import { z } from "zod"
import type { Deps } from "../deps"
import { type AppEnv, requireAuth } from "../lib/context"
import { body, query, zBoolString } from "../lib/http"
import { decodeCursor, encodeCursor, timeCursor, zLimit } from "../lib/page"
import { notificationOut, notificationPeople, prefsOf } from "../services/notify"

const zTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Escribe la hora como 08:00.")
const zReminder = z.object({ enabled: z.boolean(), time: zTime }).strict()

export const prefsSchema = z
  .object({
    push: z.boolean(),
    messages: z.boolean(),
    checkins: z.boolean(),
    plan: z.boolean(),
    membership: z.boolean(),
    workoutReminder: zReminder,
    mealReminder: zReminder,
    weeklyCheckin: z
      .object({
        enabled: z.boolean(),
        weekday: z.number().int().min(1, "Día de 1 (lunes) a 7 (domingo).").max(7, "Día de 1 (lunes) a 7 (domingo)."),
        time: zTime,
      })
      .strict(),
  })
  .strict()

export function notificationRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  const auth = requireAuth(deps)

  // ── Dispositivos (token de FCM) ────────────────────────────────────────────

  r.post("/devices", auth, async (c) => {
    const u = c.get("user")
    const input = await body(
      c,
      z.object({
        token: z.string().trim().min(10, "Token no válido.").max(4096, "Token no válido."),
        platform: z.enum(["android", "ios", "web"]),
      }),
    )
    // Un token es de un solo teléfono: si otra persona inició sesión ahí, pasa a quien lo registra ahora.
    const [row] = await deps.db
      .insert(devices)
      .values({ userId: u.id, token: input.token, platform: input.platform })
      .onConflictDoUpdate({
        target: devices.token,
        set: { userId: u.id, platform: input.platform, lastSeenAt: new Date() },
      })
      .returning()
    const d = row as typeof devices.$inferSelect
    const out: Device = { id: d.id, platform: d.platform, createdAt: isoInZone(d.createdAt, "America/Lima") }
    return c.json(out, 201)
  })

  /** Al cerrar sesión en el teléfono: deja de recibir push. */
  r.delete("/devices/:token", auth, async (c) => {
    const u = c.get("user")
    await deps.db.delete(devices).where(and(eq(devices.userId, u.id), eq(devices.token, c.req.param("token"))))
    return c.body(null, 204)
  })

  // ── Preferencias ─────────────────────────────────────────────────────────

  r.get("/me/notification-prefs", auth, async (c) => {
    const u = c.get("user")
    const prefs = (await prefsOf(deps.db, [u.id])).get(u.id) as NotificationPrefs
    return c.json(prefs)
  })

  r.put("/me/notification-prefs", auth, async (c) => {
    const u = c.get("user")
    const prefs = await body(c, prefsSchema)
    await deps.db
      .insert(notificationPrefs)
      .values({ userId: u.id, prefs })
      .onConflictDoUpdate({ target: notificationPrefs.userId, set: { prefs, updatedAt: new Date() } })
    return c.json(prefs satisfies NotificationPrefs)
  })

  // ── Bandeja ──────────────────────────────────────────────────────────────

  /** Avisos de la persona, del más nuevo al más antiguo. `orgId` filtra por organización (el panel). */
  r.get("/notifications", auth, async (c) => {
    const u = c.get("user")
    const q = query(
      c,
      z.object({
        limit: zLimit(30, 100),
        cursor: z.string().optional(),
        unread: zBoolString,
        orgId: z.string().optional(),
      }),
    )
    const cursor = decodeCursor(q.cursor, timeCursor)
    const mine = and(eq(notifications.userId, u.id), q.orgId ? eq(notifications.orgId, q.orgId) : undefined)
    const at = cursor ? new Date(cursor.t) : null
    const rows = await deps.db
      .select({ n: notifications, org: { id: orgs.id, name: orgs.name, timezone: orgs.timezone } })
      .from(notifications)
      .leftJoin(orgs, eq(orgs.id, notifications.orgId))
      .where(
        and(
          mine,
          q.unread ? isNull(notifications.readAt) : undefined,
          at && cursor
            ? or(lt(notifications.createdAt, at), and(eq(notifications.createdAt, at), lt(notifications.id, cursor.id)))
            : undefined,
        ),
      )
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(q.limit + 1)
    const [unread] = await deps.db
      .select({ n: count() })
      .from(notifications)
      .where(and(mine, isNull(notifications.readAt)))
    const page = rows.slice(0, q.limit)
    const last = page[page.length - 1]
    const people = await notificationPeople(
      deps.db,
      page.map((r) => r.n),
    )
    const out: NotificationPage = {
      items: page.map((r) => notificationOut(r.n, r.org?.id ? r.org : null, people.get(r.n.id) ?? null)),
      unreadCount: unread?.n ?? 0,
      nextCursor:
        rows.length > q.limit && last ? encodeCursor({ t: last.n.createdAt.toISOString(), id: last.n.id }) : null,
    }
    return c.json(out)
  })

  /** Marca leídos los avisos indicados (o todos, o todos los de una organización). */
  r.post("/notifications/read", auth, async (c) => {
    const u = c.get("user")
    const input = await body(
      c,
      z
        .object({
          ids: z.array(z.string()).max(500, "Máximo 500 avisos a la vez.").optional(),
          orgId: z.string().optional(),
        })
        .strict(),
    )
    await deps.db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(
        and(
          eq(notifications.userId, u.id),
          isNull(notifications.readAt),
          input.ids ? inArray(notifications.id, input.ids.length ? input.ids : [""]) : undefined,
          input.orgId ? eq(notifications.orgId, input.orgId) : undefined,
        ),
      )
    const [unread] = await deps.db
      .select({ n: count() })
      .from(notifications)
      .where(and(eq(notifications.userId, u.id), isNull(notifications.readAt)))
    return c.json({ unreadCount: unread?.n ?? 0 })
  })

  /** Stream SSE de avisos nuevos de la persona: evento `notification` (AppNotification). */
  r.get("/notifications/stream", auth, async (c) => {
    const u = c.get("user")
    const headers = c.req.raw.headers
    c.header("Cache-Control", "no-cache, no-transform")
    c.header("X-Accel-Buffering", "no")
    return streamSSE(c, async (stream) => {
      let open = true
      const unsubscribe = deps.realtime.subscribeUser(u.id, (event) => {
        if (!open) return
        const sse =
          event.type === "inbox"
            ? { event: "inbox", data: JSON.stringify({ changed: event.changed }) }
            : { event: "notification", id: event.notification.id, data: JSON.stringify(event.notification) }
        void stream.writeSSE(sse).catch(() => {
          open = false
        })
      })
      stream.onAbort(() => {
        open = false
        unsubscribe()
      })
      try {
        await stream.writeSSE({ event: "ready", data: "{}", retry: 3000 })
        while (open) {
          await stream.sleep(deps.config.sseHeartbeatMs)
          if (!open) break
          const session = await deps.auth.api.getSession({ headers }).catch(() => null)
          if (!session || session.user.id !== u.id) {
            await stream.writeSSE({ event: "closed", data: JSON.stringify({ message: "Tu sesión terminó." }) })
            break
          }
          await stream.write(": latido\n\n").catch(() => {
            open = false
          })
        }
      } finally {
        open = false
        unsubscribe()
      }
    })
  })

  return r
}
