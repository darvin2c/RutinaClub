import { exercises, routineDays, routineExercises, type routines, user } from "@easygym/db"
import { demo3dPath } from "@easygym/db/seed"
import { estimateDayMinutes } from "@easygym/shared/ai/clinical"
import type { MovementPattern } from "@easygym/shared/api-ia-types"
import type { Demo3d, Exercise, PlanAuthor, Routine, RoutineInput } from "@easygym/shared/api-types"
import { and, asc, eq, inArray, isNull, notInArray, or } from "drizzle-orm"
import type { Config } from "../config"
import type { Deps } from "../deps"
import { invalid } from "../lib/http"

/** Quién armó el plan: la IA si es del directo (lo armó para sí con el entrenador IA), si no la persona. */
export function planAuthor(
  r: { createdBy: string; clientId: string | null; source: string },
  names: Map<string, string>,
): PlanAuthor {
  return {
    id: r.createdBy,
    name: names.get(r.createdBy) ?? "",
    kind: r.source === "ia" && r.clientId === r.createdBy ? "ai" : "person",
  }
}

type ExerciseRow = typeof exercises.$inferSelect
type RoutineRow = typeof routines.$inferSelect

/** ¿Existe el archivo? Se recuerda por proceso (los videos se publican con la semilla). */
const demoFiles = new Map<string, boolean>()
function hasDemoFile(key: string, file: string) {
  const id = `${key}/${file}`
  let ok = demoFiles.get(id)
  if (ok === undefined) {
    ok = demo3dPath(key, file) !== null
    demoFiles.set(id, ok)
  }
  return ok
}

export const demo3dUrl = (config: Config, key: string, file: string) =>
  `${config.publicUrl}/api/public/exercise-3d/${encodeURIComponent(key)}/${encodeURIComponent(file)}`

/** Solo los ángulos con video y póster; sin ninguno, no hay demostración. */
function demo3dOut(e: ExerciseRow, config: Config): Demo3d | null {
  if (e.orgId !== null || !e.key || !e.demo3d?.angles?.length) return null
  const key = e.key
  const url = (file: string) => (hasDemoFile(key, file) ? demo3dUrl(config, key, file) : null)
  const angles = e.demo3d.angles.flatMap((name) => {
    const videoUrl = url(`${name}.mp4`)
    const posterUrl = url(`poster-${name}.png`)
    if (!videoUrl || !posterUrl) return []
    return [
      { name, videoUrl, verticalVideoUrl: url(`${name}-vertical.mp4`), maskUrl: url(`mask-${name}.mp4`), posterUrl },
    ]
  })
  return angles.length ? { durationS: e.demo3d.durationS, muscles: e.demo3d.muscles, angles } : null
}

export function exerciseOut(e: ExerciseRow, config: Config): Exercise {
  return {
    id: e.id,
    orgId: e.orgId,
    name: e.name,
    primaryMuscle: e.primaryMuscle,
    secondaryMuscles: e.secondaryMuscles ?? [],
    equipment: e.equipment,
    level: e.level,
    instructions: e.instructions ?? [],
    tips: e.tips ?? [],
    mediaUrl: e.mediaUrl,
    demo3d: demo3dOut(e, config),
    source: e.source,
    license: e.license,
    safety:
      e.pattern && e.jointLoad
        ? {
            pattern: e.pattern as MovementPattern,
            jointLoad: { ...ZERO_LOAD, ...e.jointLoad },
            impact: !!e.impact,
            timed: !!e.timed,
            stance: e.stance ?? "de_pie",
            freeWeight: !!e.freeWeight,
          }
        : null,
  }
}

const ZERO_LOAD = {
  rodilla: 0,
  espalda_baja: 0,
  hombro: 0,
  codo: 0,
  muneca: 0,
  cadera: 0,
  tobillo: 0,
  cuello: 0,
} as const

/** Días con una serie menos al volver de una pausa (§8.4). */
export const RESUME_DAYS = 7

/** Las series de hoy: la primera semana después de una pausa, una menos (mínimo 1). */
export function liveSets(row: { sets: number; resumedAt: Date | null }, now: Date) {
  return row.resumedAt && now.getTime() - row.resumedAt.getTime() < RESUME_DAYS * 86_400_000
    ? Math.max(1, row.sets - 1)
    : row.sets
}

export async function routinesOut(deps: Deps, rows: RoutineRow[]): Promise<Routine[]> {
  if (rows.length === 0) return []
  const ids = rows.map((r) => r.id)
  const days = await deps.db
    .select()
    .from(routineDays)
    .where(inArray(routineDays.routineId, ids))
    .orderBy(asc(routineDays.order))
  const dayIds = days.map((d) => d.id)
  const items = dayIds.length
    ? await deps.db
        .select({ item: routineExercises, exercise: exercises })
        .from(routineExercises)
        .innerJoin(exercises, eq(exercises.id, routineExercises.exerciseId))
        .where(inArray(routineExercises.dayId, dayIds))
        .orderBy(asc(routineExercises.order))
    : []
  const creators = await deps.db
    .select({ id: user.id, name: user.name })
    .from(user)
    .where(inArray(user.id, [...new Set(rows.map((r) => r.createdBy))]))
  const names = new Map(creators.map((c) => [c.id, c.name]))
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    isTemplate: r.isTemplate,
    clientId: r.clientId,
    startDate: r.startDate,
    createdBy: planAuthor(r, names),
    source: r.source,
    version: r.version,
    approvedAt: r.approvedAt ? r.approvedAt.toISOString() : null,
    days: days
      .filter((d) => d.routineId === r.id)
      .map((d) => {
        const own = items.filter((i) => i.item.dayId === d.id)
        // Un solo cálculo de minutos para el cliente y el profesional: el de la IA, sobre lo que hoy se entrena.
        const live = own.filter((i) => !i.item.pausedAt)
        const estMinutes = live.length
          ? estimateDayMinutes(
              live.map((i) => ({
                sets: liveSets(i.item, deps.now()),
                repsMax: i.item.repsMax,
                durationS: i.item.durationS,
                restS: i.item.restSeconds,
              })),
            )
          : 0
        return {
          id: d.id,
          name: d.name,
          order: d.order,
          weekday: d.weekday,
          estMinutes,
          focus: d.focus,
          exercises: own.map((i) => ({
            id: i.item.id,
            order: i.item.order,
            exercise: exerciseOut(i.exercise, deps.config),
            sets: liveSets(i.item, deps.now()),
            repsMin: i.item.repsMin,
            repsMax: i.item.repsMax,
            restSeconds: i.item.restSeconds,
            targetWeightKg: i.item.targetWeightKg,
            notes: i.item.notes,
            durationS: i.item.durationS,
            pausedAt: i.item.pausedAt ? i.item.pausedAt.toISOString() : null,
            pausedReason: i.item.pausedReason,
            resumedAt:
              i.item.resumedAt && liveSets(i.item, deps.now()) !== i.item.sets ? i.item.resumedAt.toISOString() : null,
          })),
        }
      }),
  }))
}

type Tx = Parameters<Parameters<Deps["db"]["transaction"]>[0]>[0]

/** Comprueba que los ejercicios existan y sean globales o de la organización. */
export async function checkExercises(deps: Deps, orgId: string, input: RoutineInput) {
  const ids = [...new Set(input.days.flatMap((d) => d.exercises.map((e) => e.exerciseId)))]
  if (ids.length === 0) return
  const found = await deps.db
    .select({ id: exercises.id })
    .from(exercises)
    .where(
      and(
        inArray(exercises.id, ids),
        or(isNull(exercises.orgId), eq(exercises.orgId, orgId)),
        isNull(exercises.archivedAt),
      ),
    )
  if (found.length !== ids.length)
    throw invalid("Hay ejercicios que no existen.", [{ path: "days", message: "Ejercicio no encontrado" }])
}

/**
 * Escribe los días y ejercicios de la rutina. Reutiliza las filas por posición para que los ids
 * (y con ellos el "próximo día" y el historial de la app) se mantengan cuando se edita.
 */
export async function writeRoutineDays(tx: Tx, routineId: string, input: RoutineInput) {
  const existingDays = await tx
    .select()
    .from(routineDays)
    .where(eq(routineDays.routineId, routineId))
    .orderBy(asc(routineDays.order))
  const keepDayIds: string[] = []
  for (const [di, day] of input.days.entries()) {
    let dayId = existingDays[di]?.id
    if (dayId) {
      await tx.update(routineDays).set({ name: day.name, order: di }).where(eq(routineDays.id, dayId))
    } else {
      const [row] = await tx.insert(routineDays).values({ routineId, name: day.name, order: di }).returning()
      dayId = (row as typeof routineDays.$inferSelect).id
    }
    keepDayIds.push(dayId)
    const existingEx = await tx
      .select()
      .from(routineExercises)
      .where(eq(routineExercises.dayId, dayId))
      .orderBy(asc(routineExercises.order))
    const keepEx: string[] = []
    for (const [ei, ex] of day.exercises.entries()) {
      const values = {
        dayId,
        exerciseId: ex.exerciseId,
        order: ei,
        sets: ex.sets,
        repsMin: ex.repsMin,
        repsMax: ex.repsMax,
        restSeconds: ex.restSeconds,
        targetWeightKg: ex.targetWeightKg ?? null,
        notes: ex.notes ?? null,
        durationS: ex.durationS ?? null,
      }
      const current = existingEx[ei]
      if (current) {
        await tx.update(routineExercises).set(values).where(eq(routineExercises.id, current.id))
        keepEx.push(current.id)
      } else {
        const [row] = await tx.insert(routineExercises).values(values).returning()
        keepEx.push((row as typeof routineExercises.$inferSelect).id)
      }
    }
    await tx
      .delete(routineExercises)
      .where(
        keepEx.length
          ? and(eq(routineExercises.dayId, dayId), notInArray(routineExercises.id, keepEx))
          : eq(routineExercises.dayId, dayId),
      )
  }
  await tx
    .delete(routineDays)
    .where(
      keepDayIds.length
        ? and(eq(routineDays.routineId, routineId), notInArray(routineDays.id, keepDayIds))
        : eq(routineDays.routineId, routineId),
    )
}

/** La rutina como `RoutineInput` (para copiarla al asignarla). */
export function routineToInput(r: Routine): RoutineInput {
  return {
    name: r.name,
    description: r.description ?? undefined,
    isTemplate: false,
    days: r.days.map((d) => ({
      name: d.name,
      exercises: d.exercises.map((e) => ({
        exerciseId: e.exercise.id,
        sets: e.sets,
        repsMin: e.repsMin,
        repsMax: e.repsMax,
        restSeconds: e.restSeconds,
        targetWeightKg: e.targetWeightKg,
        notes: e.notes,
        durationS: e.durationS ?? null,
      })),
    })),
  }
}
