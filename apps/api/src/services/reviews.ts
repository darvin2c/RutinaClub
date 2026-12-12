// Reseñas de clientes a profesionales y su moderación (docs/API-IA.md §9.6).
import {
  clientAssignments,
  clients,
  isoInZone,
  messages,
  orgs,
  proProfiles,
  proStats,
  reviewHistory,
  reviewReports,
  reviews,
  user,
} from "@easygym/db"
import type { Review, ReviewTag } from "@easygym/shared/api-ia-types"
import { and, avg, count, desc, eq, gte, inArray, ne, or } from "drizzle-orm"
import { trackDecider } from "../ai/decider"
import type { Deps } from "../deps"
import { forbidden, HttpError, notFound } from "../lib/http"
import { usageRecorder } from "./ai-generate"
import { loadClientStats, workoutCompliance } from "./clients"
import { reviewOut } from "./pro-profiles"

type ReviewRow = typeof reviews.$inferSelect
const DAY_MS = 86_400_000
/** Para puntuar hay que haber sido su cliente asignado al menos 14 días. */
export const MIN_DAYS_TOGETHER = 14
/** Una oportunidad por mes. */
export const REVIEW_COOLDOWN_DAYS = 30
export const REPORTS_TO_HOLD = 3

// ─── Moderación ────────────────────────────────────────────────────────────────────────────────

/** Teléfonos (7+ dígitos seguidos o separados) y correos: se retienen sin preguntar a nadie. */
const PHONE = /(?:\+?\d[\s.-]?){7,}/
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/

/** Quita los nombres del autor y del profesional antes de mandar el texto a Jev (§17.2). */
export function withoutNames(text: string, names: string[]): string {
  let out = text
  for (const n of names.flatMap((x) => x.split(/\s+/)).filter((w) => w.length >= 3)) {
    // \b no entiende tildes: se usan letras Unicode como borde («Ángela», «Iñaki»).
    const word = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    out = out.replace(new RegExp(`(?<!\\p{L})${word}(?!\\p{L})`, "giu"), "[nombre]")
  }
  return out
}

export type Moderation = {
  status: "published" | "held"
  queued: boolean
  scores: Record<string, number> | null
  reason: string | null
}

/**
 * Jev responde cuatro preguntas `noul`. Alguna ≥ 0.8 → `held`; alguna entre 0.5 y 0.8 → `held` y a la cola de la
 * plataforma; el resto se publica. Sin texto se publica directo. Si Jev falla, se retiene (falla cerrado).
 */
export async function moderate(
  deps: Deps,
  meta: { orgId: string | null; userId: string },
  comment: string | null,
  names: string[],
): Promise<Moderation> {
  const text = comment?.trim()
  if (!text) return { status: "published", queued: false, scores: null, reason: null }
  if (PHONE.test(text) || EMAIL.test(text))
    return { status: "held", queued: true, scores: null, reason: "datos_personales" }
  try {
    const decider = trackDecider(deps.decider, usageRecorder(deps), { ...meta, threadId: null })
    const { answers } = await decider.ask({
      purpose: "review_moderate",
      state: { text: withoutNames(text, names) },
      // El simulado cuenta cada palabra de la instrucción: las preguntas usan palabras que una reseña normal no trae.
      questions: {
        ofensiva: {
          type: "noul",
          instructions:
            "¿Insultos u ofensas? (idiota, estúpido, estúpida, imbécil, basura, estafador, estafadora, ladrón, ladrona, mierda, inútil, payaso, payasa)",
        },
        datos_personales: {
          type: "noul",
          instructions:
            "¿Datos de contacto o de terceros? (teléfono, celular, whatsapp, dirección, correo, calle, avenida, jirón)",
        },
        spam: {
          type: "noul",
          instructions:
            "¿Publicidad o spam? (compra, oferta, descuento, promoción, link, enlace, sígueme, síganme, dinero)",
        },
        conflicto: {
          type: "noul",
          instructions: "¿Autopromoción o competencia? (contrátame, contrátenme, escríbanme, competencia, alumnos)",
        },
      },
    })
    const scores = Object.fromEntries(Object.entries(answers).map(([k, a]) => [k, (a as { noul: number }).noul]))
    const top = Object.entries(scores).sort((a, b) => b[1] - a[1])[0] as [string, number]
    if (top[1] >= 0.8) return { status: "held", queued: false, scores, reason: top[0] }
    if (top[1] >= 0.5) return { status: "held", queued: true, scores, reason: top[0] }
    return { status: "published", queued: false, scores, reason: null }
  } catch (err) {
    deps.log(`Moderación de reseña falló, queda retenida: ${(err as Error).message}`)
    return { status: "held", queued: true, scores: null, reason: "error" }
  }
}

// ─── Quién puede puntuar ───────────────────────────────────────────────────────────────────────

/** Días que alguien fue cliente asignado de cada profesional (sumando todos los tramos, en cualquier espacio). */
export async function daysTogether(
  deps: Deps,
  clientId: string,
): Promise<Map<string, { days: number; since: Date; open: boolean }>> {
  const rows = await deps.db.select().from(clientAssignments).where(eq(clientAssignments.clientId, clientId))
  const now = deps.now().getTime()
  const out = new Map<string, { days: number; since: Date; open: boolean }>()
  for (const r of rows) {
    if (r.staffId === clientId) continue
    const ms = (r.to?.getTime() ?? now) - r.from.getTime()
    const prev = out.get(r.staffId)
    // Dos disciplinas con la misma persona y a la vez no cuentan doble: se toma el tramo más largo por persona.
    const days = Math.max(prev?.days ?? 0, ms / DAY_MS)
    out.set(r.staffId, {
      days,
      since: prev && prev.since < r.from ? prev.since : r.from,
      open: (prev?.open ?? false) || r.to === null,
    })
  }
  return out
}

export async function reviewable(deps: Deps, clientId: string, tz: string) {
  const together = await daysTogether(deps, clientId)
  if (!together.size) return []
  const ids = [...together.keys()]
  const people = await deps.db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ids))
  const mine = await deps.db
    .select({ r: reviews, name: user.name })
    .from(reviews)
    .innerJoin(user, eq(user.id, reviews.authorId))
    .where(and(eq(reviews.authorId, clientId), inArray(reviews.professionalId, ids)))
  const now = deps.now().getTime()
  return people
    .map((p) => {
      const t = together.get(p.id) as { days: number; since: Date; open: boolean }
      const existing = mine.find((m) => m.r.professionalId === p.id)
      const ready = t.since.getTime() + MIN_DAYS_TOGETHER * DAY_MS
      const last = existing
        ? (existing.r.editedAt ?? existing.r.createdAt).getTime() + REVIEW_COOLDOWN_DAYS * DAY_MS
        : 0
      const at = Math.max(t.days >= MIN_DAYS_TOGETHER ? 0 : ready, last)
      return {
        professional: { userId: p.id, name: p.name },
        weeksTogether: Math.floor(t.days / 7),
        existing: existing ? reviewOut(existing.r, existing.name, tz) : null,
        canWriteAt: at > now ? isoInZone(new Date(at), tz) : null,
        // La tarjeta «¿Cómo te va con…?» (regla del dueño): desde los 14 días, con la relación vigente y sin reseña.
        prompt: t.open && t.days >= MIN_DAYS_TOGETHER && !existing,
      }
    })
    .sort((a, b) => b.weeksTogether - a.weeksTogether)
}

// ─── Escribir, responder, reportar ─────────────────────────────────────────────────────────────

export type ReviewInput = { stars: 1 | 2 | 3 | 4 | 5; tags: ReviewTag[]; comment?: string | null }

export async function writeReview(
  deps: Deps,
  author: { id: string; name: string },
  professionalId: string,
  input: ReviewInput,
  tz: string,
) {
  if (author.id === professionalId) throw forbidden("No puedes puntuarte a ti mismo.")
  const [pro] = await deps.db.select({ id: user.id, name: user.name }).from(user).where(eq(user.id, professionalId))
  if (!pro) throw notFound("No encontramos a ese profesional.")
  const t = (await daysTogether(deps, author.id)).get(professionalId)
  if (!t || t.days < MIN_DAYS_TOGETHER)
    throw new HttpError("forbidden", "Puedes puntuar a quien te atendió al menos 2 semanas.", {
      reason: "TOO_SOON",
    })
  const [existing] = await deps.db
    .select()
    .from(reviews)
    .where(and(eq(reviews.professionalId, professionalId), eq(reviews.authorId, author.id)))
  const now = deps.now()
  if (existing) {
    const next = (existing.editedAt ?? existing.createdAt).getTime() + REVIEW_COOLDOWN_DAYS * DAY_MS
    if (next > now.getTime())
      throw new HttpError("conflict", "Puedes actualizar tu reseña una vez al mes.", {
        reason: "COOLDOWN",
        canWriteAt: isoInZone(new Date(next), tz),
      })
  }
  const comment = input.comment?.trim() || null
  const mod = await moderate(deps, { orgId: null, userId: author.id }, comment, [author.name, pro.name])
  const values = {
    stars: input.stars,
    tags: [...new Set(input.tags)],
    comment,
    status: mod.status,
    queued: mod.queued,
    moderation: mod.scores || mod.reason ? { scores: mod.scores, reason: mod.reason } : null,
    decisionNote: null,
  }
  const row = await deps.db.transaction(async (tx) => {
    if (existing) {
      await tx.insert(reviewHistory).values({
        reviewId: existing.id,
        stars: existing.stars,
        tags: existing.tags,
        comment: existing.comment,
        createdAt: existing.editedAt ?? existing.createdAt,
      })
      // Los reportes eran sobre el texto anterior.
      await tx.delete(reviewReports).where(eq(reviewReports.reviewId, existing.id))
      const [u] = await tx
        .update(reviews)
        .set({ ...values, editedAt: now })
        .where(eq(reviews.id, existing.id))
        .returning()
      return u as ReviewRow
    }
    const [n] = await tx
      .insert(reviews)
      .values({ professionalId, authorId: author.id, ...values, createdAt: now })
      .returning()
    return n as ReviewRow
  })
  await refreshRating(deps, professionalId)
  if (row.status === "published")
    deps.notifier.emit({
      userIds: [professionalId],
      orgId: null,
      kind: "review_received",
      category: "messages",
      title: `Tienes una reseña de ${input.stars} ${input.stars === 1 ? "estrella" : "estrellas"}`,
      body: comment ? comment.slice(0, 140) : "Un cliente puntuó cómo le va contigo.",
      data: { reviewId: row.id },
    })
  return reviewOut(row, author.name, tz)
}

async function reviewWithAuthor(deps: Deps, id: string) {
  const [row] = await deps.db
    .select({ r: reviews, name: user.name })
    .from(reviews)
    .innerJoin(user, eq(user.id, reviews.authorId))
    .where(eq(reviews.id, id))
  if (!row) throw notFound("No encontramos esa reseña.")
  return row
}

export async function replyReview(deps: Deps, proId: string, id: string, text: string, tz: string) {
  const { r, name } = await reviewWithAuthor(deps, id)
  if (r.professionalId !== proId) throw forbidden("Solo quien recibió la reseña puede responderla.")
  if (r.status === "removed") throw new HttpError("conflict", "Esa reseña se quitó.", { reason: "REMOVED" })
  const [u] = await deps.db
    .update(reviews)
    .set({ replyText: text.trim(), replyAt: deps.now() })
    .where(eq(reviews.id, id))
    .returning()
  return reviewOut(u as ReviewRow, name, tz)
}

export async function reportReview(
  deps: Deps,
  reporterId: string,
  id: string,
  input: { reason: "ofensiva" | "falsa" | "otra"; note?: string | null },
) {
  const { r } = await reviewWithAuthor(deps, id)
  if (r.status !== "published") throw notFound("No encontramos esa reseña.")
  if (r.authorId === reporterId) throw forbidden("No puedes reportar tu propia reseña.")
  await deps.db
    .insert(reviewReports)
    .values({ reviewId: id, reporterId, reason: input.reason, note: input.note ?? null, createdAt: deps.now() })
    .onConflictDoNothing({ target: [reviewReports.reviewId, reviewReports.reporterId] })
  const [c] = await deps.db.select({ n: count() }).from(reviewReports).where(eq(reviewReports.reviewId, id))
  if ((c?.n ?? 0) >= REPORTS_TO_HOLD) {
    await deps.db
      .update(reviews)
      .set({ status: "held", queued: true })
      .where(and(eq(reviews.id, id), eq(reviews.status, "published")))
    await refreshRating(deps, r.professionalId)
  }
}

// ─── Revisión de la plataforma ─────────────────────────────────────────────────────────────────

export type AdminReview = Review & {
  professional: { userId: string; name: string }
  queued: boolean
  reports: number
  moderation: { scores: Record<string, number> | null; reason: string | null } | null
}

export async function adminReviews(
  deps: Deps,
  status: ReviewRow["status"],
  tz: string,
  page: { offset: number; limit: number },
): Promise<{ items: AdminReview[]; next: number | null }> {
  const rows = await deps.db
    .select({ r: reviews, name: user.name })
    .from(reviews)
    .innerJoin(user, eq(user.id, reviews.authorId))
    .where(eq(reviews.status, status))
    .orderBy(desc(reviews.queued), desc(reviews.createdAt), desc(reviews.id))
    .limit(page.limit + 1)
    .offset(page.offset)
  const slice = rows.slice(0, page.limit)
  const proIds = [...new Set(slice.map((x) => x.r.professionalId))]
  const pros = proIds.length
    ? await deps.db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, proIds))
    : []
  const ids = slice.map((x) => x.r.id)
  const reports = ids.length
    ? await deps.db
        .select({ id: reviewReports.reviewId, n: count() })
        .from(reviewReports)
        .where(inArray(reviewReports.reviewId, ids))
        .groupBy(reviewReports.reviewId)
    : []
  return {
    items: slice.map(({ r, name }) => ({
      ...reviewOut(r, name, tz),
      professional: { userId: r.professionalId, name: pros.find((p) => p.id === r.professionalId)?.name ?? "" },
      queued: r.queued,
      reports: reports.find((x) => x.id === r.id)?.n ?? 0,
      moderation: (r.moderation as AdminReview["moderation"]) ?? null,
    })),
    next: rows.length > page.limit ? page.offset + page.limit : null,
  }
}

export async function decideReview(
  deps: Deps,
  staff: { id: string },
  id: string,
  input: { status: "published" | "removed"; note: string },
  tz: string,
) {
  const { r, name } = await reviewWithAuthor(deps, id)
  if (r.professionalId === staff.id || r.authorId === staff.id)
    throw forbidden("No puedes decidir sobre una reseña tuya.")
  // Decidida: los reportes quedan resueltos (si no, uno más la volvería a retener).
  await deps.db.delete(reviewReports).where(eq(reviewReports.reviewId, id))
  const [u] = await deps.db
    .update(reviews)
    .set({ status: input.status, queued: false, decisionNote: input.note })
    .where(eq(reviews.id, id))
    .returning()
  await refreshRating(deps, r.professionalId)
  return reviewOut(u as ReviewRow, name, tz)
}

// ─── Números del perfil ────────────────────────────────────────────────────────────────────────

/** Rating (promedio simple de las publicadas; una por persona) y cuántas hay. Se llama al publicar o quitar una. */
export async function refreshRating(deps: Pick<Deps, "db" | "now">, professionalId: string) {
  const [s] = await deps.db
    .select({ avg: avg(reviews.stars), n: count() })
    .from(reviews)
    .where(and(eq(reviews.professionalId, professionalId), eq(reviews.status, "published")))
  const n = s?.n ?? 0
  const rating = n ? Math.round(Number(s?.avg) * 10) / 10 : null
  await deps.db
    .insert(proStats)
    .values({ userId: professionalId, rating, reviewsCount: n, computedAt: deps.now() })
    .onConflictDoUpdate({ target: proStats.userId, set: { rating, reviewsCount: n } })
}

const median = (xs: number[]) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)] as number
}

/**
 * Los números de un profesional (últimos 90 días): clientes activos asignados, mediana de respuesta a los mensajes
 * de sus clientes y cumplimiento medio de entrenamientos. El rating sale de `refreshRating`.
 */
export async function computeProStats(deps: Deps, professionalId: string) {
  const now = deps.now()
  const since = new Date(now.getTime() - 90 * DAY_MS)
  const assigned = await deps.db
    .select({ c: clients, org: orgs })
    .from(clients)
    .innerJoin(orgs, eq(orgs.id, clients.orgId))
    .where(
      and(
        eq(clients.status, "active"),
        ne(orgs.kind, "personal"),
        or(eq(clients.trainerId, professionalId), eq(clients.nutritionistId, professionalId)),
      ),
    )
  const comps: number[] = []
  const waits: number[] = []
  for (const { c, org } of assigned) {
    const st = (await loadClientStats(deps, org, [c.userId])).get(c.userId)
    const pct = st ? workoutCompliance(st) : null
    if (pct !== null) comps.push(pct)
    const msgs = await deps.db
      .select({ authorId: messages.authorId, at: messages.createdAt })
      .from(messages)
      .where(and(eq(messages.orgId, c.orgId), eq(messages.clientId, c.userId), gte(messages.createdAt, since)))
      .orderBy(messages.createdAt)
    let waitingSince: Date | null = null
    for (const m of msgs) {
      if (m.authorId === c.userId) waitingSince ??= m.at
      else if (m.authorId === professionalId && waitingSince) {
        waits.push(Math.round((m.at.getTime() - waitingSince.getTime()) / 60_000))
        waitingSince = null
      }
    }
  }
  const values = {
    activeClients: assigned.length,
    responseMedianMinutes: median(waits),
    compliancePct: comps.length ? Math.round(comps.reduce((a, b) => a + b, 0) / comps.length) : null,
    computedAt: now,
  }
  await deps.db
    .insert(proStats)
    .values({ userId: professionalId, ...values })
    .onConflictDoUpdate({ target: proStats.userId, set: values })
  await refreshRating(deps, professionalId)
}

/** Pasada nocturna: todos los perfiles (visibles o no, para que al publicarse ya tengan números). */
export async function runProStatsJob(deps: Deps, ids?: string[]) {
  const list = ids ?? (await deps.db.select({ id: proProfiles.userId }).from(proProfiles)).map((p) => p.id)
  for (const id of list) await computeProStats(deps, id)
  return list.length
}
