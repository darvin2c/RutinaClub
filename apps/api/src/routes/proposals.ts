/**
 * Propuestas y bandeja «Por aprobar» (docs/API-IA.md §6.4). Solo el equipo con acceso al cliente y al tipo de plan:
 * el cliente recibe 403 (D1: nunca ve la alternativa).
 */
import { aiDrafts, aiDraftVersions, aiThreads, clients, proposals, user } from "@easygym/db"
import { and, eq } from "drizzle-orm"
import { Hono } from "hono"
import { z } from "zod"
import type { Deps } from "../deps"
import { afterPlanChanged } from "../services/change-requests"
import { visibleClientsWhere } from "../lib/access"
import { type AppEnv, type OrgCtx, requireAuth } from "../lib/context"
import { body, forbidden, notFound, query } from "../lib/http"
import { decodeCursor, encodeCursor, offsetCursor, setNextCursor, zLimit } from "../lib/page"
import { requireAiOrg, threadsOut } from "../services/ai-threads"
import { inboxFor } from "../services/inbox"
import { approveProposal, deckOrder, discardProposal, type ProposalRow, proposalsOut } from "../services/proposals"

const STATUSES = [
  "pending",
  "approved",
  "edited_approved",
  "discarded",
  "superseded",
  "expired",
  "auto_applied",
  "blocked_risk",
] as const

/** Puede decidir sobre este tipo de plan de este cliente (mismas reglas que `requireKindAccess`). */
function canKind(ctx: OrgCtx, kind: "routine" | "diet", nutritionistId: string | null) {
  const r = ctx.role
  if (r === "owner" || r === "admin") return true
  if (kind === "routine") return r === "trainer"
  return r === "nutritionist" || (r === "trainer" && !nutritionistId)
}

export async function visibleProposals(deps: Deps, ctx: OrgCtx, where: Parameters<typeof and>[number][]) {
  const rows = await deps.db
    .select({ p: proposals, nutritionistId: clients.nutritionistId })
    .from(proposals)
    .innerJoin(clients, and(eq(clients.orgId, proposals.orgId), eq(clients.userId, proposals.clientId)))
    .where(and(eq(proposals.orgId, ctx.org.id), visibleClientsWhere(ctx), ...where))
  return rows.filter((x) => canKind(ctx, x.p.planKind, x.nutritionistId)).map((x) => x.p)
}

export function proposalRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  const auth = requireAuth(deps)
  const org = requireAiOrg(deps)

  async function load(ctx: OrgCtx, id: string): Promise<ProposalRow> {
    const [p] = await visibleProposals(deps, ctx, [eq(proposals.id, id)])
    if (!p) throw notFound("No encontramos esa propuesta.")
    return p
  }

  /** Inicio del equipo (direcciones A y B). */
  r.get("/ai/inbox", auth, org, async (c) => c.json(await inboxFor(deps, c.get("ctx"))))

  r.get("/ai/proposals", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const q = query(
      c,
      z.object({
        status: z.enum(STATUSES).default("pending"),
        clientId: z.string().optional(),
        limit: zLimit(20, 100),
        cursor: z.string().optional(),
      }),
    )
    const cursor = (q.cursor ? decodeCursor(q.cursor, offsetCursor) : null) ?? { o: 0 }
    const where = [eq(proposals.status, q.status)]
    if (q.clientId) where.push(eq(proposals.clientId, q.clientId))
    const all = (await visibleProposals(deps, ctx, where)).sort(deckOrder)
    const page = all.slice(cursor.o, cursor.o + q.limit)
    setNextCursor(c, cursor.o + q.limit < all.length ? encodeCursor({ o: cursor.o + q.limit }) : null)
    return c.json(await proposalsOut(deps, ctx.org.timezone, page))
  })

  r.get("/ai/proposals/:id", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const p = await load(ctx, c.req.param("id"))
    return c.json((await proposalsOut(deps, ctx.org.timezone, [p]))[0])
  })

  r.post("/ai/proposals/:id/approve", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const input = await body(
      c,
      z.object({ clientNote: z.string().trim().max(600).optional(), idempotencyKey: z.string().min(8).max(100) }),
    )
    const p = await load(ctx, c.req.param("id"))
    // La idempotencia la da el estado: aprobar una ya aprobada devuelve lo mismo.
    const out = await approveProposal(
      deps,
      ctx.org,
      p,
      { id: ctx.user.id, name: ctx.user.name },
      {
        clientNote: input.clientNote,
      },
    )
    afterPlanChanged(deps, ctx.org.id, p.clientId)
    const [proposal] = await proposalsOut(deps, ctx.org.timezone, [out.proposal])
    return c.json({ proposal, plan: out.plan })
  })

  r.post("/ai/proposals/:id/discard", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const input = await body(
      c,
      z.object({ reason: z.enum(["no_aplica", "ya_lo_hice", "otro"]), note: z.string().trim().max(600).optional() }),
    )
    const p = await load(ctx, c.req.param("id"))
    const done = await discardProposal(deps, ctx.org, p, { id: ctx.user.id, name: ctx.user.name }, input)
    return c.json((await proposalsOut(deps, ctx.org.timezone, [done]))[0])
  })

  /** Abre un hilo `adjust_*` con el borrador = plan base + los cambios de la propuesta (una sola vez). */
  r.post("/ai/proposals/:id/edit", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const p = await load(ctx, c.req.param("id"))
    if (p.status !== "pending") throw forbidden("Solo se editan propuestas pendientes.")
    if (p.threadId) {
      const [t] = await deps.db.select().from(aiThreads).where(eq(aiThreads.id, p.threadId))
      if (t) return c.json({ thread: (await threadsOut(deps, ctx.org.timezone, [t]))[0] })
    }
    const [who] = await deps.db.select({ name: user.name }).from(user).where(eq(user.id, p.clientId))
    const first = (who?.name ?? "").split(" ")[0]
    const after = p.after as { name: string }
    const thread = await deps.db.transaction(async (tx) => {
      const [t] = await tx
        .insert(aiThreads)
        .values({
          orgId: ctx.org.id,
          kind: p.planKind === "routine" ? "adjust_routine" : "adjust_diet",
          clientId: p.clientId,
          title: `${p.title} · ${first}`,
          request: null,
          proposalId: p.id,
          provider: deps.decider.provider === "jev" ? "ia" : "simulado",
          createdBy: ctx.user.id,
          lastActivityAt: deps.now(),
        })
        .returning()
      const created = t as typeof aiThreads.$inferSelect
      const [d] = await tx
        .insert(aiDrafts)
        .values({
          threadId: created.id,
          kind: p.planKind,
          base: { kind: p.planKind, id: p.planId, version: p.planVersion, name: after.name },
          currentVersion: 1,
        })
        .returning()
      await tx.insert(aiDraftVersions).values({
        draftId: (d as { id: string }).id,
        number: 1,
        content: p.after,
        cause: "proposal",
        changes: p.changes,
        warnings: p.warnings,
        overrides: [],
        why: p.why,
        createdById: ctx.user.id,
      })
      await tx.update(proposals).set({ threadId: created.id }).where(eq(proposals.id, p.id))
      return created
    })
    return c.json({ thread: (await threadsOut(deps, ctx.org.timezone, [thread]))[0] }, 201)
  })

  return r
}
