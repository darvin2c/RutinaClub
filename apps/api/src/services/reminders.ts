import {
  addDays,
  checkins,
  clients,
  dayInZone,
  diets,
  foodLogs,
  memberships,
  mondayOf,
  orgs,
  routineDays,
  routines,
  todayInZone,
  user,
  workouts,
} from "@easygym/db"
import { and, count, eq, gte, isNotNull, isNull, max } from "drizzle-orm"
import type { Deps } from "../deps"
import { isClientActive } from "../lib/access"
import { prefsOf } from "./notify"
import { managersOf, staffOfClient } from "./recipients"

/** Un recordatorio se manda desde su hora y hasta 2 horas después (por si la API estuvo apagada). */
const WINDOW_MIN = 120

const WEEKDAYS: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }

/** Hora local (minutos desde la medianoche) y día de la semana (1 = lunes) en una zona. */
export function localClock(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  }).formatToParts(now)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ""
  return { minutes: Number(get("hour")) * 60 + Number(get("minute")), weekday: WEEKDAYS[get("weekday")] ?? 1 }
}

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}

export const inWindow = (nowMin: number, at: string) => {
  const start = toMinutes(at)
  return nowMin >= start && nowMin < start + WINDOW_MIN
}

/** "15 de diciembre" a partir de `2026-12-15`. */
export function dayText(day: string) {
  return new Intl.DateTimeFormat("es-PE", { day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(`${day}T12:00:00Z`),
  )
}

const key = (orgId: string, clientId: string) => `${orgId}:${clientId}`

export type ReminderResult = { workout: number; meal: number; checkin: number; membership: number }

/**
 * Recordatorios según la hora local de cada organización y las preferencias de cada cliente:
 * entrenar (si tiene rutina, hoy no entrenó y aún le faltan sesiones esta semana), registrar comidas
 * (si tiene dieta y hoy no registró nada), check-in semanal (si no hizo uno en los últimos 6 días) y
 * membresía por vencer (7 días antes, al cliente y a su equipo). Cada aviso se manda una sola vez.
 */
export async function runReminders(deps: Deps, now = new Date()): Promise<ReminderResult> {
  const result: ReminderResult = { workout: 0, meal: 0, checkin: 0, membership: 0 }
  const rows = await deps.db
    .select({ client: clients, org: orgs, name: user.name })
    .from(clients)
    .innerJoin(orgs, eq(orgs.id, clients.orgId))
    .innerJoin(user, eq(user.id, clients.userId))
    .innerJoin(
      memberships,
      and(eq(memberships.orgId, clients.orgId), eq(memberships.userId, clients.userId), eq(memberships.role, "client")),
    )
    .where(isNull(user.deletedAt))
  const active = rows.filter((r) => isClientActive(r.client, todayInZone(r.org.timezone, now)))
  if (active.length === 0) return result

  const since = new Date(now.getTime() - 8 * 86400000)
  const sinceDay = dayInZone(since, "UTC")
  const [routineRows, dietRows, workoutRows, foodRows, checkinRows] = await Promise.all([
    deps.db
      .select({
        orgId: routines.orgId,
        clientId: routines.clientId,
        id: routines.id,
        name: routines.name,
        days: count(routineDays.id),
      })
      .from(routines)
      .innerJoin(routineDays, eq(routineDays.routineId, routines.id))
      .where(and(eq(routines.active, true), isNotNull(routines.clientId)))
      .groupBy(routines.id),
    deps.db
      .select({ orgId: diets.orgId, clientId: diets.clientId })
      .from(diets)
      .where(and(eq(diets.active, true), isNotNull(diets.clientId))),
    deps.db
      .select({ orgId: workouts.orgId, clientId: workouts.clientId, startedAt: workouts.startedAt })
      .from(workouts)
      .where(gte(workouts.startedAt, since)),
    deps.db
      .select({ orgId: foodLogs.orgId, clientId: foodLogs.clientId, last: max(foodLogs.date) })
      .from(foodLogs)
      .where(gte(foodLogs.date, sinceDay))
      .groupBy(foodLogs.orgId, foodLogs.clientId),
    deps.db
      .select({ orgId: checkins.orgId, clientId: checkins.clientId, last: max(checkins.date) })
      .from(checkins)
      .where(gte(checkins.date, sinceDay))
      .groupBy(checkins.orgId, checkins.clientId),
  ])
  const routineBy = new Map(routineRows.map((r) => [key(r.orgId, r.clientId as string), r]))
  const dietBy = new Set(dietRows.map((d) => key(d.orgId, d.clientId as string)))
  const lastFood = new Map(foodRows.map((f) => [key(f.orgId, f.clientId), f.last]))
  const lastCheckin = new Map(checkinRows.map((x) => [key(x.orgId, x.clientId), x.last]))
  const prefs = await prefsOf(
    deps.db,
    active.map((r) => r.client.userId),
  )

  for (const { client, org, name } of active) {
    const tz = org.timezone
    const today = todayInZone(tz, now)
    const clock = localClock(now, tz)
    const p = prefs.get(client.userId)
    if (!p) continue
    const k = key(org.id, client.userId)
    const base = { userIds: [client.userId], orgId: org.id, data: { clientId: client.userId } }

    const routine = routineBy.get(k)
    if (routine && routine.days > 0 && p.workoutReminder.enabled && inWindow(clock.minutes, p.workoutReminder.time)) {
      const mine = workoutRows.filter((w) => w.orgId === org.id && w.clientId === client.userId)
      const days = mine.map((w) => dayInZone(w.startedAt, tz))
      const thisWeek = days.filter((d) => d >= mondayOf(today) && d <= today).length
      if (!days.includes(today) && thisWeek < routine.days) {
        result.workout += await deps.notifier.send({
          ...base,
          kind: "workout_reminder",
          category: "workoutReminder",
          title: "Hoy toca entrenar",
          body: `Tu rutina ${routine.name} te espera. Registra tu sesión en la app.`,
          data: { clientId: client.userId, routineId: routine.id },
          dedupeKey: (u) => `workout:${org.id}:${u}:${today}`,
        })
      }
    }

    if (
      dietBy.has(k) &&
      p.mealReminder.enabled &&
      inWindow(clock.minutes, p.mealReminder.time) &&
      lastFood.get(k) !== today
    ) {
      result.meal += await deps.notifier.send({
        ...base,
        kind: "meal_reminder",
        category: "mealReminder",
        title: "¿Ya registraste tus comidas?",
        body: "Toma una foto de tu plato o anótalo: así ves tu avance del día.",
        dedupeKey: (u) => `meal:${org.id}:${u}:${today}`,
      })
    }

    if (
      p.weeklyCheckin.enabled &&
      clock.weekday === p.weeklyCheckin.weekday &&
      inWindow(clock.minutes, p.weeklyCheckin.time)
    ) {
      const last = lastCheckin.get(k)
      if (!last || last < addDays(today, -6)) {
        result.checkin += await deps.notifier.send({
          ...base,
          kind: "checkin_reminder",
          category: "weeklyCheckin",
          title: "Te toca tu check-in semanal",
          body: "Anota tu peso y tus medidas para ver tu progreso.",
          dedupeKey: (u) => `checkin:${org.id}:${u}:${today}`,
        })
      }
    }

    const ends = client.membershipEndsAt
    // Membresía por vencer: una vez por fecha de vencimiento, de 9:00 a 21:00 hora local.
    if (ends && ends >= today && ends <= addDays(today, 7) && clock.minutes >= 9 * 60 && clock.minutes < 21 * 60) {
      const when = ends === today ? "hoy" : `el ${dayText(ends)}`
      result.membership += await deps.notifier.send({
        ...base,
        kind: "membership_expiring",
        category: "membership",
        title: "Tu membresía vence pronto",
        body: `Vence ${when}. Coordina tu renovación con ${org.name}.`,
        dedupeKey: (u) => `membership:${org.id}:${client.userId}:${ends}:${u}`,
      })
      const staff = [
        ...new Set([...(await staffOfClient(deps.db, org.id, client)), ...(await managersOf(deps.db, org.id))]),
      ]
      result.membership += await deps.notifier.send({
        userIds: staff,
        orgId: org.id,
        kind: "membership_expiring",
        category: "membership",
        title: "Membresía por vencer",
        body: `La membresía de ${name} vence ${when}.`,
        data: { clientId: client.userId },
        dedupeKey: (u) => `membership:${org.id}:${client.userId}:${ends}:${u}`,
      })
    }
  }
  return result
}
