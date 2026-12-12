import {
  checkins,
  clients,
  exercises,
  files,
  memberships,
  messages,
  notifications,
  orgs,
  threadReads,
  todayInZone,
  user,
  workoutSets,
  workouts,
} from "@easygym/db"
import type { Message, Progress, Thread } from "@easygym/shared/api-types"
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm"
import { Hono } from "hono"
import { streamSSE } from "hono/streaming"
import { uuidv7 } from "uuidv7"
import { z } from "zod"
import { normalizeUpload } from "../ai/image"
import type { Deps } from "../deps"
import { getAccessibleClient, requireActiveSelfClient, resolveClientId, visibleClientsWhere } from "../lib/access"
import { type AppEnv, isManager, type OrgCtx, requireAuth, requireOrg } from "../lib/context"
import { body, forbidden, invalid, notFound, parseWith, query, zBoolString, zDay } from "../lib/http"
import { decodeCursor, encodeCursor, setNextCursor, timeCursor, zLimit } from "../lib/page"
import { limited } from "../lib/rate-limit"
import { fileUrl, iso } from "../lib/serialize"
import { readImageFile } from "../lib/upload"
import { screenText } from "../services/ai-pain"
import { progressSummary, replySuggestion, summarizeCheckin } from "../services/ai-summaries"
import { checkinOut } from "../services/checkins"
import { snippet } from "../services/notify"
import { inboxChangedFor, orgRow } from "../services/proposals"
import { staffOfClient } from "../services/recipients"
import { painReported, watchClient } from "../services/watcher"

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

/** Lo que se corrige de un check-in: `null` borra el dato; `measurements` reemplaza todas. */
const checkinPatch = z
  .object({
    date: zDay.optional(),
    weightKg: checkinData.shape.weightKg.unwrap().nullable().optional(),
    bodyFatPct: checkinData.shape.bodyFatPct.unwrap().nullable().optional(),
    measurements: checkinData.shape.measurements.unwrap().optional(),
    note: z.string().max(2000).nullable().optional(),
    keepPhotos: z.array(z.string()).max(3).optional(),
  })
  .strict()

export function trackingRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  const auth = requireAuth(deps)
  const aiBurst = limited<AppEnv>(
    [deps.authLimits.aiUser, (c) => c.get("user").id],
    [deps.authLimits.aiUserHour, (c) => c.get("user").id],
  )
  const messageBurst = limited<AppEnv>([deps.authLimits.messageUser, (c) => c.get("user").id])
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
    return c.json(await checkinOut(deps, ctx.org, rows, ctx.role !== "client"))
  })

  r.post("/checkins", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const self = await requireActiveSelfClient(deps, ctx)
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
    const created = row as typeof checkins.$inferSelect
    afterCheckin(deps, ctx.org.id, ctx.user.id, created)
    deps.notifier.emit({
      userIds: await staffOfClient(deps.db, ctx.org.id, self),
      orgId: ctx.org.id,
      kind: "checkin_submitted",
      category: "checkins",
      title: `Nuevo check-in de ${ctx.user.name}`,
      body:
        created.weightKg !== null
          ? `Peso: ${created.weightKg} kg. Revísalo y déjale un comentario.`
          : "Revísalo y déjale un comentario.",
      data: { clientId: ctx.user.id, checkinId: created.id },
    })
    return c.json((await checkinOut(deps, ctx.org, [created]))[0], 201)
  })

  /** El check-in propio, para corregir o borrar (el cliente; también el de un espacio que ya no está activo). */
  const ownCheckin = async (ctx: OrgCtx, id: string) => {
    if (ctx.role !== "client") throw forbidden("Solo el cliente corrige sus check-ins.")
    const [row] = await deps.db
      .select()
      .from(checkins)
      .where(and(eq(checkins.id, id), eq(checkins.orgId, ctx.org.id), eq(checkins.clientId, ctx.user.id)))
    if (!row) throw notFound("No encontramos el check-in.")
    return row
  }

  /** Borra las fotos que ya nadie usa (una copia del historial puede compartir la misma). */
  const dropPhotos = async (keys: string[]) => {
    for (const key of keys) {
      const [used] = await deps.db
        .select({ id: checkins.id })
        .from(checkins)
        .where(sql`${checkins.photoKeys} @> ${JSON.stringify([key])}::jsonb`)
        .limit(1)
      if (used) continue
      await deps.db.delete(files).where(eq(files.key, key))
      await deps.storage.delete(key).catch(() => {})
    }
  }

  /**
   * Corregir un check-in: JSON con lo que cambia, o multipart (`data` + `photos` nuevas). `keepPhotos` son las
   * `photoUrls` que se quedan (sin él, todas); entre las que quedan y las nuevas, hasta 3.
   */
  r.patch("/checkins/:id", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const row = await ownCheckin(ctx, c.req.param("id"))
    let json: unknown
    let photos: File[] = []
    if ((c.req.header("content-type") ?? "").includes("multipart/form-data")) {
      const form = await c.req.formData().catch(() => null)
      if (!form) throw invalid("Envía el check-in como multipart/form-data.")
      try {
        json = JSON.parse(String(form.get("data") ?? "{}"))
      } catch {
        throw invalid("El campo data debe ser JSON.", [{ path: "data", message: "JSON inválido" }])
      }
      photos = form.getAll("photos").filter((p): p is File => typeof p !== "string")
    } else json = await c.req.json().catch(() => ({}))
    const data = parseWith(checkinPatch, json)
    const byUrl = new Map(row.photoKeys.map((k) => [fileUrl(deps.config, k), k]))
    const kept = data.keepPhotos
      ? data.keepPhotos.map((u) => byUrl.get(u)).filter((k): k is string => !!k)
      : row.photoKeys
    if (kept.length + photos.length > 3)
      throw invalid("Máximo 3 fotos por check-in.", [{ path: "photos", message: "Máximo 3" }])
    const changed =
      Object.keys(data).some((k) => k !== "keepPhotos") || kept.length !== row.photoKeys.length || photos.length
    if (!changed) throw invalid("Indica qué corregir.")
    const added: string[] = []
    for (const p of photos) {
      const jpeg = await normalizeUpload(await readImageFile(p, deps.config.maxUploadBytes, "photos"))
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
      added.push(key)
    }
    const [updated] = await deps.db
      .update(checkins)
      .set({
        ...(data.date !== undefined && { date: data.date }),
        ...(data.weightKg !== undefined && { weightKg: data.weightKg }),
        ...(data.bodyFatPct !== undefined && { bodyFatPct: data.bodyFatPct }),
        ...(data.measurements !== undefined && { measurements: data.measurements as Record<string, number> }),
        ...(data.note !== undefined && { note: data.note?.trim() ? data.note : null }),
        photoKeys: [...kept, ...added],
        // El resumen de la IA hablaba de lo de antes: se vuelve a escribir.
        aiSummary: null,
      })
      .where(eq(checkins.id, row.id))
      .returning()
    const fresh = updated as typeof checkins.$inferSelect
    await dropPhotos(row.photoKeys.filter((k) => !kept.includes(k)))
    afterCheckin(deps, ctx.org.id, ctx.user.id, fresh)
    return c.json((await checkinOut(deps, ctx.org, [fresh]))[0])
  })

  r.delete("/checkins/:id", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const row = await ownCheckin(ctx, c.req.param("id"))
    await deps.db.delete(checkins).where(eq(checkins.id, row.id))
    await dropPhotos(row.photoKeys)
    deps.watcher.poke(deps, ctx.org.id, ctx.user.id)
    void inboxChangedFor(deps, ctx.org.id, ctx.user.id, ["attention", "day"]).catch(() => {})
    return c.body(null, 204)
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
    deps.notifier.emit({
      userIds: [row.clientId],
      orgId: ctx.org.id,
      kind: "checkin_reviewed",
      category: "checkins",
      title: `${ctx.user.name} revisó tu check-in`,
      body: snippet(input.comment),
      data: { clientId: row.clientId, checkinId: row.id },
    })
    return c.json((await checkinOut(deps, ctx.org, [updated as typeof checkins.$inferSelect], true))[0])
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

  type MessageRow = typeof messages.$inferSelect

  /** Mensajes con autor, fotos y quién los leyó (según `thread_reads` de cada persona del hilo). */
  const messagesOut = async (orgId: string, tz: string, rows: MessageRow[]): Promise<Message[]> => {
    if (rows.length === 0) return []
    const authorIds = [...new Set(rows.map((m) => m.authorId))]
    const authors = await deps.db
      .select({ id: user.id, name: user.name, image: user.image, role: memberships.role })
      .from(user)
      .leftJoin(memberships, and(eq(memberships.userId, user.id), eq(memberships.orgId, orgId)))
      .where(inArray(user.id, authorIds))
    const byId = new Map(authors.map((a) => [a.id, a]))
    const threadIds = [...new Set(rows.map((m) => m.clientId))]
    const reads = await deps.db
      .select({
        clientId: threadReads.clientId,
        userId: threadReads.userId,
        at: threadReads.lastReadAt,
        name: user.name,
        image: user.image,
      })
      .from(threadReads)
      .innerJoin(user, eq(user.id, threadReads.userId))
      .where(and(eq(threadReads.orgId, orgId), inArray(threadReads.clientId, threadIds)))
    return rows.map((m) => {
      const a = byId.get(m.authorId)
      return {
        id: m.id,
        // Quien ya no está en la organización figura con el rol que deja el hilo: equipo si no es el cliente.
        author: {
          id: m.authorId,
          name: a?.name ?? "",
          role: a?.role ?? (m.authorId === m.clientId ? "client" : "trainer"),
          image: a?.image ?? null,
        },
        body: m.body,
        photoUrls: (m.photoKeys ?? []).map((k) => fileUrl(deps.config, k)),
        readBy: reads
          .filter((r) => r.clientId === m.clientId && r.userId !== m.authorId && r.at >= m.createdAt)
          .map((r) => ({ id: r.userId, name: r.name, image: r.image ?? null })),
        createdAt: iso(m.createdAt, tz) as string,
      }
    })
  }

  const unreadCounts = async (ctx: OrgCtx, ids: string[]) => {
    const rows = await deps.db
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
    return new Map(rows.map((u) => [u.clientId, u.n]))
  }

  /** Hilos: el equipo ve los de sus clientes visibles; el cliente, el suyo. */
  r.get("/threads", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const visible = await deps.db
      .select({ id: clients.userId, name: user.name, image: user.image })
      .from(clients)
      .innerJoin(user, eq(user.id, clients.userId))
      .where(visibleClientsWhere(ctx))
    if (visible.length === 0) return c.json([])
    const ids = visible.map((v) => v.id)
    const last = await deps.db
      .selectDistinctOn([messages.clientId])
      .from(messages)
      .where(and(eq(messages.orgId, ctx.org.id), inArray(messages.clientId, ids)))
      .orderBy(messages.clientId, desc(messages.createdAt), desc(messages.id))
    const unreadBy = await unreadCounts(ctx, ids)
    const lastOut = await messagesOut(ctx.org.id, ctx.org.timezone, last)
    const lastBy = new Map(lastOut.map((m, i) => [last[i]?.clientId as string, m]))
    const out: Thread[] = visible
      .map((v) => ({
        client: { id: v.id, name: v.name, image: v.image ?? null },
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

  const parseInstant = (value: string, field: string) => {
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) throw invalid(`Fecha no válida en ${field}.`, [{ path: field, message: "ISO 8601" }])
    return d
  }

  /**
   * Mensajes en orden cronológico. Sin parámetros: los últimos `limit`; con `after`: los posteriores;
   * con `cursor` (de `X-Next-Cursor`): la página anterior (más antiguos).
   */
  r.get("/threads/:clientId/messages", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const clientId = c.req.param("clientId")
    await getAccessibleClient(deps, ctx, clientId)
    const q = query(
      c,
      z.object({ after: z.string().optional(), cursor: z.string().optional(), limit: zLimit(50, 200) }),
    )
    const after = q.after ? parseInstant(q.after, "after") : null
    const before = decodeCursor(q.cursor, timeCursor)
    const beforeAt = before ? parseInstant(before.t, "cursor") : null
    const thread = and(eq(messages.orgId, ctx.org.id), eq(messages.clientId, clientId))
    let rows: MessageRow[]
    if (after) {
      rows = await deps.db
        .select()
        .from(messages)
        .where(and(thread, gt(messages.createdAt, after)))
        .orderBy(asc(messages.createdAt), asc(messages.id))
        .limit(q.limit)
    } else {
      const page = await deps.db
        .select()
        .from(messages)
        .where(
          and(
            thread,
            beforeAt && before
              ? or(lt(messages.createdAt, beforeAt), and(eq(messages.createdAt, beforeAt), lt(messages.id, before.id)))
              : undefined,
          ),
        )
        .orderBy(desc(messages.createdAt), desc(messages.id))
        .limit(q.limit + 1)
      const more = page.length > q.limit
      rows = page.slice(0, q.limit).reverse()
      const oldest = rows[0]
      setNextCursor(c, more && oldest ? encodeCursor({ t: oldest.createdAt.toISOString(), id: oldest.id }) : null)
    }
    return c.json(await messagesOut(ctx.org.id, ctx.org.timezone, rows))
  })

  const messageInput = z
    .object({
      body: z.string().trim().max(4000, "El mensaje es muy largo (máximo 4000 caracteres).").default(""),
      /** Respuesta sugerida usada (§11.1): para medir en reportes. Nunca se envía sola. */
      suggestionId: z.string().max(100).optional(),
      suggestionEdited: z.boolean().optional(),
    })
    .strict()

  /** Envía un mensaje: JSON `{ body }` o multipart con `body` y hasta 3 `photos`. */
  r.post("/threads/:clientId/messages", auth, messageBurst, org, async (c) => {
    const ctx = c.get("ctx")
    const clientId = c.req.param("clientId")
    const client = await getAccessibleClient(deps, ctx, clientId)
    const isForm = (c.req.header("content-type") ?? "").includes("multipart/form-data")
    let text: string
    let suggestion: { id: string; edited: boolean } | null = null
    const keys: string[] = []
    if (isForm) {
      const form = await c.req.formData().catch(() => null)
      if (!form) throw invalid("No pudimos leer el formulario.")
      text = parseWith(messageInput, { body: form.get("body") ?? "" }).body
      const photos = form.getAll("photos").filter((p) => typeof p !== "string")
      if (photos.length > 3) throw invalid("Máximo 3 fotos por mensaje.", [{ path: "photos", message: "Máximo 3" }])
      const images: Uint8Array[] = []
      for (const p of photos)
        images.push(await normalizeUpload(await readImageFile(p, deps.config.maxUploadBytes, "photos")))
      for (const jpeg of images) {
        const key = `messages/${ctx.org.id}/${clientId}/${uuidv7()}.jpg`
        await deps.storage.put(key, jpeg, "image/jpeg")
        await deps.db.insert(files).values({
          key,
          orgId: ctx.org.id,
          clientId,
          kind: "message_photo",
          contentType: "image/jpeg",
          size: jpeg.length,
        })
        keys.push(key)
      }
    } else {
      const input = await body(c, messageInput)
      text = input.body
      if (input.suggestionId && ctx.role !== "client")
        suggestion = { id: input.suggestionId, edited: input.suggestionEdited ?? false }
    }
    if (!text && keys.length === 0)
      throw invalid("Escribe un mensaje o adjunta una foto.", [{ path: "body", message: "Mensaje vacío" }])
    const [row] = await deps.db
      .insert(messages)
      // Hora con milisegundos (no microsegundos) para que `?after=` con el createdAt devuelto no repita el mensaje.
      .values({
        orgId: ctx.org.id,
        clientId,
        authorId: ctx.user.id,
        body: text,
        photoKeys: keys,
        suggestionId: suggestion?.id ?? null,
        suggestionEdited: suggestion?.edited ?? null,
        createdAt: new Date(),
      })
      .returning()
    const created = row as MessageRow
    if (ctx.user.id === clientId) afterClientMessage(deps, ctx.org.id, clientId, created.id, text, ctx.org.timezone)
    await markRead(ctx.org.id, clientId, ctx.user.id, created.createdAt)
    const [out] = await messagesOut(ctx.org.id, ctx.org.timezone, [created])
    const message = out as Message
    deps.realtime.publishThread(ctx.org.id, clientId, { type: "message", message })
    const recipients = ctx.user.id === clientId ? await staffOfClient(deps.db, ctx.org.id, client) : [clientId]
    deps.notifier.emit({
      userIds: recipients.filter((id) => id !== ctx.user.id),
      orgId: ctx.org.id,
      kind: "message",
      category: "messages",
      title: ctx.user.id === clientId ? `Mensaje de ${ctx.user.name}` : `${ctx.user.name} te escribió`,
      body: text ? snippet(text) : keys.length === 1 ? "Te envió una foto." : `Te envió ${keys.length} fotos.`,
      data: { clientId, messageId: created.id },
      alreadySeen: (userId) => deps.realtime.isWatching(ctx.org.id, clientId, userId),
    })
    return c.json(message, 201)
  })

  const markRead = async (orgId: string, clientId: string, userId: string, at = new Date()) => {
    const [row] = await deps.db
      .insert(threadReads)
      .values({ orgId, clientId, userId, lastReadAt: at })
      .onConflictDoUpdate({
        target: [threadReads.orgId, threadReads.clientId, threadReads.userId],
        set: { lastReadAt: sql`greatest(${threadReads.lastReadAt}, excluded.last_read_at)` },
      })
      .returning()
    return (row as typeof threadReads.$inferSelect).lastReadAt
  }

  r.post("/threads/:clientId/read", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const clientId = c.req.param("clientId")
    await getAccessibleClient(deps, ctx, clientId)
    const at = await markRead(ctx.org.id, clientId, ctx.user.id)
    deps.realtime.publishThread(ctx.org.id, clientId, {
      type: "read",
      read: {
        person: { id: ctx.user.id, name: ctx.user.name, image: ctx.user.image ?? null },
        lastReadAt: iso(at, ctx.org.timezone) as string,
      },
    })
    // Los avisos de mensajes de ese hilo quedan leídos. Antes se espera a los avisos en curso, para que el de un
    // mensaje que acaba de llegar (se crea en segundo plano) no quede como no leído.
    await deps.notifier.idle()
    await deps.db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(
        and(
          eq(notifications.userId, ctx.user.id),
          eq(notifications.orgId, ctx.org.id),
          eq(notifications.kind, "message"),
          isNull(notifications.readAt),
          sql`${notifications.data}->>'clientId' = ${clientId}`,
        ),
      )
    return c.body(null, 204)
  })

  /**
   * Stream SSE del hilo: eventos `message` (Message, con `id`) y `read` (ThreadRead).
   * Autenticación por cookie o `Authorization`; organización por `X-Org-Id` o `?orgId=`.
   * Con `Last-Event-ID` (o `?lastEventId=`) reenvía los mensajes posteriores a ese id.
   * Cada `sseHeartbeatMs` manda un latido y revisa que la sesión y el acceso sigan vigentes.
   */
  r.get("/threads/:clientId/stream", auth, requireOrg(deps, { allowQuery: true }), async (c) => {
    const ctx = c.get("ctx")
    const clientId = c.req.param("clientId")
    await getAccessibleClient(deps, ctx, clientId)
    const lastEventId = c.req.header("last-event-id") || c.req.query("lastEventId") || null
    const headers = c.req.raw.headers
    c.header("Cache-Control", "no-cache, no-transform")
    c.header("X-Accel-Buffering", "no")
    return streamSSE(c, async (stream) => {
      let open = true
      const send = (event: string, data: unknown, id?: string) =>
        stream.writeSSE({ event, data: JSON.stringify(data), ...(id ? { id } : {}) }).catch(() => {
          open = false
        })
      const unsubscribe = deps.realtime.subscribeThread(ctx.org.id, clientId, ctx.user.id, (event) => {
        if (!open) return
        if (event.type === "message") void send("message", event.message, event.message.id)
        else void send("read", event.read)
      })
      stream.onAbort(() => {
        open = false
        unsubscribe()
      })
      try {
        await stream.writeSSE({ event: "ready", data: JSON.stringify({ clientId }), retry: 3000 })
        if (lastEventId) {
          const [ref] = await deps.db
            .select({ createdAt: messages.createdAt })
            .from(messages)
            .where(and(eq(messages.id, lastEventId), eq(messages.orgId, ctx.org.id), eq(messages.clientId, clientId)))
          if (ref) {
            const missed = await deps.db
              .select()
              .from(messages)
              .where(
                and(
                  eq(messages.orgId, ctx.org.id),
                  eq(messages.clientId, clientId),
                  gt(messages.createdAt, ref.createdAt),
                ),
              )
              .orderBy(asc(messages.createdAt), asc(messages.id))
              .limit(200)
            for (const m of await messagesOut(ctx.org.id, ctx.org.timezone, missed)) await send("message", m, m.id)
          }
        }
        while (open) {
          await stream.sleep(deps.config.sseHeartbeatMs)
          if (!open) break
          if (!(await stillAllowed(headers, ctx, clientId))) {
            await send("closed", { message: "Ya no tienes acceso a este hilo." })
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

  /** Sesión vigente y todavía con acceso al hilo (por si le quitaron la membresía o cerró sesión). */
  const stillAllowed = async (headers: Headers, ctx: OrgCtx, clientId: string) => {
    const session = await deps.auth.api.getSession({ headers }).catch(() => null)
    if (!session || session.user.id !== ctx.user.id) return false
    const [m] = await deps.db
      .select({ role: memberships.role, org: orgs })
      .from(memberships)
      .innerJoin(orgs, eq(orgs.id, memberships.orgId))
      .where(and(eq(memberships.orgId, ctx.org.id), eq(memberships.userId, ctx.user.id)))
    if (!m) return false
    const fresh: OrgCtx = {
      user: ctx.user,
      org: m.org,
      role: m.role,
      clientScope: m.role === "client" ? "self" : isManager(m.role) || m.org.staffSeesAllClients ? "all" : "assigned",
    }
    return getAccessibleClient(deps, fresh, clientId).then(
      () => true,
      () => false,
    )
  }

  // ─── Textos IA para el equipo (docs/API-IA.md §11) ─────────────────────────────────────────────

  /** Respuesta sugerida: solo si el último mensaje es del cliente y sin respuesta; si no, null. */
  r.get("/threads/:clientId/suggestion", auth, aiBurst, org, async (c) => {
    const ctx = c.get("ctx")
    if (ctx.role === "client") throw forbidden("Esto es del equipo.")
    const clientId = c.req.param("clientId")
    await getAccessibleClient(deps, ctx, clientId)
    return c.json(await replySuggestion(deps, ctx, clientId))
  })

  r.post("/checkins/:id/summary/refresh", auth, aiBurst, org, async (c) => {
    const ctx = c.get("ctx")
    if (ctx.role === "client") throw forbidden("Esto es del equipo.")
    const [row] = await deps.db
      .select()
      .from(checkins)
      .where(and(eq(checkins.id, c.req.param("id")), eq(checkins.orgId, ctx.org.id)))
    if (!row) throw notFound("No encontramos el check-in.")
    await getAccessibleClient(deps, ctx, row.clientId).catch(() => {
      throw notFound("No encontramos el check-in.")
    })
    return c.json(await summarizeCheckin(deps, ctx.org, row))
  })

  r.get("/clients/:userId/progress/summary", auth, aiBurst, org, async (c) => {
    const ctx = c.get("ctx")
    if (ctx.role === "client") throw forbidden("Esto es del equipo.")
    const clientId = c.req.param("userId")
    await getAccessibleClient(deps, ctx, clientId)
    const q = query(c, z.object({ weeks: z.coerce.number().int().min(1).max(26).default(4) }))
    return c.json(await progressSummary(deps, ctx.org, clientId, q.weeks))
  })

  return r
}

/** Lo que dispara un check-in, sin bloquear la respuesta: detección de dolor en la nota (§6.3). */
function afterCheckin(deps: Deps, orgId: string, clientId: string, c: typeof checkins.$inferSelect) {
  deps.watcher.poke(deps, orgId, clientId)
  void inboxChangedFor(deps, orgId, clientId, ["attention", "day"]).catch(() => {})
  // Primero el dolor (el resumen lo usa), luego el resumen del check-in (§11.3).
  deps.background.run("Resumen del check-in", async () => {
    if (c.note?.trim())
      await screenText(
        deps,
        orgId,
        clientId,
        c.note as string,
        { type: "checkin", refId: c.id, date: c.date },
        painNow(deps, orgId, clientId),
      )
    await summarizeCheckin(deps, await orgRow(deps, orgId), c)
  })
}

/** Un mensaje del cliente: detección de dolor (§6.3). */
function afterClientMessage(deps: Deps, orgId: string, clientId: string, id: string, text: string, tz: string) {
  deps.watcher.poke(deps, orgId, clientId)
  if (text.trim())
    deps.background.run("Dolor en el mensaje", () =>
      screenText(
        deps,
        orgId,
        clientId,
        text,
        { type: "message", refId: id, date: todayInZone(tz, deps.now()) },
        painNow(deps, orgId, clientId),
      ),
    )
}

/** Con dolor claro, la regla `pain_reported` corre en el momento (no espera la pasada). */
const painNow = (deps: Deps, orgId: string, clientId: string) => async () => {
  await watchClient(deps, await orgRow(deps, orgId), clientId, [painReported])
}
