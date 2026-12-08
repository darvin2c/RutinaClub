import { clientActiveMonth, clients, type Db, monthInZone, orgs, todayInZone } from "@easygym/db"
import { and, eq, gte, isNotNull, or } from "drizzle-orm"

/** Marca este mes como activo para un cliente (base del cobro). Idempotente. */
export async function markActiveMonth(db: Db, orgId: string, clientUserId: string, timezone: string, now = new Date()) {
  await db
    .insert(clientActiveMonth)
    .values({ orgId, clientUserId, month: monthInZone(now, timezone) })
    .onConflictDoNothing()
}

/**
 * Proceso diario: cada cliente activo hoy (en la zona de su organización), o inactivo con plazo
 * (`endsAt`) que aún no vence, queda contado en el mes. Devuelve cuántas filas revisó.
 */
export async function runActiveClientsJob(db: Db, now = new Date()): Promise<{ orgs: number; marked: number }> {
  const allOrgs = await db.select({ id: orgs.id, timezone: orgs.timezone }).from(orgs)
  let marked = 0
  for (const org of allOrgs) {
    const today = todayInZone(org.timezone, now)
    const active = await db
      .select({ userId: clients.userId })
      .from(clients)
      .where(
        and(
          eq(clients.orgId, org.id),
          or(eq(clients.status, "active"), and(isNotNull(clients.endsAt), gte(clients.endsAt, today))),
        ),
      )
    if (active.length === 0) continue
    const month = monthInZone(now, org.timezone)
    await db
      .insert(clientActiveMonth)
      .values(active.map((a) => ({ orgId: org.id, clientUserId: a.userId, month })))
      .onConflictDoNothing()
    marked += active.length
  }
  return { orgs: allOrgs.length, marked }
}
