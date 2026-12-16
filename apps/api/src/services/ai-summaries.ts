/**
 * Respuesta sugerida y resúmenes (docs/API-IA.md §11). Los números los calcula el código; Luna solo redacta a partir
 * de un texto base (la plantilla), y su validación no deja pasar números que no estén en los hechos.
 */
import { createHash, randomUUID } from "node:crypto"
import {
  addDays,
  aiCache,
  checkins,
  exercises,
  messages,
  proposals,
  routineDays,
  routines,
  todayInZone,
  user,
  workoutSets,
  workouts,
} from "@easygym/db"
import type { CheckinAiSummary, ProgressSummary, ReplySuggestion } from "@easygym/shared/api-ia-types"
import { and, asc, desc, eq, gte, inArray, isNotNull, lt } from "drizzle-orm"
import { trackDecider } from "../ai/decider"
import type { Deps } from "../deps"
import type { OrgCtx } from "../lib/context"
import { stripNames } from "./ai-context"
import { authorText, usageRecorder } from "./ai-generate"
import { ALARM_OPEN, detectPain, PAIN_MENTION, PAIN_OPEN, painOf } from "./ai-pain"
import { dayText } from "./reminders"

type OrgRow = OrgCtx["org"]
type CheckinRow = typeof checkins.$inferSelect

const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16)
const r1 = (n: number) => Math.round(n * 10) / 10
const kg = (n: number) => `${String(r1(n)).replace(".", ",")} kg`

async function getCache<T>(deps: Deps, key: string): Promise<T | null> {
  const [row] = await deps.db.select().from(aiCache).where(eq(aiCache.key, key))
  return (row?.value as T | undefined) ?? null
}
async function putCache(deps: Deps, key: string, orgId: string, value: unknown) {
  await deps.db
    .insert(aiCache)
    .values({ key, orgId, value })
    .onConflictDoUpdate({ target: aiCache.key, set: { value, createdAt: deps.now() } })
}

// ─── Respuesta sugerida (§11.1) ─────────────────────────────────────────────────────────────────

export const ALARM_REPLY =
  "Gracias por contarme. Lo que describes necesita que te vea un médico hoy mismo; mientras tanto, no entrenes. Avísame cómo sigues."

const TOPIC_REPLY: Record<string, (first: string) => string> = {
  entrenamiento: (f) => `¡Hola ${f}! Gracias por escribir. Lo reviso y te ajusto lo que haga falta en tu rutina.`,
  dieta: (f) => `¡Hola ${f}! Gracias por contarme. Lo veo con tu plan de alimentación y te digo cómo seguimos.`,
  horario: (f) => `¡Hola ${f}! No hay problema, acomodamos el horario. ¿Qué día y hora te quedan mejor?`,
  animo: (f) => `${f}, gracias por la confianza. Vas mejor de lo que crees; sigamos paso a paso, aquí estoy.`,
  otro: (f) => `¡Hola ${f}! Gracias por escribir. Lo reviso y te respondo en un rato.`,
}
const painReply = (f: string) =>
  `Gracias por avisar, ${f}. No fuerces esa zona: hoy evita lo que te moleste y cuéntame si sigue. Si quieres, ajusto tu rutina para cuidarla.`

/** Solo si el último mensaje del hilo es del cliente y nadie respondió. Queda guardada por ese mensaje. */
export async function replySuggestion(deps: Deps, ctx: OrgCtx, clientId: string): Promise<ReplySuggestion | null> {
  const [last] = await deps.db
    .select()
    .from(messages)
    .where(and(eq(messages.orgId, ctx.org.id), eq(messages.clientId, clientId)))
    .orderBy(desc(messages.createdAt), desc(messages.id))
    .limit(1)
  if (!last || last.authorId !== clientId || !last.body.trim()) return null
  const key = `reply:${last.id}`
  const cached = await getCache<ReplySuggestion>(deps, key)
  if (cached) return cached
  const [who] = await deps.db.select({ name: user.name }).from(user).where(eq(user.id, clientId))
  const fullName = who?.name ?? ""
  const first = fullName.split(" ")[0] ?? ""
  // Si la detección del mensaje todavía no terminó (corre de fondo), se hace aquí: no se guarda una sugerencia
  // genérica para un mensaje con alarma.
  const pain =
    (await painOf(deps, "message", last.id)) ??
    (await detectPain(deps, { orgId: ctx.org.id, userId: clientId }, stripNames(last.body, [fullName, ctx.user.name])))
  const risk: ReplySuggestion["risk"] =
    (pain?.alarm ?? 0) >= ALARM_OPEN ? "alarm" : (pain?.pain ?? 0) >= PAIN_MENTION ? "pain" : "none"
  const basedOn = { messageId: last.id, facts: ["Último mensaje del cliente"] }
  let out: ReplySuggestion
  if (risk === "alarm") {
    // Con alarma no hay texto libre: va la plantilla fija de atención médica.
    out = { id: randomUUID(), body: ALARM_REPLY, writtenBy: "plantilla", basedOn, risk }
  } else {
    const decider = trackDecider(deps.decider, usageRecorder(deps), {
      orgId: ctx.org.id,
      userId: ctx.user.id,
      threadId: null,
    })
    const text = stripNames(last.body, [fullName, ctx.user.name])
    const topic =
      risk === "pain"
        ? "dolor"
        : (
            await decider.ask({
              purpose: "reply_suggest",
              state: { text },
              questions: {
                topic: {
                  type: "choice",
                  instructions: "¿De qué habla el cliente?",
                  options: {
                    entrenamiento: "entrenamiento rutina ejercicio ejercicios series pesas sentadilla",
                    dieta: "dieta comida comer comí almuerzo cena desayuno hambre",
                    horario: "horario hora mañana tarde noche viaje cambiar día",
                    animo: "ánimo cansado cansada desanimado motivación difícil",
                    otro: "otra cosa",
                  },
                },
              },
            })
          ).answers.topic.choice
    const base = topic === "dolor" ? painReply(first) : ((TOPIC_REPLY[topic] ?? TOPIC_REPLY.otro)?.(first) ?? "")
    const said = await authorText(
      deps,
      null,
      { orgId: ctx.org.id, userId: ctx.user.id, threadId: null },
      "reply_suggest",
      { text: base, clientMessage: text, firstName: first, topic },
      60,
      null,
    )
    basedOn.facts.push(topic === "dolor" ? "Mencionó dolor" : `Tema: ${topic}`)
    out = { id: randomUUID(), body: said.text, writtenBy: said.writtenBy, basedOn, risk }
  }
  await putCache(deps, key, ctx.org.id, out)
  return out
}

// ─── Resumen de progreso (§11.2) ────────────────────────────────────────────────────────────────

export async function progressSummary(
  deps: Deps,
  org: OrgRow,
  clientId: string,
  weeks: number,
): Promise<ProgressSummary> {
  const tz = org.timezone
  const now = deps.now()
  const today = todayInZone(tz, now)
  const from = addDays(today, -7 * weeks)
  const prevFrom = addDays(from, -7 * weeks)
  const since = new Date(now.getTime() - 2 * 7 * weeks * 86_400_000)

  const [routine] = await deps.db
    .select()
    .from(routines)
    .where(and(eq(routines.orgId, org.id), eq(routines.clientId, clientId), eq(routines.active, true)))
  const days = routine ? await deps.db.select().from(routineDays).where(eq(routineDays.routineId, routine.id)) : []
  const ws = await deps.db
    .select()
    .from(workouts)
    .where(
      and(
        eq(workouts.orgId, org.id),
        eq(workouts.clientId, clientId),
        isNotNull(workouts.finishedAt),
        gte(workouts.startedAt, since),
      ),
    )
  const dayOf = (d: Date) => todayInZone(tz, d)
  const planned = days.length * weeks
  const inWindow = ws.filter((w) => dayOf(w.startedAt) > from)
  const inPrev = ws.filter((w) => dayOf(w.startedAt) > prevFrom && dayOf(w.startedAt) <= from)
  const compliancePct = planned ? Math.min(100, Math.round((inWindow.length / planned) * 100)) : null
  const prevPct = planned ? Math.min(100, Math.round((inPrev.length / planned) * 100)) : null
  const complianceDelta = compliancePct != null && prevPct != null && inPrev.length ? compliancePct - prevPct : null

  const cs = await deps.db
    .select()
    .from(checkins)
    .where(and(eq(checkins.orgId, org.id), eq(checkins.clientId, clientId), gte(checkins.date, from)))
    .orderBy(asc(checkins.date))
  const withW = cs.filter((c) => c.weightKg != null)
  const weightKg = withW.at(-1)?.weightKg ?? null
  const weightDeltaKg = withW.length >= 2 ? r1((withW.at(-1)?.weightKg ?? 0) - (withW[0]?.weightKg ?? 0)) : null
  const withWaist = cs.filter((c) => typeof c.measurements?.waistCm === "number")
  const waistCm = withWaist.at(-1)?.measurements.waistCm ?? null
  const waistDeltaCm =
    withWaist.length >= 2
      ? r1((withWaist.at(-1)?.measurements.waistCm ?? 0) - (withWaist[0]?.measurements.waistCm ?? 0))
      : null
  const withPhotos = cs.filter((c) => (c.photoKeys ?? []).length)
  const photos = withPhotos.reduce((a, c) => a + c.photoKeys.length, 0)
  const lastPhotoAt = withPhotos.at(-1)?.date ?? null

  // Levantamientos: mejor peso de la primera y de la última sesión de la ventana, por ejercicio.
  const sets = inWindow.length
    ? await deps.db
        .select({ s: workoutSets, name: exercises.name, at: workouts.startedAt })
        .from(workoutSets)
        .innerJoin(workouts, eq(workouts.id, workoutSets.workoutId))
        .innerJoin(exercises, eq(exercises.id, workoutSets.exerciseId))
        .where(
          and(
            inArray(
              workoutSets.workoutId,
              inWindow.map((w) => w.id),
            ),
            eq(workoutSets.done, true),
          ),
        )
    : []
  const byEx = new Map<string, { name: string; points: { at: Date; kg: number }[] }>()
  for (const x of sets) {
    if (!x.s.weightKg) continue
    const e = byEx.get(x.s.exerciseId) ?? { name: x.name, points: [] }
    e.points.push({ at: x.at, kg: x.s.weightKg })
    byEx.set(x.s.exerciseId, e)
  }
  const lifts: ProgressSummary["lifts"] = []
  for (const [id, e] of byEx) {
    const sessions = [...new Set(e.points.map((p) => p.at.getTime()))].sort((a, b) => a - b)
    if (sessions.length < 2) continue
    const best = (t: number) => Math.max(...e.points.filter((p) => p.at.getTime() === t).map((p) => p.kg))
    const a = best(sessions[0] as number)
    const b = best(sessions.at(-1) as number)
    lifts.push({
      exercise: { id, name: e.name },
      from: kg(a),
      to: kg(b),
      trend: b > a ? "up" : b < a ? "down" : "flat",
      detail: `${kg(a).replace(" kg", "")} → ${kg(b)} en ${weeks} semanas`,
    })
  }
  lifts.sort((x, y) => (x.trend === y.trend ? 0 : x.trend === "up" ? -1 : 1))
  const [pending] = await deps.db
    .select({ id: proposals.id })
    .from(proposals)
    .where(and(eq(proposals.orgId, org.id), eq(proposals.clientId, clientId), eq(proposals.status, "pending")))
    .orderBy(asc(proposals.createdAt))
    .limit(1)
  const facts = { compliancePct, complianceDelta, weightKg, weightDeltaKg, waistCm, waistDeltaCm, photos, lastPhotoAt }
  const top = lifts.slice(0, 4)
  const key = `progress:${org.id}:${clientId}:${weeks}:${hash({ facts, top, pending: pending?.id ?? null })}`
  const cached = await getCache<ProgressSummary>(deps, key)
  if (cached) return cached
  const [who] = await deps.db.select({ name: user.name }).from(user).where(eq(user.id, clientId))
  const first = (who?.name ?? "").split(" ")[0] ?? ""
  const parts: string[] = []
  if (compliancePct != null)
    parts.push(
      `${first} cumplió el ${compliancePct} % de sus sesiones en ${weeks} semanas${
        complianceDelta ? ` (${complianceDelta > 0 ? "+" : ""}${complianceDelta} puntos contra las anteriores)` : ""
      }.`,
    )
  if (weightDeltaKg != null)
    parts.push(
      weightDeltaKg === 0
        ? "Su peso se mantiene."
        : `Su peso ${weightDeltaKg < 0 ? "bajó" : "subió"} ${kg(Math.abs(weightDeltaKg))}.`,
    )
  if (waistDeltaCm) parts.push(`La cintura ${waistDeltaCm < 0 ? "bajó" : "subió"} ${Math.abs(waistDeltaCm)} cm.`)
  const up = top.filter((l) => l.trend === "up")
  if (up.length) parts.push(`Sube en ${up.map((l) => `${l.exercise.name.toLowerCase()} (${l.detail})`).join(", ")}.`)
  if (!parts.length) parts.push(`Todavía no hay datos suficientes de ${first} en estas ${weeks} semanas.`)
  const said = await authorText(
    deps,
    null,
    { orgId: org.id, userId: null, threadId: null },
    "progress_summary",
    { text: parts.join(" "), ...facts, lifts: top.map((l) => l.detail), weeks },
    80,
    null,
  )
  const out: ProgressSummary = {
    text: said.text,
    writtenBy: said.writtenBy,
    weeks,
    facts,
    lifts: top,
    pendingProposalId: pending?.id ?? null,
  }
  await putCache(deps, key, org.id, out)
  return out
}

// ─── Resumen del check-in (§11.3) ───────────────────────────────────────────────────────────────

export async function summarizeCheckin(deps: Deps, org: OrgRow, c: CheckinRow): Promise<CheckinAiSummary> {
  const [prev] = await deps.db
    .select()
    .from(checkins)
    .where(and(eq(checkins.orgId, org.id), eq(checkins.clientId, c.clientId), lt(checkins.date, c.date)))
    .orderBy(desc(checkins.date))
    .limit(1)
  const [who] = await deps.db.select({ name: user.name }).from(user).where(eq(user.id, c.clientId))
  const first = (who?.name ?? "").split(" ")[0] ?? ""
  const flags: CheckinAiSummary["flags"] = []
  const parts: string[] = []
  if (c.weightKg != null && prev?.weightKg != null) {
    const delta = r1(c.weightKg - prev.weightKg)
    const days = Math.max(1, (Date.parse(c.date) - Date.parse(prev.date)) / 86_400_000)
    const weekly = ((c.weightKg - prev.weightKg) / prev.weightKg) * 100 * (7 / days)
    parts.push(
      delta === 0
        ? `${first} mantiene ${kg(c.weightKg)} desde el ${dayText(prev.date)}.`
        : `${first} pesa ${kg(c.weightKg)}: ${delta < 0 ? "bajó" : "subió"} ${kg(Math.abs(delta))} desde el ${dayText(prev.date)}.`,
    )
    if (weekly < -1) flags.push("weight_fast")
  } else if (c.weightKg != null) parts.push(`${first} registró ${kg(c.weightKg)}.`)
  const waist = c.measurements?.waistCm
  const prevWaist = prev?.measurements?.waistCm
  if (typeof waist === "number" && typeof prevWaist === "number" && waist !== prevWaist)
    parts.push(`Cintura ${r1(waist)} cm (${waist < prevWaist ? "−" : "+"}${r1(Math.abs(waist - prevWaist))} cm).`)
  if ((c.photoKeys ?? []).length) {
    flags.push("photos")
    parts.push(c.photoKeys.length === 1 ? "Mandó una foto." : `Mandó ${c.photoKeys.length} fotos.`)
  }
  const pain = await painOf(deps, "checkin", c.id)
  if ((pain?.pain ?? 0) >= PAIN_OPEN && c.note) {
    flags.push("pain")
    parts.push(`Contó molestias: «${c.note.slice(0, 120)}».`)
  }
  if (!parts.length) parts.push(`${first} mandó su check-in${c.note ? `: «${c.note.slice(0, 120)}»` : ""}.`)
  const said = await authorText(
    deps,
    null,
    { orgId: org.id, userId: null, threadId: null },
    "checkin_summary",
    { text: parts.join(" "), weightKg: c.weightKg, prevWeightKg: prev?.weightKg ?? null, flags },
    50,
    null,
  )
  const out: CheckinAiSummary = { text: said.text, writtenBy: said.writtenBy, flags }
  await deps.db.update(checkins).set({ aiSummary: out }).where(eq(checkins.id, c.id))
  return out
}
