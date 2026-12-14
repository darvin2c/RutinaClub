// El equipo de Rutina Club (`user.platformRole = "staff"`): modera las reseñas retenidas del catálogo.
import { type Db, user } from "@easygym/db"
import { eq, isNotNull, sql } from "drizzle-orm"

export type StaffChange =
  | { ok: true; email: string; name: string; was: "staff" | null; now: "staff" | null }
  | { ok: false; reason: "NOT_FOUND" }

/** Da (o quita, con `on: false`) el rol de equipo a la cuenta con ese correo. Ya tiene que existir. */
export async function setPlatformStaff(db: Db, email: string, on: boolean): Promise<StaffChange> {
  const [u] = await db
    .select({ id: user.id, email: user.email, name: user.name, role: user.platformRole })
    .from(user)
    .where(eq(sql`lower(${user.email})`, email.trim().toLowerCase()))
  if (!u) return { ok: false, reason: "NOT_FOUND" }
  const now = on ? ("staff" as const) : null
  await db.update(user).set({ platformRole: now }).where(eq(user.id, u.id))
  return { ok: true, email: u.email, name: u.name, was: u.role ?? null, now }
}

export async function listPlatformStaff(db: Db) {
  return db
    .select({ email: user.email, name: user.name })
    .from(user)
    .where(isNotNull(user.platformRole))
    .orderBy(user.email)
}
