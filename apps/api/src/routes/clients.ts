import {
  addDays,
  addMonths,
  checkins,
  clientActiveMonth,
  clients,
  diffDays,
  invitations,
  memberships,
  monthInZone,
  todayInZone,
  user,
} from "@easygym/db"
import type { ClientRow, Dashboard } from "@easygym/shared/api-types"
import { and, count, eq, gt, gte, ilike, inArray, isNotNull, isNull, lte, or, type SQL, sql } from "drizzle-orm"
import { Hono } from "hono"
import { z } from "zod"
import type { Deps } from "../deps"
import { getAccessibleClient, isClientActive, visibleClientsWhere } from "../lib/access"
import { type AppEnv, isManager, requireAuth, requireOrg, requireRole } from "../lib/context"
import { body, forbidden, invalid, query, zDay } from "../lib/http"
import { decodeCursor, encodeCursor, likeEscape, offsetCursor, setNextCursor, zLimit } from "../lib/page"
import { recordAssignment } from "../services/assignments"
import {
  buildClientDetail,
  buildClientRows,
  dietCompliance,
  loadClientStats,
  workoutCompliance,
} from "../services/clients"
import { returnToPersonal } from "../services/hire"
import { clientStates } from "../services/inbox"
import { patchProfile } from "../services/profile"
import { forgetUseOf } from "../services/usage"
import { CAN_NUTRI, CAN_TRAIN } from "./team"

const withStates = <T extends ClientRow>(rows: T[], states: Awaited<ReturnType<typeof clientStates>>) =>
  rows.map((r) => ({
    ...r,
    state: states.get(r.person.id)?.state ?? null,
    stateDetail: states.get(r.person.id)?.detail ?? null,
  }))

export function clientRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  const auth = requireAuth(deps)
  const org = requireOrg(deps)

  r.get("/clients", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const q = query(
      c,
      z.object({
        status: z.enum(["active", "inactive", "expiring", "all"]).optional().default("all"),
        q: z.string().max(200).optional(),
        staffId: z.string().optional(),
        /** Para asignar en el panel: los que no tienen entrenador, o no tienen nutricionista. */
        missing: z.enum(["trainer", "nutritionist"]).optional(),
        state: z.enum(["al_dia", "atencion", "sin_plan", "propuesta"]).optional(),
        limit: zLimit(100, 500),
        cursor: z.string().optional(),
      }),
    )
    const offset = decodeCursor(q.cursor, offsetCursor)?.o ?? 0
    const today = todayInZone(ctx.org.timezone)
    const in7 = addDays(today, 7)
    const effectiveActive = or(eq(clients.status, "active"), and(isNotNull(clients.endsAt), gte(clients.endsAt, today)))
    const conds: (SQL | undefined)[] = [visibleClientsWhere(ctx)]
    if (q.status === "active") conds.push(effectiveActive)
    if (q.status === "inactive")
      conds.push(and(eq(clients.status, "inactive"), or(isNull(clients.endsAt), sql`${clients.endsAt} < ${today}`)))
    if (q.status === "expiring")
      conds.push(
        effectiveActive,
        or(
          and(gte(clients.membershipEndsAt, today), lte(clients.membershipEndsAt, in7)),
          and(eq(clients.status, "inactive"), gte(clients.endsAt, today), lte(clients.endsAt, in7)),
        ),
      )
    if (q.staffId) conds.push(or(eq(clients.trainerId, q.staffId), eq(clients.nutritionistId, q.staffId)))
    if (q.missing === "trainer") conds.push(isNull(clients.trainerId))
    if (q.missing === "nutritionist") conds.push(isNull(clients.nutritionistId))
    if (q.q?.trim()) {
      const term = `%${likeEscape(q.q.trim())}%`
      conds.push(or(ilike(user.name, term), ilike(user.email, term)))
    }
    const where = and(...conds)
    if (q.state) {
      // Por estado: se calcula para todos los que entran en el filtro y se pagina lo que queda.
      const all = await deps.db
        .select({ id: clients.userId })
        .from(clients)
        .innerJoin(user, eq(user.id, clients.userId))
        .innerJoin(memberships, and(eq(memberships.orgId, clients.orgId), eq(memberships.userId, clients.userId)))
        .where(where)
        .orderBy(user.name, user.id)
      const states = await clientStates(
        deps,
        ctx,
        all.map((x) => x.id),
      )
      const match = all.filter((x) => states.get(x.id)?.state === q.state).map((x) => x.id)
      const ids = match.slice(offset, offset + q.limit)
      c.header("X-Total-Count", String(match.length))
      setNextCursor(c, offset + ids.length < match.length ? encodeCursor({ o: offset + ids.length }) : null)
      const page = ids.length
        ? await deps.db
            .select()
            .from(clients)
            .where(and(eq(clients.orgId, ctx.org.id), inArray(clients.userId, ids)))
        : []
      const sorted = ids.map((id) => page.find((p) => p.userId === id)).filter((x): x is (typeof page)[number] => !!x)
      return c.json(withStates(await buildClientRows(deps, ctx.org, sorted), states))
    }
    const [total] = await deps.db
      .select({ n: count() })
      .from(clients)
      .innerJoin(user, eq(user.id, clients.userId))
      .innerJoin(memberships, and(eq(memberships.orgId, clients.orgId), eq(memberships.userId, clients.userId)))
      .where(where)
    const rows = await deps.db
      .select({ client: clients })
      .from(clients)
      .innerJoin(user, eq(user.id, clients.userId))
      .innerJoin(memberships, and(eq(memberships.orgId, clients.orgId), eq(memberships.userId, clients.userId)))
      .where(where)
      .orderBy(user.name, user.id)
      .limit(q.limit)
      .offset(offset)
    const n = total?.n ?? 0
    c.header("X-Total-Count", String(n))
    setNextCursor(c, offset + rows.length < n ? encodeCursor({ o: offset + rows.length }) : null)
    const out = await buildClientRows(
      deps,
      ctx.org,
      rows.map((x) => x.client),
    )
    return c.json(
      withStates(
        out,
        await clientStates(
          deps,
          ctx,
          out.map((r) => r.person.id),
        ),
      ),
    )
  })

  r.get("/clients/:userId", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const row = await getAccessibleClient(deps, ctx, c.req.param("userId"))
    const detail = await buildClientDetail(deps, ctx.org, row)
    // El mismo estado que en la lista (al día, atención, sin plan, propuesta), para la ficha en la app.
    const [withState] = withStates([detail], await clientStates(deps, ctx, [detail.person.id]))
    // Las notas son del equipo: el cliente que pide su propia ficha no las ve.
    if (ctx.role === "client" && withState) return c.json({ ...withState, notes: null })
    return c.json(withState)
  })

  r.patch("/clients/:userId", auth, org, async (c) => {
    const ctx = c.get("ctx")
    if (ctx.role === "client") throw forbidden("Pídele a tu entrenador que actualice tus datos.")
    const row = await getAccessibleClient(deps, ctx, c.req.param("userId"))
    const input = await body(
      c,
      z
        .object({
          status: z.enum(["active", "inactive"]).optional(),
          endsAt: zDay.nullable().optional(),
          membershipEndsAt: zDay.nullable().optional(),
          trainerId: z.string().nullable().optional(),
          nutritionistId: z.string().nullable().optional(),
          goal: z.string().trim().max(500).nullable().optional(),
          heightCm: z.number().min(50).max(260).nullable().optional(),
          birthDate: zDay.nullable().optional(),
          sex: z.enum(["f", "m", "x"]).nullable().optional(),
          notes: z.string().max(4000).nullable().optional(),
        })
        .strict(),
    )
    // La ficha se edita en PATCH /clients/:userId/profile (§13): estos cuatro campos se retiran de aquí.
    if (
      input.goal !== undefined ||
      input.heightCm !== undefined ||
      input.birthDate !== undefined ||
      input.sex !== undefined
    )
      c.header("Deprecation", "true")
    const managerOnly = ["status", "endsAt", "membershipEndsAt", "trainerId", "nutritionistId"] as const
    if (!isManager(ctx.role) && managerOnly.some((k) => input[k] !== undefined))
      throw forbidden("Solo el dueño o un administrador cambia el estado o la asignación.")

    for (const [field, roles] of [
      ["trainerId", CAN_TRAIN],
      ["nutritionistId", CAN_NUTRI],
    ] as const) {
      const staffId = input[field]
      if (!staffId) continue
      const [m] = await deps.db
        .select({ role: memberships.role })
        .from(memberships)
        .where(and(eq(memberships.orgId, ctx.org.id), eq(memberships.userId, staffId)))
      if (!m || !roles.includes(m.role))
        throw invalid(
          field === "trainerId" ? "Elige un entrenador del equipo." : "Elige un nutricionista del equipo.",
          [{ path: field, message: "No es parte del equipo con ese rol" }],
        )
    }

    const patch: Partial<typeof clients.$inferInsert> = {}
    for (const k of Object.keys(input) as (keyof typeof input)[]) {
      if (input[k] !== undefined) (patch as Record<string, unknown>)[k] = input[k]
    }
    if (input.status === "active" && input.endsAt === undefined) patch.endsAt = null
    if (input.status === "active") patch.pausedAt = null
    if (input.status === "inactive" && row.status !== "inactive") patch.pausedAt = new Date()
    // Lo del cuerpo y el objetivo van también a la ficha de la persona (D9); `goal` es texto libre → `goalDetail`.
    const profilePatch: Parameters<typeof patchProfile>[2] = {}
    if (input.goal !== undefined) profilePatch.goalDetail = input.goal
    if (input.heightCm !== undefined) profilePatch.heightCm = input.heightCm
    if (input.birthDate !== undefined) profilePatch.birthDate = input.birthDate
    if (input.sex !== undefined) profilePatch.sex = input.sex
    if (Object.keys(profilePatch).length)
      await patchProfile(deps.db, row.userId, profilePatch, { userId: ctx.user.id, source: "profesional" })
    if (input.trainerId !== undefined)
      await recordAssignment(deps.db, ctx.org.id, row.userId, "training", input.trainerId)
    if (input.nutritionistId !== undefined)
      await recordAssignment(deps.db, ctx.org.id, row.userId, "nutrition", input.nutritionistId)
    const [updated] = Object.keys(patch).length
      ? await deps.db
          .update(clients)
          .set(patch)
          .where(and(eq(clients.orgId, ctx.org.id), eq(clients.userId, row.userId)))
          .returning()
      : [row]
    const next = updated ?? row
    // Termina la relación (§9.5): si llegó desde el catálogo y tiene su espacio personal en pausa, vuelve a él.
    if (input.status === "inactive" && row.status !== "inactive")
      await returnToPersonal(deps, row.userId, ctx.org).catch((err: Error) =>
        deps.log(`No se pudo devolver a ${row.userId} a su espacio personal: ${err.message}`),
      )
    // El cobro cuenta por uso (§10.1): reactivarlo no lo cuenta; su próximo pedido de hoy sí.
    forgetUseOf(ctx.org.id, next.userId)
    return c.json(await buildClientDetail(deps, ctx.org, next))
  })

  r.get("/dashboard", auth, org, async (c) => {
    // Se retira (§13): lo reemplazan /api/reports/overview (panel) y /api/ai/inbox (app).
    c.header("Deprecation", "true")
    const ctx = c.get("ctx")
    if (ctx.role === "client") throw forbidden()
    const today = todayInZone(ctx.org.timezone)
    const thisMonth = monthInZone(new Date(), ctx.org.timezone)
    const visible = await deps.db.select().from(clients).where(visibleClientsWhere(ctx))
    const visibleIds = visible.map((v) => v.userId)
    const activeRows = visible.filter((v) => isClientActive(v, today))

    const monthCount = async (month: string) => {
      if (visibleIds.length === 0) return 0
      const [x] = await deps.db
        .select({ n: count() })
        .from(clientActiveMonth)
        .where(
          and(
            eq(clientActiveMonth.orgId, ctx.org.id),
            eq(clientActiveMonth.month, month),
            inArray(clientActiveMonth.clientUserId, visibleIds),
          ),
        )
      return x?.n ?? 0
    }

    const pending = visibleIds.length
      ? await deps.db
          .select({ clientId: checkins.clientId, date: checkins.date, createdAt: checkins.createdAt })
          .from(checkins)
          .where(
            and(eq(checkins.orgId, ctx.org.id), inArray(checkins.clientId, visibleIds), isNull(checkins.reviewedAt)),
          )
      : []
    const [today_] = visibleIds.length
      ? await deps.db
          .select({ n: count() })
          .from(checkins)
          .where(and(eq(checkins.orgId, ctx.org.id), inArray(checkins.clientId, visibleIds), eq(checkins.date, today)))
      : [{ n: 0 }]

    const stats = await loadClientStats(
      deps,
      ctx.org,
      activeRows.map((a) => a.userId),
    )
    const avg = (xs: (number | null)[]) => {
      const vals = xs.filter((x): x is number => x !== null)
      return vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null
    }
    const allStats = [...stats.values()]

    const people = visibleIds.length
      ? await deps.db
          .select({ id: user.id, name: user.name, image: user.image })
          .from(user)
          .where(
            inArray(user.id, [
              ...new Set([
                ...visibleIds,
                ...visible.flatMap((v) => [v.trainerId, v.nutritionistId]).filter((x): x is string => !!x),
              ]),
            ]),
          )
      : []
    const nameOf = new Map(people.map((p) => [p.id, p.name]))
    const imageOf = new Map(people.map((p) => [p.id, p.image ?? null]))

    const attention: Dashboard["attention"] = []
    const daysSince = (d: Date | null) => (d ? Math.floor((Date.now() - d.getTime()) / 86400000) : null)
    const pendingByClient = new Map<string, number>()
    for (const p of pending) pendingByClient.set(p.clientId, (pendingByClient.get(p.clientId) ?? 0) + 1)
    for (const cl of activeRows) {
      const s = stats.get(cl.userId)
      const ref = { id: cl.userId, name: nameOf.get(cl.userId) ?? "", image: imageOf.get(cl.userId) ?? null }
      const trainerName = cl.trainerId ? (nameOf.get(cl.trainerId) ?? null) : null
      const nutriName = cl.nutritionistId ? (nameOf.get(cl.nutritionistId) ?? null) : trainerName
      if (s?.routine) {
        const since = s.lastWorkoutAt
          ? daysSince(s.lastWorkoutAt)
          : s.routine.startDate
            ? diffDays(s.routine.startDate, today)
            : null
        if (since !== null && since >= 7)
          attention.push({
            client: ref,
            kind: "no_workout",
            detail: s.lastWorkoutAt ? `No entrena hace ${since} días` : "Aún no empieza su rutina",
            staffName: trainerName,
          })
      }
      if (s?.diet) {
        const since = s.lastFoodLogDate
          ? diffDays(s.lastFoodLogDate, today)
          : s.diet.startDate
            ? diffDays(s.diet.startDate, today)
            : null
        if (since !== null && since >= 5)
          attention.push({
            client: ref,
            kind: "no_food_log",
            detail: s.lastFoodLogDate ? `No registra comidas hace ${since} días` : "Aún no registra comidas",
            staffName: nutriName,
          })
      }
      if (cl.membershipEndsAt && cl.membershipEndsAt >= today && cl.membershipEndsAt <= addDays(today, 7)) {
        const d = diffDays(today, cl.membershipEndsAt)
        attention.push({
          client: ref,
          kind: "membership_expiring",
          detail:
            d === 0
              ? "Su membresía vence hoy"
              : d === 1
                ? "Su membresía vence mañana"
                : `Su membresía vence en ${d} días`,
          staffName: trainerName,
        })
      }
      const pend = pendingByClient.get(cl.userId)
      if (pend)
        attention.push({
          client: ref,
          kind: "checkin_pending",
          detail: pend === 1 ? "Check-in sin revisar" : `${pend} check-ins sin revisar`,
          staffName: trainerName,
        })
    }

    const team = await deps.db
      .select({ role: memberships.role, n: count() })
      .from(memberships)
      .where(eq(memberships.orgId, ctx.org.id))
      .groupBy(memberships.role)
    const [inv] = await deps.db
      .select({ n: count() })
      .from(invitations)
      .where(
        and(
          eq(invitations.orgId, ctx.org.id),
          eq(invitations.status, "pending"),
          gt(invitations.expiresAt, new Date()),
        ),
      )

    const out: Dashboard = {
      activeClientsThisMonth: await monthCount(thisMonth),
      activeClientsPrevMonth: await monthCount(addMonths(thisMonth, -1)),
      pendingCheckins: pending.length,
      checkinsToday: today_?.n ?? 0,
      workoutCompliance: avg(allStats.map((s) => workoutCompliance(s))),
      dietCompliance: avg(allStats.map((s) => dietCompliance(s, today))),
      attention,
      team: {
        trainers: team.find((t) => t.role === "trainer")?.n ?? 0,
        nutritionists: team.find((t) => t.role === "nutritionist")?.n ?? 0,
        pendingInvitations: inv?.n ?? 0,
      },
    }
    return c.json(out)
  })

  r.get("/billing/usage", auth, org, async (c) => {
    // Se retira (§13): lo reemplaza /api/billing/summary.
    c.header("Deprecation", "true")
    const ctx = c.get("ctx")
    requireRole(ctx, ["owner", "admin"], "Solo el dueño o un administrador ve el uso.")
    const { months } = query(c, z.object({ months: z.coerce.number().int().min(1).max(36).optional().default(6) }))
    const thisMonth = monthInZone(new Date(), ctx.org.timezone)
    const list = Array.from({ length: months }, (_, i) => addMonths(thisMonth, -(months - 1 - i)))
    const rows = await deps.db
      .select({ month: clientActiveMonth.month, n: count() })
      .from(clientActiveMonth)
      .where(and(eq(clientActiveMonth.orgId, ctx.org.id), inArray(clientActiveMonth.month, list)))
      .groupBy(clientActiveMonth.month)
    const byMonth = new Map(rows.map((x) => [x.month, x.n]))
    return c.json(list.map((month) => ({ month, activeClients: byMonth.get(month) ?? 0 })))
  })

  return r
}
