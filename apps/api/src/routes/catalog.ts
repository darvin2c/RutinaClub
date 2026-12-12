/**
 * Catálogo de profesionales, contratar y reseñas (docs/API-IA.md §9). Buscar y ver perfiles es para cualquier
 * usuario con sesión; decidir solicitudes es del profesional en su espacio (🏢); revisar reseñas, del staff.
 */
import { DEFAULT_TZ, hireRequests, JOINTS, proProfiles, user } from "@easygym/db"

import { eq } from "drizzle-orm"
import { Hono } from "hono"
import { z } from "zod"
import type { Deps } from "../deps"
import { type AppEnv, type OrgCtx, requireAuth, requireOrg } from "../lib/context"
import { body, forbidden, notFound, query } from "../lib/http"
import { decodeCursor, encodeCursor, offsetCursor, setNextCursor, zLimit } from "../lib/page"
import { buildClientDetail, getClientRow } from "../services/clients"
import {
  acceptHireRequest,
  cancelHireRequest,
  canSeeHire,
  createHireRequest,
  hireMessages,
  hireRequestsOut,
  leaveOrg,
  myHireRequests,
  orgHireRequests,
  postHireMessage,
  rejectHireRequest,
} from "../services/hire"
import {
  listedProfiles,
  profileOut,
  publishedReviews,
  saveProfile,
  searchProfessionals,
} from "../services/pro-profiles"
import { orgRow } from "../services/proposals"
import { adminReviews, decideReview, replyReview, reportReview, reviewable, writeReview } from "../services/reviews"

const GOALS = ["bajar_grasa", "ganar_musculo", "rehabilitacion", "rendimiento"] as const
const TAGS = ["responde_rapido", "explica_bien", "planes_a_medida", "me_motiva"] as const
const HIRE_STATUSES = ["pending", "accepted", "rejected", "canceled", "expired"] as const
const tz = DEFAULT_TZ

const profileInput = z.object({
  visible: z.boolean(),
  displayName: z.string().trim().min(2).max(60),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Usa un color como #ff5a1f"),
  disciplines: z
    .array(z.enum(["training", "nutrition"]))
    .min(1)
    .max(2),
  title: z
    .string()
    .trim()
    .max(40, "Tu oficio, en 40 caracteres como máximo.")
    .nullable()
    .optional()
    .transform((v) => (v === undefined ? undefined : v || null)),
  headline: z.string().trim().max(120),
  bio: z.string().trim().max(600),
  specialties: z.array(z.string().trim().min(2).max(40)).max(12),
  goals: z.array(z.enum(GOALS)).max(4),
  modality: z
    .array(z.enum(["presencial", "online"]))
    .min(1)
    .max(2),
  districts: z.array(z.string().trim().min(2).max(60)).max(10),
  languages: z.array(z.string().trim().min(2).max(30)).max(5),
  acceptsClients: z.boolean(),
  hireOrgId: z.string().min(1),
})

export function catalogRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  const auth = requireAuth(deps)
  const org = requireOrg(deps)

  // ─── Perfil propio ─────────────────────────────────────────────────────────────────────────

  r.get("/me/pro-profile", auth, async (c) => {
    const [row] = await deps.db
      .select()
      .from(proProfiles)
      .where(eq(proProfiles.userId, c.get("user").id))
    return c.json(row ? await profileOut(deps, row, tz) : null)
  })

  r.put("/me/pro-profile", auth, async (c) => {
    const input = await body(c, profileInput)
    const row = await saveProfile(deps, c.get("user").id, input)
    return c.json(await profileOut(deps, row, tz))
  })

  // ─── Buscar ────────────────────────────────────────────────────────────────────────────────

  r.get("/catalog/professionals", auth, async (c) => {
    const q = query(
      c,
      z.object({
        q: z.string().trim().max(80).optional(),
        goal: z.enum(GOALS).optional(),
        specialty: z.string().trim().max(40).optional(),
        discipline: z.enum(["training", "nutrition"]).optional(),
        modality: z.enum(["presencial", "online"]).optional(),
        district: z.string().trim().max(60).optional(),
        minRating: z.coerce.number().min(1).max(5).optional(),
        joint: z.enum(JOINTS).optional(),
        near: z.string().trim().max(60).optional(),
        limit: zLimit(20, 50),
        cursor: z.string().optional(),
      }),
    )
    const offset = decodeCursor(q.cursor, offsetCursor)?.o ?? 0
    const out = await searchProfessionals(deps, q, tz, { offset, limit: q.limit })
    setNextCursor(c, out.next === null ? null : encodeCursor({ o: out.next }))
    return c.json(out.items)
  })

  /** Un perfil y sus 3 reseñas últimas. Uno oculto solo lo ve su dueño. */
  r.get("/catalog/professionals/:userId", auth, async (c) => {
    const id = c.req.param("userId")
    const [row] = await deps.db.select().from(proProfiles).where(eq(proProfiles.userId, id))
    const listed = row && (row.userId === c.get("user").id || row.visible)
    if (!row || !listed) throw notFound("No encontramos a ese profesional.")
    const recent = await publishedReviews(deps, id, tz, { offset: 0, limit: 3 })
    return c.json({ ...(await profileOut(deps, row, tz)), reviews: recent.items })
  })

  r.get("/catalog/professionals/:userId/reviews", auth, async (c) => {
    const q = query(c, z.object({ limit: zLimit(20, 50), cursor: z.string().optional() }))
    const offset = decodeCursor(q.cursor, offsetCursor)?.o ?? 0
    const out = await publishedReviews(deps, c.req.param("userId"), tz, { offset, limit: q.limit })
    setNextCursor(c, out.next === null ? null : encodeCursor({ o: out.next }))
    return c.json(out.items)
  })

  // ─── Contratar ─────────────────────────────────────────────────────────────────────────────

  r.post("/catalog/professionals/:userId/requests", auth, async (c) => {
    const input = await body(
      c,
      z.object({
        message: z.string().trim().max(500).default(""),
        shareHistory: z.boolean().default(true),
        searchedFor: z
          .object({
            goal: z.string().max(40).optional(),
            joint: z.string().max(20).optional(),
            district: z.string().max(60).optional(),
          })
          .nullable()
          .optional(),
        aiRecommended: z.boolean().optional(),
      }),
    )
    const id = c.req.param("userId")
    const listed = (await listedProfiles(deps)).find((p) => p.row.userId === id)
    const [any] = listed ? [listed.row] : await deps.db.select().from(proProfiles).where(eq(proProfiles.userId, id))
    if (!any) throw notFound("No encontramos a ese profesional.")
    const row = await createHireRequest(deps, c.get("user"), any, input)
    return c.json((await hireRequestsOut(deps, [row], tz))[0], 201)
  })

  r.get("/me/hire-requests", auth, async (c) => {
    return c.json(await hireRequestsOut(deps, await myHireRequests(deps, c.get("user").id), tz))
  })

  r.post("/me/hire-requests/:id/cancel", auth, async (c) => {
    const row = await cancelHireRequest(deps, c.get("user").id, c.req.param("id"))
    return c.json((await hireRequestsOut(deps, [row], tz))[0])
  })

  r.get("/hire-requests", auth, org, async (c) => {
    const ctx = c.get("ctx")
    if (ctx.role === "client") throw forbidden()
    const q = query(c, z.object({ status: z.enum(HIRE_STATUSES).optional() }))
    const rows = await orgHireRequests(
      deps,
      { userId: ctx.user.id, orgId: ctx.org.id, role: ctx.role },
      q.status ?? null,
    )
    return c.json(await hireRequestsOut(deps, rows, ctx.org.timezone))
  })

  r.get("/hire-requests/:id", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const [row] = await deps.db
      .select()
      .from(hireRequests)
      .where(eq(hireRequests.id, c.req.param("id")))
    if (!row || !canSeeHire(row, { userId: ctx.user.id, orgId: ctx.org.id, role: ctx.role }))
      throw notFound("No encontramos esa solicitud.")
    return c.json((await hireRequestsOut(deps, [row], ctx.org.timezone))[0])
  })

  // Hilo corto mientras está pendiente: el profesional (o quien ve la solicitud) en su espacio…
  async function seenInOrg(ctx: OrgCtx, id: string) {
    const [row] = await deps.db.select().from(hireRequests).where(eq(hireRequests.id, id))
    if (!row || !canSeeHire(row, { userId: ctx.user.id, orgId: ctx.org.id, role: ctx.role }))
      throw notFound("No encontramos esa solicitud.")
    return row
  }
  r.get("/hire-requests/:id/messages", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const row = await seenInOrg(ctx, c.req.param("id"))
    return c.json(await hireMessages(deps, row, ctx.user.id, ctx.org.timezone))
  })
  r.post("/hire-requests/:id/messages", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const row = await seenInOrg(ctx, c.req.param("id"))
    if (row.toUserId !== ctx.user.id) throw forbidden("Solo la persona a quien va la solicitud le responde.")
    const input = await body(c, z.object({ body: z.string().trim().min(1).max(1000) }))
    return c.json(await postHireMessage(deps, row, ctx.user, input.body, ctx.org.timezone), 201)
  })
  // …y quien la pidió, sin 🏢.
  async function mine(userId: string, id: string) {
    const [row] = await deps.db.select().from(hireRequests).where(eq(hireRequests.id, id))
    if (!row || row.fromUserId !== userId) throw notFound("No encontramos esa solicitud.")
    return row
  }
  r.get("/me/hire-requests/:id/messages", auth, async (c) => {
    const u = c.get("user")
    return c.json(await hireMessages(deps, await mine(u.id, c.req.param("id")), u.id, tz))
  })
  r.post("/me/hire-requests/:id/messages", auth, async (c) => {
    const u = c.get("user")
    const row = await mine(u.id, c.req.param("id"))
    const input = await body(c, z.object({ body: z.string().trim().min(1).max(1000) }))
    return c.json(await postHireMessage(deps, row, u, input.body, tz), 201)
  })

  r.post("/hire-requests/:id/accept", auth, org, async (c) => {
    const ctx = c.get("ctx")
    if (ctx.role === "client") throw forbidden()
    const o = await orgRow(deps, ctx.org.id)
    const { request } = await acceptHireRequest(deps, o, ctx.user, c.req.param("id"))
    const client = await getClientRow(deps, o.id, request.fromUserId)
    if (!client) throw notFound("No encontramos al cliente.")
    return c.json({ client: await buildClientDetail(deps, o, client) })
  })

  r.post("/hire-requests/:id/reject", auth, org, async (c) => {
    const ctx = c.get("ctx")
    if (ctx.role === "client") throw forbidden()
    const input = await body(c, z.object({ reason: z.string().trim().max(300).optional() }))
    const row = await rejectHireRequest(
      deps,
      await orgRow(deps, ctx.org.id),
      ctx.user,
      c.req.param("id"),
      input.reason || null,
    )
    return c.json((await hireRequestsOut(deps, [row], ctx.org.timezone))[0])
  })

  r.post("/me/leave", auth, async (c) => {
    const input = await body(c, z.object({ orgId: z.string().min(1) }))
    return c.json(await leaveOrg(deps, c.get("user").id, input.orgId))
  })

  // ─── Reseñas ───────────────────────────────────────────────────────────────────────────────

  r.get("/me/reviewable", auth, async (c) => {
    return c.json(await reviewable(deps, c.get("user").id, tz))
  })

  r.post("/catalog/professionals/:userId/reviews", auth, async (c) => {
    const input = await body(
      c,
      z.object({
        stars: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
        tags: z.array(z.enum(TAGS)).max(4).default([]),
        comment: z.string().trim().max(600).optional(),
      }),
    )
    return c.json(await writeReview(deps, c.get("user"), c.req.param("userId"), input, tz))
  })

  r.post("/reviews/:id/reply", auth, async (c) => {
    const input = await body(c, z.object({ text: z.string().trim().min(1).max(400) }))
    return c.json(await replyReview(deps, c.get("user").id, c.req.param("id"), input.text, tz))
  })

  r.post("/reviews/:id/report", auth, async (c) => {
    const input = await body(
      c,
      z.object({ reason: z.enum(["ofensiva", "falsa", "otra"]), note: z.string().trim().max(300).optional() }),
    )
    await reportReview(deps, c.get("user").id, c.req.param("id"), input)
    return c.body(null, 202)
  })

  // ─── Revisión de la plataforma (`user.platformRole = "staff"`) ─────────────────────────────

  async function requireStaff(userId: string) {
    const [u] = await deps.db.select({ role: user.platformRole }).from(user).where(eq(user.id, userId))
    if (u?.role !== "staff") throw forbidden("Esto es del equipo de Rutina Club.")
  }

  r.get("/admin/reviews", auth, async (c) => {
    await requireStaff(c.get("user").id)
    const q = query(
      c,
      z.object({
        status: z.enum(["published", "held", "removed"]).default("held"),
        limit: zLimit(30, 100),
        cursor: z.string().optional(),
      }),
    )
    const offset = decodeCursor(q.cursor, offsetCursor)?.o ?? 0
    const out = await adminReviews(deps, q.status, tz, { offset, limit: q.limit })
    setNextCursor(c, out.next === null ? null : encodeCursor({ o: out.next }))
    return c.json(out.items)
  })

  r.post("/admin/reviews/:id/decide", auth, async (c) => {
    await requireStaff(c.get("user").id)
    const input = await body(
      c,
      z.object({ status: z.enum(["published", "removed"]), note: z.string().trim().min(1).max(300) }),
    )
    return c.json(await decideReview(deps, c.get("user"), c.req.param("id"), input, tz))
  })

  return r
}
