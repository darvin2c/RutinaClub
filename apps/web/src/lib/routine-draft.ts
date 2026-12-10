import { z } from "zod"
import type { Exercise, Routine, RoutineInput } from "./api-types"

let seq = 0
export const newKey = () => `k${Date.now().toString(36)}${(seq++).toString(36)}`

export type ExerciseRef = Pick<Exercise, "id" | "name" | "primaryMuscle" | "equipment"> & {
  demo3d?: Exercise["demo3d"]
}
export type ExerciseDraft = {
  key: string
  exercise: ExerciseRef
  sets: number
  repsMin: number
  repsMax: number
  restSeconds: number
  targetWeightKg: number | null
  notes: string
}
export type DayDraft = { key: string; name: string; exercises: ExerciseDraft[] }
export type RoutineDraft = { name: string; description: string; days: DayDraft[] }

const int = (label: string, min: number, max: number) =>
  z
    .number({ error: `${label}: escribe un número.` })
    .int(`${label}: sin decimales.`)
    .min(min, `${label}: mínimo ${min}.`)
    .max(max, `${label}: máximo ${max}.`)

export const exerciseDraftSchema = z
  .object({
    key: z.string(),
    exercise: z.object({
      id: z.string(),
      name: z.string(),
      primaryMuscle: z.string(),
      equipment: z.string(),
      demo3d: z.unknown().optional(),
    }),
    sets: int("Series", 1, 20),
    repsMin: int("Reps mín.", 1, 100),
    repsMax: int("Reps máx.", 1, 100),
    restSeconds: int("Descanso", 0, 900),
    targetWeightKg: z.number().min(0, "Peso: no puede ser negativo.").max(500, "Peso: máximo 500.").nullable(),
    notes: z.string().max(300, "Nota: máximo 300 caracteres."),
  })
  .refine((e) => e.repsMax >= e.repsMin, { message: "Reps máx. debe ser mayor o igual a reps mín.", path: ["repsMax"] })

export const routineDraftSchema = z.object({
  name: z.string().trim().min(1, "Ponle un nombre a la rutina."),
  description: z.string().max(500, "Máximo 500 caracteres."),
  days: z
    .array(
      z.object({
        key: z.string(),
        name: z.string().trim().min(1, "Ponle nombre a cada día."),
        exercises: z.array(exerciseDraftSchema).min(1, "Cada día necesita al menos un ejercicio."),
      }),
    )
    .min(1, "Agrega al menos un día."),
})

export function emptyDay(n: number): DayDraft {
  return { key: newKey(), name: `Día ${n}`, exercises: [] }
}

export function exerciseDraft(exercise: ExerciseRef): ExerciseDraft {
  return {
    key: newKey(),
    exercise: {
      id: exercise.id,
      name: exercise.name,
      primaryMuscle: exercise.primaryMuscle,
      equipment: exercise.equipment,
      demo3d: exercise.demo3d ?? null,
    },
    sets: 3,
    repsMin: 8,
    repsMax: 12,
    restSeconds: 90,
    targetWeightKg: null,
    notes: "",
  }
}

export function routineToDraft(r: Routine | null | undefined): RoutineDraft {
  if (!r) return { name: "", description: "", days: [emptyDay(1)] }
  return {
    name: r.name,
    description: r.description ?? "",
    days: [...r.days]
      .sort((a, b) => a.order - b.order)
      .map((d) => ({
        key: d.id,
        name: d.name,
        exercises: [...d.exercises]
          .sort((a, b) => a.order - b.order)
          .map((e) => ({
            key: e.id,
            exercise: {
              id: e.exercise.id,
              name: e.exercise.name,
              primaryMuscle: e.exercise.primaryMuscle,
              equipment: e.exercise.equipment,
              demo3d: e.exercise.demo3d ?? null,
            },
            sets: e.sets,
            repsMin: e.repsMin,
            repsMax: e.repsMax,
            restSeconds: e.restSeconds,
            targetWeightKg: e.targetWeightKg,
            notes: e.notes ?? "",
          })),
      })),
  }
}

export function draftToInput(d: RoutineDraft, isTemplate: boolean): RoutineInput {
  return {
    name: d.name.trim(),
    description: d.description.trim() || undefined,
    isTemplate,
    days: d.days.map((day) => ({
      name: day.name.trim(),
      exercises: day.exercises.map((e) => ({
        exerciseId: e.exercise.id,
        sets: e.sets,
        repsMin: e.repsMin,
        repsMax: e.repsMax,
        restSeconds: e.restSeconds,
        targetWeightKg: e.targetWeightKg ?? null,
        notes: e.notes.trim() || null,
      })),
    })),
  }
}

/** Mueve un elemento de `from` a `to` (devuelve una lista nueva). */
export function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length || from === to) return list
  const next = [...list]
  const [item] = next.splice(from, 1)
  if (item !== undefined) next.splice(to, 0, item)
  return next
}

/** Los mensajes de error de zod, sin repetir, para mostrarlos juntos arriba del botón guardar. */
export function issuesOf(error: z.ZodError): string[] {
  return [...new Set(error.issues.map((i) => i.message))]
}

export function repsText(min: number, max: number) {
  return min === max ? `${min}` : `${min}–${max}`
}

export function restText(seconds: number) {
  if (seconds < 60) return `${seconds} s`
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return s ? `${m} min ${s} s` : `${m} min`
}
