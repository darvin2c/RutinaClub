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
  diets,
  diffDays,
  foodLogs,
  isoInZone,
  memberships,
  mondayOf,
  proProfiles,
  proposals,
  reportSummaries,
  routineDays,
  routines,
  startOfDayInZone,
  todayInZone,
  user,
  workouts,
} from "@easygym/db"
import type { ReportHighlight, ReportsOverview, ReportsProfessional, Role } from "@easygym/shared"
import { and, count, countDistinct, eq, gte, inArray, isNotNull, lt, lte, max, ne } from "drizzle-orm"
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
  return new Map([...(await sessionsByClient(deps, org, r, ids))].map(([id, s]) => [id, s.pct]))
}

type Sessions = { done: number; planned: number; pct: number }

/** Sesiones hechas y planeadas por cliente en un rango (base del cumplimiento). */
async function sessionsByClient(deps: Deps, org: OrgRow, r: Range, ids?: string[]) {
  const today = todayInZone(org.timezone, deps.now())
  if (r.from > today) return new Map<string, Sessions>()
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
  if (!plans.length) return new Map<string, Sessions>()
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
  const out = new Map<string, Sessions>()
  for (const p of plans) {
    // Solo cuenta desde que tiene esta rutina: antes no había nada planeado.
    const since = p.startDate ?? dayInZone(p.createdAt, org.timezone)
    const start = since > r.from ? since : r.from
    if (start > end) continue
    const planned = (p.days * (diffDays(start, end) + 1)) / 7
    if (planned <= 0) continue
    const from = startOfDayInZone(start, org.timezone)
    const n = done.filter((d) => d.clientId === p.clientId && d.startedAt >= from).length
    out.set(p.clientId as string, { done: n, planned, pct: Math.min(100, Math.round((n / planned) * 100)) })
  }
  return out
}

/**
 * Cumplimiento de la dieta por cliente en un rango: días con al menos una comida registrada sobre los días con su
 * dieta vigente (desde que la tiene, hasta hoy), tope 100. Sin dieta, no entra al promedio.
 */
async function dietComplianceByClient(deps: Deps, org: OrgRow, r: Range) {
  const today = todayInZone(org.timezone, deps.now())
  const out = new Map<string, number>()
  if (r.from > today) return out
  const end = r.to < today ? r.to : today
  const plans = await deps.db
    .select({ clientId: diets.clientId, startDate: diets.startDate, createdAt: diets.createdAt })
    .from(diets)
    .innerJoin(clients, and(eq(clients.orgId, diets.orgId), eq(clients.userId, diets.clientId)))
    .where(
      and(eq(diets.orgId, org.id), eq(diets.active, true), eq(diets.isTemplate, false), eq(clients.status, "active")),
    )
  if (!plans.length) return out
  const logged = await deps.db
    .selectDistinct({ clientId: foodLogs.clientId, date: foodLogs.date })
    .from(foodLogs)
    .where(
      and(
        eq(foodLogs.orgId, org.id),
        gte(foodLogs.date, r.from),
        lte(foodLogs.date, end),
        inArray(
          foodLogs.clientId,
          plans.map((p) => p.clientId as string),
        ),
      ),
    )
  for (const p of plans) {
    const since = p.startDate ?? dayInZone(p.createdAt, org.timezone)
    const start = since > r.from ? since : r.from
    if (start > end) continue
    const days = diffDays(start, end) + 1
    const n = logged.filter((l) => l.clientId === p.clientId && l.date >= start).length
    out.set(p.clientId as string, Math.min(100, Math.round((n / days) * 100)))
  }
  return out
}

async function usersIn(deps: Deps, org: OrgRow, r: Range) {
  const rows = await deps.db
    .selectDistinct({ id: clientUseDays.clientUserId })
    .from(clientUseDays)
    .where(and(eq(clientUseDays.orgId, org.id), gte(clientUseDays.date, r.from), lte(clientUseDays.date, r.to)))
  return new Set(rows.map((x) => x.id))
}

/** Retención: de quienes usaron la app en todo el período anterior, cuántos la siguen usando en este (hasta hoy). */
async function retention(
  deps: Deps,
  org: OrgRow,
  previous: Range,
  current: Range,
): Promise<ReportsOverview["retention"]> {
  const before = await usersIn(deps, org, previous)
  const now = await usersIn(deps, org, current)
  const kept = [...before].filter((id) => now.has(id)).length
  return { value: before.size ? Math.round((kept / before.size) * 100) : null, kept, of: before.size }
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

/**
 * El tramo que se compara: si el período sigue en curso, del inicio hasta hoy; el anterior, el mismo número de días
 * desde su inicio (diciembre al día 11 contra el 1–11 de noviembre). Así un mes a medias no sale «peor» que uno entero.
 */
export function comparableRanges(period: Period, day: string, today: string) {
  const { range, previous } = rangeOf(period, day)
  const through = range.to < today ? range.to : today
  const span = diffDays(range.from, through)
  // Un período ya cerrado se compara con el anterior entero (noviembre con octubre, aunque tengan días distintos).
  const prevTo = through === range.to ? previous.to : addDays(previous.from, span)
  return {
    range,
    through,
    current: { from: range.from, to: through },
    previous: { from: previous.from, to: prevTo < previous.to ? prevTo : previous.to },
  }
}

export async function reportsOverview(deps: Deps, org: OrgRow, period: Period, day: string): Promise<ReportsOverview> {
  const today = todayInZone(org.timezone, deps.now())
  const { range, through, current, previous } = comparableRanges(period, day, today)
  const [usersNow, usersPrev] = [await activeUsers(deps, org, current), await activeUsers(deps, org, previous)]
  const compNow = avg([...(await complianceByClient(deps, org, current)).values()])
  const compPrev = avg([...(await complianceByClient(deps, org, previous)).values()])
  const props = await decided(deps, org, current)
  const propsPrev = await decided(deps, org, previous)
  const dietNow = avg([...(await dietComplianceByClient(deps, org, current)).values()])
  const dietPrev = avg([...(await dietComplianceByClient(deps, org, previous)).values()])
  const ttaNow = minutesToApprove(props)
  const ttaPrev = minutesToApprove(propsPrev)

  const lastWeek = mondayOf(through)
  const weeklyCompliance: ReportsOverview["weeklyCompliance"] = []
  for (let i = 7; i >= 0; i--) {
    const weekStart = addDays(lastWeek, -7 * i)
    const s = [...(await sessionsByClient(deps, org, { from: weekStart, to: addDays(weekStart, 6) })).values()]
    const done = s.reduce((a, x) => a + x.done, 0)
    const planned = s.reduce((a, x) => a + x.planned, 0)
    // El % de la semana sale de las mismas sesiones que muestra el detalle («12 de 16 sesiones · 75 %»).
    weeklyCompliance.push({
      weekStart,
      pct: planned > 0 ? Math.min(100, Math.round((done / planned) * 100)) : null,
      done,
      planned: Math.round(planned * 10) / 10,
    })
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
    through,
    previous,
    activeUsers: { value: usersNow, delta: usersNow - usersPrev },
    compliance: { value: compNow, deltaPoints: compNow !== null && compPrev !== null ? compNow - compPrev : null },
    dietCompliance: {
      value: dietNow,
      deltaPoints: dietNow !== null && dietPrev !== null ? dietNow - dietPrev : null,
    },
    retention: await retention(deps, org, rangeOf(period, day).previous, current),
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
  out.summary = await summaryFor(
    deps,
    org,
    period,
    out,
    await reportsProfessionals(deps, org, period, day),
    await idleClients(deps, org),
  )
  return out
}

type Idle = Extract<ReportHighlight, { kind: "idle_clients" }>["clients"][number]

/** Clientes activos sin entrenar en los últimos 7 días, con su profesional (el entrenador, o si no, el nutricionista). */
async function idleClients(deps: Deps, org: OrgRow): Promise<Idle[]> {
  const since = startOfDayInZone(addDays(todayInZone(org.timezone, deps.now()), -6), org.timezone)
  const rows = await deps.db
    .select({ c: clients, u: user })
    .from(clients)
    .innerJoin(user, eq(user.id, clients.userId))
    .where(and(eq(clients.orgId, org.id), eq(clients.status, "active")))
  if (!rows.length) return []
  const last = await deps.db
    .select({ clientId: workouts.clientId, at: max(workouts.startedAt) })
    .from(workouts)
    .where(
      and(
        eq(workouts.orgId, org.id),
        inArray(
          workouts.clientId,
          rows.map((r) => r.u.id),
        ),
      ),
    )
    .groupBy(workouts.clientId)
  const lastBy = new Map(last.map((l) => [l.clientId, l.at]))
  const idle = rows.filter((r) => {
    const at = lastBy.get(r.u.id)
    return !at || at < since
  })
  const proIds = [...new Set(idle.map((r) => r.c.trainerId ?? r.c.nutritionistId).filter((x): x is string => !!x))]
  const pros = proIds.length ? await deps.db.select().from(user).where(inArray(user.id, proIds)) : []
  const face = (u: { id: string; name: string; image: string | null }) => ({ id: u.id, name: u.name, image: u.image })
  return idle
    .map((r) => {
      const proId = r.c.trainerId ?? r.c.nutritionistId
      const pro = pros.find((p) => p.id === proId)
      const at = lastBy.get(r.u.id) ?? null
      return {
        client: face(r.u),
        professional: pro ? face(pro) : null,
        lastWorkoutAt: at ? isoInZone(at, org.timezone) : null,
      }
    })
    .sort((a, b) => (a.lastWorkoutAt ?? "").localeCompare(b.lastWorkoutAt ?? ""))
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
  const dietComp = await dietComplianceByClient(deps, org, range)
  const since = startOfDayInZone(addDays(todayInZone(org.timezone, deps.now()), -6), org.timezone)
  const recent = await deps.db
    .selectDistinct({ clientId: workouts.clientId })
    .from(workouts)
    .where(and(eq(workouts.orgId, org.id), gte(workouts.startedAt, since)))
  const trained = new Set(recent.map((r) => r.clientId))
  const props = await decided(deps, org, range)
  const titles = staff.length
    ? await deps.db
        .select({ userId: proProfiles.userId, title: proProfiles.title })
        .from(proProfiles)
        .where(
          inArray(
            proProfiles.userId,
            staff.map((s) => s.u.id),
          ),
        )
    : []

  return staff.map(({ u, role }) => {
    const mine = assigned.filter((a) => a.trainerId === u.id || a.nutritionistId === u.id).map((a) => a.userId)
    // Cada cumplimiento con los clientes que atiende en esa parte: el entrenamiento de los que entrena, la dieta de
    // los que alimenta.
    const trains = assigned.filter((a) => a.trainerId === u.id).map((a) => a.userId)
    const feeds = assigned.filter((a) => a.nutritionistId === u.id).map((a) => a.userId)
    const of = (m: Map<string, number>, ids: string[]) =>
      avg(ids.flatMap((id) => (m.has(id) ? [m.get(id) as number] : [])))
    const own = props.filter((p) => p.decidedBy === u.id)
    return {
      person: { id: u.id, name: u.name, image: u.image, email: u.email },
      role: role as Role,
      title: titles.find((t) => t.userId === u.id)?.title ?? null,
      clients: mine.length,
      compliance: of(comp, trains),
      dietCompliance: of(dietComp, feeds),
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

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]
/** «1–11 nov», «28 oct–3 nov». */
export function shortRange(r: Range) {
  const [fm, fd] = [Number(r.from.slice(5, 7)), Number(r.from.slice(8))]
  const [tm, td] = [Number(r.to.slice(5, 7)), Number(r.to.slice(8))]
  return fm === tm ? `${fd}–${td} ${MONTHS[tm - 1]}` : `${fd} ${MONTHS[fm - 1]}–${td} ${MONTHS[tm - 1]}`
}
const firstName = (name: string) => name.split(" ")[0] ?? name
const names = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} y ${xs.at(-1)}`)

/**
 * Hechos del período en frases cortas (las arma el código, siempre iguales para los mismos números) y lo que se
 * puede hacer con ellos (`highlights`: a quién enlazar, a quiénes nombrar).
 */
export function reportFacts(o: ReportsOverview, pros: ReportsProfessional[], period: Period, idle: Idle[]) {
  const bullets: string[] = []
  const highlights: ReportHighlight[] = []
  const vs = shortRange(o.previous)
  bullets.push(
    `${o.activeUsers.value} ${o.activeUsers.value === 1 ? "persona usó" : "personas usaron"} la app ${PERIOD_NAME[period]}` +
      (o.activeUsers.delta ? ` (${signed(o.activeUsers.delta)} frente al ${vs}).` : "."),
  )
  if (o.compliance.value !== null)
    bullets.push(
      `Cumplimiento de entrenamiento: ${o.compliance.value} %` +
        (o.compliance.deltaPoints ? ` (${signed(o.compliance.deltaPoints)} puntos frente al ${vs}).` : "."),
    )
  if (o.dietCompliance.value !== null)
    bullets.push(
      `Cumplimiento de la dieta: ${o.dietCompliance.value} %` +
        (o.dietCompliance.deltaPoints ? ` (${signed(o.dietCompliance.deltaPoints)} puntos frente al ${vs}).` : "."),
    )
  if (o.retention.value !== null)
    bullets.push(
      `${o.retention.kept} de ${o.retention.of} ${o.retention.of === 1 ? "persona" : "personas"} del período anterior siguen usando la app (${o.retention.value} %).`,
    )
  const p = o.proposals
  if (p.reviewed)
    bullets.push(
      `El equipo decidió ${p.reviewed} ${p.reviewed === 1 ? "propuesta" : "propuestas"}: ${p.approved} ${p.approved === 1 ? "aprobada" : "aprobadas"}, ${p.edited} con cambios y ${p.discarded} ${p.discarded === 1 ? "descartada" : "descartadas"}.`,
    )
  const slow = pros
    .filter((x) => x.timeToApproveMedianMinutes !== null && (x.timeToApproveMedianMinutes as number) >= 240)
    .sort((a, b) => (b.timeToApproveMedianMinutes as number) - (a.timeToApproveMedianMinutes as number))[0]
  if (slow) {
    const text = `${firstName(slow.person.name)} tarda ${hours(slow.timeToApproveMedianMinutes as number)} en aprobar sus propuestas.`
    bullets.push(text)
    highlights.push({
      kind: "slow_approval",
      text,
      professional: { id: slow.person.id, name: slow.person.name, image: slow.person.image },
      medianMinutes: slow.timeToApproveMedianMinutes as number,
    })
  }
  if (idle.length) {
    const shown = idle.slice(0, 3).map((x) => firstName(x.client.name))
    const rest = idle.length - shown.length
    const who = rest > 0 ? `${shown.join(", ")} y ${rest} más` : names(shown)
    const text = `${idle.length} ${idle.length === 1 ? "cliente lleva" : "clientes llevan"} 7 días o más sin entrenar: ${who}.`
    bullets.push(text)
    highlights.push({ kind: "idle_clients", text, clients: idle })
  }
  if (o.catalog.newClients) {
    const text = `${o.catalog.newClients} ${o.catalog.newClients === 1 ? "cliente llegó" : "clientes llegaron"} desde el catálogo.`
    bullets.push(text)
    highlights.push({ kind: "catalog", text, count: o.catalog.newClients })
  }
  return { bullets, highlights }
}

/** Resumen del período, guardado por período y redactado de nuevo solo si cambian los hechos. */
async function summaryFor(
  deps: Deps,
  org: OrgRow,
  period: Period,
  o: ReportsOverview,
  pros: ReportsProfessional[],
  idle: Idle[],
): Promise<ReportsOverview["summary"]> {
  if (!o.activeUsers.value && !o.proposals.reviewed && o.compliance.value === null) return null
  const { bullets, highlights } = reportFacts(o, pros, period, idle)
  const factsKey = bullets.join("|")
  const where = and(
    eq(reportSummaries.orgId, org.id),
    eq(reportSummaries.period, period),
    eq(reportSummaries.from, o.range.from),
  )
  const [saved] = await deps.db.select().from(reportSummaries).where(where)
  if (saved && saved.factsKey === factsKey)
    return { text: saved.text, writtenBy: saved.writtenBy, bullets: saved.bullets, highlights }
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
  return { text, writtenBy, bullets, highlights }
}
