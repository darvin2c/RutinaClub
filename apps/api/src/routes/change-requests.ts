/** Pedidos de cambio del cliente (docs/API-IA.md §7.1). Solo el cliente, solo en un espacio (gym o profesional). */
import { changeRequests } from "@easygym/db"
import { and, desc, eq } from "drizzle-orm"
import { Hono } from "hono"
import { z } from "zod"
import type { Deps } from "../deps"
import { requireActiveSelfClient } from "../lib/access"
import { type AppEnv, type OrgCtx, requireAuth, requireOrg } from "../lib/context"
import { body, forbidden, notFound, query, zDay } from "../lib/http"
import { cancelChangeRequest, createChangeRequest, requestsOut } from "../services/change-requests"
import { orgRow } from "../services/proposals"

const STATUSES = ["preparing", "waiting", "approved", "rejected", "canceled", "expired"] as const

function requireClient(ctx: OrgCtx) {
  if (ctx.role !== "client") throw forbidden("Los pedidos de cambio son del cliente.")
  if (ctx.org.kind === "personal") throw forbidden("Con tu entrenador IA el plan se ajusta en el chat.")
}

export function changeRequestRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  const auth = requireAuth(deps)
  const org = requireOrg(deps)

  r.post("/me/change-requests", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireClient(ctx)
    await requireActiveSelfClient(deps, ctx)
    const input = await body(
      c,
      z.object({
        kind: z.enum(["equipment", "pain", "time", "other"]),
        text: z.string().trim().min(1).max(500),
        date: zDay.optional(),
      }),
    )
    const row = await createChangeRequest(deps, await orgRow(deps, ctx.org.id), ctx.user.id, input)
    return c.json((await requestsOut(deps, ctx.org.timezone, [row]))[0], 201)
  })

  r.get("/me/change-requests", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireClient(ctx)
    const q = query(c, z.object({ status: z.enum(STATUSES).optional() }))
    const where = [eq(changeRequests.orgId, ctx.org.id), eq(changeRequests.clientId, ctx.user.id)]
    if (q.status) where.push(eq(changeRequests.status, q.status))
    const rows = await deps.db
      .select()
      .from(changeRequests)
      .where(and(...where))
      .orderBy(desc(changeRequests.createdAt))
      .limit(50)
    return c.json(await requestsOut(deps, ctx.org.timezone, rows))
  })

  async function load(ctx: OrgCtx, id: string) {
    requireClient(ctx)
    const [row] = await deps.db
      .select()
      .from(changeRequests)
      .where(
        and(eq(changeRequests.id, id), eq(changeRequests.orgId, ctx.org.id), eq(changeRequests.clientId, ctx.user.id)),
      )
    if (!row) throw notFound("No encontramos ese pedido.")
    return row
  }

  r.get("/me/change-requests/:id", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const row = await load(ctx, c.req.param("id"))
    return c.json((await requestsOut(deps, ctx.org.timezone, [row]))[0])
  })

  r.post("/me/change-requests/:id/cancel", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const row = await load(ctx, c.req.param("id"))
    const done = await cancelChangeRequest(deps, await orgRow(deps, ctx.org.id), row)
    return c.json((await requestsOut(deps, ctx.org.timezone, [done]))[0])
  })

  return r
}
