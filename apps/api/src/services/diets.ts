import { dietMealItems, dietMeals, type diets, foods, user } from "@easygym/db"
import type { FoodSafety } from "@easygym/shared/api-ia-types"
import type { Diet, DietInput, DietMealItem, Food, Macros } from "@easygym/shared/api-types"
import { asc, eq, inArray } from "drizzle-orm"
import type { Deps } from "../deps"
import { planAuthor } from "./routines"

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
    safety:
      f.allergens && f.planner !== null
        ? {
            allergens: f.allergens as FoodSafety["allergens"],
            planner: f.planner,
            diet: (f.diet ?? []) as FoodSafety["diet"],
            mealTypes: (f.mealTypes ?? []) as FoodSafety["mealTypes"],
            defaultPortion: f.defaultPortion ?? null,
          }
        : null,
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
  const itemRows = meals.length
    ? await deps.db
        .select({ item: dietMealItems, name: foods.name, group: foods.group })
        .from(dietMealItems)
        .innerJoin(foods, eq(foods.id, dietMealItems.foodId))
        .where(
          inArray(
            dietMealItems.mealId,
            meals.map((m) => m.id),
          ),
        )
        .orderBy(asc(dietMealItems.order))
    : []
  const itemsOf = (mealId: string): DietMealItem[] =>
    itemRows
      .filter((x) => x.item.mealId === mealId)
      .map(({ item, name, group }) => ({
        id: item.id,
        foodId: item.foodId,
        food: { name, group },
        portion: { label: item.portionLabel, grams: item.grams, count: item.portionCount },
        macros: { kcal: item.kcal, proteinG: item.proteinG, carbsG: item.carbsG, fatG: item.fatG },
      }))
  const creators = await deps.db
    .select({ id: user.id, name: user.name })
    .from(user)
    .where(inArray(user.id, [...new Set(rows.map((r) => r.createdBy))]))
  const names = new Map(creators.map((c) => [c.id, c.name]))
  return rows.map((r) => dietOut(r, meals, itemsOf, names))
}

function sumMacros(list: Macros[]): Macros {
  const t = list.reduce(
    (a, m) => ({
      kcal: a.kcal + m.kcal,
      proteinG: a.proteinG + m.proteinG,
      carbsG: a.carbsG + m.carbsG,
      fatG: a.fatG + m.fatG,
    }),
    { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 },
  )
  return {
    kcal: Math.round(t.kcal),
    proteinG: Math.round(t.proteinG * 10) / 10,
    carbsG: Math.round(t.carbsG * 10) / 10,
    fatG: Math.round(t.fatG * 10) / 10,
  }
}

function dietOut(
  r: DietRow,
  meals: (typeof dietMeals.$inferSelect)[],
  itemsOf: (mealId: string) => DietMealItem[],
  names: Map<string, string>,
): Diet {
  const byFood = r.source === "ia"
  const mealsOut = meals
    .filter((m) => m.dietId === r.id)
    .map((m) => {
      const items = byFood ? itemsOf(m.id) : undefined
      return {
        id: m.id,
        order: m.order,
        name: m.name,
        time: m.time,
        exchanges: m.exchanges ?? {},
        ...(m.exampleMenu !== null ? { exampleMenu: m.exampleMenu } : {}),
        ...(items ? { items, totals: sumMacros(items.map((i) => i.macros)) } : {}),
      }
    })
  return {
    id: r.id,
    name: r.name,
    isTemplate: r.isTemplate,
    clientId: r.clientId,
    startDate: r.startDate,
    createdBy: planAuthor(r, names),
    kcalTarget: r.kcalTarget,
    proteinG: r.proteinG,
    carbsG: r.carbsG,
    fatG: r.fatG,
    ...(r.notes !== null ? { notes: r.notes } : {}),
    meals: mealsOut,
    source: r.source,
    version: r.version,
    approvedAt: r.approvedAt ? r.approvedAt.toISOString() : null,
    energy: r.energy ?? null,
    totals: byFood ? sumMacros(mealsOut.flatMap((m) => (m.items ?? []).map((i) => i.macros))) : null,
  }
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
