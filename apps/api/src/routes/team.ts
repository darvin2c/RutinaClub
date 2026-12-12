import { randomInt } from "node:crypto"
import {
  clients,
  DISCIPLINES,
  type Discipline,
  invitations,
  memberships,
  orgs,
  proProfiles,
  proStats,
  type Role,
  session,
  todayInZone,
  user,
} from "@easygym/db"
import type { Invitation, PublicInvitation, TeamMember } from "@easygym/shared/api-types"
import { and, desc, eq, gt, inArray, max, ne, or, sql } from "drizzle-orm"
import { Hono } from "hono"
import { z } from "zod"
import type { Deps } from "../deps"
import { isClientActive } from "../lib/access"
import { avatarKeyOf } from "../lib/avatar"
import { type AppEnv, isManager, type OrgCtx, requireAuth, requireOrg, requireRole } from "../lib/context"
import { body, conflict, forbidden, HttpError, notFound, parseWith } from "../lib/http"
import { limited } from "../lib/rate-limit"
import { brandOf, iso, orgOut, personOut } from "../lib/serialize"
import { orgMailBrand } from "../mail/brand"
import { invitationMail } from "../mail/templates"
import type { Mail } from "../mailer"
import { closeStaffAssignments, recordAssignment } from "../services/assignments"
import { pausePersonal, personalOrgOf } from "../services/hire"
import { forgetUseOf } from "../services/usage"
import { clientIp } from "./auth"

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

/** Disciplinas por defecto de quien entra al equipo. */
export function defaultDisciplines(role: Role): Discipline[] {
  if (role === "trainer") return ["training"]
  if (role === "nutritionist") return ["nutrition"]
  if (role === "owner" || role === "admin") return ["training", "nutrition"]
  return []
}

const CODE_ALPHABET = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
/** Código corto del enlace `/i/<code>` (sin caracteres que se confunden). */
export function newInviteCode(length = 8) {
  let out = ""
  for (let i = 0; i < length; i++) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]
  return out
}

/**
 * Manda el correo de una invitación ya guardada. Si el SMTP falla, la invitación queda (se puede reenviar) y
 * quien invita lo sabe: no se responde como si el correo hubiera salido.
 */
async function sendInvitation(deps: Deps, mail: Mail) {
  try {
    await deps.mailer.send(mail)
  } catch (err) {
    deps.log(`Correo de invitación a ${mail.to} no salió: ${(err as Error).message}`)
    throw new HttpError(
      "mail_failed",
      "Guardamos la invitación, pero el correo no salió. Prueba con «Reenviar» en unos minutos.",
    )
  }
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
    channel: r.channel,
    name: r.name,
    phone: r.phone,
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
  // Un código o un enlace de invitación no se adivina probando: tope por IP.
  const byCode = limited<AppEnv>([deps.authLimits.codeIp, (c) => clientIp(c, deps.config.clientIpHeader)])
  const org = requireOrg(deps)

  async function insertLinkInvitation(
    ctx: OrgCtx,
    input: { role: Role; name: string; phone?: string },
  ): Promise<InvitationRow> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const [row] = await deps.db
        .insert(invitations)
        .values({
          orgId: ctx.org.id,
          channel: "link",
          code: newInviteCode(),
          name: input.name,
          phone: input.phone || null,
          role: input.role,
          invitedBy: ctx.user.id,
          expiresAt: new Date(Date.now() + INVITE_DAYS * 86400000),
        })
        .onConflictDoNothing()
        .returning()
      if (row) return row
    }
    throw new Error("No se pudo generar un código de invitación único")
  }

  /** El enlace y el texto listo para WhatsApp (plantilla, no IA). */
  function linkOut(ctx: OrgCtx, inv: InvitationRow) {
    const link = `${deps.config.webOrigin}/i/${inv.code}`
    const first = (inv.name ?? "").split(" ")[0] || inv.name || ""
    const me = ctx.user.name.split(" ")[0] || ctx.user.name
    const what =
      inv.role === "client"
        ? "Te armé un espacio en Rutina Club para tus rutinas y tu dieta. Entra aquí y responde 7 preguntas cortas"
        : `Te invito a unirte al equipo de ${ctx.org.name} en Rutina Club como ${ROLE_NAMES[inv.role]}. Entra aquí`
    return { link, whatsappText: `Hola ${first}, soy ${me} de ${ctx.org.name}. ${what}: ${link}` }
  }

  /** Une a la persona al espacio de la invitación (por correo o por enlace). */
  async function acceptInvitation(inv: InvitationRow, o: typeof orgs.$inferSelect, u: { id: string }) {
    const status = statusOf(inv)
    if (status === "expired") throw new HttpError("conflict", "La invitación venció. Pide una nueva.")
    if (status !== "pending") throw conflict("Esta invitación ya no está disponible.")
    const [inviter] = await deps.db
      .select({ role: memberships.role, disciplines: memberships.disciplines })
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
      if (!current)
        await tx
          .insert(memberships)
          .values({ orgId: o.id, userId: u.id, role: inv.role, disciplines: defaultDisciplines(inv.role) })
      if (inv.role === "client") {
        // Quien invita queda a cargo si arma rutinas o dietas (un entrenador independiente, las dos).
        const d = inviter?.disciplines ?? []
        const trains =
          inviter?.role === "trainer" ||
          (inviter?.role !== "nutritionist" && d.includes("training") && o.kind === "trainer")
        const feeds =
          inviter?.role === "nutritionist" ||
          (inviter?.role !== "trainer" && d.includes("nutrition") && o.kind === "trainer")
        const assign = {
          trainerId: trains ? inv.invitedBy : undefined,
          nutritionistId: feeds ? inv.invitedBy : undefined,
        }
        await tx
          .insert(clients)
          .values({ orgId: o.id, userId: u.id, status: "active", origin: "invited", ...assign })
          .onConflictDoUpdate({
            target: [clients.orgId, clients.userId],
            set: { status: "active", endsAt: null, pausedAt: null, ...assign },
          })
        if (trains) await recordAssignment(tx, o.id, u.id, "training", inv.invitedBy)
        if (feeds) await recordAssignment(tx, o.id, u.id, "nutrition", inv.invitedBy)
        // Un usuario directo que pasa a entrenar con un profesional: su espacio personal se pausa y deja de contar
        // este mes, igual que al contratar por el catálogo (§9.5). Solo paga quien lo atiende.
        const personal = await personalOrgOf(tx, u.id)
        if (personal) await pausePersonal(tx, personal, u.id, deps.now())
      }
      // Una sola vez aunque dos personas abran el enlace a la vez: solo gana quien la toma pendiente.
      const [taken] = await tx
        .update(invitations)
        .set({ status: "accepted", acceptedAt: new Date() })
        .where(and(eq(invitations.id, inv.id), eq(invitations.status, "pending")))
        .returning({ id: invitations.id })
      if (!taken) throw conflict("Esta invitación ya no está disponible.")
    })
    // Aceptar no es usar (§10.1): cuenta desde su primer pedido en ese espacio.
    if (inv.role === "client") forgetUseOf(o.id, u.id)
    return { org: orgOut(o, deps.config), role: inv.role }
  }

  // Pública: quien abre el enlace aún no tiene cuenta. Mientras la invitación siga pendiente muestra
  // también quién invita (nombre y foto); aceptada, vencida o cancelada ya no dice nada de esa persona.
  const invitationRows = (where: ReturnType<typeof and>) =>
    deps.db
      .select({ inv: invitations, org: orgs, inviter: { name: user.name, image: user.image } })
      .from(invitations)
      .innerJoin(orgs, eq(orgs.id, invitations.orgId))
      .leftJoin(user, eq(user.id, invitations.invitedBy))
      .where(where)
      .orderBy(desc(invitations.createdAt))
  async function publicInvitation(where: ReturnType<typeof eq>) {
    const [row] = await invitationRows(where)
    if (!row) throw notFound("No encontramos la invitación.")
    return publicOut(row)
  }
  function publicOut(row: Awaited<ReturnType<typeof invitationRows>>[number]) {
    const status = statusOf(row.inv)
    const out: PublicInvitation = {
      id: row.inv.id,
      email: row.inv.email,
      name: row.inv.name,
      role: row.inv.role,
      status,
      expiresAt: iso(row.inv.expiresAt, row.org.timezone) as string,
      org: { name: row.org.name, kind: row.org.kind, brand: brandOf(row.org, deps.config) },
    }
    if (status === "pending" && row.inviter) {
      out.invitedBy = { name: row.inviter.name, image: inviterImage(deps, row.inv.id, row.inviter.image) }
    }
    return out
  }

  // Las invitaciones por correo que esperan a esta cuenta (para aceptarlas dentro de la app, sin abrir el correo).
  r.get("/me/invitations", auth, async (c) => {
    const u = c.get("user")
    const rows = await invitationRows(
      and(
        eq(invitations.channel, "email"),
        eq(invitations.status, "pending"),
        sql`lower(${invitations.email}) = ${u.email.toLowerCase()}`,
      ),
    )
    return c.json(rows.map(publicOut).filter((i) => i.status === "pending"))
  })

  r.get("/public/invitations/by-code/:code", byCode, async (c) =>
    c.json(await publicInvitation(eq(invitations.code, c.req.param("code")))),
  )
  r.get("/public/invitations/:id", byCode, async (c) =>
    c.json(await publicInvitation(eq(invitations.id, c.req.param("id")))),
  )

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
    const raw = await c.req.json().catch(() => null)
    if (raw && typeof raw === "object" && (raw as { channel?: unknown }).channel === "link") {
      const input = parseWith(
        z.object({
          channel: z.literal("link"),
          // admin y owner nunca por enlace: solo por correo.
          role: z.enum(["trainer", "nutritionist", "client"]),
          name: z.string().trim().min(1).max(120),
          phone: z
            .string()
            .trim()
            .max(30)
            .regex(/^\+?[0-9 ()-]*$/, "Solo números, espacios y +")
            .optional(),
        }),
        raw,
      )
      if (ctx.org.kind === "personal") throw forbidden("En tu espacio personal no se invita a nadie.")
      if (!canInvite(ctx.role, input.role))
        throw forbidden(
          ctx.role === "client" ? "No puedes invitar personas." : `No puedes invitar a un ${ROLE_NAMES[input.role]}.`,
        )
      const invitation = await insertLinkInvitation(ctx, input)
      const [out] = await invitationOut(deps, ctx, [invitation])
      return c.json({ invitation: out, ...linkOut(ctx, invitation) }, 201)
    }
    const input = parseWith(
      z.object({
        email: z.string().trim().toLowerCase().pipe(z.email("Correo no válido")),
        role: z.enum(["owner", "admin", "trainer", "nutritionist", "client"]),
      }),
      raw,
    )
    if (ctx.org.kind === "personal") throw forbidden("En tu espacio personal no se invita a nadie.")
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
    await sendInvitation(
      deps,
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

  r.post("/invitations/:id/accept", auth, byCode, async (c) => {
    const u = c.get("user")
    const [row] = await deps.db
      .select({ inv: invitations, org: orgs })
      .from(invitations)
      .innerJoin(orgs, eq(orgs.id, invitations.orgId))
      .where(eq(invitations.id, c.req.param("id")))
    if (!row) throw notFound("No encontramos la invitación.")
    if (row.inv.channel === "link") throw notFound("No encontramos la invitación.")
    if ((row.inv.email ?? "").toLowerCase() !== u.email.toLowerCase())
      throw forbidden(`Esta invitación es para ${row.inv.email}. Entra con ese correo.`)
    return c.json(await acceptInvitation(row.inv, row.org, u))
  })

  // Por enlace (WhatsApp): la acepta la primera cuenta que entra, una sola vez.
  r.post("/invitations/by-code/:code/accept", auth, byCode, async (c) => {
    const u = c.get("user")
    const [row] = await deps.db
      .select({ inv: invitations, org: orgs })
      .from(invitations)
      .innerJoin(orgs, eq(orgs.id, invitations.orgId))
      .where(and(eq(invitations.code, c.req.param("code")), eq(invitations.channel, "link")))
    if (!row) throw notFound("No encontramos la invitación.")
    return c.json({ ...(await acceptInvitation(row.inv, row.org, u)), profileQuestions: row.inv.role === "client" })
  })

  // Reenviar: nuevo código (o nuevo correo) y 7 días más.
  r.post("/invitations/:id/resend", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const [inv] = await deps.db
      .select()
      .from(invitations)
      .where(and(eq(invitations.id, c.req.param("id")), eq(invitations.orgId, ctx.org.id)))
    if (!inv || inv.status !== "pending") throw notFound("No encontramos la invitación.")
    if (!isManager(ctx.role) && inv.invitedBy !== ctx.user.id) throw forbidden()
    const expiresAt = new Date(Date.now() + INVITE_DAYS * 86400000)
    if (inv.channel === "link") {
      let updated: InvitationRow | undefined
      for (let attempt = 0; attempt < 5 && !updated; attempt++) {
        ;[updated] = await deps.db
          .update(invitations)
          .set({ code: newInviteCode(), expiresAt })
          .where(eq(invitations.id, inv.id))
          .returning()
          .catch(() => [undefined])
      }
      if (!updated) throw new Error("No se pudo generar un código de invitación único")
      const [out] = await invitationOut(deps, ctx, [updated])
      return c.json({ invitation: out, ...linkOut(ctx, updated) })
    }
    const [updated] = await deps.db.update(invitations).set({ expiresAt }).where(eq(invitations.id, inv.id)).returning()
    const link = `${deps.config.webOrigin}/invitacion/${inv.id}`
    await sendInvitation(
      deps,
      invitationMail({
        to: inv.email as string,
        brand: orgMailBrand(ctx.org, deps.config),
        inviterName: ctx.user.name,
        orgName: ctx.org.name,
        roleName: ROLE_NAMES[inv.role],
        link,
        days: INVITE_DAYS,
      }),
    )
    const [out] = await invitationOut(deps, ctx, [updated as InvitationRow])
    return c.json({ invitation: out, link: deps.config.production ? null : link })
  })

  r.get("/team", auth, org, async (c) => {
    const ctx = c.get("ctx")
    if (ctx.role === "client") throw forbidden()
    const rows = await deps.db
      .select({ user, role: memberships.role, disciplines: memberships.disciplines })
      .from(memberships)
      .innerJoin(user, eq(user.id, memberships.userId))
      .where(and(eq(memberships.orgId, ctx.org.id), ne(memberships.role, "client")))
      .orderBy(memberships.createdAt)
    const counts = await deps.db
      .select({ staffId: sql<string>`s.staff_id`, n: sql<number>`count(distinct s.user_id)`.mapWith(Number) })
      .from(
        // Solo clientes activos: el mismo número que muestra Reportes por profesional.
        sql`(select ${clients.trainerId} as staff_id, ${clients.userId} as user_id from ${clients} where ${clients.orgId} = ${ctx.org.id} and ${clients.status} = 'active'
             union all
             select ${clients.nutritionistId}, ${clients.userId} from ${clients} where ${clients.orgId} = ${ctx.org.id} and ${clients.status} = 'active') as s`,
      )
      .groupBy(sql`s.staff_id`)
    const byStaff = new Map(counts.map((x) => [x.staffId, x.n]))
    const ids = rows.map((m) => m.user.id)
    const profiles = ids.length
      ? await deps.db
          .select({
            userId: proProfiles.userId,
            visible: proProfiles.visible,
            title: proProfiles.title,
            rating: proStats.rating,
          })
          .from(proProfiles)
          .leftJoin(proStats, eq(proStats.userId, proProfiles.userId))
          .where(inArray(proProfiles.userId, ids))
      : []
    const byPro = new Map(profiles.map((p) => [p.userId, { visible: p.visible, rating: p.rating ?? null }]))
    const seen = ids.length
      ? await deps.db
          .select({ userId: session.userId, at: max(session.updatedAt) })
          .from(session)
          .where(inArray(session.userId, ids))
          .groupBy(session.userId)
      : []
    const lastSeen = new Map(seen.map((s) => [s.userId, s.at]))
    const out: TeamMember[] = rows.map((m) => ({
      person: personOut(m.user),
      role: m.role,
      clientsCount: byStaff.get(m.user.id) ?? 0,
      disciplines: m.disciplines,
      title: profiles.find((p) => p.userId === m.user.id)?.title ?? null,
      catalog: byPro.get(m.user.id) ?? null,
      lastActiveAt: iso(lastSeen.get(m.user.id), ctx.org.timezone),
    }))
    return c.json(out)
  })

  r.patch("/team/:userId", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireRole(ctx, ["owner", "admin"], "Solo el dueño o un administrador cambia roles.")
    const input = await body(
      c,
      z
        .object({
          role: z.enum(["owner", "admin", "trainer", "nutritionist"]).optional(),
          disciplines: z.array(z.enum(DISCIPLINES)).max(2).optional(),
        })
        .refine((x) => x.role !== undefined || x.disciplines !== undefined, "Indica el rol o las disciplinas."),
    )
    const target = await staffMember(deps, ctx, c.req.param("userId"))
    if (input.disciplines !== undefined) {
      await deps.db
        .update(memberships)
        .set({ disciplines: [...new Set(input.disciplines)] })
        .where(and(eq(memberships.orgId, ctx.org.id), eq(memberships.userId, target.userId)))
      if (input.role === undefined) return c.json({ ok: true })
    }
    if (input.role === undefined) return c.json({ ok: true })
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
    const role = input.role
    await deps.db.transaction(async (tx) => {
      await tx
        .update(memberships)
        .set({ role, ...(input.disciplines === undefined ? { disciplines: defaultDisciplines(role) } : {}) })
        .where(and(eq(memberships.orgId, ctx.org.id), eq(memberships.userId, target.userId)))
      if (!CAN_TRAIN.includes(role)) {
        await tx
          .update(clients)
          .set({ trainerId: null })
          .where(and(eq(clients.orgId, ctx.org.id), eq(clients.trainerId, target.userId)))
        await closeStaffAssignments(tx, ctx.org.id, target.userId, "training")
      }
      if (!CAN_NUTRI.includes(role)) {
        await tx
          .update(clients)
          .set({ nutritionistId: null })
          .where(and(eq(clients.orgId, ctx.org.id), eq(clients.nutritionistId, target.userId)))
        await closeStaffAssignments(tx, ctx.org.id, target.userId, "nutrition")
      }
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
      await closeStaffAssignments(tx, ctx.org.id, target.userId)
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
