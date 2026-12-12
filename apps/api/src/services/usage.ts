/**
 * Señal de uso para el cobro (docs/API-IA.md §10.1). Cuenta un cliente en un mes si usó la app ese mes en ese
 * espacio mientras estaba `active`: un pedido con `X-Org-Id` de ese espacio y rol `client`, o, en su espacio
 * `personal`, cualquier pedido suyo. Se escribe una vez por día por persona y espacio (caché en memoria).
 */
import { clientActiveMonth, clients, clientUseDays, memberships, monthInZone, orgs, todayInZone } from "@easygym/db"
import { and, eq, isNull } from "drizzle-orm"
import type { Deps } from "../deps"

type OrgLike = { id: string; timezone: string }

/** `orgId:userId` → día ya marcado (o revisado y sin nada que marcar). */
const seen = new Map<string, string>()
/** `userId` → [día, espacio personal o null]. */
const personalOf = new Map<string, [string, OrgLike | null]>()
const MAX_CACHE = 50_000

function remember<K, V>(m: Map<K, V>, k: K, v: V) {
  if (m.size >= MAX_CACHE) m.clear()
  m.set(k, v)
}

/** Marca el uso de hoy de un cliente en un espacio. Idempotente; no escribe si ya se marcó hoy. */
export async function markUse(deps: Deps, org: OrgLike, userId: string) {
  const now = deps.now()
  const today = todayInZone(org.timezone, now)
  const key = `${org.id}:${userId}`
  if (seen.get(key) === today) return
  const [c] = await deps.db
    .select({ status: clients.status, origin: clients.origin })
    .from(clients)
    .where(and(eq(clients.orgId, org.id), eq(clients.userId, userId)))
  // Pausado o fuera del espacio: no cuenta (§10.1).
  if (c?.status === "active") {
    await deps.db
      .insert(clientUseDays)
      .values({ orgId: org.id, clientUserId: userId, date: today })
      .onConflictDoNothing()
    await deps.db
      .insert(clientActiveMonth)
      .values({
        orgId: org.id,
        clientUserId: userId,
        month: monthInZone(now, org.timezone),
        firstUseAt: now,
        origin: c.origin,
      })
      // La fila del conteo viejo (por estado, sin fecha) toma la primera señal de uso real.
      .onConflictDoUpdate({
        target: [clientActiveMonth.orgId, clientActiveMonth.clientUserId, clientActiveMonth.month],
        set: { firstUseAt: now, origin: c.origin },
        setWhere: isNull(clientActiveMonth.firstUseAt),
      })
  }
  remember(seen, key, today)
}

/** En su espacio `personal`, cualquier pedido autenticado cuenta. */
export async function markPersonalUse(deps: Deps, userId: string) {
  const day = deps.now().toISOString().slice(0, 10)
  let cached = personalOf.get(userId)
  if (cached?.[0] !== day) {
    const [row] = await deps.db
      .select({ id: orgs.id, timezone: orgs.timezone })
      .from(memberships)
      .innerJoin(orgs, eq(orgs.id, memberships.orgId))
      .where(and(eq(memberships.userId, userId), eq(orgs.kind, "personal")))
    cached = [day, row ?? null]
    remember(personalOf, userId, cached)
  }
  if (cached[1]) await markUse(deps, cached[1], userId)
}

/**
 * Olvida lo recordado de una persona en un espacio: se llama al cambiar su estado (reactivado, contratado, vuelta al
 * personal, espacio personal recién creado) para que el uso de ese mismo día cuente.
 */
export function forgetUseOf(orgId: string, userId: string) {
  seen.delete(`${orgId}:${userId}`)
  personalOf.delete(userId)
}

/** Olvida todo el caché (pruebas que mueven el reloj o borran filas). */
export function forgetUse() {
  seen.clear()
  personalOf.clear()
}
