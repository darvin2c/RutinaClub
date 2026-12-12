import { todayInZone } from "@easygym/db"
import { Hono } from "hono"
import { z } from "zod"
import type { Deps } from "../deps"
import { type AppEnv, type OrgCtx, requireAuth, requireOrg, requireRole } from "../lib/context"
import { forbidden, invalid, query } from "../lib/http"
import { decodeCursor, encodeCursor, setNextCursor, timeCursor, zLimit } from "../lib/page"
import { billingSummary, billingUsers, monthParam } from "../services/billing"
import { type Period, reportsOverview, reportsProfessionals } from "../services/reports"

const MONTH = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Usa el formato AAAA-MM.")
  .optional()
const PERIOD = z.object({
  period: z.enum(["week", "month", "quarter"]).default("month"),
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Usa el formato AAAA-MM-DD.")
    .optional(),
})

/** Cobro (§10.2): dueño o administrador de un gimnasio o de un espacio de profesional. */
function requireBilling(ctx: OrgCtx) {
  if (ctx.org.kind === "personal") throw forbidden("Tu cuenta personal se ve en Mi suscripción.")
  requireRole(ctx, ["owner", "admin"], "Solo el dueño o un administrador ve los usuarios de la cuenta.")
}

/** Reportes (§12): solo gimnasios, dueño o administrador. */
function requireReports(ctx: OrgCtx) {
  if (ctx.org.kind !== "gym") throw forbidden("Los reportes son para gimnasios.")
  requireRole(ctx, ["owner", "admin"], "Solo el dueño o un administrador ve los reportes.")
}

export function reportsRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  const auth = requireAuth(deps)
  const org = requireOrg(deps)

  const month = (raw: string | undefined, ctx: OrgCtx) => {
    const m = monthParam(raw, ctx.org, deps.now())
    if (!m) throw invalid("Ese mes todavía no empieza.", [{ path: "month", message: "Mes futuro" }])
    return m
  }

  r.get("/billing/summary", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireBilling(ctx)
    const q = query(c, z.object({ month: MONTH }))
    return c.json(await billingSummary(deps, ctx.org, month(q.month, ctx)))
  })

  r.get("/billing/users", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireBilling(ctx)
    const q = query(c, z.object({ month: MONTH, limit: zLimit(50, 200), cursor: z.string().optional() }))
    const page = await billingUsers(deps, ctx.org, month(q.month, ctx), q.limit, decodeCursor(q.cursor, timeCursor))
    setNextCursor(c, page.next ? encodeCursor(page.next) : null)
    return c.json(page.items)
  })

  const day = (from: string | undefined, ctx: OrgCtx) => from ?? todayInZone(ctx.org.timezone, deps.now())

  r.get("/reports/overview", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireReports(ctx)
    const q = query(c, PERIOD)
    return c.json(await reportsOverview(deps, ctx.org, q.period as Period, day(q.from, ctx)))
  })

  r.get("/reports/professionals", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireReports(ctx)
    const q = query(c, PERIOD)
    return c.json(await reportsProfessionals(deps, ctx.org, q.period as Period, day(q.from, ctx)))
  })

  return r
}
