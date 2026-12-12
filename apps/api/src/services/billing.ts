/**
 * Cobro por usuario (docs/API-IA.md §10): solo conteo, sin montos. Un cliente cuenta en un mes si usó la app ese
 * mes en ese espacio mientras estaba activo (lo marca `services/usage.ts`).
 */
import {
  addDays,
  addMonths,
  clientActiveMonth,
  clients,
  invitations,
  monthInZone,
  startOfDayInZone,
  user,
} from "@easygym/db"
import type { BillingSummary, BillingUser } from "@easygym/shared"
import { and, asc, count, eq, gt, gte, lt } from "drizzle-orm"
import type { Deps } from "../deps"
import type { OrgRow } from "../lib/context"
import { iso } from "../lib/serialize"

export const HISTORY_MONTHS = 6

const firstDay = (month: string) => `${month}-01`
/** Último día del mes `YYYY-MM`. */
export const lastDay = (month: string) => addDays(firstDay(addMonths(month, 1)), -1)

/** Instantes [desde, hasta) de un mes en la zona del espacio. */
function monthBounds(month: string, tz: string) {
  return { from: startOfDayInZone(firstDay(month), tz), to: startOfDayInZone(firstDay(addMonths(month, 1)), tz) }
}

export async function billingSummary(deps: Deps, org: OrgRow, month: string): Promise<BillingSummary> {
  const db = deps.db
  const tz = org.timezone
  const { from, to } = monthBounds(month, tz)
  const cut = monthInZone(org.usageSince, tz)

  const used = await db
    .select({ origin: clientActiveMonth.origin, status: clients.status, cOrigin: clients.origin })
    .from(clientActiveMonth)
    .leftJoin(
      clients,
      and(eq(clients.orgId, clientActiveMonth.orgId), eq(clients.userId, clientActiveMonth.clientUserId)),
    )
    .where(and(eq(clientActiveMonth.orgId, org.id), eq(clientActiveMonth.month, month)))
  // Se reparte en tres sin repetir: del catálogo; pausado (o fuera) después de usar; activo y con uso.
  const breakdown = { activeAndUsed: 0, pausedAfterUse: 0, catalog: 0 }
  for (const u of used) {
    if ((u.origin ?? u.cOrigin) === "catalog") breakdown.catalog++
    else if (u.status !== "active") breakdown.pausedAfterUse++
    else breakdown.activeAndUsed++
  }

  const [active] = await db
    .select({ n: count() })
    .from(clients)
    .where(and(eq(clients.orgId, org.id), eq(clients.status, "active")))
  const joined = await db
    .select({ origin: clients.origin })
    .from(clients)
    .where(and(eq(clients.orgId, org.id), gte(clients.createdAt, from), lt(clients.createdAt, to)))
  const [pending] = await db
    .select({ n: count() })
    .from(invitations)
    .where(
      and(
        eq(invitations.orgId, org.id),
        eq(invitations.role, "client"),
        eq(invitations.status, "pending"),
        gt(invitations.expiresAt, deps.now()),
      ),
    )

  const months = Array.from({ length: HISTORY_MONTHS }, (_, i) => addMonths(month, -(HISTORY_MONTHS - 1 - i)))
  const perMonth = await db
    .select({ month: clientActiveMonth.month, n: count() })
    .from(clientActiveMonth)
    .where(and(eq(clientActiveMonth.orgId, org.id), gte(clientActiveMonth.month, months[0] as string)))
    .groupBy(clientActiveMonth.month)
  const byMonth = new Map(perMonth.map((r) => [r.month, r.n]))

  return {
    month,
    closesOn: lastDay(month),
    activeToday: active?.n ?? 0,
    joinedThisMonth: joined.length,
    fromCatalogThisMonth: joined.filter((j) => j.origin === "catalog").length,
    billable: used.length,
    breakdown,
    pendingInvitations: pending?.n ?? 0,
    history: months.map((m) => ({
      month: m,
      billable: byMonth.get(m) ?? 0,
      // Antes del corte se contaba por estado; el mes del corte y los siguientes, por uso (§10.1).
      definition: m < cut ? "estado" : "uso",
    })),
  }
}

/** Quiénes cuentan en el mes, por orden de primer uso. */
export async function billingUsers(
  deps: Deps,
  org: OrgRow,
  month: string,
  limit: number,
  after: { t: string; id: string } | null,
): Promise<{ items: BillingUser[]; next: { t: string; id: string } | null }> {
  const tz = org.timezone
  // Las filas del conteo viejo no tienen primer uso: van al inicio del mes.
  const firstUse = (d: Date | null) => d ?? monthBounds(month, tz).from
  const rows = await deps.db
    .select({ m: clientActiveMonth, u: user, c: clients })
    .from(clientActiveMonth)
    .innerJoin(user, eq(user.id, clientActiveMonth.clientUserId))
    .leftJoin(
      clients,
      and(eq(clients.orgId, clientActiveMonth.orgId), eq(clients.userId, clientActiveMonth.clientUserId)),
    )
    .where(and(eq(clientActiveMonth.orgId, org.id), eq(clientActiveMonth.month, month)))
    .orderBy(asc(clientActiveMonth.firstUseAt), asc(clientActiveMonth.clientUserId))
  const sorted = rows
    .map((r) => ({ ...r, at: firstUse(r.m.firstUseAt) }))
    .sort((a, b) => a.at.getTime() - b.at.getTime() || a.u.id.localeCompare(b.u.id))
  const start = after
    ? sorted.findIndex((r) => r.at.toISOString() > after.t || (r.at.toISOString() === after.t && r.u.id > after.id))
    : 0
  const page = start < 0 ? [] : sorted.slice(start, start + limit)
  const more = start >= 0 && sorted.length > start + limit
  const last = page.at(-1)
  return {
    items: page.map((r) => ({
      client: { id: r.u.id, name: r.u.name, image: r.u.image },
      firstUseAt: iso(r.at, tz) as string,
      origin: (r.m.origin ?? r.c?.origin) === "catalog" ? "catalog" : "invited",
      status: r.c?.status ?? "inactive",
      pausedAt: iso(r.c?.pausedAt, tz),
    })),
    next: more && last ? { t: last.at.toISOString(), id: last.u.id } : null,
  }
}

/** Mes `YYYY-MM` válido y no futuro (en la zona del espacio). */
export function monthParam(raw: string | undefined, org: OrgRow, now: Date) {
  const current = monthInZone(now, org.timezone)
  if (!raw) return current
  return raw > current ? null : raw
}
