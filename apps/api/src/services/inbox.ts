/**
 * Inicio del equipo = bandeja «Por aprobar» (docs/API-IA.md §6.4): saludo, resumen del día, propuestas en orden de
 * mazo, lo que necesita atención y «Tu día». Todo se calcula con datos; el resumen lo redacta Luna (o la plantilla)
 * y queda guardado 1 hora mientras los números no cambien.
 */
import {
  aiCache,
  aiDrafts,
  aiThreads,
  checkins,
  clientProfiles,
  clients,
  diets,
  foodLogs,
  notificationPrefs,
  proposals,
  routineDays,
  routines,
  startOfDayInZone,
  todayInZone,
  user,
  workoutSets,
  workouts,
} from "@easygym/db"
import type { ClientListState, DayItem, Inbox } from "@easygym/shared/api-ia-types"
import { and, desc, eq, gt, gte, inArray, isNull, like, ne } from "drizzle-orm"
import type { Deps } from "../deps"
import { visibleClientsWhere } from "../lib/access"
import type { OrgCtx } from "../lib/context"
import { visibleProposals } from "../routes/proposals"
import { shortDay } from "./ai-context"
import { authorText } from "./ai-generate"
import { threadsOut } from "./ai-threads"
import { hireRequestsOut, orgHireRequests } from "./hire"
import { deckOrder, proposalsOut } from "./proposals"
import { localClock } from "./reminders"

export const SUMMARY_TTL_MS = 3600_000
const TIME_OF_DAY: Record<string, string> = { temprano: "07:00", mediodia: "12:30", tarde: "17:00", noche: "20:00" }
const MISSED_AFTER_MIN = 180
const NO_WORKOUT_DAYS = 7
const NO_FOOD_DAYS = 3

type Attention = Inbox["attention"][number]

function canKind(ctx: OrgCtx, kind: "routine" | "diet", nutritionistId: string | null) {
  const r = ctx.role
  if (r === "owner" || r === "admin") return true
  if (kind === "routine") return r === "trainer"
  return r === "nutritionist" || (r === "trainer" && !nutritionistId)
}

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}

type People = { c: typeof clients.$inferSelect; name: string; image: string | null }[]

/** Los clientes activos que esta persona ve, con su nombre y foto. */
export async function visiblePeople(deps: Deps, ctx: OrgCtx, only?: string[]): Promise<People> {
  return deps.db
    .select({ c: clients, name: user.name, image: user.image })
    .from(clients)
    .innerJoin(user, eq(user.id, clients.userId))
    .where(
      and(
        visibleClientsWhere(ctx),
        eq(clients.status, "active"),
        ...(only ? [inArray(clients.userId, only.length ? only : [""])] : []),
      ),
    )
}

/**
 * «Necesitan atención» (§6.4) de estos clientes, con lo que se leyó para calcularlo (la bandeja lo reusa para «Tu
 * día»). Las mismas reglas dan el estado de la lista de clientes (`GET /api/clients`).
 */
export async function attentionOf(deps: Deps, ctx: OrgCtx, people: People) {
  const tz = ctx.org.timezone
  const now = deps.now()
  const today = todayInZone(tz, now)
  const startToday = startOfDayInZone(today, tz)
  const ids = people.map((p) => p.c.userId)
  const face = (id: string) => {
    const p = people.find((x) => x.c.userId === id)
    return { id, name: p?.name ?? "Cliente", image: p?.image ?? null }
  }
  const [rs, ds, recent, todayWs, logs, pendingCheckins, profiles, prefs, painMarks] = ids.length
    ? await Promise.all([
        deps.db
          .select({ id: routines.id, clientId: routines.clientId })
          .from(routines)
          .where(
            and(
              eq(routines.orgId, ctx.org.id),
              inArray(routines.clientId, ids),
              eq(routines.active, true),
              eq(routines.isTemplate, false),
            ),
          ),
        deps.db
          .select({ id: diets.id, clientId: diets.clientId })
          .from(diets)
          .where(
            and(
              eq(diets.orgId, ctx.org.id),
              inArray(diets.clientId, ids),
              eq(diets.active, true),
              eq(diets.isTemplate, false),
            ),
          ),
        deps.db
          .select({ clientId: workouts.clientId })
          .from(workouts)
          .where(
            and(
              eq(workouts.orgId, ctx.org.id),
              inArray(workouts.clientId, ids),
              gte(workouts.startedAt, new Date(now.getTime() - NO_WORKOUT_DAYS * 86_400_000)),
            ),
          ),
        deps.db
          .select()
          .from(workouts)
          .where(
            and(eq(workouts.orgId, ctx.org.id), inArray(workouts.clientId, ids), gte(workouts.startedAt, startToday)),
          ),
        deps.db
          .selectDistinct({ clientId: foodLogs.clientId })
          .from(foodLogs)
          .where(
            and(
              eq(foodLogs.orgId, ctx.org.id),
              inArray(foodLogs.clientId, ids),
              gte(foodLogs.date, todayInZone(tz, new Date(now.getTime() - NO_FOOD_DAYS * 86_400_000))),
            ),
          ),
        deps.db
          .select()
          .from(checkins)
          .where(and(eq(checkins.orgId, ctx.org.id), inArray(checkins.clientId, ids), isNull(checkins.reviewedAt))),
        deps.db.select().from(clientProfiles).where(inArray(clientProfiles.userId, ids)),
        deps.db.select().from(notificationPrefs).where(inArray(notificationPrefs.userId, ids)),
        deps.db
          .select()
          .from(aiCache)
          .where(
            and(
              like(aiCache.key, `pain_mentioned:${ctx.org.id}:%`),
              gte(aiCache.createdAt, new Date(now.getTime() - 7 * 86_400_000)),
            ),
          ),
      ])
    : [[], [], [], [], [], [], [], [], []]

  const days = rs.length
    ? await deps.db
        .select()
        .from(routineDays)
        .where(
          inArray(
            routineDays.routineId,
            rs.map((r) => r.id),
          ),
        )
    : []
  const liveSets = todayWs.filter((w) => !w.finishedAt).length
    ? await deps.db
        .select()
        .from(workoutSets)
        .where(
          inArray(
            workoutSets.workoutId,
            todayWs.filter((w) => !w.finishedAt).map((w) => w.id),
          ),
        )
    : []

  // ─── Atención ──────────────────────────────────────────────────────────────────────────────────
  const attention: Attention[] = []
  for (const p of people) {
    const id = p.c.userId
    const first = p.name.split(" ")[0]
    const hasRoutine = rs.some((r) => r.clientId === id)
    const hasDiet = ds.some((d) => d.clientId === id)
    const mark = painMarks.find((m) => m.key === `pain_mentioned:${ctx.org.id}:${id}`)
    if (mark)
      attention.push({
        client: face(id),
        kind: "pain_mentioned",
        detail: `${first} mencionó molestias, revisa: «${String((mark.value as { quote?: string }).quote ?? "").slice(0, 80)}»`,
        action: { kind: "open_chat", id },
      })
    for (const c of pendingCheckins.filter((x) => x.clientId === id))
      attention.push({
        client: face(id),
        kind: "checkin_pending",
        detail: `Check-in del ${shortDay(c.date)} sin revisar`,
        action: { kind: "review_checkin", id: c.id },
      })
    if (!hasRoutine && canKind(ctx, "routine", p.c.nutritionistId))
      attention.push({
        client: face(id),
        kind: "no_plan",
        detail: "No tiene rutina",
        action: { kind: "create_routine" },
      })
    if (!hasDiet && canKind(ctx, "diet", p.c.nutritionistId) && ctx.role !== "trainer")
      attention.push({ client: face(id), kind: "no_plan", detail: "No tiene dieta", action: { kind: "create_diet" } })
    if (hasRoutine && !recent.some((w) => w.clientId === id))
      attention.push({
        client: face(id),
        kind: "no_workout",
        detail: `No entrena hace ${NO_WORKOUT_DAYS} días o más`,
        action: { kind: "open_chat", id },
      })
    if (hasDiet && !logs.some((l) => l.clientId === id))
      attention.push({
        client: face(id),
        kind: "no_food_log",
        detail: `No registra comidas hace ${NO_FOOD_DAYS} días`,
        action: { kind: "open_chat", id },
      })
    const ends = p.c.membershipEndsAt
    if (ends && ends >= today && ends <= todayInZone(tz, new Date(now.getTime() + 7 * 86_400_000)))
      attention.push({
        client: face(id),
        kind: "membership_expiring",
        detail: `Su membresía vence el ${shortDay(ends)}`,
        action: { kind: "open_profile", id },
      })
    const prof = profiles.find((x) => x.userId === id)
    if (!prof?.goal || !prof.level)
      attention.push({
        client: face(id),
        kind: "profile_incomplete",
        detail: "Falta completar su ficha",
        action: { kind: "open_profile", id },
      })
  }

  return { attention, rs, days, todayWs, liveSets, pendingCheckins, profiles, prefs }
}

/** Qué pesa más cuando un cliente tiene varias cosas. */
const ATTENTION_ORDER: Inbox["attention"][number]["kind"][] = [
  "pain_mentioned",
  "checkin_pending",
  "no_workout",
  "no_food_log",
  "membership_expiring",
  "profile_incomplete",
]

/**
 * Estado de cada cliente en la lista (§6.5), con las reglas de «Necesitan atención» y las propuestas pendientes:
 * `propuesta` (hay una por aprobar), `atencion` (dolor, check-in sin revisar, no entrena, no registra comidas,
 * membresía por vencer o ficha incompleta), `sin_plan` (le falta la rutina o la dieta que esta persona arma) o
 * `al_dia`. Solo clientes activos que esta persona ve; los demás no salen en el mapa.
 */
export async function clientStates(deps: Deps, ctx: OrgCtx, ids: string[]) {
  const out = new Map<string, { state: ClientListState; detail: string | null }>()
  if (!ids.length) return out
  const people = await visiblePeople(deps, ctx, ids)
  if (!people.length) return out
  const { attention } = await attentionOf(deps, ctx, people)
  const pending = await visibleProposals(deps, ctx, [
    inArray(proposals.status, ["pending", "blocked_risk"]),
    inArray(
      proposals.clientId,
      people.map((p) => p.c.userId),
    ),
  ])
  for (const p of people) {
    const id = p.c.userId
    const proposal = pending.filter((x) => x.clientId === id).sort(deckOrder)[0]
    const mine = attention.filter((a) => a.client.id === id)
    const urgent = mine
      .filter((a) => a.kind !== "no_plan")
      .sort((a, b) => ATTENTION_ORDER.indexOf(a.kind) - ATTENTION_ORDER.indexOf(b.kind))[0]
    const missing = mine.filter((a) => a.kind === "no_plan")
    if (proposal) out.set(id, { state: "propuesta", detail: proposal.title })
    else if (urgent) out.set(id, { state: "atencion", detail: urgent.detail })
    else if (missing.length)
      out.set(id, {
        state: "sin_plan",
        detail: missing.length > 1 ? "No tiene rutina ni dieta" : (missing[0]?.detail ?? null),
      })
    else out.set(id, { state: "al_dia", detail: null })
  }
  return out
}

export async function inboxFor(deps: Deps, ctx: OrgCtx): Promise<Inbox> {
  const tz = ctx.org.timezone
  const now = deps.now()
  const today = todayInZone(tz, now)
  const weekday = localClock(now, tz).weekday
  const nowMin = localClock(now, tz).minutes

  const people = await visiblePeople(deps, ctx)
  const face = (id: string) => {
    const p = people.find((x) => x.c.userId === id)
    return { id, name: p?.name ?? "Cliente", image: p?.image ?? null }
  }
  const { attention, rs, days, todayWs, liveSets, pendingCheckins, profiles, prefs } = await attentionOf(
    deps,
    ctx,
    people,
  )

  // ─── Tu día ───────────────────────────────────────────────────────────────────────────────────
  const day: DayItem[] = []
  for (const r of rs) {
    const id = r.clientId as string
    const first = face(id).name.split(" ")[0] ?? ""
    const planned = days.find((d) => d.routineId === r.id && d.weekday === weekday)
    const pref = prefs.find((x) => x.userId === id)?.prefs as
      | { workoutReminder?: { enabled: boolean; time: string } }
      | undefined
    const prof = profiles.find((x) => x.userId === id)
    const time =
      (pref?.workoutReminder?.enabled ? pref.workoutReminder.time : null) ??
      (prof?.timeOfDay ? TIME_OF_DAY[prof.timeOfDay] : null) ??
      ""
    const mine = todayWs.filter((w) => w.clientId === id)
    for (const w of mine) {
      if (w.finishedAt)
        day.push({
          time: localHm(w.finishedAt, tz),
          client: { id, name: first },
          kind: "workout_done",
          title: `${first} terminó`,
          detail: w.dayName,
          workoutId: w.id,
        })
      else {
        const sets = liveSets.filter((s) => s.workoutId === w.id)
        const done = sets.filter((s) => s.done).length
        day.push({
          time: localHm(w.startedAt, tz),
          client: { id, name: first },
          kind: "workout_live",
          title: `${first} está entrenando`,
          detail: `Entrenando ahora · serie ${Math.min(done + 1, sets.length)} de ${sets.length}`,
          workoutId: w.id,
        })
      }
    }
    if (planned && !mine.length) {
      const missed = time && nowMin > toMin(time) + MISSED_AFTER_MIN
      day.push({
        time,
        client: { id, name: first },
        kind: missed ? "workout_missed" : "workout_planned",
        title: missed ? `${first} no entrenó` : `${first} entrena`,
        detail: planned.focus ? `${planned.name} · ${planned.focus}` : planned.name,
      })
    }
  }
  for (const c of pendingCheckins.filter((x) => x.date === today))
    day.push({
      time: localHm(c.createdAt, tz),
      client: { id: c.clientId, name: face(c.clientId).name.split(" ")[0] as string },
      kind: "checkin_review",
      title: "Check-in para revisar",
      detail: c.note ? c.note.slice(0, 80) : "Sin nota",
      checkinId: c.id,
    })
  day.sort((a, b) => (a.time || "99").localeCompare(b.time || "99"))

  // ─── Propuestas y resumen ──────────────────────────────────────────────────────────────────────
  const pending = (await visibleProposals(deps, ctx, [inArray(proposals.status, ["pending", "blocked_risk"])])).sort(
    deckOrder,
  )
  const items = await proposalsOut(deps, tz, pending.slice(0, 20))
  const training = day.filter((d) => d.kind !== "checkin_review").length
  // Personas, no cosas: Inicio agrupa la atención por cliente («Necesitan atención · 3»), y el resumen dice lo mismo.
  const facts = {
    training,
    clients: people.length,
    proposals: pending.length,
    attention: new Set(attention.map((a) => a.client.id)).size,
  }
  const summary = people.length ? await daySummary(deps, ctx, facts) : null
  const drafts = await readyDrafts(
    deps,
    ctx,
    people.map((p) => p.c.userId),
  )
  // Solicitudes del catálogo (§9.3): a quien van, o al owner/admin del espacio que las recibe.
  const hires = await orgHireRequests(deps, { userId: ctx.user.id, orgId: ctx.org.id, role: ctx.role }, "pending")
  return {
    greeting: { name: ctx.user.name.split(" ")[0] as string, date: today },
    summary,
    proposals: { total: pending.length, items },
    drafts: { total: drafts.length, items: await threadsOut(deps, tz, drafts.slice(0, 20)) },
    hireRequests: await hireRequestsOut(deps, hires, tz),
    attention,
    day,
  }
}

/**
 * «Por aprobar»: rutinas y dietas nuevas (y ajustes en un hilo) con un borrador listo que nadie aprobó ni descartó,
 * de clientes que esta persona ve o plantillas que creó ella. Las más recientes primero.
 */
async function readyDrafts(deps: Deps, ctx: OrgCtx, visibleClients: string[]) {
  const rows = await deps.db
    .select({ t: aiThreads })
    .from(aiThreads)
    .innerJoin(aiDrafts, eq(aiDrafts.threadId, aiThreads.id))
    .where(
      and(
        eq(aiThreads.orgId, ctx.org.id),
        eq(aiThreads.status, "open"),
        ne(aiThreads.kind, "coach"),
        gt(aiDrafts.currentVersion, 0),
        isNull(aiDrafts.approvedVersion),
      ),
    )
    .orderBy(desc(aiThreads.lastActivityAt), desc(aiThreads.id))
  const seen = new Set(visibleClients)
  return rows
    .map((r) => r.t)
    .filter((t) => (t.clientId ? ctx.clientScope === "all" || seen.has(t.clientId) : t.createdBy === ctx.user.id))
}

function localHm(d: Date, tz: string) {
  const m = localClock(d, tz).minutes
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export function daySummaryText(f: Record<string, number>) {
  const n = f.clients ?? 0
  const t = f.training ?? 0
  const parts = [
    n === 1
      ? t
        ? "Hoy entrena tu cliente."
        : "Hoy tu cliente no tiene sesión planeada."
      : t
        ? `Hoy ${t === 1 ? "entrena" : "entrenan"} ${t} de tus ${n} clientes.`
        : `Hoy no hay sesiones planeadas entre tus ${n} clientes.`,
  ]
  if (f.proposals) parts.push(`Tienes ${plural(f.proposals, "propuesta", "propuestas")} por aprobar.`)
  if (f.attention) parts.push(`${plural(f.attention, "cliente necesita", "clientes necesitan")} tu atención.`)
  return parts.join(" ")
}

/** Resumen del día (§11.4): guardado 1 hora; si los números cambian, se rehace. */
async function daySummary(deps: Deps, ctx: OrgCtx, facts: Record<string, number>) {
  const key = `day_summary:${ctx.org.id}:${ctx.user.id}`
  const [cached] = await deps.db.select().from(aiCache).where(eq(aiCache.key, key))
  const v = cached?.value as
    | { facts: Record<string, number>; text: string; writtenBy: "luna" | "plantilla" }
    | undefined
  if (
    cached &&
    v &&
    deps.now().getTime() - cached.createdAt.getTime() < SUMMARY_TTL_MS &&
    JSON.stringify(v.facts) === JSON.stringify(facts)
  )
    return { text: v.text, writtenBy: v.writtenBy, facts }
  const out = await authorText(
    deps,
    null,
    { orgId: ctx.org.id, userId: ctx.user.id, threadId: null },
    "day_summary",
    { text: daySummaryText(facts), ...facts },
    40,
    null,
  )
  const value = { facts, text: out.text, writtenBy: out.writtenBy }
  await deps.db
    .insert(aiCache)
    .values({ key, orgId: ctx.org.id, value })
    .onConflictDoUpdate({ target: aiCache.key, set: { value, createdAt: deps.now() } })
  return { text: out.text, writtenBy: out.writtenBy, facts }
}
