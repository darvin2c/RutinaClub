/**
 * Reportes del panel de un gimnasio (docs/API-IA.md §12.1). Los números los calcula el código; Luna solo redacta el
 * resumen a partir de ellos.
 */
import {
  addDays,
  addMonths,
  clients,
  clientUseDays,
  dayInZone,
  diffDays,
  memberships,
  mondayOf,
  proposals,
  reportSummaries,
  routineDays,
  routines,
  startOfDayInZone,
  todayInZone,
  user,
  workouts,
} from "@easygym/db"
import type { ReportsOverview, ReportsProfessional, Role } from "@easygym/shared"
import { and, count, countDistinct, eq, gte, inArray, isNotNull, lt, lte, ne } from "drizzle-orm"
import type { Deps } from "../deps"
import type { OrgRow } from "../lib/context"
import { authorText } from "./ai-generate"

export type Period = "week" | "month" | "quarter"
type Range = { from: string; to: string }

/** El período que contiene `day`, y el anterior. */
export function rangeOf(period: Period, day: string): { range: Range; previous: Range } {
  if (period === "week") {
    const from = mondayOf(day)
    return { range: { from, to: addDays(from, 6) }, previous: { from: addDays(from, -7), to: addDays(from, -1) } }
  }
  const month = day.slice(0, 7)
  const span = period === "month" ? 1 : 3
  const startMonth =
    period === "month"
      ? month
      : `${month.slice(0, 4)}-${String(Math.floor((Number(month.slice(5)) - 1) / 3) * 3 + 1).padStart(2, "0")}`
  const from = `${startMonth}-01`
  const to = addDays(`${addMonths(startMonth, span)}-01`, -1)
  const prevFrom = `${addMonths(startMonth, -span)}-01`
  return { range: { from, to }, previous: { from: prevFrom, to: addDays(from, -1) } }
}

const median = (xs: number[]) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return Math.round(s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2)
}
const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null)

/** Instantes [desde, hasta] de un rango de días en la zona del espacio. */
function bounds(r: Range, tz: string) {
  return { from: startOfDayInZone(r.from, tz), to: startOfDayInZone(addDays(r.to, 1), tz) }
}

/**
 * Cumplimiento de entrenamiento por cliente en un rango: sesiones hechas sobre las planeadas (días de su rutina
 * vigente por semana, prorrateado a los días transcurridos), tope 100. Sin rutina, no entra al promedio.
 */
async function complianceByClient(deps: Deps, org: OrgRow, r: Range, ids?: string[]) {
  const today = todayInZone(org.timezone, deps.now())
  if (r.from > today) return new Map<string, number>()
  const end = r.to < today ? r.to : today
  const plans = await deps.db
    .select({
      clientId: routines.clientId,
      days: count(routineDays.id),
      startDate: routines.startDate,
      createdAt: routines.createdAt,
    })
    .from(routines)
    .innerJoin(routineDays, eq(routineDays.routineId, routines.id))
    .innerJoin(clients, and(eq(clients.orgId, routines.orgId), eq(clients.userId, routines.clientId)))
    .where(
      and(
        eq(routines.orgId, org.id),
        eq(routines.active, true),
        eq(routines.isTemplate, false),
        eq(clients.status, "active"),
        ...(ids ? [inArray(routines.clientId, ids.length ? ids : [""])] : []),
      ),
    )
    .groupBy(routines.clientId, routines.startDate, routines.createdAt)
  if (!plans.length) return new Map<string, number>()
  const b = bounds({ from: r.from, to: end }, org.timezone)
  const done = await deps.db
    .select({ clientId: workouts.clientId, startedAt: workouts.startedAt })
    .from(workouts)
    .where(
      and(
        eq(workouts.orgId, org.id),
        isNotNull(workouts.finishedAt),
        gte(workouts.startedAt, b.from),
        lt(workouts.startedAt, b.to),
        inArray(
          workouts.clientId,
          plans.map((p) => p.clientId as string),
        ),
      ),
    )
  const out = new Map<string, number>()
  for (const p of plans) {
    // Solo cuenta desde que tiene esta rutina: antes no había nada planeado.
    const since = p.startDate ?? dayInZone(p.createdAt, org.timezone)
    const start = since > r.from ? since : r.from
    if (start > end) continue
    const planned = (p.days * (diffDays(start, end) + 1)) / 7
    if (planned <= 0) continue
    const from = startOfDayInZone(start, org.timezone)
    const n = done.filter((d) => d.clientId === p.clientId && d.startedAt >= from).length
    out.set(p.clientId as string, Math.min(100, Math.round((n / planned) * 100)))
  }
  return out
}

async function activeUsers(deps: Deps, org: OrgRow, r: Range) {
  const [row] = await deps.db
    .select({ n: countDistinct(clientUseDays.clientUserId) })
    .from(clientUseDays)
    .where(and(eq(clientUseDays.orgId, org.id), gte(clientUseDays.date, r.from), lte(clientUseDays.date, r.to)))
  return row?.n ?? 0
}

/** Propuestas decididas en el rango (por quien sea, o por una persona). */
async function decided(deps: Deps, org: OrgRow, r: Range, by?: string) {
  const b = bounds(r, org.timezone)
  return deps.db
    .select({
      status: proposals.status,
      decidedBy: proposals.decidedBy,
      createdAt: proposals.createdAt,
      decidedAt: proposals.decidedAt,
    })
    .from(proposals)
    .where(
      and(
        eq(proposals.orgId, org.id),
        gte(proposals.decidedAt, b.from),
        lt(proposals.decidedAt, b.to),
        inArray(proposals.status, ["approved", "edited_approved", "discarded", "auto_applied"]),
        ...(by ? [eq(proposals.decidedBy, by)] : []),
      ),
    )
}

type Decided = Awaited<ReturnType<typeof decided>>
const minutesToApprove = (rows: Decided) =>
  median(
    rows
      .filter((p) => (p.status === "approved" || p.status === "edited_approved") && p.decidedAt)
      .map((p) => ((p.decidedAt as Date).getTime() - p.createdAt.getTime()) / 60_000),
  )

export async function reportsOverview(deps: Deps, org: OrgRow, period: Period, day: string): Promise<ReportsOverview> {
  const { range, previous } = rangeOf(period, day)
  const [usersNow, usersPrev] = [await activeUsers(deps, org, range), await activeUsers(deps, org, previous)]
  const compNow = avg([...(await complianceByClient(deps, org, range)).values()])
  const compPrev = avg([...(await complianceByClient(deps, org, previous)).values()])
  const props = await decided(deps, org, range)
  const propsPrev = await decided(deps, org, previous)
  const ttaNow = minutesToApprove(props)
  const ttaPrev = minutesToApprove(propsPrev)

  const today = todayInZone(org.timezone, deps.now())
  const lastWeek = mondayOf(range.to < today ? range.to : today)
  const weeklyCompliance: ReportsOverview["weeklyCompliance"] = []
  for (let i = 7; i >= 0; i--) {
    const weekStart = addDays(lastWeek, -7 * i)
    const comp = await complianceByClient(deps, org, { from: weekStart, to: addDays(weekStart, 6) })
    weeklyCompliance.push({ weekStart, pct: avg([...comp.values()]) })
  }

  const b = bounds(range, org.timezone)
  const [cat] = await deps.db
    .select({ n: count() })
    .from(clients)
    .where(
      and(
        eq(clients.orgId, org.id),
        eq(clients.origin, "catalog"),
        gte(clients.createdAt, b.from),
        lt(clients.createdAt, b.to),
      ),
    )

  const out: ReportsOverview = {
    range,
    previous,
    activeUsers: { value: usersNow, delta: usersNow - usersPrev },
    compliance: { value: compNow, deltaPoints: compNow !== null && compPrev !== null ? compNow - compPrev : null },
    proposals: {
      reviewed: props.filter((p) => p.status !== "auto_applied").length,
      approved: props.filter((p) => p.status === "approved").length,
      edited: props.filter((p) => p.status === "edited_approved").length,
      discarded: props.filter((p) => p.status === "discarded").length,
      autoApplied: props.filter((p) => p.status === "auto_applied").length,
    },
    timeToApprove: {
      medianMinutes: ttaNow,
      deltaMinutes: ttaNow !== null && ttaPrev !== null ? ttaNow - ttaPrev : null,
    },
    weeklyCompliance,
    summary: null,
    catalog: { newClients: cat?.n ?? 0 },
  }
  out.summary = await summaryFor(deps, org, period, out, await reportsProfessionals(deps, org, period, day))
  return out
}

export async function reportsProfessionals(
  deps: Deps,
  org: OrgRow,
  period: Period,
  day: string,
): Promise<ReportsProfessional[]> {
  const { range } = rangeOf(period, day)
  const staff = await deps.db
    .select({ u: user, role: memberships.role })
    .from(memberships)
    .innerJoin(user, eq(user.id, memberships.userId))
    .where(and(eq(memberships.orgId, org.id), ne(memberships.role, "client")))
    .orderBy(memberships.createdAt)
  const assigned = await deps.db
    .select({ userId: clients.userId, trainerId: clients.trainerId, nutritionistId: clients.nutritionistId })
    .from(clients)
    .where(and(eq(clients.orgId, org.id), eq(clients.status, "active")))
  const comp = await complianceByClient(deps, org, range)
  const since = startOfDayInZone(addDays(todayInZone(org.timezone, deps.now()), -6), org.timezone)
  const recent = await deps.db
    .selectDistinct({ clientId: workouts.clientId })
    .from(workouts)
    .where(and(eq(workouts.orgId, org.id), gte(workouts.startedAt, since)))
  const trained = new Set(recent.map((r) => r.clientId))
  const props = await decided(deps, org, range)

  return staff.map(({ u, role }) => {
    const mine = assigned.filter((a) => a.trainerId === u.id || a.nutritionistId === u.id).map((a) => a.userId)
    const own = props.filter((p) => p.decidedBy === u.id)
    return {
      person: { id: u.id, name: u.name, image: u.image, email: u.email },
      role: role as Role,
      clients: mine.length,
      compliance: avg(mine.flatMap((id) => (comp.has(id) ? [comp.get(id) as number] : []))),
      proposals: {
        approved: own.filter((p) => p.status === "approved").length,
        edited: own.filter((p) => p.status === "edited_approved").length,
        discarded: own.filter((p) => p.status === "discarded").length,
      },
      timeToApproveMedianMinutes: minutesToApprove(own),
      inactive7d: mine.filter((id) => !trained.has(id)).length,
    }
  })
}

const PERIOD_NAME: Record<Period, string> = { week: "esta semana", month: "este mes", quarter: "este trimestre" }
const signed = (n: number) => (n > 0 ? `+${n}` : String(n))
const hours = (min: number) => (min < 90 ? `${min} min` : `${Math.round(min / 60)} h`)

/** Hechos del período en frases cortas (las arma el código, siempre iguales para los mismos números). */
export function reportBullets(o: ReportsOverview, pros: ReportsProfessional[], period: Period): string[] {
  const out: string[] = []
  out.push(
    `${o.activeUsers.value} ${o.activeUsers.value === 1 ? "persona usó" : "personas usaron"} la app ${PERIOD_NAME[period]}` +
      (o.activeUsers.delta ? ` (${signed(o.activeUsers.delta)} frente al período anterior).` : "."),
  )
  if (o.compliance.value !== null)
    out.push(
      `Cumplimiento de entrenamiento: ${o.compliance.value} %` +
        (o.compliance.deltaPoints ? ` (${signed(o.compliance.deltaPoints)} puntos).` : "."),
    )
  const p = o.proposals
  if (p.reviewed)
    out.push(
      `El equipo decidió ${p.reviewed} ${p.reviewed === 1 ? "propuesta" : "propuestas"}: ${p.approved} ${p.approved === 1 ? "aprobada" : "aprobadas"}, ${p.edited} con cambios y ${p.discarded} ${p.discarded === 1 ? "descartada" : "descartadas"}.`,
    )
  const slow = pros
    .filter((x) => x.timeToApproveMedianMinutes !== null && (x.timeToApproveMedianMinutes as number) >= 240)
    .sort((a, b) => (b.timeToApproveMedianMinutes as number) - (a.timeToApproveMedianMinutes as number))[0]
  if (slow)
    out.push(
      `${slow.person.name.split(" ")[0]} tarda ${hours(slow.timeToApproveMedianMinutes as number)} en aprobar sus propuestas.`,
    )
  const idle = pros.reduce((a, x) => a + x.inactive7d, 0)
  if (idle) out.push(`${idle} ${idle === 1 ? "cliente no entrena" : "clientes no entrenan"} hace 7 días.`)
  if (o.catalog.newClients)
    out.push(
      `${o.catalog.newClients} ${o.catalog.newClients === 1 ? "cliente llegó" : "clientes llegaron"} desde el catálogo.`,
    )
  return out
}

/** Resumen del período, guardado por período y redactado de nuevo solo si cambian los hechos. */
async function summaryFor(
  deps: Deps,
  org: OrgRow,
  period: Period,
  o: ReportsOverview,
  pros: ReportsProfessional[],
): Promise<ReportsOverview["summary"]> {
  if (!o.activeUsers.value && !o.proposals.reviewed && o.compliance.value === null) return null
  const bullets = reportBullets(o, pros, period)
  const factsKey = bullets.join("|")
  const where = and(
    eq(reportSummaries.orgId, org.id),
    eq(reportSummaries.period, period),
    eq(reportSummaries.from, o.range.from),
  )
  const [saved] = await deps.db.select().from(reportSummaries).where(where)
  if (saved && saved.factsKey === factsKey)
    return { text: saved.text, writtenBy: saved.writtenBy, bullets: saved.bullets }
  const base = bullets.slice(0, 3).join(" ")
  let text = base
  let writtenBy: "luna" | "plantilla" = "plantilla"
  try {
    const r = await authorText(
      deps,
      null,
      { orgId: org.id, userId: null, threadId: null },
      "report_summary",
      { text: base, bullets },
      70,
      null,
    )
    text = r.text
    writtenBy = r.writtenBy
  } catch (err) {
    deps.log(`Resumen de reportes de ${org.id} falló: ${(err as Error).message}`)
  }
  const values = { orgId: org.id, period, from: o.range.from, factsKey, text, writtenBy, bullets }
  await deps.db
    .insert(reportSummaries)
    .values(values)
    .onConflictDoUpdate({
      target: [reportSummaries.orgId, reportSummaries.period, reportSummaries.from],
      set: { factsKey, text, writtenBy, bullets, createdAt: deps.now() },
    })
  return { text, writtenBy, bullets }
}
