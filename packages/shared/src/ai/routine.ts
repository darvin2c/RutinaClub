/**
 * Generación de rutinas con el catálogo real (docs/API-IA.md §5.2): el código filtra, Jev elige entre lo que
 * pasa los filtros y el código prescribe y valida. Ningún número sale de un modelo.
 */
import type {
  ExerciseSafety,
  Goal,
  Joint,
  Level,
  MovementPattern,
  RoutineDraft,
  RoutineRow,
  RunStep,
} from "../api-ia-types"
import {
  type Actor,
  estimateDayMinutes,
  GENERATE_TIME_MAX_FACTOR,
  IMPACT_BMI,
  INJURY_LOAD_MIN,
  PROGRESSION_TEXT,
  prescriptionFor,
  START_WEIGHT_FACTOR,
  TIMED_PRESCRIPTION,
  VOLUME_MAX_WEEKLY_SETS,
} from "./clinical"
import { byShortKey, type Decider, MAX_CHOICE_OPTIONS, ranked, shortOptions } from "./decider"
import { DAYS, DEFAULT_WEEKDAYS, LETTERS, PATTERN_FALLBACK, type Slot, SPLITS } from "./templates"

export type CatalogExercise = {
  id: string
  /** La clave del catálogo global (`remo-invertido`); null en los ejercicios propios. */
  key: string | null
  name: string
  primaryMuscle: string
  equipment: string
  level: Level
  /** null: ejercicio propio sin datos de seguridad (`UNTAGGED`): la IA nunca lo elige. */
  safety: ExerciseSafety | null
}

export type ParqFlags = {
  heart: boolean
  chestPain: boolean
  dizziness: boolean
  joints: boolean
  bloodPressure: boolean
}

export type RoutineContext = {
  actor: Actor
  goal: Goal | null
  level: Level | null
  daysPerWeek: number
  sessionMinutes: number
  equipment: { places: string[]; items: string[] }
  /** Lesiones activas y señales de dolor abiertas. */
  injuredJoints: Joint[]
  parq: ParqFlags | null
  pregnant: boolean
  bmi: number | null
  /** Principiante en sus 2 primeras semanas: sin impacto. */
  newToTraining: boolean
  likes: string[]
  dislikes: string[]
  /** Días de la semana elegidos (1 = lunes). Vacío: los de siempre. */
  weekdays: number[]
  /** Pedido del profesional, sin nombres (va a Jev como contexto). */
  request: string | null
  /** Mejor peso reciente por ejercicio (para el peso inicial de quien no es principiante). */
  recentBestKg: Record<string, number>
}

export type Hooks = {
  onStep?: (step: RunStep) => void
  onRow?: (dayKey: string, row: RoutineRow) => void
}

const LEVEL_RANK: Record<Level, number> = { principiante: 0, intermedio: 1, avanzado: 2 }

/** Equipo que se puede usar según dónde entrena. En el gym, todo. */
export function allowedEquipment(equipment: RoutineContext["equipment"]): Set<string> | null {
  if (equipment.places.includes("gym")) return null
  const out = new Set(["peso_corporal", ...equipment.items])
  return out
}

/**
 * Lo que un ejercicio pide además de su equipo principal: el catálogo dice «mancuernas» o «banda», pero
 * hay ejercicios que sin banco o sin barra fija no se pueden hacer en casa. Solo los que de verdad lo
 * necesitan (los «sentado» se hacen en una silla; los de apoyo, en una cama o una silla).
 * `barra_fija` no es un equipo que se pueda marcar (la `barra` de la ficha es la olímpica): esos solo en el gym.
 */
export const EXTRA_EQUIPMENT: Record<string, string[]> = {
  "press-de-banca-plano-con-mancuernas": ["banco"],
  "press-inclinado-con-mancuernas": ["banco"],
  "aperturas-planas-con-mancuernas": ["banco"],
  "aperturas-inclinadas-con-mancuernas": ["banco"],
  "remo-con-mancuernas-en-banco-inclinado": ["banco"],
  "curl-inclinado-mancuernas": ["banco"],
  "curl-arana": ["banco"],
  "pullover-con-mancuerna": ["banco"],
  "dominadas-asistidas-con-banda": ["barra_fija"],
  "remo-invertido": ["barra_fija"],
}

export type FilterReason = "equipo" | "nivel" | "lesion" | "impacto" | "embarazo" | "sin_datos" | "no_le_gusta"

/** Por qué un ejercicio NO sirve para este cliente (null: sirve). Mismas reglas para generar y para alternativas. */
export function excludedBecause(ex: CatalogExercise, ctx: RoutineContext): FilterReason | null {
  const s = ex.safety
  if (!s) return "sin_datos"
  const equip = allowedEquipment(ctx.equipment)
  if (equip && !equip.has(ex.equipment)) return "equipo"
  if (equip && (EXTRA_EQUIPMENT[ex.key ?? ""] ?? []).some((item) => !equip.has(item))) return "equipo"
  const level = ctx.level ?? "principiante"
  if (LEVEL_RANK[ex.level] > LEVEL_RANK[level]) return "nivel"
  if (ctx.injuredJoints.some((j) => s.jointLoad[j] >= INJURY_LOAD_MIN)) return "lesion"
  const noImpact =
    ctx.parq?.joints ||
    ctx.parq?.heart ||
    ctx.parq?.chestPain ||
    ctx.parq?.dizziness ||
    (ctx.bmi ?? 0) >= IMPACT_BMI ||
    ctx.newToTraining ||
    ctx.pregnant
  if (s.impact && noImpact) return "impacto"
  if (ctx.pregnant && s.jointLoad.espalda_baja >= INJURY_LOAD_MIN) return "embarazo"
  if (ctx.dislikes.some((d) => dislikeMatches(d, ex))) return "no_le_gusta"
  return null
}

function norm(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
}

function dislikeMatches(dislike: string, ex: CatalogExercise): boolean {
  const d = norm(dislike)
  if (!d) return false
  if (d.includes("cardio") && ex.safety?.pattern === "cardio") return true
  if (d.includes("salto") && ex.safety?.impact) return true
  if (d.includes("maquina") && (ex.equipment === "maquina" || ex.equipment === "polea")) return true
  if (d.includes("suelo") && ex.safety?.stance === "suelo") return true
  return norm(ex.name).includes(d)
}

function preferenceScore(ex: CatalogExercise, ctx: RoutineContext): number {
  let score = 0
  const likes = ctx.likes.map(norm).join(" ")
  if (likes.includes("maquina") && (ex.equipment === "maquina" || ex.equipment === "polea")) score += 2
  if (likes.includes("peso libre") && ex.safety?.freeWeight) score += 2
  if (likes.includes("casa") && ex.equipment === "peso_corporal") score += 1
  // Quien está de pie todo el día descansa mejor con ejercicios sentado o apoyado.
  if (likes.includes("sentado") && (ex.safety?.stance === "sentado" || ex.safety?.stance === "apoyado")) score += 1
  // Lo propio del nivel primero (un intermedio puede hacer lo de principiante, pero prefiere lo suyo).
  if (ex.level === (ctx.level ?? "principiante")) score += 1
  return score
}

/** Candidatos de un patrón, de mejor a peor según las preferencias (las reglas ordenan; Jev elige). */
export function candidatesFor(
  pattern: MovementPattern,
  catalog: CatalogExercise[],
  ctx: RoutineContext,
): CatalogExercise[] {
  return catalog
    .filter((ex) => ex.safety?.pattern === pattern && excludedBecause(ex, ctx) === null)
    .map((ex, i) => ({ ex, i, score: preferenceScore(ex, ctx) }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((x) => x.ex)
    .slice(0, MAX_CHOICE_OPTIONS)
}

function exerciseOption(ex: CatalogExercise) {
  return `${ex.name} (${ex.equipment.replace("_", " ")}, ${ex.level})`
}

/** Series, repeticiones (o segundos) y descanso de la tabla, para generar y para agregar o reemplazar a mano. */
export function prescribe(
  ex: CatalogExercise,
  slot: Pick<Slot, "accessory">,
  ctx: Pick<RoutineContext, "goal" | "level">,
) {
  const level = ctx.level ?? "principiante"
  if (ex.safety?.pattern === "cardio") {
    return { sets: 1, repsMin: null, repsMax: null, durationS: ctx.goal === "bajar_grasa" ? 900 : 600, restS: 0 }
  }
  if (ex.safety?.timed) {
    const t = TIMED_PRESCRIPTION[level]
    return { sets: t.sets, repsMin: null, repsMax: null, durationS: t.secondsMin, restS: t.restS }
  }
  const p = prescriptionFor(ctx.goal, level)
  return {
    sets: slot.accessory ? p.setsMin : p.setsMax,
    repsMin: p.repsMin,
    repsMax: p.repsMax,
    durationS: null,
    restS: p.restS,
  }
}

export function startWeight(ex: CatalogExercise, ctx: Pick<RoutineContext, "level" | "recentBestKg">): number | null {
  if ((ctx.level ?? "principiante") === "principiante") return null
  const best = ctx.recentBestKg[ex.id]
  if (!best) return null
  return Math.round(best * START_WEIGHT_FACTOR * 2) / 2
}

export type RoutineChoice = { slot: string; exerciseId: string; confidence: number | null }
export type RoutineResult = {
  draft: RoutineDraft
  /** Elecciones guardadas en la versión: deshacer o ver de nuevo nunca vuelve a preguntar (§1.3). */
  choices: { split: { key: string; confidence: number | null }; rows: RoutineChoice[] }
  /** Para Luna: los hechos con los que se arma el «por qué así». */
  facts: {
    level: Level
    split: string
    daysPerWeek: number
    sessionMinutes: number
    minMinutes: number
    maxMinutes: number
    usable: number
    total: number
    excluded: Partial<Record<FilterReason, number>>
    injuredJoints: Joint[]
    removedForTime: number
  }
  inputTokens: number
}

export async function generateRoutine(
  catalog: CatalogExercise[],
  ctx: RoutineContext,
  decider: Decider,
  makeId: () => string,
  hooks: Hooks = {},
): Promise<RoutineResult> {
  const step = (key: RunStep["key"], label: string, detail: string | null) =>
    hooks.onStep?.({ key, label, detail, status: "done" })
  const level = ctx.level ?? "principiante"
  const days = Math.min(6, Math.max(1, ctx.daysPerWeek))

  // filter
  const excluded: Partial<Record<FilterReason, number>> = {}
  let usable = 0
  for (const ex of catalog) {
    const why = excludedBecause(ex, ctx)
    if (why) excluded[why] = (excluded[why] ?? 0) + 1
    else usable++
  }
  step("filter", "Filtré el catálogo", `${usable} de ${catalog.length} ejercicios sirven`)

  // split + choose: un solo pedido a Jev con la división y un hueco por pregunta.
  const splits = SPLITS[days] ?? []
  const state = {
    request: ctx.request ?? "",
    likes: ctx.likes,
    goal: ctx.goal,
    level,
    daysPerWeek: days,
    sessionMinutes: ctx.sessionMinutes,
  }
  const splitAnswer = await decider.ask({
    purpose: "routine_generate",
    state,
    questions: {
      split: {
        type: "choice" as const,
        instructions: "¿Qué división de la semana conviene para este cliente y este pedido?",
        options: Object.fromEntries(splits.map((s) => [s.key, s.description])),
      },
    },
  })
  const split = splits.find((s) => s.key === splitAnswer.answers.split.choice) ?? (splits[0] as (typeof splits)[number])
  step("split", "Elegí la división", split.name)

  type PlannedSlot = { id: string; dayIndex: number; slot: Slot; candidates: CatalogExercise[] }
  const planned: PlannedSlot[] = []
  split.days.forEach((dayKey, dayIndex) => {
    const tpl = DAYS[dayKey]
    if (!tpl) return
    const slots: Slot[] = [...tpl.slots]
    if (ctx.goal === "bajar_grasa" || ctx.goal === "energia") slots.push({ pattern: "cardio", accessory: true })
    slots.forEach((slot, i) => {
      let candidates = candidatesFor(slot.pattern, catalog, ctx)
      for (const alt of PATTERN_FALLBACK[slot.pattern] ?? []) {
        if (candidates.length) break
        candidates = candidatesFor(alt, catalog, ctx)
      }
      if (candidates.length) planned.push({ id: `d${dayIndex}s${i}`, dayIndex, slot, candidates })
    })
  })

  let inputTokens = splitAnswer.usage.inputTokens
  const questions = Object.fromEntries(
    planned.map((p) => [
      p.id,
      {
        type: "choice" as const,
        instructions: `Elige el ejercicio de ${p.slot.pattern.replace("_", " ")} para el día ${LETTERS[p.dayIndex]}`,
        options: shortOptions(p.candidates, exerciseOption),
      },
    ]),
  )
  const chosen = planned.length
    ? await decider.ask({ purpose: "routine_generate", state, questions })
    : { answers: {} as Record<string, never>, usage: { inputTokens: 0 } }
  inputTokens += chosen.usage.inputTokens

  // Sin repetir en el mismo día; en la semana, se prefiere variar si hay alternativa.
  const byId = new Map(catalog.map((c) => [c.id, c]))
  const usedInDay = new Map<number, Set<string>>()
  const usedInWeek = new Map<string, number>()
  const draftDays: RoutineDraft["days"] = split.days.map((dayKey, i) => ({
    key: LETTERS[i] as string,
    name: `Día ${LETTERS[i]}`,
    focus: DAYS[dayKey]?.name ?? null,
    weekday: (ctx.weekdays.length === days ? ctx.weekdays : (DEFAULT_WEEKDAYS[days] ?? []))[i] ?? null,
    estMinutes: 0,
    rows: [],
  }))
  const choices: RoutineChoice[] = []
  for (const p of planned) {
    const answer = byShortKey((chosen.answers as Record<string, import("./decider").ChoiceAnswer>)[p.id], p.candidates)
    const order = answer ? ranked(answer) : p.candidates.map((c) => c.id)
    const day = usedInDay.get(p.dayIndex) ?? new Set<string>()
    const fresh = order.filter((id) => !day.has(id))
    const pick = fresh.find((id) => !usedInWeek.has(id)) ?? fresh[0]
    if (!pick) continue
    day.add(pick)
    usedInDay.set(p.dayIndex, day)
    usedInWeek.set(pick, (usedInWeek.get(pick) ?? 0) + 1)
    const ex = byId.get(pick) as CatalogExercise
    const confidence = answer?.probabilities[pick] ?? null
    const row: RoutineRow = {
      rowId: makeId(),
      exerciseId: ex.id,
      exercise: {
        name: ex.name,
        primaryMuscle: ex.primaryMuscle,
        equipment: ex.equipment,
        level: ex.level,
        pattern: ex.safety?.pattern as MovementPattern,
      },
      ...prescribe(ex, p.slot, ctx),
      targetWeightKg: startWeight(ex, ctx),
      notes: null,
      pick: { by: decider.provider === "jev" ? "jev" : "simulado", confidence, slot: p.slot.pattern },
    }
    ;(row as RoutineRow & { accessory?: boolean }).accessory = !!p.slot.accessory
    draftDays[p.dayIndex]?.rows.push(row)
    choices.push({ slot: p.id, exerciseId: ex.id, confidence })
    hooks.onRow?.(draftDays[p.dayIndex]?.key as string, row)
  }
  step("choose", "Elegí los ejercicios", `${choices.length} ejercicios en ${draftDays.length} días`)
  step(
    "prescribe",
    "Puse series, repeticiones y descansos",
    level === "principiante" ? "Sin peso: primero la técnica" : null,
  )

  // validate: el tiempo de cada día; se quitan accesorios del final si no entra.
  let removedForTime = 0
  const limit = ctx.sessionMinutes * GENERATE_TIME_MAX_FACTOR
  for (const d of draftDays) {
    d.estMinutes = estimateDayMinutes(d.rows)
    while (d.estMinutes > limit) {
      const idx = d.rows.map((r) => (r as RoutineRow & { accessory?: boolean }).accessory).lastIndexOf(true)
      if (idx < 0) break
      d.rows.splice(idx, 1)
      removedForTime++
      d.estMinutes = estimateDayMinutes(d.rows)
    }
    for (const r of d.rows) delete (r as RoutineRow & { accessory?: boolean }).accessory
  }
  // Volumen semanal por músculo: el directo se recorta solo (§5.6 `VOLUME`).
  if (ctx.actor === "directo") trimVolume(draftDays)
  step(
    "validate",
    "Revisé tiempos y seguridad",
    removedForTime
      ? `Quité ${removedForTime} accesorios para que entre en ${ctx.sessionMinutes} min`
      : `Cada día entra en ${ctx.sessionMinutes} min`,
  )

  const draft: RoutineDraft = {
    name: split.name,
    split: split.key,
    daysPerWeek: draftDays.length,
    sessionMinutes: ctx.sessionMinutes,
    progression: PROGRESSION_TEXT[level],
    days: draftDays,
  }
  return {
    draft,
    choices: {
      split: { key: split.key, confidence: splitAnswer.answers.split.probabilities[split.key] ?? null },
      rows: choices,
    },
    facts: {
      level,
      split: split.name,
      daysPerWeek: draftDays.length,
      sessionMinutes: ctx.sessionMinutes,
      // Lo que dura cada día de verdad (estimado): el texto habla de esto, no del tiempo que tiene.
      minMinutes: Math.min(...draftDays.map((d) => d.estMinutes)),
      maxMinutes: Math.max(...draftDays.map((d) => d.estMinutes)),
      usable,
      total: catalog.length,
      excluded,
      injuredJoints: ctx.injuredJoints,
      removedForTime,
    },
    inputTokens,
  }
}

export function weeklySetsByMuscle(days: RoutineDraft["days"]): Map<string, number> {
  const out = new Map<string, number>()
  for (const d of days)
    for (const r of d.rows) out.set(r.exercise.primaryMuscle, (out.get(r.exercise.primaryMuscle) ?? 0) + r.sets)
  return out
}

function trimVolume(days: RoutineDraft["days"]) {
  for (const [muscle, sets] of weeklySetsByMuscle(days)) {
    let extra = sets - VOLUME_MAX_WEEKLY_SETS
    for (const d of [...days].reverse()) {
      for (const r of [...d.rows].reverse()) {
        if (extra <= 0) break
        if (r.exercise.primaryMuscle !== muscle) continue
        const cut = Math.min(extra, r.sets - 1)
        r.sets -= cut
        extra -= cut
      }
    }
  }
}
