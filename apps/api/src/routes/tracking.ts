import {
  checkins,
  clients,
  exercises,
  files,
  memberships,
  messages,
  threadReads,
  user,
  workoutSets,
  workouts,
} from "@easygym/db"
import type { Message, Progress, Thread } from "@easygym/shared/api-types"
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm"
import { Hono } from "hono"
import { uuidv7 } from "uuidv7"
import { z } from "zod"
import { normalizeUpload } from "../ai/image"
import type { Deps } from "../deps"
import { getAccessibleClient, requireActiveSelfClient, resolveClientId, visibleClientsWhere } from "../lib/access"
import { type AppEnv, type OrgCtx, requireAuth, requireOrg } from "../lib/context"
import { body, forbidden, invalid, notFound, parseWith, query, zBoolString, zDay } from "../lib/http"
import { fileUrl, iso } from "../lib/serialize"
import { readImageFile } from "../lib/upload"
import { checkinOut } from "../services/checkins"

const checkinData = z.object({
  date: zDay,
  weightKg: z.number().min(20).max(400).optional(),
  bodyFatPct: z.number().min(2).max(70).optional(),
  measurements: z
    .object({
      waistCm: z.number().min(20).max(300).optional(),
      hipCm: z.number().min(20).max(300).optional(),
      chestCm: z.number().min(20).max(300).optional(),
      armCm: z.number().min(10).max(120).optional(),
      thighCm: z.number().min(10).max(150).optional(),
    })
    .strict()
    .optional(),
  note: z.string().max(2000).optional(),
})

export function trackingRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  const auth = requireAuth(deps)
  const org = requireOrg(deps)

  // ── Check-ins ────────────────────────────────────────────────────────────

  r.get("/checkins", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const q = query(c, z.object({ clientId: z.string().optional(), pending: zBoolString }))
    const clientId = resolveClientId(ctx, q.clientId)
    let ids: string[]
    if (clientId) {
      await getAccessibleClient(deps, ctx, clientId)
      ids = [clientId]
    } else {
      ids = (await deps.db.select({ id: clients.userId }).from(clients).where(visibleClientsWhere(ctx))).map(
        (x) => x.id,
      )
    }
    if (ids.length === 0) return c.json([])
    const rows = await deps.db
      .select()
      .from(checkins)
      .where(
        and(
          eq(checkins.orgId, ctx.org.id),
          inArray(checkins.clientId, ids),
          q.pending ? isNull(checkins.reviewedAt) : undefined,
        ),
      )
      .orderBy(desc(checkins.date), desc(checkins.createdAt))
      .limit(200)
    return c.json(await checkinOut(deps, ctx.org, rows))
  })

  r.post("/checkins", auth, org, async (c) => {
    const ctx = c.get("ctx")
    await requireActiveSelfClient(deps, ctx)
    const form = await c.req.formData().catch(() => null)
    if (!form) throw invalid("Envía el check-in como multipart/form-data.")
    let json: unknown
    try {
      json = JSON.parse(String(form.get("data") ?? ""))
    } catch {
      throw invalid("El campo data debe ser JSON.", [{ path: "data", message: "JSON inválido" }])
    }
    const data = parseWith(checkinData, json)
    const photos = form.getAll("photos").filter((p) => typeof p !== "string")
    if (photos.length > 3) throw invalid("Máximo 3 fotos por check-in.", [{ path: "photos", message: "Máximo 3" }])
    const keys: string[] = []
    for (const p of photos) {
      const raw = await readImageFile(p, deps.config.maxUploadBytes, "photos")
      const jpeg = await normalizeUpload(raw)
      const key = `checkins/${ctx.org.id}/${ctx.user.id}/${uuidv7()}.jpg`
      await deps.storage.put(key, jpeg, "image/jpeg")
      await deps.db.insert(files).values({
        key,
        orgId: ctx.org.id,
        clientId: ctx.user.id,
        kind: "checkin_photo",
        contentType: "image/jpeg",
        size: jpeg.length,
      })
      keys.push(key)
    }
    const [row] = await deps.db
      .insert(checkins)
      .values({
        orgId: ctx.org.id,
        clientId: ctx.user.id,
        date: data.date,
        weightKg: data.weightKg ?? null,
        bodyFatPct: data.bodyFatPct ?? null,
        measurements: (data.measurements ?? {}) as Record<string, number>,
        photoKeys: keys,
        note: data.note ?? null,
      })
      .returning()
    return c.json((await checkinOut(deps, ctx.org, [row as typeof checkins.$inferSelect]))[0], 201)
  })

  r.post("/checkins/:id/review", auth, org, async (c) => {
    const ctx = c.get("ctx")
    if (ctx.role === "client") throw forbidden("El check-in lo revisa tu equipo.")
    const [row] = await deps.db
      .select()
      .from(checkins)
      .where(and(eq(checkins.id, c.req.param("id")), eq(checkins.orgId, ctx.org.id)))
    if (!row) throw notFound("No encontramos el check-in.")
    await getAccessibleClient(deps, ctx, row.clientId).catch(() => {
      throw notFound("No encontramos el check-in.")
    })
    const input = await body(c, z.object({ comment: z.string().trim().min(1).max(2000) }))
    const [updated] = await deps.db
      .update(checkins)
      .set({ reviewComment: input.comment, reviewedBy: ctx.user.id, reviewedAt: new Date() })
      .where(eq(checkins.id, row.id))
      .returning()
    return c.json((await checkinOut(deps, ctx.org, [updated as typeof checkins.$inferSelect]))[0])
  })

  r.get("/progress", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const q = query(c, z.object({ clientId: z.string().optional() }))
    const clientId = resolveClientId(ctx, q.clientId)
    if (!clientId) throw invalid("Indica el cliente.", [{ path: "clientId", message: "Requerido" }])
    await getAccessibleClient(deps, ctx, clientId)
    const cs = await deps.db
      .select()
      .from(checkins)
      .where(and(eq(checkins.orgId, ctx.org.id), eq(checkins.clientId, clientId)))
      .orderBy(asc(checkins.date), asc(checkins.createdAt))
    // Récord por ejercicio: mayor peso con al menos 1 repetición (si empata, más repeticiones).
    const best = await deps.db
      .selectDistinctOn([workoutSets.exerciseId], {
        exerciseId: workoutSets.exerciseId,
        name: exercises.name,
        weightKg: workoutSets.weightKg,
        reps: workoutSets.reps,
        startedAt: workouts.startedAt,
      })
      .from(workoutSets)
      .innerJoin(workouts, eq(workouts.id, workoutSets.workoutId))
      .innerJoin(exercises, eq(exercises.id, workoutSets.exerciseId))
      .where(
        and(
          eq(workouts.orgId, ctx.org.id),
          eq(workouts.clientId, clientId),
          eq(workoutSets.done, true),
          isNotNull(workoutSets.weightKg),
          gt(workoutSets.weightKg, 0),
          sql`${workoutSets.reps} >= 1`,
        ),
      )
      .orderBy(workoutSets.exerciseId, desc(workoutSets.weightKg), desc(workoutSets.reps), asc(workouts.startedAt))
    const tz = ctx.org.timezone
    const out: Progress = {
      weight: cs.filter((x) => x.weightKg !== null).map((x) => ({ date: x.date, kg: x.weightKg as number })),
      measurements: cs
        .filter((x) => Object.keys(x.measurements ?? {}).length > 0)
        .map((x) => ({ date: x.date, ...(x.measurements ?? {}) })),
      records: best
        .map((b) => ({
          exercise: { id: b.exerciseId, name: b.name },
          weightKg: b.weightKg as number,
          reps: b.reps as number,
          date: (iso(b.startedAt, tz) as string).slice(0, 10),
        }))
        .sort((a, b) => a.exercise.name.localeCompare(b.exercise.name, "es")),
      photos: cs.flatMap((x) =>
        (x.photoKeys ?? []).map((k) => ({ date: x.date, url: fileUrl(deps.config, k), checkinId: x.id })),
      ),
    }
    return c.json(out)
  })

  // ── Mensajes ─────────────────────────────────────────────────────────────

  const messagesOut = async (ctx: OrgCtx, rows: (typeof messages.$inferSelect)[]): Promise<Message[]> => {
    const authorIds = [...new Set(rows.map((m) => m.authorId))]
    if (authorIds.length === 0) return []
    const authors = await deps.db
      .select({ id: user.id, name: user.name, role: memberships.role })
      .from(user)
      .leftJoin(memberships, and(eq(memberships.userId, user.id), eq(memberships.orgId, ctx.org.id)))
      .where(inArray(user.id, authorIds))
    const byId = new Map(authors.map((a) => [a.id, a]))
    return rows.map((m) => {
      const a = byId.get(m.authorId)
      return {
        id: m.id,
        // Quien ya no está en la organización figura con el rol que deja el hilo: equipo si no es el cliente.
        author: {
          id: m.authorId,
          name: a?.name ?? "",
          role: a?.role ?? (m.authorId === m.clientId ? "client" : "trainer"),
        },
        body: m.body,
        createdAt: iso(m.createdAt, ctx.org.timezone) as string,
      }
    })
  }

  r.get("/threads", auth, org, async (c) => {
    const ctx = c.get("ctx")
    if (ctx.role === "client") throw forbidden("Los hilos son del equipo.")
    const visible = await deps.db
      .select({ id: clients.userId, name: user.name })
      .from(clients)
      .innerJoin(user, eq(user.id, clients.userId))
      .where(visibleClientsWhere(ctx))
    if (visible.length === 0) return c.json([])
    const ids = visible.map((v) => v.id)
    const last = await deps.db
      .selectDistinctOn([messages.clientId])
      .from(messages)
      .where(and(eq(messages.orgId, ctx.org.id), inArray(messages.clientId, ids)))
      .orderBy(messages.clientId, desc(messages.createdAt))
    const unread = await deps.db
      .select({ clientId: messages.clientId, n: sql<number>`count(*)`.mapWith(Number) })
      .from(messages)
      .leftJoin(
        threadReads,
        and(
          eq(threadReads.orgId, messages.orgId),
          eq(threadReads.clientId, messages.clientId),
          eq(threadReads.userId, ctx.user.id),
        ),
      )
      .where(
        and(
          eq(messages.orgId, ctx.org.id),
          inArray(messages.clientId, ids),
          ne(messages.authorId, ctx.user.id),
          sql`(${threadReads.lastReadAt} is null or ${messages.createdAt} > ${threadReads.lastReadAt})`,
        ),
      )
      .groupBy(messages.clientId)
    const lastOut = await messagesOut(ctx, last)
    const lastBy = new Map(lastOut.map((m, i) => [last[i]?.clientId as string, m]))
    const unreadBy = new Map(unread.map((u) => [u.clientId, u.n]))
    const out: Thread[] = visible
      .map((v) => ({
        client: { id: v.id, name: v.name },
        lastMessage: lastBy.get(v.id) ?? null,
        unread: unreadBy.get(v.id) ?? 0,
      }))
      .sort((a, b) => {
        const ta = a.lastMessage?.createdAt ? Date.parse(a.lastMessage.createdAt) : 0
        const tb = b.lastMessage?.createdAt ? Date.parse(b.lastMessage.createdAt) : 0
        return tb - ta || a.client.name.localeCompare(b.client.name, "es")
      })
    return c.json(out)
  })

  r.get("/threads/:clientId/messages", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const clientId = c.req.param("clientId")
    await getAccessibleClient(deps, ctx, clientId)
    const q = query(c, z.object({ after: z.string().optional() }))
    let after: Date | null = null
    if (q.after) {
      after = new Date(q.after)
      if (Number.isNaN(after.getTime()))
        throw invalid("Fecha no válida en after.", [{ path: "after", message: "ISO 8601" }])
    }
    const rows = await deps.db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.orgId, ctx.org.id),
          eq(messages.clientId, clientId),
          after ? gt(messages.createdAt, after) : undefined,
        ),
      )
      .orderBy(desc(messages.createdAt))
      .limit(200)
    return c.json(await messagesOut(ctx, rows.reverse()))
  })

  r.post("/threads/:clientId/messages", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const clientId = c.req.param("clientId")
    await getAccessibleClient(deps, ctx, clientId)
    const input = await body(c, z.object({ body: z.string().trim().min(1).max(4000) }))
    const [row] = await deps.db
      .insert(messages)
      // Hora con milisegundos (no microsegundos) para que `?after=` con el createdAt devuelto no repita el mensaje.
      .values({ orgId: ctx.org.id, clientId, authorId: ctx.user.id, body: input.body, createdAt: new Date() })
      .returning()
    const created = row as typeof messages.$inferSelect
    await markRead(ctx, clientId, created.createdAt)
    return c.json((await messagesOut(ctx, [created]))[0], 201)
  })

  const markRead = async (ctx: OrgCtx, clientId: string, at = new Date()) => {
    await deps.db
      .insert(threadReads)
      .values({ orgId: ctx.org.id, clientId, userId: ctx.user.id, lastReadAt: at })
      .onConflictDoUpdate({
        target: [threadReads.orgId, threadReads.clientId, threadReads.userId],
        set: { lastReadAt: sql`greatest(${threadReads.lastReadAt}, excluded.last_read_at)` },
      })
  }

  r.post("/threads/:clientId/read", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const clientId = c.req.param("clientId")
    await getAccessibleClient(deps, ctx, clientId)
    await markRead(ctx, clientId)
    return c.body(null, 204)
  })

  return r
}
