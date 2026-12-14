// Crear un plan nuevo desde un borrador (aprobar el de la IA, heredar o copiar un plan al dejar a un profesional).
import { dietMealItems, dietMeals, diets, routineDays, routineExercises, routines } from "@easygym/db"
import { DEFAULT_WEEKDAYS } from "@easygym/shared/ai/templates"
import type { DietDraft, RoutineDraft } from "@easygym/shared/api-ia-types"
import { and, eq } from "drizzle-orm"
import type { Deps } from "../deps"

type Tx = Parameters<Parameters<Deps["db"]["transaction"]>[0]>[0]

export type PlanMeta = {
  orgId: string
  clientId: string | null
  startDate: string | null
  approvedBy: string
  approvedAt: Date
  threadId: string | null
  draftVersionId: string | null
  source?: "ia" | "manual" | "legado"
}

/**
 * La rutina empezando en `startDate`: si el primer día no cae en ese día de la semana, se corren todos con el mismo
 * espaciado (lun/mié/vie que empieza un sábado queda sáb/lun/mié). Así nunca dice «Día A · lunes» si empieza hoy.
 * Solo con los días por defecto: si los eligió el cliente (`preferred`) o el profesional los movió, se respetan.
 */
export function startingOn(d: RoutineDraft, startDate: string, preferred: number[] = []): RoutineDraft {
  const days = d.days.map((x) => x.weekday)
  const same = (a: (number | null)[], b: number[]) => a.length === b.length && a.every((x, i) => x === b[i])
  if (!same(days, DEFAULT_WEEKDAYS[days.length] ?? []) || same(days, preferred)) return d
  const first = days[0] as number
  const start = ((new Date(`${startDate}T12:00:00Z`).getUTCDay() + 6) % 7) + 1
  const shift = (start - first + 7) % 7
  if (!shift) return d
  return { ...d, days: d.days.map((x) => (x.weekday ? { ...x, weekday: ((x.weekday - 1 + shift) % 7) + 1 } : x)) }
}

/** Una copia nueva que reemplaza a la rutina activa (como `assign`); sin cliente, una plantilla. */
export async function insertRoutine(tx: Tx, d: RoutineDraft, m: PlanMeta): Promise<string> {
  if (m.clientId)
    await tx
      .update(routines)
      .set({ active: false })
      .where(and(eq(routines.orgId, m.orgId), eq(routines.clientId, m.clientId), eq(routines.active, true)))
  const [row] = await tx
    .insert(routines)
    .values({
      orgId: m.orgId,
      name: d.name,
      description: null,
      isTemplate: !m.clientId,
      clientId: m.clientId,
      startDate: m.startDate,
      active: !!m.clientId,
      createdBy: m.approvedBy,
      split: d.split,
      progression: d.progression,
      version: 1,
      source: m.source ?? "ia",
      approvedBy: m.approvedBy,
      approvedAt: m.approvedAt,
      threadId: m.threadId,
      draftVersionId: m.draftVersionId,
    })
    .returning({ id: routines.id })
  const routineId = (row as { id: string }).id
  for (const [di, day] of d.days.entries()) {
    const [dayRow] = await tx
      .insert(routineDays)
      .values({
        routineId,
        name: day.name,
        focus: day.focus,
        order: di,
        weekday: day.weekday,
        estMinutes: day.estMinutes,
      })
      .returning({ id: routineDays.id })
    if (day.rows.length)
      await tx.insert(routineExercises).values(
        day.rows.map((x, i) => ({
          dayId: (dayRow as { id: string }).id,
          exerciseId: x.exerciseId,
          order: i,
          sets: x.sets,
          repsMin: x.repsMin ?? 0,
          repsMax: x.repsMax ?? 0,
          restSeconds: x.restS,
          targetWeightKg: x.targetWeightKg,
          notes: x.notes,
          durationS: x.durationS,
        })),
      )
  }
  return routineId
}

export async function insertDiet(tx: Tx, d: DietDraft, m: PlanMeta): Promise<string> {
  if (m.clientId)
    await tx
      .update(diets)
      .set({ active: false })
      .where(and(eq(diets.orgId, m.orgId), eq(diets.clientId, m.clientId), eq(diets.active, true)))
  const [row] = await tx
    .insert(diets)
    .values({
      orgId: m.orgId,
      name: d.name,
      isTemplate: !m.clientId,
      clientId: m.clientId,
      startDate: m.startDate,
      active: !!m.clientId,
      kcalTarget: d.targets.kcal,
      proteinG: d.targets.proteinG,
      carbsG: d.targets.carbsG,
      fatG: d.targets.fatG,
      notes: d.tips.length ? d.tips.join("\n") : null,
      energy: d.energy,
      version: 1,
      source: m.source ?? "ia",
      approvedBy: m.approvedBy,
      approvedAt: m.approvedAt,
      threadId: m.threadId,
      draftVersionId: m.draftVersionId,
      createdBy: m.approvedBy,
    })
    .returning({ id: diets.id })
  const dietId = (row as { id: string }).id
  for (const [mi, meal] of d.meals.entries()) {
    const [mealRow] = await tx
      .insert(dietMeals)
      .values({ dietId, name: meal.name, time: meal.time, exchanges: {}, exampleMenu: null, order: mi })
      .returning({ id: dietMeals.id })
    if (meal.items.length)
      await tx.insert(dietMealItems).values(
        meal.items.map((it, i) => ({
          mealId: (mealRow as { id: string }).id,
          foodId: it.foodId,
          portionLabel: it.portion.label,
          portionCount: it.portion.count,
          grams: it.portion.grams,
          order: i,
          kcal: it.macros.kcal,
          proteinG: it.macros.proteinG,
          carbsG: it.macros.carbsG,
          fatG: it.macros.fatG,
        })),
      )
  }
  return dietId
}

/** «Torso / Pierna (copia)», sin pasar el largo máximo del nombre (120). */
export function copyName(name: string): string {
  const tail = " (copia)"
  return name.length + tail.length <= 120 ? `${name}${tail}` : `${name.slice(0, 120 - tail.length).trimEnd()}${tail}`
}
