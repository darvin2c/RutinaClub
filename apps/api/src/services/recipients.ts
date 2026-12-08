import { type Db, memberships } from "@easygym/db"
import { and, eq, inArray } from "drizzle-orm"
import type { ClientRowDb } from "../lib/context"

/** Equipo a cargo del cliente: su entrenador y su nutricionista; si no tiene, el dueño y los administradores. */
export async function staffOfClient(db: Db, orgId: string, client: ClientRowDb): Promise<string[]> {
  const assigned = [client.trainerId, client.nutritionistId].filter((x): x is string => !!x)
  if (assigned.length) {
    // Solo si siguen en la organización.
    const rows = await db
      .select({ userId: memberships.userId })
      .from(memberships)
      .where(and(eq(memberships.orgId, orgId), inArray(memberships.userId, assigned)))
    if (rows.length) return rows.map((r) => r.userId)
  }
  return managersOf(db, orgId)
}

export async function managersOf(db: Db, orgId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(and(eq(memberships.orgId, orgId), inArray(memberships.role, ["owner", "admin"])))
  return rows.map((r) => r.userId)
}
