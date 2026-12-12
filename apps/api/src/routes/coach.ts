/**
 * Entrenador IA del usuario directo (docs/API-IA.md §8.2): solo en su espacio `personal` (🏢 con `X-Org-Id`).
 * El usuario directo no usa `/api/ai/*` (esas rutas le responden 403).
 */
import { aiMessages, aiRuns, isoInZone, orgs, startOfDayInZone, todayInZone } from "@easygym/db"
import type { Subscription } from "@easygym/shared/api-ia-types"
import { and, count, desc, eq, gt, isNull, lt, or } from "drizzle-orm"
import { Hono } from "hono"
import { z } from "zod"
import type { Deps } from "../deps"
import { type AppEnv, type OrgCtx, requireAuth, requireOrg } from "../lib/context"
import { body, HttpError, query } from "../lib/http"
import { decodeCursor, encodeCursor, setNextCursor, timeCursor, zLimit } from "../lib/page"
import { threadSse } from "../lib/thread-sse"
import { startRun } from "../services/ai-generate"
import { activeRun, addMessage, messagesOut } from "../services/ai-threads"
import {
  coachChatJob,
  coachPlanJob,
  coachState,
  coachThread,
  missingPlans,
  requireCoach,
  subscriptionOf,
} from "../services/coach"
import { latestParq } from "../services/profile"
import { requireGenerationQuota } from "./ai"

/** Días de prueba del entrenador IA. */
export const TRIAL_DAYS = 14

/** Tope diario de mensajes al entrenador (cada uno usa a Jev y a Luna). */
async function requireChatQuota(deps: Deps, ctx: OrgCtx) {
  const limit = Number(process.env.AI_DAILY_COACH_MESSAGES ?? 60) || 60
  const since = startOfDayInZone(todayInZone(ctx.org.timezone, deps.now()), ctx.org.timezone)
  const [row] = await deps.db
    .select({ n: count() })
    .from(aiRuns)
    .where(and(eq(aiRuns.createdById, ctx.user.id), eq(aiRuns.purpose, "coach_chat"), gt(aiRuns.createdAt, since)))
  if ((row?.n ?? 0) >= limit) {
    const err = new HttpError("limit_reached", "Por hoy ya conversamos bastante. Mañana seguimos.")
    ;(err as HttpError & { retryAfter?: number }).retryAfter = 3600
    throw err
  }
}

/**
 * Prueba vencida sin suscripción (PRODUCTO.md, «Modelo de negocio»): el plan sigue visible y se puede entrenar, pero
 * el entrenador IA queda en pausa (sin chat nuevo, sin plan nuevo, sin ajustes) hasta suscribirse. No se borra nada.
 */
function requireSubscription(deps: Deps, ctx: OrgCtx) {
  if (subscriptionOf(ctx.org, deps.now()).status === "lapsed")
    throw new HttpError(
      "conflict",
      "Tu prueba terminó. Tu plan sigue aquí y puedes seguir entrenándolo; para que vuelva a conversar contigo y a ajustarlo, sigue con tu entrenador IA.",
      { reason: "SUBSCRIPTION_LAPSED" },
    )
}

export function coachRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  const auth = requireAuth(deps)
  const org = requireOrg(deps)

  r.get("/me/coach", auth, org, async (c) => {
    const ctx = c.get("ctx")
    await requireCoach(deps, ctx)
    return c.json(await coachState(deps, ctx.org, ctx.user.id))
  })

  r.post("/me/coach/plan", auth, org, async (c) => {
    const ctx = c.get("ctx")
    await requireCoach(deps, ctx)
    requireSubscription(deps, ctx)
    // §2.4: con algún «sí» en el filtro de salud y sin visto bueno, la IA no arma el plan sola.
    if ((await latestParq(deps.db, ctx.user.id))?.status === "needs_clearance")
      throw new HttpError(
        "conflict",
        "Por lo que marcaste en el filtro de salud, antes de armar tu plan necesitas el visto bueno de un médico o entrenar con un profesional.",
        { reason: "NEEDS_CLEARANCE" },
      )
    const thread = await coachThread(deps, ctx.org, ctx.user.id)
    // Con rutina y dieta vigentes no se rehace: los cambios se piden en el chat.
    const kinds = await missingPlans(deps, ctx.org.id, ctx.user.id)
    if (!kinds.length)
      throw new HttpError("conflict", "Ya tienes tu plan. Si quieres cambiar algo, cuéntamelo en el chat.", {
        reason: "PLAN_EXISTS",
      })
    if (await activeRun(deps, thread.id))
      throw new HttpError("conflict", "Estoy terminando lo anterior; espera un momento.", { reason: "RUN_ACTIVE" })
    await requireGenerationQuota(deps, ctx, kinds.length)
    const runId = await startRun(
      deps,
      thread.id,
      "generate",
      { cause: "coach_plan", kinds },
      ctx.user.id,
      coachPlanJob(deps, ctx, thread.id, kinds),
    )
    return c.json({ threadId: thread.id, runId }, 202)
  })

  r.post("/me/coach/messages", auth, org, async (c) => {
    const ctx = c.get("ctx")
    await requireCoach(deps, ctx)
    requireSubscription(deps, ctx)
    const input = await body(c, z.object({ body: z.string().trim().min(1).max(2000) }))
    const thread = await coachThread(deps, ctx.org, ctx.user.id)
    if (await activeRun(deps, thread.id))
      throw new HttpError("conflict", "Estoy terminando lo anterior; espera un momento.", { reason: "RUN_ACTIVE" })
    await requireChatQuota(deps, ctx)
    const msg = await addMessage(deps, thread.id, { authorKind: "person", authorId: ctx.user.id, body: input.body })
    const [message] = await messagesOut(deps, ctx.org.timezone, [msg])
    deps.aiRuns.publish(thread.id, "message", message)
    const runId = await startRun(
      deps,
      thread.id,
      "coach_chat",
      { messageId: msg.id },
      ctx.user.id,
      coachChatJob(deps, ctx, thread.id, msg.id, input.body),
    )
    return c.json({ message, runId }, 202)
  })

  r.get("/me/coach/messages", auth, org, async (c) => {
    const ctx = c.get("ctx")
    await requireCoach(deps, ctx)
    const thread = await coachThread(deps, ctx.org, ctx.user.id)
    const q = query(c, z.object({ limit: zLimit(50, 100), cursor: z.string().optional() }))
    const cursor = decodeCursor(q.cursor, timeCursor)
    const conds = [eq(aiMessages.threadId, thread.id)]
    if (cursor) {
      const t = new Date(cursor.t)
      conds.push(
        or(lt(aiMessages.createdAt, t), and(eq(aiMessages.createdAt, t), lt(aiMessages.id, cursor.id))) as never,
      )
    }
    const rows = await deps.db
      .select()
      .from(aiMessages)
      .where(and(...conds))
      .orderBy(desc(aiMessages.createdAt), desc(aiMessages.id))
      .limit(q.limit + 1)
    const page = rows.slice(0, q.limit)
    const last = page.at(-1)
    setNextCursor(
      c,
      rows.length > q.limit && last ? encodeCursor({ t: last.createdAt.toISOString(), id: last.id }) : null,
    )
    return c.json(await messagesOut(deps, ctx.org.timezone, page.reverse()))
  })

  r.get("/me/coach/stream", auth, requireOrg(deps, { allowQuery: true }), async (c) => {
    const ctx = c.get("ctx")
    await requireCoach(deps, ctx)
    const thread = await coachThread(deps, ctx.org, ctx.user.id)
    const headers = c.req.raw.headers
    return threadSse(c, deps, {
      threadId: thread.id,
      snapshot: async (send) => {
        const [m] = await deps.db
          .select()
          .from(aiMessages)
          .where(eq(aiMessages.threadId, thread.id))
          .orderBy(desc(aiMessages.createdAt))
          .limit(1)
        if (m) await send("message", (await messagesOut(deps, ctx.org.timezone, [m]))[0])
      },
      allowed: async () => {
        const session = await deps.auth.api.getSession({ headers }).catch(() => null)
        if (!session || session.user.id !== ctx.user.id) return false
        return requireCoach(deps, ctx).then(
          () => true,
          () => false,
        )
      },
    })
  })

  // ─── Suscripción (sin pasarela ni montos: «Ver planes» abre la web) ────────────────────────────
  r.get("/me/subscription", auth, org, async (c) => {
    const ctx = c.get("ctx")
    await requireCoach(deps, ctx)
    return c.json(subscriptionOf(ctx.org, deps.now()))
  })

  r.post("/me/subscription/trial", auth, org, async (c) => {
    const ctx = c.get("ctx")
    await requireCoach(deps, ctx)
    const now = deps.now()
    // Una sola prueba por espacio: pedirla otra vez devuelve la que hay.
    const [row] = await deps.db
      .update(orgs)
      .set({ trialStartedAt: now, trialEndsAt: new Date(now.getTime() + TRIAL_DAYS * 86_400_000) })
      .where(and(eq(orgs.id, ctx.org.id), eq(orgs.kind, "personal"), isNull(orgs.trialStartedAt)))
      .returning()
    return c.json(subscriptionOf(row ?? ctx.org, now))
  })

  return r
}
