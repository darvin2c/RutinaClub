import { clients, todayInZone } from "@easygym/db"
import { and, eq, or, type SQL } from "drizzle-orm"
import type { Deps } from "../deps"
import type { ClientRowDb, OrgCtx } from "./context"
import { forbidden, notFound } from "./http"

/** Condición SQL sobre `clients` con los clientes que quien pide puede ver en la organización activa. */
export function visibleClientsWhere(ctx: OrgCtx): SQL {
  const inOrg = eq(clients.orgId, ctx.org.id)
  if (ctx.clientScope === "all") return inOrg
  if (ctx.clientScope === "self") return and(inOrg, eq(clients.userId, ctx.user.id)) as SQL
  return and(inOrg, or(eq(clients.trainerId, ctx.user.id), eq(clients.nutritionistId, ctx.user.id))) as SQL
}

/**
 * El `clientId` efectivo de un pedido: para un cliente es él mismo (si pide otro → 403);
 * para el equipo, el que venga (puede ser null).
 */
export function resolveClientId(ctx: OrgCtx, clientId: string | null | undefined): string | null {
  if (ctx.role === "client") {
    if (clientId && clientId !== ctx.user.id) throw forbidden("Solo puedes ver lo tuyo.")
    return ctx.user.id
  }
  return clientId || null
}

/** Trae el cliente si quien pide tiene acceso; si no, 404 (o 403 si un cliente pide a otro). */
export async function getAccessibleClient(deps: Deps, ctx: OrgCtx, clientId: string): Promise<ClientRowDb> {
  resolveClientId(ctx, clientId)
  const [row] = await deps.db
    .select()
    .from(clients)
    .where(and(visibleClientsWhere(ctx), eq(clients.userId, clientId)))
  if (!row) throw notFound("No encontramos a ese cliente.")
  return row
}

export function isClientActive(row: Pick<ClientRowDb, "status" | "endsAt">, today: string): boolean {
  if (row.status === "active") return true
  return !!row.endsAt && row.endsAt >= today
}

/** Para lo que registra el cliente: debe estar activo. Devuelve su fila. */
export async function requireActiveSelfClient(deps: Deps, ctx: OrgCtx): Promise<ClientRowDb> {
  if (ctx.role !== "client") throw forbidden("Solo el cliente puede registrar esto.")
  const [row] = await deps.db
    .select()
    .from(clients)
    .where(and(eq(clients.orgId, ctx.org.id), eq(clients.userId, ctx.user.id)))
  if (!row) throw forbidden("No eres cliente de esta organización.")
  if (!isClientActive(row, todayInZone(ctx.org.timezone)))
    throw forbidden("Tu membresía está inactiva. Puedes ver tu historial, pero no registrar.")
  return row
}
