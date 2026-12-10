import { clients, invitations, memberships, orgs, type Role, todayInZone, user } from "@easygym/db"
import type { Invitation, PublicInvitation, TeamMember } from "@easygym/shared/api-types"
import { and, eq, gt, inArray, ne, or, sql } from "drizzle-orm"
import { Hono } from "hono"
import { z } from "zod"
import type { Deps } from "../deps"
import { isClientActive } from "../lib/access"
import { avatarKeyOf } from "../lib/avatar"
import { type AppEnv, isManager, type OrgCtx, requireAuth, requireOrg, requireRole } from "../lib/context"
import { body, conflict, forbidden, notFound } from "../lib/http"
import { brandOf, iso, orgOut, personOut } from "../lib/serialize"
import { orgMailBrand } from "../mail/brand"
import { invitationMail } from "../mail/templates"
import { markActiveMonth } from "../services/active-clients"

const INVITE_DAYS = 7
const ROLE_NAMES: Record<Role, string> = {
  owner: "dueño",
  admin: "administrador",
  trainer: "entrenador",
  nutritionist: "nutricionista",
  client: "cliente",
}

type InvitationRow = typeof invitations.$inferSelect

function statusOf(inv: InvitationRow, now = new Date()): PublicInvitation["status"] {
  if (inv.status === "pending" && inv.expiresAt.getTime() < now.getTime()) return "expired"
  return inv.status
}

function canInvite(role: Role, target: Role) {
  if (role === "owner") return true
  if (role === "admin") return target !== "owner"
  if (role === "trainer" || role === "nutritionist") return target === "client"
  return false
}

/** Quién puede figurar como entrenador o nutricionista asignado. */
export const CAN_TRAIN: Role[] = ["trainer", "owner", "admin"]
export const CAN_NUTRI: Role[] = ["nutritionist", "owner", "admin"]

async function invitationOut(deps: Deps, ctx: Pick<OrgCtx, "org">, rows: InvitationRow[]): Promise<Invitation[]> {
  const ids = [...new Set(rows.map((r) => r.invitedBy))]
  const people = ids.length
    ? await deps.db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ids))
    : []
  const names = new Map(people.map((p) => [p.id, p.name]))
  return rows.map((r) => ({
    id: r.id,
    email: r.email,
    role: r.role,
    status: statusOf(r),
    expiresAt: iso(r.expiresAt, ctx.org.timezone) as string,
    invitedBy: { id: r.invitedBy, name: names.get(r.invitedBy) ?? "" },
  }))
}

/** La foto pública de quien invita: la subida aquí pasa por la ruta de la invitación; otra URL (p. ej. de
 *  Google) ya es pública tal cual. */
function inviterImage(deps: Deps, invitationId: string, image: string | null): string | null {
  if (!image) return null
  const key = avatarKeyOf(image)
  if (key)
    return `${deps.config.publicUrl}/api/public/invitations/${invitationId}/foto?v=${key.split("/").pop()?.slice(0, -4)}`
  return /^https:\/\//.test(image) ? image : null
}

export function teamRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  const auth = requireAuth(deps)
  const org = requireOrg(deps)

  // Pública: quien abre el enlace aún no tiene cuenta. Mientras la invitación siga pendiente muestra
  // también quién invita (nombre y foto); aceptada, vencida o cancelada ya no dice nada de esa persona.
  r.get("/public/invitations/:id", async (c) => {
    const [row] = await deps.db
      .select({ inv: invitations, org: orgs, inviter: { name: user.name, image: user.image } })
      .from(invitations)
      .innerJoin(orgs, eq(orgs.id, invitations.orgId))
      .leftJoin(user, eq(user.id, invitations.invitedBy))
      .where(eq(invitations.id, c.req.param("id")))
    if (!row) throw notFound("No encontramos la invitación.")
    const status = statusOf(row.inv)
    const out: PublicInvitation = {
      id: row.inv.id,
      email: row.inv.email,
      role: row.inv.role,
      status,
      expiresAt: iso(row.inv.expiresAt, row.org.timezone) as string,
      org: { name: row.org.name, kind: row.org.kind, brand: brandOf(row.org, deps.config) },
    }
    if (status === "pending" && row.inviter) {
      out.invitedBy = { name: row.inviter.name, image: inviterImage(deps, row.inv.id, row.inviter.image) }
    }
    return c.json(out)
  })

  // La foto de quien invita, sin sesión: solo mientras esa invitación siga pendiente. No abre
  // /api/avatars: sirve únicamente la foto de quien firmó esta invitación.
  r.get("/public/invitations/:id/foto", async (c) => {
    const [row] = await deps.db
      .select({ inv: invitations, image: user.image })
      .from(invitations)
      .innerJoin(user, eq(user.id, invitations.invitedBy))
      .where(eq(invitations.id, c.req.param("id")))
    const key = row && statusOf(row.inv) === "pending" ? avatarKeyOf(row.image) : null
    const data = key ? await deps.storage.get(key) : null
    if (!data) throw notFound("No encontramos la foto.")
    return c.body(data as Uint8Array<ArrayBuffer>, 200, {
      "content-type": "image/jpeg",
      // Corta: al aceptarse, vencer o cancelarse la invitación deja de verse.
      "cache-control": "private, max-age=300",
    })
  })

  r.post("/invitations", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const input = await body(
      c,
      z.object({
        email: z.string().trim().toLowerCase().pipe(z.email("Correo no válido")),
        role: z.enum(["owner", "admin", "trainer", "nutritionist", "client"]),
      }),
    )
    if (!canInvite(ctx.role, input.role))
      throw forbidden(
        ctx.role === "client" ? "No puedes invitar personas." : `No puedes invitar a un ${ROLE_NAMES[input.role]}.`,
      )
    // ¿Ya es parte? (un cliente inactivo sí se puede volver a invitar)
    const [existing] = await deps.db
      .select({ role: memberships.role, client: clients })
      .from(memberships)
      .innerJoin(user, eq(user.id, memberships.userId))
      .leftJoin(clients, and(eq(clients.orgId, memberships.orgId), eq(clients.userId, memberships.userId)))
      .where(and(eq(memberships.orgId, ctx.org.id), sql`lower(${user.email}) = ${input.email}`))
    if (existing) {
      const inactiveClient =
        existing.role === "client" &&
        input.role === "client" &&
        existing.client &&
        !isClientActive(existing.client, todayInZone(ctx.org.timezone))
      if (!inactiveClient) throw conflict("Esa persona ya es parte de la organización.")
    }
    const invitation = await deps.db.transaction(async (tx) => {
      await tx
        .update(invitations)
        .set({ status: "canceled" })
        .where(
          and(eq(invitations.orgId, ctx.org.id), eq(invitations.email, input.email), eq(invitations.status, "pending")),
        )
      const [row] = await tx
        .insert(invitations)
        .values({
          orgId: ctx.org.id,
          email: input.email,
          role: input.role,
          invitedBy: ctx.user.id,
          expiresAt: new Date(Date.now() + INVITE_DAYS * 86400000),
        })
        .returning()
      return row as InvitationRow
    })
    const link = `${deps.config.webOrigin}/invitacion/${invitation.id}`
    await deps.mailer.send(
      invitationMail({
        to: input.email,
        brand: orgMailBrand(ctx.org, deps.config),
        inviterName: ctx.user.name,
        orgName: ctx.org.name,
        roleName: ROLE_NAMES[input.role],
        link,
        days: INVITE_DAYS,
      }),
    )
    const [out] = await invitationOut(deps, ctx, [invitation])
    return c.json({ invitation: out, link: deps.config.production ? null : link }, 201)
  })

  r.get("/invitations", auth, org, async (c) => {
    const ctx = c.get("ctx")
    if (ctx.role === "client") throw forbidden()
    const rows = await deps.db
      .select()
      .from(invitations)
      .where(
        and(
          eq(invitations.orgId, ctx.org.id),
          eq(invitations.status, "pending"),
          gt(invitations.expiresAt, new Date()),
          isManager(ctx.role) ? undefined : eq(invitations.invitedBy, ctx.user.id),
        ),
      )
      .orderBy(invitations.createdAt)
    return c.json(await invitationOut(deps, ctx, rows))
  })

  r.delete("/invitations/:id", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const [inv] = await deps.db
      .select()
      .from(invitations)
      .where(and(eq(invitations.id, c.req.param("id")), eq(invitations.orgId, ctx.org.id)))
    if (!inv) throw notFound("No encontramos la invitación.")
    if (!isManager(ctx.role) && inv.invitedBy !== ctx.user.id) throw forbidden()
    await deps.db.update(invitations).set({ status: "canceled" }).where(eq(invitations.id, inv.id))
    return c.body(null, 204)
  })

  r.post("/invitations/:id/accept", auth, async (c) => {
    const u = c.get("user")
    const [row] = await deps.db
      .select({ inv: invitations, org: orgs })
      .from(invitations)
      .innerJoin(orgs, eq(orgs.id, invitations.orgId))
      .where(eq(invitations.id, c.req.param("id")))
    if (!row) throw notFound("No encontramos la invitación.")
    const { inv, org: o } = row
    if (inv.email.toLowerCase() !== u.email.toLowerCase())
      throw forbidden(`Esta invitación es para ${inv.email}. Entra con ese correo.`)
    const status = statusOf(inv)
    if (status === "expired") throw conflict("La invitación venció. Pide una nueva.")
    if (status !== "pending") throw conflict("Esta invitación ya no está disponible.")

    const [inviter] = await deps.db
      .select({ role: memberships.role })
      .from(memberships)
      .where(and(eq(memberships.orgId, o.id), eq(memberships.userId, inv.invitedBy)))

    await deps.db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(memberships)
        .where(and(eq(memberships.orgId, o.id), eq(memberships.userId, u.id)))
      if (current && !(current.role === "client" && inv.role === "client")) {
        throw conflict("Ya eres parte de esta organización.")
      }
      if (!current) await tx.insert(memberships).values({ orgId: o.id, userId: u.id, role: inv.role })
      if (inv.role === "client") {
        const assign = {
          trainerId: inviter?.role === "trainer" ? inv.invitedBy : undefined,
          nutritionistId: inviter?.role === "nutritionist" ? inv.invitedBy : undefined,
        }
        await tx
          .insert(clients)
          .values({ orgId: o.id, userId: u.id, status: "active", ...assign })
          .onConflictDoUpdate({
            target: [clients.orgId, clients.userId],
            set: { status: "active", endsAt: null, ...assign },
          })
      }
      await tx.update(invitations).set({ status: "accepted", acceptedAt: new Date() }).where(eq(invitations.id, inv.id))
    })
    if (inv.role === "client") await markActiveMonth(deps.db, o.id, u.id, o.timezone)
    return c.json({ org: orgOut(o, deps.config), role: inv.role })
  })

  r.get("/team", auth, org, async (c) => {
    const ctx = c.get("ctx")
    if (ctx.role === "client") throw forbidden()
    const rows = await deps.db
      .select({ user, role: memberships.role })
      .from(memberships)
      .innerJoin(user, eq(user.id, memberships.userId))
      .where(and(eq(memberships.orgId, ctx.org.id), ne(memberships.role, "client")))
      .orderBy(memberships.createdAt)
    const counts = await deps.db
      .select({ staffId: sql<string>`s.staff_id`, n: sql<number>`count(distinct s.user_id)`.mapWith(Number) })
      .from(
        sql`(select ${clients.trainerId} as staff_id, ${clients.userId} as user_id from ${clients} where ${clients.orgId} = ${ctx.org.id}
             union all
             select ${clients.nutritionistId}, ${clients.userId} from ${clients} where ${clients.orgId} = ${ctx.org.id}) as s`,
      )
      .groupBy(sql`s.staff_id`)
    const byStaff = new Map(counts.map((x) => [x.staffId, x.n]))
    const out: TeamMember[] = rows.map((m) => ({
      person: personOut(m.user),
      role: m.role,
      clientsCount: byStaff.get(m.user.id) ?? 0,
    }))
    return c.json(out)
  })

  r.patch("/team/:userId", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireRole(ctx, ["owner", "admin"], "Solo el dueño o un administrador cambia roles.")
    const input = await body(c, z.object({ role: z.enum(["owner", "admin", "trainer", "nutritionist"]) }))
    const target = await staffMember(deps, ctx, c.req.param("userId"))
    if (target.role === "owner") throw forbidden("No se puede cambiar el rol del dueño.")
    if (input.role === "owner") {
      // Pasar la organización: solo el dueño; quien la pasa queda como administrador.
      if (ctx.role !== "owner") throw forbidden("Solo el dueño puede pasar la organización a otra persona.")
      await deps.db.transaction(async (tx) => {
        await tx
          .update(memberships)
          .set({ role: "owner" })
          .where(and(eq(memberships.orgId, ctx.org.id), eq(memberships.userId, target.userId)))
        await tx
          .update(memberships)
          .set({ role: "admin" })
          .where(and(eq(memberships.orgId, ctx.org.id), eq(memberships.userId, ctx.user.id)))
      })
      return c.json({ ok: true })
    }
    await deps.db.transaction(async (tx) => {
      await tx
        .update(memberships)
        .set({ role: input.role })
        .where(and(eq(memberships.orgId, ctx.org.id), eq(memberships.userId, target.userId)))
      if (!CAN_TRAIN.includes(input.role))
        await tx
          .update(clients)
          .set({ trainerId: null })
          .where(and(eq(clients.orgId, ctx.org.id), eq(clients.trainerId, target.userId)))
      if (!CAN_NUTRI.includes(input.role))
        await tx
          .update(clients)
          .set({ nutritionistId: null })
          .where(and(eq(clients.orgId, ctx.org.id), eq(clients.nutritionistId, target.userId)))
    })
    return c.json({ ok: true })
  })

  r.delete("/team/:userId", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireRole(ctx, ["owner", "admin"], "Solo el dueño o un administrador quita miembros.")
    const target = await staffMember(deps, ctx, c.req.param("userId"))
    if (target.role === "owner") throw forbidden("No se puede quitar al dueño.")
    await deps.db.transaction(async (tx) => {
      await tx
        .update(clients)
        .set({ trainerId: null })
        .where(and(eq(clients.orgId, ctx.org.id), eq(clients.trainerId, target.userId)))
      await tx
        .update(clients)
        .set({ nutritionistId: null })
        .where(and(eq(clients.orgId, ctx.org.id), eq(clients.nutritionistId, target.userId)))
      await tx.delete(memberships).where(and(eq(memberships.orgId, ctx.org.id), eq(memberships.userId, target.userId)))
    })
    return c.body(null, 204)
  })

  return r
}

async function staffMember(deps: Deps, ctx: OrgCtx, userId: string) {
  const [m] = await deps.db
    .select()
    .from(memberships)
    .where(and(eq(memberships.orgId, ctx.org.id), eq(memberships.userId, userId), or(ne(memberships.role, "client"))))
  if (!m) throw notFound("No encontramos a esa persona en el equipo.")
  return m
}
