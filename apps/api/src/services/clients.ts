import {
  addDays,
  checkins,
  clientProfiles,
  clients,
  diets,
  foodLogs,
  routines,
  startOfDayInZone,
  todayInZone,
  user,
  workouts,
} from "@easygym/db"
import type { Checkin, ClientDetail, ClientRow } from "@easygym/shared/api-types"
import { and, desc, eq, gte, inArray, isNotNull, max, sql } from "drizzle-orm"
import type { Deps } from "../deps"
import { isClientActive } from "../lib/access"
import type { ClientRowDb, OrgRow } from "../lib/context"
import { iso, personOut } from "../lib/serialize"
import { checkinOut } from "./checkins"

export type ClientStats = {
  routine: { id: string; name: string; days: number; startDate: string | null } | null
  diet: { id: string; name: string; kcalTarget: number; startDate: string | null } | null
  workoutsLast7: number
  lastWorkoutAt: Date | null
  lastFoodLogAt: Date | null
  lastFoodLogDate: string | null
  /** kcal por día en los últimos 7 días completos. */
  kcalByDay: Map<string, number>
}

/** Datos de varios clientes de la organización en pocas consultas. */
export async function loadClientStats(deps: Deps, org: OrgRow, ids: string[]): Promise<Map<string, ClientStats>> {
  const out = new Map<string, ClientStats>()
  if (ids.length === 0) return out
  for (const id of ids)
    out.set(id, {
      routine: null,
      diet: null,
      workoutsLast7: 0,
      lastWorkoutAt: null,
      lastFoodLogAt: null,
      lastFoodLogDate: null,
      kcalByDay: new Map(),
    })
  const db = deps.db
  const today = todayInZone(org.timezone)
  const since7 = startOfDayInZone(addDays(today, -6), org.timezone)

  const rts = await db
    .select({
      id: routines.id,
      name: routines.name,
      clientId: routines.clientId,
      startDate: routines.startDate,
      days: sql<number>`(select count(*) from routine_days rd where rd.routine_id = "routines"."id")`.mapWith(Number),
    })
    .from(routines)
    .where(
      and(
        eq(routines.orgId, org.id),
        eq(routines.isTemplate, false),
        eq(routines.active, true),
        inArray(routines.clientId, ids),
      ),
    )
  for (const r of rts) {
    const s = out.get(r.clientId as string)
    if (s) s.routine = { id: r.id, name: r.name, days: r.days, startDate: r.startDate }
  }

  const dts = await db
    .select({
      id: diets.id,
      name: diets.name,
      clientId: diets.clientId,
      kcalTarget: diets.kcalTarget,
      startDate: diets.startDate,
    })
    .from(diets)
    .where(
      and(eq(diets.orgId, org.id), eq(diets.isTemplate, false), eq(diets.active, true), inArray(diets.clientId, ids)),
    )
  for (const d of dts) {
    const s = out.get(d.clientId as string)
    if (s) s.diet = { id: d.id, name: d.name, kcalTarget: d.kcalTarget, startDate: d.startDate }
  }

  const wk = await db
    .select({
      clientId: workouts.clientId,
      last: max(workouts.startedAt),
      recent:
        sql<number>`count(*) filter (where ${workouts.finishedAt} is not null and ${workouts.startedAt} >= ${since7.toISOString()}::timestamptz)`.mapWith(
          Number,
        ),
    })
    .from(workouts)
    .where(and(eq(workouts.orgId, org.id), inArray(workouts.clientId, ids), isNotNull(workouts.finishedAt)))
    .groupBy(workouts.clientId)
  for (const w of wk) {
    const s = out.get(w.clientId)
    if (s) {
      s.lastWorkoutAt = w.last ? new Date(w.last) : null
      s.workoutsLast7 = w.recent
    }
  }

  const fl = await db
    .select({ clientId: foodLogs.clientId, last: max(foodLogs.createdAt), lastDate: max(foodLogs.date) })
    .from(foodLogs)
    .where(and(eq(foodLogs.orgId, org.id), inArray(foodLogs.clientId, ids)))
    .groupBy(foodLogs.clientId)
  for (const f of fl) {
    const s = out.get(f.clientId)
    if (s) {
      s.lastFoodLogAt = f.last ? new Date(f.last) : null
      s.lastFoodLogDate = f.lastDate ?? null
    }
  }

  const daily = await db
    .select({
      clientId: foodLogs.clientId,
      date: foodLogs.date,
      kcal: sql<number>`sum(${foodLogs.kcal})`.mapWith(Number),
    })
    .from(foodLogs)
    .where(
      and(
        eq(foodLogs.orgId, org.id),
        inArray(foodLogs.clientId, ids),
        gte(foodLogs.date, addDays(today, -7)),
        sql`${foodLogs.date} < ${today}`,
      ),
    )
    .groupBy(foodLogs.clientId, foodLogs.date)
  for (const d of daily) out.get(d.clientId)?.kcalByDay.set(d.date, d.kcal)
  return out
}

/** Cumplimiento de rutina (últimos 7 días): sesiones terminadas / días de la rutina por semana. */
export function workoutCompliance(s: ClientStats): number | null {
  if (!s.routine || s.routine.days === 0) return null
  return Math.min(100, Math.round((s.workoutsLast7 / s.routine.days) * 100))
}

/** Cumplimiento de dieta: días con registro dentro de ±10 % de la meta / días con plan (últimos 7 días completos). */
export function dietCompliance(s: ClientStats, today: string): number | null {
  if (!s.diet) return null
  let planDays = 0
  let okDays = 0
  for (let i = 1; i <= 7; i++) {
    const day = addDays(today, -i)
    if (s.diet.startDate && day < s.diet.startDate) continue
    planDays++
    const kcal = s.kcalByDay.get(day)
    if (kcal !== undefined && Math.abs(kcal - s.diet.kcalTarget) <= s.diet.kcalTarget * 0.1) okDays++
  }
  if (planDays === 0) return null
  return Math.round((okDays / planDays) * 100)
}

export async function buildClientRows(deps: Deps, org: OrgRow, rows: ClientRowDb[]): Promise<ClientRow[]> {
  if (rows.length === 0) return []
  const ids = rows.map((r) => r.userId)
  const staffIds = [...new Set(rows.flatMap((r) => [r.trainerId, r.nutritionistId]).filter((x): x is string => !!x))]
  const people = await deps.db
    .select()
    .from(user)
    .where(inArray(user.id, [...new Set([...ids, ...staffIds])]))
  const byId = new Map(people.map((p) => [p.id, p]))
  const stats = await loadClientStats(deps, org, ids)
  const today = todayInZone(org.timezone)
  const staffRef = (id: string | null) => {
    const p = id ? byId.get(id) : undefined
    return p ? { id: p.id, name: p.name, phone: p.phone ?? null } : null
  }
  return rows.map((r) => {
    const s = stats.get(r.userId) as ClientStats
    const p = byId.get(r.userId)
    return {
      person: personOut(p ?? { id: r.userId, name: "", email: "", phone: null, image: null }),
      status: isClientActive(r, today) ? "active" : "inactive",
      endsAt: r.endsAt,
      membershipEndsAt: r.membershipEndsAt,
      trainer: staffRef(r.trainerId),
      nutritionist: staffRef(r.nutritionistId),
      routine: s.routine ? { id: s.routine.id, name: s.routine.name } : null,
      diet: s.diet ? { id: s.diet.id, name: s.diet.name } : null,
      compliance: { workout: workoutCompliance(s), diet: dietCompliance(s, today) },
      lastWorkoutAt: iso(s.lastWorkoutAt, org.timezone),
      lastFoodLogAt: iso(s.lastFoodLogAt, org.timezone),
    }
  })
}

export async function buildClientDetail(deps: Deps, org: OrgRow, row: ClientRowDb): Promise<ClientDetail> {
  const [base] = await buildClientRows(deps, org, [row])
  const [latest] = await deps.db
    .select()
    .from(checkins)
    .where(and(eq(checkins.orgId, org.id), eq(checkins.clientId, row.userId)))
    .orderBy(desc(checkins.date), desc(checkins.createdAt))
    .limit(1)
  const latestCheckin: Checkin | null = latest ? ((await checkinOut(deps, org, [latest], true))[0] ?? null) : null
  // Lo del cuerpo vive en la ficha (una por persona, docs/API-IA.md §3); las columnas viejas son el respaldo.
  const [p] = await deps.db.select().from(clientProfiles).where(eq(clientProfiles.userId, row.userId))
  return {
    ...(base as ClientRow),
    goal: p?.goalDetail ?? row.goal,
    heightCm: p?.heightCm ?? row.heightCm,
    birthDate: p?.birthDate ?? row.birthDate,
    sex: p?.sex ?? row.sex,
    notes: row.notes,
    latestCheckin,
  }
}

export async function getClientRow(deps: Deps, orgId: string, userId: string) {
  const [row] = await deps.db
    .select()
    .from(clients)
    .where(and(eq(clients.orgId, orgId), eq(clients.userId, userId)))
  return row ?? null
}
