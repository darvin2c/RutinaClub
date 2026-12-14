// Pago a mano del espacio personal (Yape, transferencia…) mientras no hay pasarela: marca `paidUntil`.
// La suscripción pasa a `active` mientras `paidUntil` sea futuro (`subscriptionOf`).
import { type Db, orgs, user } from "@easygym/db"
import { eq, sql } from "drizzle-orm"
import { personalOrgOf } from "./hire"

export type PaymentChange =
  | { ok: true; email: string; name: string; before: Date | null; paidUntil: Date | null }
  | { ok: false; reason: "NOT_FOUND" | "NO_PERSONAL" }

/** Suma meses desde lo que ya tenía pagado (o desde hoy si ya venció); con `months: 0` quita el pago. */
export async function recordManualPayment(db: Db, email: string, months: number, now: Date): Promise<PaymentChange> {
  const [u] = await db
    .select({ id: user.id, email: user.email, name: user.name })
    .from(user)
    .where(eq(sql`lower(${user.email})`, email.trim().toLowerCase()))
  if (!u) return { ok: false, reason: "NOT_FOUND" }
  const org = await personalOrgOf(db, u.id)
  if (!org) return { ok: false, reason: "NO_PERSONAL" }
  const before = org.paidUntil
  let paidUntil: Date | null = null
  if (months > 0) {
    paidUntil = new Date(Math.max(now.getTime(), before?.getTime() ?? 0))
    paidUntil.setUTCMonth(paidUntil.getUTCMonth() + months)
  }
  await db.update(orgs).set({ paidUntil }).where(eq(orgs.id, org.id))
  return { ok: true, email: u.email, name: u.name, before, paidUntil }
}
