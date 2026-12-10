import { dietMeals, type diets, type foods } from "@easygym/db"
import type { Diet, DietInput, Food } from "@easygym/shared/api-types"
import { asc, eq, inArray } from "drizzle-orm"
import type { Deps } from "../deps"

type DietRow = typeof diets.$inferSelect
type FoodRow = typeof foods.$inferSelect
type Tx = Parameters<Parameters<Deps["db"]["transaction"]>[0]>[0]

export function foodOut(f: FoodRow): Food {
  return {
    id: f.id,
    orgId: f.orgId,
    name: f.name,
    group: f.group,
    isDish: f.isDish,
    per100g: { kcal: f.kcal, proteinG: f.proteinG, carbsG: f.carbsG, fatG: f.fatG, fiberG: f.fiberG },
    portions: f.portions ?? [],
    source: f.source,
  }
}

export async function dietsOut(deps: Deps, rows: DietRow[]): Promise<Diet[]> {
  if (rows.length === 0) return []
  const meals = await deps.db
    .select()
    .from(dietMeals)
    .where(
      inArray(
        dietMeals.dietId,
        rows.map((r) => r.id),
      ),
    )
    .orderBy(asc(dietMeals.order))
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    isTemplate: r.isTemplate,
    clientId: r.clientId,
    startDate: r.startDate,
    kcalTarget: r.kcalTarget,
    proteinG: r.proteinG,
    carbsG: r.carbsG,
    fatG: r.fatG,
    ...(r.notes !== null ? { notes: r.notes } : {}),
    meals: meals
      .filter((m) => m.dietId === r.id)
      .map((m) => ({
        id: m.id,
        order: m.order,
        name: m.name,
        time: m.time,
        exchanges: m.exchanges ?? {},
        ...(m.exampleMenu !== null ? { exampleMenu: m.exampleMenu } : {}),
      })),
  }))
}

/** Reemplaza las comidas reutilizando filas por posición (los ids se mantienen al editar). */
export async function writeDietMeals(tx: Tx, dietId: string, input: DietInput) {
  const existing = await tx.select().from(dietMeals).where(eq(dietMeals.dietId, dietId)).orderBy(asc(dietMeals.order))
  for (const [i, meal] of input.meals.entries()) {
    const values = {
      dietId,
      name: meal.name,
      time: meal.time,
      exchanges: meal.exchanges,
      exampleMenu: meal.exampleMenu ?? null,
      order: i,
    }
    const current = existing[i]
    if (current) await tx.update(dietMeals).set(values).where(eq(dietMeals.id, current.id))
    else await tx.insert(dietMeals).values(values)
  }
  for (const extra of existing.slice(input.meals.length)) await tx.delete(dietMeals).where(eq(dietMeals.id, extra.id))
}

export function dietToInput(d: Diet): DietInput {
  return {
    name: d.name,
    isTemplate: false,
    kcalTarget: d.kcalTarget,
    proteinG: d.proteinG,
    carbsG: d.carbsG,
    fatG: d.fatG,
    notes: d.notes,
    meals: d.meals.map((m) => ({ name: m.name, time: m.time, exchanges: m.exchanges, exampleMenu: m.exampleMenu })),
  }
}
