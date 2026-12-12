import { type clients, memberships, orgs, type Role, user } from "@easygym/db"
import { and, eq } from "drizzle-orm"
import type { MiddlewareHandler } from "hono"
import type { Deps } from "../deps"
import { markPersonalUse, markUse } from "../services/usage"
import { forbidden, HttpError } from "./http"

export type AuthUser = {
  id: string
  name: string
  email: string
  phone: string | null
  image: string | null
  emailVerified: boolean
}
export type OrgRow = typeof orgs.$inferSelect
export type ClientScope = "all" | "assigned" | "self"
export type OrgCtx = { user: AuthUser; org: OrgRow; role: Role; clientScope: ClientScope }

export type AppEnv = { Variables: { user: AuthUser; ctx: OrgCtx } }

/** Exige sesión (cookie o `Authorization: Bearer`). */
export function requireAuth(deps: Deps): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const session = await deps.auth.api.getSession({ headers: c.req.raw.headers })
    if (!session) throw new HttpError("unauthenticated", "Inicia sesión para continuar.")
    const [row] = await deps.db.select().from(user).where(eq(user.id, session.user.id))
    if (!row || row.deletedAt) throw new HttpError("unauthenticated", "Inicia sesión para continuar.")
    c.set("user", {
      id: row.id,
      name: row.name,
      email: row.email,
      phone: row.phone,
      image: row.image,
      emailVerified: row.emailVerified,
    })
    // Cobro por uso (§10.1): en su espacio personal cuenta cualquier pedido. Un fallo aquí no corta el pedido.
    await markPersonalUse(deps, row.id).catch((err: Error) => deps.log(`Uso no marcado: ${err.message}`))
    await next()
  }
}

/**
 * Resuelve la organización activa desde `X-Org-Id` verificando la membresía en cada pedido:
 * `{ user, org, role, clientScope }`. Sin cabecera o sin membresía: 403.
 */
export function requireOrg(deps: Deps, options: { allowQuery?: boolean } = {}): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    // `?orgId=` solo en los streams SSE: `EventSource` del navegador no puede mandar cabeceras.
    const orgId = c.req.header("x-org-id") || (options.allowQuery ? c.req.query("orgId") : undefined)
    if (!orgId) throw forbidden("Elige una organización.")
    const authUser = c.get("user")
    const [row] = await deps.db
      .select({ org: orgs, role: memberships.role })
      .from(memberships)
      .innerJoin(orgs, eq(orgs.id, memberships.orgId))
      .where(and(eq(memberships.orgId, orgId), eq(memberships.userId, authUser.id)))
    if (!row) throw forbidden("No eres parte de esta organización.")
    const role = row.role
    const clientScope: ClientScope =
      role === "client"
        ? "self"
        : role === "owner" || role === "admin" || row.org.staffSeesAllClients
          ? "all"
          : "assigned"
    c.set("ctx", { user: authUser, org: row.org, role, clientScope })
    if (role === "client")
      await markUse(deps, row.org, authUser.id).catch((err: Error) => deps.log(`Uso no marcado: ${err.message}`))
    await next()
  }
}

export const isManager = (role: Role) => role === "owner" || role === "admin"
export const isStaff = (role: Role) => role !== "client"

export function requireRole(ctx: OrgCtx, roles: Role[], message?: string) {
  if (!roles.includes(ctx.role)) throw forbidden(message)
}

export type ClientRowDb = typeof clients.$inferSelect
