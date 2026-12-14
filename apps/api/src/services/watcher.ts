/**
 * El vigilante (docs/API-IA.md §6.2): reglas DETERMINISTAS sobre los datos del cliente que arman propuestas con el
 * mismo motor de edición y los mismos filtros de seguridad que los hilos. Nada se aplica solo: todo pasa por la
 * bandeja «Por aprobar». Las reglas son funciones puras sobre lo cargado (así se prueban con datos sembrados).
 */
import {
  addDays,
  checkins,
  clients,
  dayInZone,
  foodLogs,
  mondayOf,
  riskSignals,
  routines,
  todayInZone,
  workoutSets,
  workouts,
} from "@easygym/db"
import { INJURY_LOAD_MIN } from "@easygym/shared/ai/clinical"
import { samePattern } from "@easygym/shared/ai/swap"
import type { DietDraft, Joint, RoutineDraft, RoutineRow } from "@easygym/shared/api-ia-types"
import { and, eq, gte, inArray, isNotNull, isNull } from "drizzle-orm"
import type { Deps } from "../deps"
import { alternativesFor, replaceRow } from "./ai-chat"
import { retargetKcal } from "./ai-chat-more"
import { planWorld, type ThreadWorld } from "./ai-threads"
import { activePlanId, type PlanDraft, planDraftOf } from "./plan-draft"
import { createProposal, expireDue, type NewProposal, orgRow } from "./proposals"

type OrgRow = Awaited<ReturnType<typeof orgRow>>

export const RULE_PICK = { by: "regla", confidence: null, slot: null } as const
export const INCOMPLETE_MAX = 0.75
export const ADHERENCE_MIN = 0.5
export const WEIGHT_FLAT_PCT = 0.2
export const WEIGHT_FAST_PCT = 1
/** Cintura: 1 cm menos en esas 3 semanas ya es grasa que se va aunque la balanza no lo muestre. */
export const WAIST_DROP_CM = 1
export const FOOD_OFF_PCT = 15
export const KCAL_STEP_DOWN = 125
export const KCAL_STEP_UP = 150
export const PROGRESSION_KG = 2.5

const JOINT_NAME: Record<Joint, string> = {
  rodilla: "la rodilla",
  espalda_baja: "la espalda baja",
  hombro: "el hombro",
  codo: "el codo",
  muneca: "la muñeca",
  cadera: "la cadera",
  tobillo: "el tobillo",
  cuello: "el cuello",
}

// ─── Datos ──────────────────────────────────────────────────────────────────────────────────────

export type SessionSet = { rowId: string; done: boolean; reps: number | null; weightKg: number | null }
export type Session = { id: string; date: string; dayId: string; sets: SessionSet[] }
export type PainSignal = {
  id: string
  joint: Joint
  quote: string | null
  date: string
  source: "checkin" | "message" | "request"
}

export type ClientData = {
  clientId: string
  firstName: string
  today: string
  goal: string | null
  routine: (PlanDraft & { kind: "routine" }) | null
  routineSince: string | null
  diet: (PlanDraft & { kind: "diet" }) | null
  dietSince: string | null
  sessions: Session[]
  pains: PainSignal[]
  weights: { date: string; kg: number }[]
  /** Cintura de los check-ins (cm), del más viejo al más nuevo. */
  waists?: { date: string; cm: number }[]
  foodDays: { date: string; kcal: number }[]
  routineWorld: ThreadWorld | null
  dietWorld: ThreadWorld | null
}

export type Draft = Omit<NewProposal, "base" | "clientId" | "source"> & {
  base: PlanDraft
  source?: NewProposal["source"]
}

const clone = <T>(x: T): T => structuredClone(x)
const rowsOf = (d: RoutineDraft) => d.days.flatMap((day) => day.rows.map((row) => ({ day, row })))
const exRef = (row: RoutineRow) => ({ id: row.exerciseId, name: row.exercise.name })

// ─── Reglas de rutina ───────────────────────────────────────────────────────────────────────────

/** Las 2 últimas sesiones de un día donde aparece la fila (una fila nueva no tiene historia: no se juzga). */
function lastTwoWith(data: ClientData, dayKey: string, rowId: string) {
  const list = data.sessions
    .filter((s) => s.dayId === dayKey && s.sets.some((x) => x.rowId === rowId))
    .sort((a, b) => b.date.localeCompare(a.date))
  return list.slice(0, 2)
}

function jointSum(w: ThreadWorld, exerciseId: string) {
  const s = w.exercises.get(exerciseId)?.safety
  return s ? (Object.values(s.jointLoad) as number[]).reduce((a, b) => a + b, 0) : 0
}

export function setsIncomplete(data: ClientData): Draft[] {
  const plan = data.routine
  const w = data.routineWorld
  if (!plan || !w) return []
  const out: Draft[] = []
  for (const { day, row } of rowsOf(plan.draft)) {
    const two = lastTwoWith(data, day.key, row.rowId)
    if (two.length < 2) continue
    const sessions = two.map((s) => ({
      date: s.date,
      done: s.sets.filter((x) => x.rowId === row.rowId && x.done).length,
      planned: row.sets,
    }))
    const done = sessions.reduce((a, s) => a + s.done, 0)
    if (done / (row.sets * 2) >= INCOMPLETE_MAX) continue
    const after = clone(plan.draft)
    const target = after.days.find((d) => d.key === day.key)?.rows.find((r) => r.rowId === row.rowId) as RoutineRow
    const inDay = new Set(day.rows.map((r) => r.exerciseId))
    const softer = alternativesFor(row, inDay, w).find((ex) => jointSum(w, ex.id) < jointSum(w, row.exerciseId))
    let title: string
    if (softer) {
      replaceRow(target, softer, w, RULE_PICK)
      title = `Cambiar ${row.exercise.name.toLowerCase()} por ${softer.name.toLowerCase()}`
    } else if (row.sets > 2) {
      target.sets = row.sets - 1
      title = `Bajar ${row.exercise.name.toLowerCase()} a ${target.sets} series`
    } else continue
    out.push({
      kind: "routine_adjust",
      rule: "sets_incomplete",
      target: row.rowId,
      title,
      reason: `No completó ${row.exercise.name.toLowerCase()} en sus 2 últimas sesiones (${done} de ${row.sets * 2} series).`,
      why: softer
        ? `En las 2 últimas sesiones del ${day.name} hizo ${done} de ${row.sets * 2} series de ${row.exercise.name.toLowerCase()}. ${softer.name} trabaja lo mismo con menos carga en las articulaciones.`
        : `En las 2 últimas sesiones del ${day.name} hizo ${done} de ${row.sets * 2} series de ${row.exercise.name.toLowerCase()}. Con una serie menos puede terminarlo y sostenerlo.`,
      evidence: [{ type: "sets_incomplete", exercise: exRef(row), dayName: day.name, sessions }],
      base: plan,
      after,
      scope: { dayId: day.key, dayName: day.name },
    })
  }
  return out
}

export function easyCompletion(data: ClientData): Draft[] {
  const plan = data.routine
  if (!plan) return []
  const out: Draft[] = []
  for (const { day, row } of rowsOf(plan.draft)) {
    if (row.repsMax == null || row.durationS != null) continue
    const two = lastTwoWith(data, day.key, row.rowId)
    if (two.length < 2) continue
    const easy = two.every((s) => {
      const sets = s.sets.filter((x) => x.rowId === row.rowId)
      return (
        sets.filter((x) => x.done).length >= row.sets &&
        sets.every((x) => !x.done || (x.reps ?? 0) >= (row.repsMax ?? 0))
      )
    })
    if (!easy) continue
    const last = (two[0] as Session).sets.filter((x) => x.rowId === row.rowId && x.done)
    const kg = Math.max(0, ...last.map((x) => x.weightKg ?? 0))
    const after = clone(plan.draft)
    const target = after.days.find((d) => d.key === day.key)?.rows.find((r) => r.rowId === row.rowId) as RoutineRow
    let title: string
    let why: string
    if (kg > 0) {
      target.targetWeightKg = Math.round((kg + PROGRESSION_KG) * 10) / 10
      title = `Subir ${row.exercise.name.toLowerCase()} a ${target.targetWeightKg} kg`
      why = `Hizo todas las series y repeticiones con ${kg} kg en sus 2 últimas sesiones: está listo para ${target.targetWeightKg} kg.`
    } else {
      target.repsMin = (row.repsMin ?? row.repsMax) + 1
      target.repsMax = row.repsMax + 1
      title = `Subir ${row.exercise.name.toLowerCase()} a ${target.repsMin}-${target.repsMax} repeticiones`
      why = `Hizo todas las series al tope de repeticiones en sus 2 últimas sesiones: puede sumar una repetición.`
    }
    out.push({
      kind: "progression",
      rule: "easy_completion",
      target: row.rowId,
      title,
      reason: `Completó todo al tope en sus 2 últimas sesiones de ${row.exercise.name.toLowerCase()}.`,
      why,
      evidence: [{ type: "easy_completion", exercise: exRef(row), sessions: 2 }],
      base: plan,
      after,
      scope: { dayId: day.key, dayName: day.name },
    })
  }
  return out
}

export function loadStall(data: ClientData): Draft[] {
  const plan = data.routine
  const w = data.routineWorld
  if (!plan || !w) return []
  const out: Draft[] = []
  for (const { day, row } of rowsOf(plan.draft)) {
    if (row.durationS != null) continue
    const weeks = new Map<string, { weightKg: number; reps: number; complete: boolean }>()
    for (const s of data.sessions.filter((x) => x.dayId === day.key).sort((a, b) => b.date.localeCompare(a.date))) {
      const sets = s.sets.filter((x) => x.rowId === row.rowId)
      if (!sets.length) continue
      const week = mondayOf(s.date)
      if (weeks.has(week)) continue
      const top = sets.reduce(
        (a, x) =>
          (x.weightKg ?? 0) > a.weightKg || ((x.weightKg ?? 0) === a.weightKg && (x.reps ?? 0) > a.reps)
            ? { weightKg: x.weightKg ?? 0, reps: x.reps ?? 0 }
            : a,
        { weightKg: 0, reps: 0 },
      )
      weeks.set(week, { ...top, complete: sets.filter((x) => x.done).length >= row.sets })
    }
    const recent = [...weeks.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 3)
    if (recent.length < 3) continue
    const [first] = recent
    const top = (first as (typeof recent)[number])[1]
    const stalled =
      top.weightKg > 0 &&
      recent.every(([, x]) => x.complete && x.weightKg === top.weightKg && x.reps === top.reps) &&
      // Semanas seguidas.
      recent.every(([wk], i) => i === 0 || addDays(wk, 7) === (recent[i - 1] as (typeof recent)[number])[0])
    if (!stalled) continue
    const after = clone(plan.draft)
    const target = after.days.find((d) => d.key === day.key)?.rows.find((r) => r.rowId === row.rowId) as RoutineRow
    const inDay = new Set(day.rows.map((r) => r.exerciseId))
    // Estancamiento: una variante del mismo patrón (el segundo nivel no aplica a un cambio por progresión).
    const variant = alternativesFor(row, inDay, w).find((ex) => samePattern(row, ex))
    let title: string
    if (variant) {
      replaceRow(target, variant, w, RULE_PICK)
      title = `Cambiar ${row.exercise.name.toLowerCase()} por ${variant.name.toLowerCase()}`
    } else {
      const [min, max] = (row.repsMax ?? 0) >= 10 ? [6, 8] : [10, 12]
      Object.assign(target, { repsMin: min, repsMax: max })
      title = `Cambiar ${row.exercise.name.toLowerCase()} a ${min}-${max} repeticiones`
    }
    out.push({
      kind: "routine_adjust",
      rule: "load_stall",
      target: row.rowId,
      title,
      reason: `Lleva 3 semanas con ${top.weightKg} kg × ${top.reps} en ${row.exercise.name.toLowerCase()}.`,
      why: `Hace 3 semanas que su mejor serie de ${row.exercise.name.toLowerCase()} es ${top.weightKg} kg × ${top.reps}, con todas las series hechas. Cambiar el estímulo ayuda a destrabarlo.`,
      evidence: [
        { type: "load_stall", exercise: exRef(row), weeks: 3, topSet: { weightKg: top.weightKg, reps: top.reps } },
      ],
      base: plan,
      after,
      scope: { dayId: day.key, dayName: day.name },
    })
  }
  return out
}

export function adherenceLow(data: ClientData): Draft[] {
  const plan = data.routine
  if (!plan || !data.routineSince) return []
  const from = addDays(data.today, -14)
  if (data.routineSince > from) return []
  const planned = plan.draft.days.length * 2
  const done = data.sessions.filter((s) => s.date > from).length
  if (!planned || done / planned >= ADHERENCE_MIN) return []
  const after = clone(plan.draft)
  let title: string
  let why: string
  if (after.days.length > 2) {
    const dropped = after.days.pop() as RoutineDraft["days"][number]
    after.daysPerWeek = after.days.length
    title = `Pasar a ${after.days.length} días por semana`
    why = `En 2 semanas hizo ${done} de ${planned} sesiones. Con ${after.days.length} días (sin el ${dropped.name}) le es más fácil cumplir.`
  } else {
    let trimmed = 0
    for (const d of after.days)
      if (d.rows.length > 3) {
        d.rows.pop()
        trimmed++
      }
    if (!trimmed) return []
    title = "Sesiones más cortas"
    why = `En 2 semanas hizo ${done} de ${planned} sesiones. Con un ejercicio menos por día las sesiones son más cortas y fáciles de sostener.`
  }
  return [
    {
      kind: "routine_adjust",
      rule: "adherence_low",
      target: "routine",
      title,
      reason: `Hizo ${done} de ${planned} sesiones en las 2 últimas semanas.`,
      why,
      evidence: [{ type: "adherence", weeks: 2, planned, done }],
      base: plan,
      after,
    },
  ]
}

export function painReported(data: ClientData): Draft[] {
  const plan = data.routine
  const w = data.routineWorld
  if (!plan || !w) return []
  const out: Draft[] = []
  for (const joint of new Set(data.pains.map((p) => p.joint))) {
    const signal = data.pains.filter((p) => p.joint === joint).sort((a, b) => b.date.localeCompare(a.date))[0]
    const after = clone(plan.draft)
    const swaps: string[] = []
    for (const day of after.days) {
      const inDay = new Set(day.rows.map((r) => r.exerciseId))
      const kept: RoutineRow[] = []
      for (const row of day.rows) {
        const load = w.exercises.get(row.exerciseId)?.safety?.jointLoad[joint] ?? 0
        if (load < INJURY_LOAD_MIN) {
          kept.push(row)
          continue
        }
        // `alternativesFor` ya excluye lo que carga una articulación con dolor abierto (ficha de hoy).
        const alt = alternativesFor(row, inDay, w)[0]
        if (alt) {
          const before = row.exercise.name
          replaceRow(row, alt, w, RULE_PICK)
          inDay.add(alt.id)
          kept.push(row)
          swaps.push(`${before.toLowerCase()} por ${alt.name.toLowerCase()}`)
        } else swaps.push(`quitar ${row.exercise.name.toLowerCase()}`)
      }
      day.rows = kept
    }
    if (!swaps.length) continue
    out.push({
      kind: "routine_adjust",
      rule: "pain_reported",
      target: joint,
      priority: "risk",
      title: `Cuidar ${JOINT_NAME[joint]}`,
      reason: `Mencionó dolor en ${JOINT_NAME[joint]}.`,
      why: `Dijo que le duele ${JOINT_NAME[joint]}. Propongo ${swaps.slice(0, 3).join("; ")}, para que no cargue esa zona mientras lo revisas.`,
      evidence: [
        ...(signal?.quote
          ? [
              {
                type: "quote" as const,
                source: "message" as const,
                refId: signal.id,
                date: signal.date,
                text: signal.quote,
              },
            ]
          : []),
        { type: "profile", field: "injuries", text: `Dolor en ${JOINT_NAME[joint]}`, since: signal?.date ?? null },
      ],
      base: plan,
      after,
    })
  }
  return out
}

// ─── Reglas de dieta ────────────────────────────────────────────────────────────────────────────

/** La dieta con otra meta (mismo motor que el chat: piso absoluto y porciones resueltas otra vez). */
function retarget(d: DietDraft, n: number, w: ThreadWorld) {
  const out = retargetKcal(d, n, w)
  return out.kcal === d.targets.kcal ? null : out
}

function weeklyPct(points: { date: string; kg: number }[]) {
  const first = points[0]
  const last = points.at(-1)
  if (!first || !last || first.kg <= 0) return null
  const days = (Date.parse(last.date) - Date.parse(first.date)) / 86_400_000
  if (days < 7) return null
  return ((last.kg - first.kg) / first.kg) * 100 * (7 / days)
}

export function weightRules(data: ClientData): Draft[] {
  const plan = data.diet
  const w = data.dietWorld
  if (!plan || !w) return []
  const target = plan.draft.targets.kcal
  const round1 = (n: number) => Math.round(n * 10) / 10
  // Pérdida rápida: 2 semanas.
  const two = data.weights.filter((p) => p.date >= addDays(data.today, -15))
  const fast = two.length >= 2 ? weeklyPct(two) : null
  if (
    fast != null &&
    fast < -WEIGHT_FAST_PCT &&
    (Date.parse(two.at(-1)?.date ?? "") - Date.parse(two[0]?.date ?? "")) / 86_400_000 >= 12
  ) {
    const next = retarget(plan.draft, target + KCAL_STEP_UP, w)
    if (!next) return []
    const kcal = next.kcal
    return [
      {
        kind: "diet_adjust",
        rule: "weight_fast",
        target: "kcal",
        priority: "risk",
        title: `Subir a ${kcal} kcal`,
        reason: `Baja ${round1(-fast)} % de su peso por semana.`,
        why: `En 2 semanas bajó ${round1(-fast)} % por semana, más rápido de lo prudente. Pasar de ${target} a ${kcal} kcal cuida su masa muscular.`,
        evidence: [{ type: "weight_trend", points: two, weeklyPct: round1(fast) }],
        base: plan,
        after: next.draft,
      },
    ]
  }
  // Peso estancado: 3 semanas, registrando comidas ≥ 70 % de los días.
  const goal = data.goal
  if (goal !== "bajar_grasa" && goal !== "ganar_musculo") return []
  const three = data.weights.filter((p) => p.date >= addDays(data.today, -24))
  const flat = three.length >= 3 ? weeklyPct(three) : null
  const span = (Date.parse(three.at(-1)?.date ?? "") - Date.parse(three[0]?.date ?? "")) / 86_400_000
  const logged = data.foodDays.filter((f) => f.date > addDays(data.today, -21)).length
  if (flat == null || span < 19 || Math.abs(flat) > WEIGHT_FLAT_PCT || logged < 21 * 0.7) return []
  // Bajando grasa, el peso quieto con la cintura bajando es recomposición: el plan funciona, no se recorta.
  if (goal === "bajar_grasa") {
    const waists = (data.waists ?? []).filter((p) => p.date >= addDays(data.today, -24))
    const first = waists[0]
    const last = waists.at(-1)
    if (first && last && last.date > first.date && first.cm - last.cm >= WAIST_DROP_CM) return []
  }
  const next = retarget(plan.draft, goal === "bajar_grasa" ? target - KCAL_STEP_DOWN : target + KCAL_STEP_UP, w)
  if (!next) return []
  const kcal = next.kcal
  return [
    {
      kind: "diet_adjust",
      rule: "weight_flat",
      target: "kcal",
      title: goal === "bajar_grasa" ? `Bajar a ${kcal} kcal` : `Subir a ${kcal} kcal`,
      reason: `Su peso no se mueve hace 3 semanas (${round1(flat)} % por semana).`,
      why:
        goal === "bajar_grasa"
          ? `Cumple su plan, pero el peso lleva 3 semanas igual. Pasar de ${target} a ${kcal} kcal reactiva el descenso sin bajar del mínimo.`
          : `Cumple su plan, pero el peso lleva 3 semanas igual. Pasar de ${target} a ${kcal} kcal le da margen para ganar.`,
      evidence: [{ type: "weight_trend", points: three, weeklyPct: round1(flat) }],
      base: plan,
      after: next.draft,
    },
  ]
}

export function foodOffPlan(data: ClientData): Draft[] {
  const plan = data.diet
  const w = data.dietWorld
  if (!plan || !w) return []
  const week = data.foodDays.filter((f) => f.date > addDays(data.today, -7) && f.date <= data.today)
  if (week.length < 5) return []
  const avg = Math.round(week.reduce((a, f) => a + f.kcal, 0) / week.length)
  const target = plan.draft.targets.kcal
  const off = ((avg - target) / target) * 100
  if (Math.abs(off) <= FOOD_OFF_PCT) return []
  // Se acerca la meta a lo que de verdad come, sin moverla más de 150 kcal.
  const step = Math.max(-KCAL_STEP_UP, Math.min(KCAL_STEP_UP, Math.round((avg - target) / 2)))
  // Redondeado a 50 hacia la meta actual: el cambio nunca pasa de ±150 kcal.
  const goal50 = step > 0 ? Math.floor((target + step) / 50) * 50 : Math.ceil((target + step) / 50) * 50
  const next = retarget(plan.draft, goal50, w)
  if (!next) return []
  const kcal = next.kcal
  return [
    {
      kind: "diet_adjust",
      rule: "food_off_plan",
      target: "kcal",
      title: `Acercar la meta a ${kcal} kcal`,
      reason: `Registró ${week.length} de 7 días con un promedio de ${avg} kcal (meta ${target}).`,
      why: `Su registro muestra unas ${avg} kcal al día contra una meta de ${target}. Una meta más cercana a lo que come es más fácil de cumplir.`,
      evidence: [{ type: "food_logs", days: 7, loggedDays: week.length, avgKcal: avg, targetKcal: target }],
      base: plan,
      after: next.draft,
    },
  ]
}

export const RULES = [painReported, setsIncomplete, easyCompletion, loadStall, adherenceLow, weightRules, foodOffPlan]

// ─── Carga y pasada ─────────────────────────────────────────────────────────────────────────────

export async function loadClientData(deps: Deps, org: OrgRow, clientId: string): Promise<ClientData | null> {
  const now = deps.now()
  const today = todayInZone(org.timezone, now)
  const routineId = await activePlanId(deps.db, org.id, clientId, "routine")
  const dietId = await activePlanId(deps.db, org.id, clientId, "diet")
  if (!routineId && !dietId) return null
  const routine = routineId ? await planDraftOf(deps.db, org.id, { kind: "routine", id: routineId }) : null
  const diet = dietId ? await planDraftOf(deps.db, org.id, { kind: "diet", id: dietId }) : null
  const since = addDays(today, -35)
  const [r] = routineId
    ? await deps.db
        .select({ approvedAt: routines.approvedAt, createdAt: routines.createdAt, startDate: routines.startDate })
        .from(routines)
        .where(eq(routines.id, routineId))
    : []
  const ws = routineId
    ? await deps.db
        .select()
        .from(workouts)
        .where(
          and(
            eq(workouts.orgId, org.id),
            eq(workouts.clientId, clientId),
            eq(workouts.routineId, routineId),
            isNotNull(workouts.finishedAt),
            gte(workouts.startedAt, new Date(now.getTime() - 35 * 86_400_000)),
          ),
        )
    : []
  const sets = ws.length
    ? await deps.db
        .select()
        .from(workoutSets)
        .where(
          inArray(
            workoutSets.workoutId,
            ws.map((x) => x.id),
          ),
        )
    : []
  const pains = await deps.db
    .select()
    .from(riskSignals)
    .where(and(eq(riskSignals.userId, clientId), eq(riskSignals.kind, "dolor"), isNull(riskSignals.closedAt)))
  const cs = (
    await deps.db
      .select({ date: checkins.date, kg: checkins.weightKg, measurements: checkins.measurements })
      .from(checkins)
      .where(and(eq(checkins.orgId, org.id), eq(checkins.clientId, clientId), gte(checkins.date, since)))
  ).sort((a, b) => a.date.localeCompare(b.date))
  const weights = cs.filter((x): x is typeof x & { kg: number } => x.kg != null).map(({ date, kg }) => ({ date, kg }))
  const waists = cs.flatMap(({ date, measurements: m }) =>
    typeof m?.waistCm === "number" && m.waistCm > 0 ? [{ date, cm: m.waistCm }] : [],
  )
  const logs = dietId
    ? await deps.db
        .select({ date: foodLogs.date, kcal: foodLogs.kcal })
        .from(foodLogs)
        .where(and(eq(foodLogs.orgId, org.id), eq(foodLogs.clientId, clientId), gte(foodLogs.date, since)))
    : []
  const byDay = new Map<string, number>()
  for (const l of logs) byDay.set(l.date, (byDay.get(l.date) ?? 0) + l.kcal)
  const routineWorld = routine ? await planWorld(deps, org, "routine", clientId, null) : null
  const dietWorld = diet ? await planWorld(deps, org, "diet", clientId, null) : null
  const subject = routineWorld?.subject ?? dietWorld?.subject ?? null
  return {
    clientId,
    firstName: subject?.firstName ?? "",
    today,
    goal: subject?.profile.goal ?? null,
    routine: routine?.kind === "routine" ? routine : null,
    routineSince: r ? dayInZone(r.approvedAt ?? r.createdAt, org.timezone) : null,
    diet: diet?.kind === "diet" ? diet : null,
    dietSince: null,
    sessions: ws.map((x) => ({
      id: x.id,
      date: dayInZone(x.startedAt, org.timezone),
      dayId: x.routineDayId,
      sets: sets
        .filter((s) => s.workoutId === x.id)
        .map((s) => ({ rowId: s.routineExerciseId, done: s.done, reps: s.reps, weightKg: s.weightKg })),
    })),
    pains: pains
      .filter((p): p is typeof p & { joint: Joint } => !!p.joint)
      .map((p) => ({
        id: p.sourceRefId ?? p.id,
        joint: p.joint,
        quote: p.quote,
        date: dayInZone(p.openedAt, org.timezone),
        source: p.sourceType === "checkin" || p.sourceType === "request" ? p.sourceType : ("message" as const),
      })),
    weights,
    waists,
    foodDays: [...byDay.entries()].map(([date, kcal]) => ({ date, kcal })),
    routineWorld,
    dietWorld,
  }
}

/**
 * Pasadas en curso por cliente. Dos pasadas a la vez del mismo cliente (dos check-ins seguidos, o la del evento
 * con la de la noche) leerían lo mismo y crearían dos veces la misma señal o propuesta: van en fila. La API es un
 * solo proceso, así que basta con la fila en memoria.
 */
const running = new Map<string, Promise<unknown>>()

/** Una pasada para un cliente: corre las reglas y crea las propuestas que correspondan. */
export function watchClient(deps: Deps, org: OrgRow, clientId: string, only?: (typeof RULES)[number][]) {
  const key = `${org.id}:${clientId}`
  const prev = running.get(key) ?? Promise.resolve()
  const next = prev.catch(() => {}).then(() => watchClientNow(deps, org, clientId, only))
  running.set(key, next)
  void next
    .finally(() => {
      if (running.get(key) === next) running.delete(key)
    })
    .catch(() => {})
  return next
}

async function watchClientNow(deps: Deps, org: OrgRow, clientId: string, only?: (typeof RULES)[number][]) {
  const data = await loadClientData(deps, org, clientId)
  if (!data) return []
  // Usuario directo (§8.1): nadie aprueba; el entrenador IA aplica solo dentro de los límites, o bloquea por riesgo.
  if (org.kind === "personal") {
    const drafts = (only ?? RULES).flatMap((rule) => rule(data)).map((d) => ({ ...d, base: d.base }))
    for (const d of drafts) if (d.rule === "weight_fast") await openFastLoss(deps, org.id, clientId, d.reason)
    const { coachApply } = await import("./coach")
    return coachApply(deps, org, clientId, drafts)
  }
  const created = []
  for (const rule of only ?? RULES)
    for (const d of rule(data)) {
      const row = await createProposal(deps, org, { ...d, clientId, source: d.source ?? "watcher" })
      if (row) created.push(row)
      // Pérdida rápida: además de la propuesta, una señal de riesgo (§6.2).
      if (d.rule === "weight_fast") await openFastLoss(deps, org.id, clientId, d.reason)
    }
  return created
}

async function openFastLoss(deps: Deps, orgId: string, clientId: string, detail: string) {
  const [open] = await deps.db
    .select({ id: riskSignals.id })
    .from(riskSignals)
    .where(and(eq(riskSignals.userId, clientId), eq(riskSignals.kind, "perdida_rapida"), isNull(riskSignals.closedAt)))
  if (!open)
    await deps.db
      .insert(riskSignals)
      .values({ userId: clientId, orgId, kind: "perdida_rapida", detail, sourceType: "watcher", sourceRefId: null })
}

/** La pasada completa de un espacio (cada noche): vencimientos y luego cada cliente activo. */
export async function watchOrg(deps: Deps, orgId: string) {
  await expireDue(deps)
  const org = await orgRow(deps, orgId)
  const list = await deps.db
    .select({ id: clients.userId })
    .from(clients)
    .where(and(eq(clients.orgId, orgId), eq(clients.status, "active")))
  let n = 0
  for (const c of list) n += (await watchClient(deps, org, c.id)).length
  return n
}

/**
 * Pasadas por evento (fin de entrenamiento, check-in, mensaje del cliente) con 10 minutos de espera para juntar
 * varios. `delayMs < 0` lo apaga (pruebas: llaman a `watchClient` directo).
 */
export class WatcherQueue {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>()
  constructor(private readonly delayMs = 10 * 60_000) {}

  poke(deps: Deps, orgId: string, clientId: string) {
    if (this.delayMs < 0) return
    const key = `${orgId}:${clientId}`
    if (this.timers.has(key)) return
    const t = setTimeout(() => {
      this.timers.delete(key)
      deps.background.run("Vigilante", async () => watchClient(deps, await orgRow(deps, orgId), clientId))
    }, this.delayMs)
    t.unref?.()
    this.timers.set(key, t)
  }

  stop() {
    for (const t of this.timers.values()) clearTimeout(t)
    this.timers.clear()
  }
}
