/**
 * Plan vigente ⇄ borrador, y el ajuste EN EL SITIO (docs/API-IA.md D19): mismo plan, mismos días, `version + 1`,
 * las filas sin cambios conservan su id (así `nextDayId`, el «previo» de cada serie y los récords siguen andando) y
 * las cambiadas entran con id nuevo. Lo usan las propuestas, los hilos `adjust_*` y los cambios aprobados solos (D6).
 */
import {
  dietMealItems,
  dietMeals,
  diets,
  exercises,
  foods,
  proposals,
  routineDays,
  routineExercises,
  routines,
} from "@easygym/db"
import { estimateDayMinutes } from "@easygym/shared/ai/clinical"
import { addMacros, ZERO } from "@easygym/shared/ai/diet"
import type {
  DietDraft,
  DietItem,
  MovementPattern,
  PlanRef,
  RoutineDraft,
  RoutineRow,
} from "@easygym/shared/api-ia-types"
import type { Diet, Routine } from "@easygym/shared/api-types"
import { and, asc, eq, inArray, ne, or, sql } from "drizzle-orm"
import type { Deps } from "../deps"
import { dietsOut } from "./diets"
import { routinesOut } from "./routines"

type Macros = DietDraft["totals"]

import { HttpError } from "../lib/http"

type Tx = Parameters<Parameters<Deps["db"]["transaction"]>[0]>[0]
type DbLike = Deps["db"] | Tx

export type PlanDraft =
  | { kind: "routine"; ref: PlanRef; draft: RoutineDraft }
  | { kind: "diet"; ref: PlanRef; draft: DietDraft }

const FROM_PLAN = { by: "persona", confidence: null, slot: null } as const

export const superseded = (current: number | null) =>
  new HttpError("conflict", "El plan cambió desde que se preparó este ajuste.", { reason: "SUPERSEDED", current })

/** El plan activo del cliente (id) o null. */
export async function activePlanId(db: DbLike, orgId: string, clientId: string, kind: "routine" | "diet") {
  const t = kind === "routine" ? routines : diets
  const [row] = await db
    .select({ id: t.id })
    .from(t)
    .where(and(eq(t.orgId, orgId), eq(t.clientId, clientId), eq(t.active, true), eq(t.isTemplate, false)))
  return row?.id ?? null
}

export async function routineDraftOf(db: DbLike, orgId: string, routineId: string): Promise<PlanDraft | null> {
  const [r] = await db
    .select()
    .from(routines)
    .where(and(eq(routines.id, routineId), eq(routines.orgId, orgId)))
  if (!r) return null
  const days = await db
    .select()
    .from(routineDays)
    .where(eq(routineDays.routineId, r.id))
    .orderBy(asc(routineDays.order))
  const rows = days.length
    ? await db
        .select({ row: routineExercises, ex: exercises })
        .from(routineExercises)
        .innerJoin(exercises, eq(exercises.id, routineExercises.exerciseId))
        .where(
          inArray(
            routineExercises.dayId,
            days.map((d) => d.id),
          ),
        )
        .orderBy(asc(routineExercises.order))
    : []
  const draft: RoutineDraft = {
    name: r.name,
    split: r.split ?? "",
    daysPerWeek: days.length,
    sessionMinutes: Math.max(0, ...days.map((d) => d.estMinutes ?? 0)),
    progression: r.progression ?? "",
    days: days.map((d) => ({
      key: d.id,
      name: d.name,
      focus: d.focus,
      weekday: d.weekday,
      estMinutes: d.estMinutes ?? 0,
      rows: rows
        .filter((x) => x.row.dayId === d.id && !x.row.pausedAt)
        .map(
          ({ row, ex }): RoutineRow => ({
            rowId: row.id,
            exerciseId: ex.id,
            exercise: {
              name: ex.name,
              primaryMuscle: ex.primaryMuscle,
              equipment: ex.equipment,
              level: ex.level,
              pattern: (ex.pattern ?? "core") as MovementPattern,
            },
            sets: row.sets,
            repsMin: row.durationS ? null : row.repsMin,
            repsMax: row.durationS ? null : row.repsMax,
            durationS: row.durationS,
            restS: row.restSeconds,
            targetWeightKg: row.targetWeightKg,
            notes: row.notes,
            pick: FROM_PLAN,
          }),
        ),
    })),
  }
  // Días guardados sin minutos (planes de antes o del directo): se estiman como en cada edición, para que todos los
  // días del borrador los muestren desde la versión 1 y no solo el que se tocó.
  for (const d of draft.days) if (!d.estMinutes && d.rows.length) d.estMinutes = estimateDayMinutes(d.rows)
  draft.sessionMinutes = Math.max(0, ...draft.days.map((d) => d.estMinutes ?? 0))
  return { kind: "routine", ref: { kind: "routine", id: r.id, version: r.version, name: r.name }, draft }
}

/** Las dietas de antes (por intercambios, sin alimentos) no se ajustan así: null. */
export async function dietDraftOf(db: DbLike, orgId: string, dietId: string): Promise<PlanDraft | null> {
  const [d] = await db
    .select()
    .from(diets)
    .where(and(eq(diets.id, dietId), eq(diets.orgId, orgId)))
  if (!d || d.source === "legado") return null
  const meals = await db.select().from(dietMeals).where(eq(dietMeals.dietId, d.id)).orderBy(asc(dietMeals.order))
  const items = meals.length
    ? await db
        .select({ it: dietMealItems, food: foods })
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
  if (!items.length) return null
  const draftMeals = meals.map((m) => {
    const list = items
      .filter((x) => x.it.mealId === m.id)
      .map(
        ({ it, food }): DietItem => ({
          rowId: it.id,
          foodId: food.id,
          food: { name: food.name, group: food.group },
          portion: { label: it.portionLabel, grams: it.grams, count: it.portionCount },
          macros: { kcal: it.kcal, proteinG: it.proteinG, carbsG: it.carbsG, fatG: it.fatG },
          pick: FROM_PLAN,
        }),
      )
    return {
      rowId: m.id,
      name: m.name,
      time: m.time,
      totals: list.reduce<Macros>((a, x) => addMacros(a, x.macros), ZERO),
      items: list,
    }
  })
  const draft: DietDraft = {
    name: d.name,
    energy: (d.energy as DietDraft["energy"] | null) ?? {
      method: "mifflin_st_jeor",
      bmr: 0,
      tdee: 0,
      adjustmentPct: 0,
      label: "Mantenimiento",
    },
    targets: { kcal: d.kcalTarget ?? 0, proteinG: d.proteinG ?? 0, carbsG: d.carbsG ?? 0, fatG: d.fatG ?? 0 },
    totals: draftMeals.reduce<Macros>((a, m) => addMacros(a, m.totals), ZERO),
    meals: draftMeals,
    tips: d.notes ? d.notes.split("\n").filter(Boolean) : [],
  }
  return { kind: "diet", ref: { kind: "diet", id: d.id, version: d.version, name: d.name }, draft }
}

/** El plan como lo da la API (Routine o Diet). */
export async function planOut(deps: Deps, kind: "routine" | "diet", planId: string): Promise<Routine | Diet> {
  const plan =
    kind === "routine"
      ? (await routinesOut(deps, await deps.db.select().from(routines).where(eq(routines.id, planId))))[0]
      : (await dietsOut(deps, await deps.db.select().from(diets).where(eq(diets.id, planId))))[0]
  if (!plan) throw new Error("El plan no existe")
  return plan
}

/** Versión y si sigue activo (para la base de versión de las propuestas). */
export async function planState(db: DbLike, kind: "routine" | "diet", planId: string) {
  const t = kind === "routine" ? routines : diets
  const [row] = await db.select({ version: t.version, active: t.active }).from(t).where(eq(t.id, planId))
  return row ?? null
}

export async function planDraftOf(db: DbLike, orgId: string, ref: Pick<PlanRef, "kind" | "id">) {
  return ref.kind === "routine" ? routineDraftOf(db, orgId, ref.id) : dietDraftOf(db, orgId, ref.id)
}

type ApplyMeta = {
  approvedBy: string
  approvedAt: Date
  threadId?: string | null
  draftVersionId?: string | null
  /** La propuesta que se está decidiendo (no se marca como superada). */
  keepProposalId?: string | null
}

/**
 * Las propuestas pendientes armadas sobre una versión que ya no existe quedan `superseded` (el vigilante las recalcula
 * en su próxima pasada). Se llama al cambiar la versión de un plan o al reemplazarlo por uno nuevo.
 */
export async function supersedePending(
  db: DbLike,
  where: { planId: string } | { orgId: string; clientId: string; kind: "routine" | "diet" },
  keepProposalId?: string | null,
) {
  const conds = [eq(proposals.status, "pending")]
  if ("planId" in where) conds.push(eq(proposals.planId, where.planId))
  else
    conds.push(
      eq(proposals.orgId, where.orgId),
      eq(proposals.clientId, where.clientId),
      eq(proposals.planKind, where.kind),
    )
  if (keepProposalId) conds.push(ne(proposals.id, keepProposalId))
  await db
    .update(proposals)
    .set({ status: "superseded" })
    .where(and(...conds))
}

/**
 * Aplica `after` sobre el plan `ref` si sigue activo y en `ref.version`; si no → 409 SUPERSEDED.
 * Devuelve la versión nueva. Corre dentro de la transacción de quien aprueba.
 */
/** Un plan que se puede cambiar en el sitio: el vigente de un cliente o una plantilla (que nunca es «activa»). */
const live = (t: typeof routines | typeof diets) => or(eq(t.active, true), eq(t.isTemplate, true))

export async function applyInPlace(
  tx: Tx,
  ref: PlanRef,
  after: RoutineDraft | DietDraft,
  meta: ApplyMeta,
): Promise<number> {
  const t = ref.kind === "routine" ? routines : diets
  const stamp = {
    version: sql`${t.version} + 1`,
    approvedBy: meta.approvedBy,
    approvedAt: meta.approvedAt,
    ...(meta.threadId !== undefined ? { threadId: meta.threadId } : {}),
    ...(meta.draftVersionId !== undefined ? { draftVersionId: meta.draftVersionId } : {}),
  }
  const [claimed] =
    ref.kind === "routine"
      ? await tx
          .update(routines)
          .set({ ...stamp, name: after.name, ...routineMeta(after as RoutineDraft) })
          .where(and(eq(routines.id, ref.id), eq(routines.version, ref.version), live(routines)))
          .returning({ version: routines.version })
      : await tx
          .update(diets)
          .set({ ...stamp, name: after.name, ...dietMeta(after as DietDraft) })
          .where(and(eq(diets.id, ref.id), eq(diets.version, ref.version), live(diets)))
          .returning({ version: diets.version })
  if (!claimed) {
    const [now] = await tx.select({ version: t.version }).from(t).where(eq(t.id, ref.id))
    throw superseded(now?.version ?? null)
  }
  await supersedePending(tx, { planId: ref.id }, meta.keepProposalId)
  if (ref.kind === "routine") await syncRoutine(tx, ref.id, after as RoutineDraft)
  else await syncDiet(tx, ref.id, after as DietDraft)
  return claimed.version
}

function routineMeta(d: RoutineDraft) {
  return { split: d.split || null, progression: d.progression || null }
}
function dietMeta(d: DietDraft) {
  return {
    kcalTarget: d.targets.kcal,
    proteinG: d.targets.proteinG,
    carbsG: d.targets.carbsG,
    fatG: d.targets.fatG,
    energy: d.energy,
    notes: d.tips.length ? d.tips.join("\n") : null,
  }
}

const sameRoutineRow = (a: typeof routineExercises.$inferSelect, b: RoutineRow, order: number) =>
  a.exerciseId === b.exerciseId &&
  a.sets === b.sets &&
  a.repsMin === (b.repsMin ?? 0) &&
  a.repsMax === (b.repsMax ?? 0) &&
  a.durationS === b.durationS &&
  a.restSeconds === b.restS &&
  a.targetWeightKg === b.targetWeightKg &&
  (a.notes ?? null) === (b.notes ?? null) &&
  a.order === order

async function syncRoutine(tx: Tx, routineId: string, draft: RoutineDraft) {
  const days = (await tx.select().from(routineDays).where(eq(routineDays.routineId, routineId))).sort(
    (a, b) => a.order - b.order,
  )
  // Un día con clave nueva (al rehacer la rutina en un ajuste) toma el id del día que estaba en su lugar: así los
  // días conservan su id (D19) y `nextDayId` sigue andando.
  const ids = new Set(days.map((x) => x.id))
  const claimed = new Set(draft.days.map((x) => x.key).filter((k) => ids.has(k)))
  const free = days.filter((x) => !claimed.has(x.id))
  const d = {
    ...draft,
    days: draft.days.map((day) => (ids.has(day.key) ? day : { ...day, key: free.shift()?.id ?? day.key })),
  }
  const keep = new Set(d.days.map((x) => x.key))
  const gone = days.filter((x) => !keep.has(x.id)).map((x) => x.id)
  if (gone.length) await tx.delete(routineDays).where(inArray(routineDays.id, gone))
  const byId = new Map(days.map((x) => [x.id, x]))
  for (const [order, day] of d.days.entries()) {
    let dayId = day.key
    if (byId.has(day.key)) {
      await tx
        .update(routineDays)
        .set({ name: day.name, focus: day.focus, order, weekday: day.weekday, estMinutes: day.estMinutes })
        .where(eq(routineDays.id, day.key))
    } else {
      const [row] = await tx
        .insert(routineDays)
        .values({
          routineId,
          name: day.name,
          focus: day.focus,
          order,
          weekday: day.weekday,
          estMinutes: day.estMinutes,
        })
        .returning({ id: routineDays.id })
      dayId = (row as { id: string }).id
    }
    const existing = byId.has(day.key)
      ? await tx.select().from(routineExercises).where(eq(routineExercises.dayId, dayId))
      : []
    const old = new Map(existing.map((x) => [x.id, x]))
    const kept = new Set<string>()
    const fresh: (typeof routineExercises.$inferInsert)[] = []
    for (const [i, row] of day.rows.entries()) {
      const prev = old.get(row.rowId)
      if (prev && sameRoutineRow(prev, row, i)) {
        kept.add(prev.id)
        continue
      }
      // Solo cambió el orden: se mueve sin perder el id.
      if (prev && sameRoutineRow({ ...prev, order: i }, row, i)) {
        await tx.update(routineExercises).set({ order: i }).where(eq(routineExercises.id, prev.id))
        kept.add(prev.id)
        continue
      }
      fresh.push({
        dayId,
        exerciseId: row.exerciseId,
        order: i,
        sets: row.sets,
        repsMin: row.repsMin ?? 0,
        repsMax: row.repsMax ?? 0,
        restSeconds: row.restS,
        targetWeightKg: row.targetWeightKg,
        notes: row.notes,
        durationS: row.durationS,
      })
    }
    // Las pausadas (§8.4) no están en el borrador y se quedan como están.
    const drop = existing.filter((x) => !kept.has(x.id) && !x.pausedAt).map((x) => x.id)
    if (drop.length) await tx.delete(routineExercises).where(inArray(routineExercises.id, drop))
    if (fresh.length) await tx.insert(routineExercises).values(fresh)
  }
}

const sameItem = (a: typeof dietMealItems.$inferSelect, b: DietItem, order: number) =>
  a.foodId === b.foodId &&
  a.grams === b.portion.grams &&
  a.portionCount === b.portion.count &&
  a.portionLabel === b.portion.label &&
  a.order === order

async function syncDiet(tx: Tx, dietId: string, d: DietDraft) {
  const meals = await tx.select().from(dietMeals).where(eq(dietMeals.dietId, dietId))
  const keep = new Set(d.meals.map((x) => x.rowId))
  const gone = meals.filter((x) => !keep.has(x.id)).map((x) => x.id)
  if (gone.length) await tx.delete(dietMeals).where(inArray(dietMeals.id, gone))
  const byId = new Map(meals.map((x) => [x.id, x]))
  for (const [order, meal] of d.meals.entries()) {
    let mealId = meal.rowId
    if (byId.has(meal.rowId)) {
      await tx.update(dietMeals).set({ name: meal.name, time: meal.time, order }).where(eq(dietMeals.id, meal.rowId))
    } else {
      const [row] = await tx
        .insert(dietMeals)
        .values({ dietId, name: meal.name, time: meal.time, exchanges: {}, exampleMenu: null, order })
        .returning({ id: dietMeals.id })
      mealId = (row as { id: string }).id
    }
    const existing = byId.has(meal.rowId)
      ? await tx.select().from(dietMealItems).where(eq(dietMealItems.mealId, mealId))
      : []
    const old = new Map(existing.map((x) => [x.id, x]))
    const kept = new Set<string>()
    const fresh: (typeof dietMealItems.$inferInsert)[] = []
    for (const [i, it] of meal.items.entries()) {
      const prev = old.get(it.rowId)
      if (prev && sameItem({ ...prev, order: i }, it, i)) {
        if (prev.order !== i) await tx.update(dietMealItems).set({ order: i }).where(eq(dietMealItems.id, prev.id))
        kept.add(prev.id)
        continue
      }
      fresh.push({
        mealId,
        foodId: it.foodId,
        portionLabel: it.portion.label,
        portionCount: it.portion.count,
        grams: it.portion.grams,
        order: i,
        kcal: it.macros.kcal,
        proteinG: it.macros.proteinG,
        carbsG: it.macros.carbsG,
        fatG: it.macros.fatG,
      })
    }
    const drop = existing.filter((x) => !kept.has(x.id)).map((x) => x.id)
    if (drop.length) await tx.delete(dietMealItems).where(inArray(dietMealItems.id, drop))
    if (fresh.length) await tx.insert(dietMealItems).values(fresh)
  }
}
