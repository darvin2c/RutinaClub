/**
 * Editar el borrador tocando la fila (no gasta IA), alternativas, versiones, deshacer y advertencias
 * (docs/API-IA.md §4.3). Toda edición exige `If-Match: <versión actual>`.
 */
import { aiDraftVersions } from "@easygym/db"
import { estimateDayMinutes, INJURY_LOAD_MIN } from "@easygym/shared/ai/clinical"
import {
  type CatalogFood,
  foodExcludedBecause,
  macrosOf,
  type PortionOption,
  portionOptions,
  recomputeDiet,
} from "@easygym/shared/ai/diet"
import { type CatalogExercise, excludedBecause, prescribe, startWeight } from "@easygym/shared/ai/routine"
import { EQUIPMENT_LABEL, MUSCLE_LABEL } from "@easygym/shared/ai/swap"
import type {
  Alternative,
  DietDraft,
  DietItem,
  Joint,
  MovementPattern,
  RoutineDraft,
  RoutineRow,
} from "@easygym/shared/api-ia-types"
import { and, asc, eq } from "drizzle-orm"
import { Hono } from "hono"
import { z } from "zod"
import type { Deps } from "../deps"
import { type AppEnv, type OrgCtx, requireAuth } from "../lib/context"
import { body, HttpError, invalid, notFound, parseWith, query } from "../lib/http"
import { zLimit } from "../lib/page"
import { ALLERGEN_LABEL } from "../services/ai-context"
import { generateJob, newRowId, startRun } from "../services/ai-generate"
import {
  addVersion,
  adjustBase,
  currentVersion,
  type DraftContent,
  type DraftRow,
  diffEdit,
  draftKindOf,
  evaluateChange,
  ifMatch,
  loadDraft,
  requireAiOrg,
  requireNoRun,
  requireOpen,
  type ThreadRow,
  type ThreadWorld,
  threadWorld,
  type VersionRow,
  versionsOut,
} from "../services/ai-threads"
import { requireGenerationQuota } from "./ai"

const routinePatch = z
  .object({
    sets: z.number().int().min(1).max(10),
    repsMin: z.number().int().min(1).max(50).nullable(),
    repsMax: z.number().int().min(1).max(50).nullable(),
    durationS: z.number().int().min(5).max(3600).nullable(),
    restS: z.number().int().min(0).max(600),
    targetWeightKg: z.number().min(0).max(500).nullable(),
    notes: z.string().trim().max(200).nullable(),
    exerciseId: z.string().min(1),
  })
  .partial()
  .strict()
const dietPatch = z
  .object({
    foodId: z.string().min(1),
    portion: z.object({ label: z.string().min(1), count: z.number().min(0.25).max(10) }),
  })
  .partial()
  .strict()

const notInCatalog = () =>
  new HttpError("invalid", "Eso no está en el catálogo de este espacio.", { reason: "NOT_IN_CATALOG" })

function exerciseInfo(ex: CatalogExercise): RoutineRow["exercise"] {
  return {
    name: ex.name,
    primaryMuscle: ex.primaryMuscle,
    equipment: ex.equipment,
    level: ex.level,
    pattern: (ex.safety?.pattern ?? "movilidad") as MovementPattern,
  }
}

/** La porción de `food` que da kcal más parecidas a `kcal` (para reemplazar sin mover el total). */
function closestPortion(food: CatalogFood, kcal: number): PortionOption {
  const options = portionOptions(food)
  if (!options.length) return { label: "100 g", grams: 100, count: 1 }
  return options.reduce((best, o) =>
    Math.abs(macrosOf(food, o.grams).kcal - kcal) < Math.abs(macrosOf(food, best.grams).kcal - kcal) ? o : best,
  )
}

function portionOf(food: CatalogFood, label: string, count: number) {
  // «100 g» vale siempre, aunque el alimento no tenga porciones caseras (así se agrega y se edita del catálogo entero).
  const p = food.portions.find((x) => x.label === label) ?? (label === "100 g" ? { label, grams: 100 } : null)
  if (!p) throw invalid(`«${label}» no es una porción de ${food.name}.`)
  return { label, grams: Math.round(p.grams * count * 10) / 10, count }
}

function dietItem(
  food: CatalogFood,
  portion: { label: string; grams: number; count: number },
  rowId: string,
): DietItem {
  const m = macrosOf(food, portion.grams)
  return {
    rowId,
    foodId: food.id,
    food: { name: food.name, group: food.group },
    portion,
    macros: {
      kcal: Math.round(m.kcal),
      proteinG: Math.round(m.proteinG * 10) / 10,
      carbsG: Math.round(m.carbsG * 10) / 10,
      fatG: Math.round(m.fatG * 10) / 10,
    },
    pick: { by: "persona", confidence: null, slot: null },
  }
}

const fold = (x: string) =>
  x
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()

const weekday = z.number().int().min(1).max(7).nullable()
const dayInput = z
  .object({ name: z.string().trim().min(1).max(40), focus: z.string().trim().max(60).nullable(), weekday })
  .partial()
  .strict()
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "La hora va como 07:30.")
const mealInput = z
  .object({ name: z.string().trim().min(1).max(40), time: hhmm })
  .partial()
  .strict()

const MAX_DAYS = 7
const MAX_MEALS = 8

/** La letra que sigue para un día nuevo («D» si ya están A, B y C). */
function nextDayKey(d: RoutineDraft): string {
  const used = new Set(d.days.map((x) => x.key))
  for (const k of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") if (!used.has(k)) return k
  return newRowId()
}

/** «Día D»: la letra que sigue a las de los nombres que ya hay (en un ajuste las claves son ids). */
function nextDayName(d: RoutineDraft): string {
  const used = new Set(d.days.map((x) => x.name.match(/^D[ií]a ([A-Z])\b/)?.[1]).filter(Boolean))
  for (const k of "ABCDEFGHIJ") if (!used.has(k)) return `Día ${k}`
  return `Día ${d.days.length + 1}`
}

/** El día de la semana libre que sigue al último (si los días tienen día de la semana). */
function nextWeekday(d: RoutineDraft): number | null {
  const taken = d.days.map((x) => x.weekday).filter((x): x is number => !!x)
  if (!taken.length) return null
  const last = Math.max(...taken)
  for (let i = 1; i <= 7; i++) {
    const w = ((last - 1 + i) % 7) + 1
    if (!taken.includes(w)) return w
  }
  return null
}

/**
 * Los días en el orden de la semana, solo si todos tienen día: si alguno no tiene, el orden es el que eligió el
 * profesional (pasar el Día B al jueves no lo sube por encima del Día A, que no tiene día fijo).
 */
function sortDays(d: RoutineDraft): void {
  if (d.days.every((x) => x.weekday)) d.days.sort((a, b) => (a.weekday ?? 8) - (b.weekday ?? 8))
}

const THE_JOINT: Record<Joint, string> = {
  rodilla: "la rodilla",
  espalda_baja: "la espalda baja",
  hombro: "el hombro",
  codo: "el codo",
  muneca: "la muñeca",
  cadera: "la cadera",
  tobillo: "el tobillo",
  cuello: "el cuello",
}

const LEVEL_WORD: Record<string, string> = { intermedio: "intermedio", avanzado: "avanzado" }

/**
 * Por qué un ejercicio no le conviene a este cliente, en palabras («Carga la rodilla»); null si le sirve. La lesión va
 * primero aunque el filtro de la generación la mire después del equipo y el nivel: es lo que más importa decir.
 */
function exerciseCaution(ex: CatalogExercise, world: ThreadWorld): string | null {
  const ctx = world.routineCtx
  const joints = ex.safety ? ctx.injuredJoints.filter((j) => (ex.safety?.jointLoad[j] ?? 0) >= INJURY_LOAD_MIN) : []
  const injury = joints.length ? `Carga ${joints.map((j) => THE_JOINT[j]).join(" y ")}` : null
  const other = (() => {
    switch (excludedBecause(ex, ctx)) {
      case "equipo":
        return "pide equipo que no tiene"
      case "nivel":
        return `es de nivel ${LEVEL_WORD[ex.level] ?? ex.level}`
      case "impacto":
        return "tiene impacto"
      case "embarazo":
        return "no va en el embarazo"
      case "no_le_gusta":
        return "no le gusta"
      case "sin_datos":
        return "sin datos de seguridad"
      default:
        return null
    }
  })()
  if (injury && other) return `${injury} · ${other}`
  const text = injury ?? other
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : null
}

/** Por qué un alimento no le conviene (alérgeno, tipo de dieta, no le gusta); null si le sirve. */
function foodCaution(f: CatalogFood, world: ThreadWorld): string | null {
  const ctx = world.dietCtx
  if (!ctx) return null
  switch (foodExcludedBecause(f, ctx, false)) {
    case "alergeno": {
      const list = (f.safety?.allergens ?? []).filter((a) => ctx.avoidAllergens.includes(a))
      return `Tiene ${list.map((a) => ALLERGEN_LABEL[a]).join(" y ")}`
    }
    case "dieta":
      return "No va con su tipo de dieta"
    case "no_le_gusta":
      return "No le gusta"
    default:
      return null
  }
}

/** Qué tan bien calza el texto: 0 empieza igual, 1 una palabra empieza igual, 2 lo contiene; null si no calza. */
function matchRank(name: string, q: string): number | null {
  if (!q) return 2
  const n = fold(name)
  if (n.startsWith(q)) return 0
  if (n.split(/[^a-z0-9ñ]+/).some((w) => w.startsWith(q))) return 1
  if (q.split(/\s+/).every((w) => n.includes(w))) return 2
  return null
}

/** Etiqueta en español del equipo (la clave `equipment` va sin tildes). */
export function aiDraftRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  const auth = requireAuth(deps)
  const org = requireAiOrg(deps)
  // Editar a mano también lo hace el directo con su propio plan (sin la IA, sin aceptar advertencias, sin plantillas).
  const own = requireAiOrg(deps, { self: true })

  /** Carga, comprueba versión y corrida, aplica `mutate` y guarda la versión nueva (`cause: "row"`). */
  async function edit(
    ctx: OrgCtx,
    draftId: string,
    ifMatchHeader: string | undefined,
    mutate: (content: DraftContent, world: ThreadWorld, thread: ThreadRow) => DraftContent,
  ) {
    const { thread, draft } = await loadDraft(deps, ctx, draftId)
    requireOpen(thread)
    await requireNoRun(deps, thread.id)
    ifMatch(ifMatchHeader, draft.currentVersion)
    const current = await currentVersion(deps, draft)
    if (!current) throw new HttpError("conflict", "Todavía no hay borrador.", { reason: "NO_DRAFT" })
    const world = await threadWorld(deps, ctx, thread, thread.request)
    const kind = draftKindOf(thread.kind)
    const before = current.content as DraftContent
    const after = mutate(structuredClone(before), world, thread)
    return saveVersion(ctx, thread, draft, current, after, world, "row", diffEdit(kind, before, after))
  }

  async function saveVersion(
    ctx: OrgCtx,
    thread: ThreadRow,
    draft: DraftRow,
    current: VersionRow | null,
    content: DraftContent,
    world: ThreadWorld,
    cause: VersionRow["cause"],
    changes: ReturnType<typeof diffEdit>,
  ) {
    const kind = draftKindOf(thread.kind)
    const warnings = evaluateChange(kind, content, world, await adjustBase(deps, thread, draft.id))
    const row = await addVersion(deps, draft.id, draft.currentVersion, {
      content,
      cause,
      changes,
      warnings,
      // Las advertencias aceptadas siguen aceptadas mientras la advertencia siga ahí.
      overrides: (current?.overrides ?? []).filter((o) =>
        warnings.some((w) => w.code === o.code && w.rowId === o.rowId),
      ),
      createdById: ctx.user.id,
    })
    const [out] = await versionsOut(deps, ctx.org.timezone, kind, [row])
    deps.aiRuns.publish(thread.id, "version", out)
    return out
  }

  // ─── Filas ────────────────────────────────────────────────────────────────────────────────────
  r.patch("/ai/drafts/:draftId/rows/:rowId", auth, own, async (c) => {
    const ctx = c.get("ctx")
    const rowId = c.req.param("rowId")
    const raw = await c.req.json().catch(() => null)
    const out = await edit(ctx, c.req.param("draftId"), c.req.header("if-match"), (content, world, thread) => {
      if (draftKindOf(thread.kind) === "routine") {
        const patch = parseWith(routinePatch, raw)
        const d = content as RoutineDraft
        const day = d.days.find((x) => x.rows.some((row) => row.rowId === rowId))
        const row = day?.rows.find((x) => x.rowId === rowId)
        if (!day || !row) throw notFound("No encontramos esa fila.")
        if (patch.exerciseId && patch.exerciseId !== row.exerciseId) {
          const ex = world.exercises.get(patch.exerciseId)
          if (!ex) throw notInCatalog()
          const wasTimed = row.durationS != null
          const isTimed = !!ex.safety?.timed || ex.safety?.pattern === "cardio"
          Object.assign(row, {
            exerciseId: ex.id,
            exercise: exerciseInfo(ex),
            pick: { by: "persona", confidence: null, slot: null },
          })
          if (wasTimed !== isTimed)
            Object.assign(row, prescribe(ex, {}, world.routineCtx), {
              targetWeightKg: startWeight(ex, world.routineCtx),
            })
        }
        const { exerciseId: _ignored, ...fields } = patch
        Object.assign(row, fields)
        if (row.repsMin != null && row.repsMax != null && row.repsMin > row.repsMax)
          throw invalid("Las repeticiones mínimas pasan a las máximas.")
        day.estMinutes = estimateDayMinutes(day.rows)
        return d
      }
      const patch = parseWith(dietPatch, raw)
      const d = content as DietDraft
      const meal = d.meals.find((m) => m.items.some((i) => i.rowId === rowId))
      const index = meal?.items.findIndex((i) => i.rowId === rowId) ?? -1
      const item = meal?.items[index]
      if (!meal || !item) throw notFound("No encontramos esa fila.")
      const food = patch.foodId ? world.foods.get(patch.foodId) : world.foods.get(item.foodId)
      if (!food) throw notInCatalog()
      const portion = patch.portion
        ? portionOf(food, patch.portion.label, patch.portion.count)
        : patch.foodId && patch.foodId !== item.foodId
          ? closestPortion(food, item.macros.kcal)
          : item.portion
      const replaced = !!patch.foodId && patch.foodId !== item.foodId
      meal.items[index] = {
        ...dietItem(food, portion, rowId),
        pick: replaced ? { by: "persona", confidence: null, slot: null } : item.pick,
      }
      return recomputeDiet(d, world.foods)
    })
    return c.json(out)
  })

  r.post("/ai/drafts/:draftId/rows", auth, own, async (c) => {
    const ctx = c.get("ctx")
    const raw = await c.req.json().catch(() => null)
    const out = await edit(ctx, c.req.param("draftId"), c.req.header("if-match"), (content, world, thread) => {
      if (draftKindOf(thread.kind) === "routine") {
        const input = parseWith(
          routinePatch.extend({ where: z.object({ dayKey: z.string() }), exerciseId: z.string().min(1) }),
          raw,
        )
        const d = content as RoutineDraft
        const day = d.days.find((x) => x.key === input.where.dayKey)
        if (!day) throw notFound("No encontramos ese día.")
        const ex = world.exercises.get(input.exerciseId)
        if (!ex) throw notInCatalog()
        const { where: _w, exerciseId: _e, ...fields } = input
        day.rows.push({
          rowId: newRowId(),
          exerciseId: ex.id,
          exercise: exerciseInfo(ex),
          ...prescribe(ex, { accessory: true }, world.routineCtx),
          targetWeightKg: startWeight(ex, world.routineCtx),
          notes: null,
          pick: { by: "persona", confidence: null, slot: null },
          ...fields,
        })
        day.estMinutes = estimateDayMinutes(day.rows)
        return d
      }
      const input = parseWith(
        z.object({
          where: z.object({ mealRowId: z.string() }),
          foodId: z.string().min(1),
          portion: z.object({ label: z.string().min(1), count: z.number().min(0.25).max(10) }).optional(),
        }),
        raw,
      )
      const d = content as DietDraft
      const meal = d.meals.find((m) => m.rowId === input.where.mealRowId)
      if (!meal) throw notFound("No encontramos esa comida.")
      const food = world.foods.get(input.foodId)
      if (!food) throw notInCatalog()
      const label = input.portion?.label ?? food.safety?.defaultPortion ?? food.portions[0]?.label ?? "100 g"
      const portion = food.portions.some((p) => p.label === label)
        ? portionOf(food, label, input.portion?.count ?? 1)
        : { label: "100 g", grams: 100 * (input.portion?.count ?? 1), count: input.portion?.count ?? 1 }
      meal.items.push(dietItem(food, portion, newRowId()))
      return recomputeDiet(d, world.foods)
    })
    return c.json(out, 201)
  })

  r.delete("/ai/drafts/:draftId/rows/:rowId", auth, own, async (c) => {
    const ctx = c.get("ctx")
    const rowId = c.req.param("rowId")
    const out = await edit(ctx, c.req.param("draftId"), c.req.header("if-match"), (content, world, thread) => {
      if (draftKindOf(thread.kind) === "routine") {
        const d = content as RoutineDraft
        const day = d.days.find((x) => x.rows.some((row) => row.rowId === rowId))
        if (!day) throw notFound("No encontramos esa fila.")
        day.rows = day.rows.filter((x) => x.rowId !== rowId)
        day.estMinutes = estimateDayMinutes(day.rows)
        return d
      }
      const d = content as DietDraft
      const meal = d.meals.find((m) => m.items.some((i) => i.rowId === rowId))
      if (!meal) throw notFound("No encontramos esa fila.")
      meal.items = meal.items.filter((i) => i.rowId !== rowId)
      return recomputeDiet(d, world.foods)
    })
    return c.json(out)
  })

  /** Cambia una fila de lugar: dentro de su día (o comida) o a otro. `index` es su lugar final (desde 0). */
  r.post("/ai/drafts/:draftId/rows/:rowId/move", auth, own, async (c) => {
    const ctx = c.get("ctx")
    const rowId = c.req.param("rowId")
    const raw = await c.req.json().catch(() => null)
    const out = await edit(ctx, c.req.param("draftId"), c.req.header("if-match"), (content, world, thread) => {
      if (draftKindOf(thread.kind) === "routine") {
        const input = parseWith(
          z.object({ to: z.object({ dayKey: z.string() }).optional(), index: z.number().int().min(0) }).strict(),
          raw,
        )
        const d = content as RoutineDraft
        const from = d.days.find((x) => x.rows.some((row) => row.rowId === rowId))
        const row = from?.rows.find((x) => x.rowId === rowId)
        if (!from || !row) throw notFound("No encontramos esa fila.")
        const to = input.to ? d.days.find((x) => x.key === input.to?.dayKey) : from
        if (!to) throw notFound("No encontramos ese día.")
        from.rows = from.rows.filter((x) => x.rowId !== rowId)
        to.rows.splice(Math.min(input.index, to.rows.length), 0, row)
        from.estMinutes = estimateDayMinutes(from.rows)
        to.estMinutes = estimateDayMinutes(to.rows)
        return d
      }
      const input = parseWith(
        z.object({ to: z.object({ mealRowId: z.string() }).optional(), index: z.number().int().min(0) }).strict(),
        raw,
      )
      const d = content as DietDraft
      const from = d.meals.find((m) => m.items.some((i) => i.rowId === rowId))
      const item = from?.items.find((i) => i.rowId === rowId)
      if (!from || !item) throw notFound("No encontramos esa fila.")
      const to = input.to ? d.meals.find((m) => m.rowId === input.to?.mealRowId) : from
      if (!to) throw notFound("No encontramos esa comida.")
      from.items = from.items.filter((i) => i.rowId !== rowId)
      to.items.splice(Math.min(input.index, to.items.length), 0, item)
      return recomputeDiet(d, world.foods)
    })
    return c.json(out)
  })

  // ─── Días de la rutina ────────────────────────────────────────────────────────────────────────
  function routineOnly(thread: ThreadRow) {
    if (draftKindOf(thread.kind) !== "routine") throw invalid("Una dieta tiene comidas, no días.")
  }
  function dietOnly(thread: ThreadRow) {
    if (draftKindOf(thread.kind) !== "diet") throw invalid("Una rutina tiene días, no comidas.")
  }

  r.post("/ai/drafts/:draftId/days", auth, own, async (c) => {
    const ctx = c.get("ctx")
    const raw = await c.req.json().catch(() => ({}))
    const out = await edit(ctx, c.req.param("draftId"), c.req.header("if-match"), (content, _world, thread) => {
      routineOnly(thread)
      const input = parseWith(dayInput, raw ?? {})
      const d = content as RoutineDraft
      if (d.days.length >= MAX_DAYS) throw invalid("La rutina ya tiene los 7 días de la semana.")
      const wd = input.weekday === undefined ? nextWeekday(d) : input.weekday
      if (wd && d.days.some((x) => x.weekday === wd))
        throw invalid("Ese día de la semana ya tiene otro día de la rutina.", { reason: "WEEKDAY_TAKEN" })
      d.days.push({
        key: nextDayKey(d),
        name: input.name ?? nextDayName(d),
        focus: input.focus ?? null,
        weekday: wd,
        estMinutes: 0,
        rows: [],
      })
      sortDays(d)
      d.daysPerWeek = d.days.length
      return d
    })
    return c.json(out, 201)
  })

  /** Renombrar o pasar a otro día de la semana. Si ese día ya lo tiene otro, se intercambian (como en el chat). */
  r.patch("/ai/drafts/:draftId/days/:dayKey", auth, own, async (c) => {
    const ctx = c.get("ctx")
    const key = c.req.param("dayKey")
    const raw = await c.req.json().catch(() => null)
    const out = await edit(ctx, c.req.param("draftId"), c.req.header("if-match"), (content, _world, thread) => {
      routineOnly(thread)
      const input = parseWith(dayInput, raw)
      const d = content as RoutineDraft
      const day = d.days.find((x) => x.key === key)
      if (!day) throw notFound("No encontramos ese día.")
      if (input.name !== undefined) day.name = input.name
      if (input.focus !== undefined) day.focus = input.focus
      if (input.weekday !== undefined && input.weekday !== day.weekday) {
        const taken = input.weekday ? d.days.find((x) => x.weekday === input.weekday && x.key !== key) : null
        if (taken) taken.weekday = day.weekday
        day.weekday = input.weekday
        sortDays(d)
      }
      return d
    })
    return c.json(out)
  })

  r.delete("/ai/drafts/:draftId/days/:dayKey", auth, own, async (c) => {
    const ctx = c.get("ctx")
    const key = c.req.param("dayKey")
    const out = await edit(ctx, c.req.param("draftId"), c.req.header("if-match"), (content, _world, thread) => {
      routineOnly(thread)
      const d = content as RoutineDraft
      if (!d.days.some((x) => x.key === key)) throw notFound("No encontramos ese día.")
      if (d.days.length <= 1) throw invalid("La rutina necesita al menos un día.", { reason: "LAST_SECTION" })
      d.days = d.days.filter((x) => x.key !== key)
      d.daysPerWeek = d.days.length
      return d
    })
    return c.json(out)
  })

  // ─── Comidas de la dieta ──────────────────────────────────────────────────────────────────────
  const byTime = (a: { time: string }, b: { time: string }) => a.time.localeCompare(b.time)

  r.post("/ai/drafts/:draftId/meals", auth, own, async (c) => {
    const ctx = c.get("ctx")
    const raw = await c.req.json().catch(() => null)
    const out = await edit(ctx, c.req.param("draftId"), c.req.header("if-match"), (content, world, thread) => {
      dietOnly(thread)
      const input = parseWith(mealInput.required(), raw)
      const d = content as DietDraft
      if (d.meals.length >= MAX_MEALS) throw invalid("La dieta ya tiene 8 comidas.")
      d.meals.push({
        rowId: newRowId(),
        name: input.name,
        time: input.time,
        totals: { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 },
        items: [],
      })
      d.meals.sort(byTime)
      return recomputeDiet(d, world.foods)
    })
    return c.json(out, 201)
  })

  r.patch("/ai/drafts/:draftId/meals/:mealRowId", auth, own, async (c) => {
    const ctx = c.get("ctx")
    const id = c.req.param("mealRowId")
    const raw = await c.req.json().catch(() => null)
    const out = await edit(ctx, c.req.param("draftId"), c.req.header("if-match"), (content, world, thread) => {
      dietOnly(thread)
      const input = parseWith(mealInput, raw)
      const d = content as DietDraft
      const meal = d.meals.find((m) => m.rowId === id)
      if (!meal) throw notFound("No encontramos esa comida.")
      if (input.name !== undefined) meal.name = input.name
      if (input.time !== undefined) meal.time = input.time
      d.meals.sort(byTime)
      return recomputeDiet(d, world.foods)
    })
    return c.json(out)
  })

  r.delete("/ai/drafts/:draftId/meals/:mealRowId", auth, own, async (c) => {
    const ctx = c.get("ctx")
    const id = c.req.param("mealRowId")
    const out = await edit(ctx, c.req.param("draftId"), c.req.header("if-match"), (content, world, thread) => {
      dietOnly(thread)
      const d = content as DietDraft
      if (!d.meals.some((m) => m.rowId === id)) throw notFound("No encontramos esa comida.")
      if (d.meals.length <= 1) throw invalid("La dieta necesita al menos una comida.", { reason: "LAST_SECTION" })
      d.meals = d.meals.filter((m) => m.rowId !== id)
      return recomputeDiet(d, world.foods)
    })
    return c.json(out)
  })

  // ─── Buscar en el catálogo (para agregar o cambiar a mano) ────────────────────────────────────
  /**
   * El catálogo entero de este espacio (no solo los parecidos), con el texto que se escribe. Lo que no le conviene a
   * este cliente no se esconde: va con `caution` («Carga la rodilla») y al final; agregarlo deja la advertencia.
   */
  r.get("/ai/drafts/:draftId/catalog", auth, own, async (c) => {
    const ctx = c.get("ctx")
    const { q, limit } = query(c, z.object({ q: z.string().trim().max(60).default(""), limit: zLimit(30, 60) }))
    const { thread } = await loadDraft(deps, ctx, c.req.param("draftId"))
    const world = await threadWorld(deps, ctx, thread, thread.request)
    const text = fold(q)
    const ranked = <T extends { name: string }>(list: T[], caution: (x: T) => string | null, extra: (x: T) => string) =>
      list
        .map((x, i) => {
          const rank = matchRank(x.name, text) ?? (text && fold(extra(x)).includes(text) ? 3 : null)
          return rank === null ? null : { x, i, rank, caution: caution(x) }
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .sort(
          (a, b) =>
            Number(!!a.caution) - Number(!!b.caution) || a.rank - b.rank || a.x.name.localeCompare(b.x.name, "es"),
        )
        .slice(0, limit)
    const out: Alternative[] = []
    if (draftKindOf(thread.kind) === "routine") {
      const muscle = (ex: CatalogExercise) => MUSCLE_LABEL[ex.primaryMuscle] ?? ex.primaryMuscle
      const equip = (ex: CatalogExercise) => EQUIPMENT_LABEL[ex.equipment] ?? ex.equipment
      for (const { x: ex, caution } of ranked(
        world.exerciseList,
        (ex) => exerciseCaution(ex, world),
        (ex) => `${muscle(ex)} ${equip(ex)}`,
      ))
        out.push({
          exerciseId: ex.id,
          name: ex.name,
          detail: `${muscle(ex)} · ${equip(ex).toLowerCase()}`,
          warnings: [],
          caution,
        })
    } else {
      for (const { x: f, caution } of ranked(
        world.foodList.filter((f) => f.per100.kcal > 0 || f.portions.length > 0),
        (f) => foodCaution(f, world),
        (f) => f.group,
      )) {
        const label = f.safety?.defaultPortion ?? f.portions[0]?.label ?? "100 g"
        const p = portionOf(f, f.portions.some((x) => x.label === label) ? label : "100 g", 1)
        const m = dietItem(f, p, "x").macros
        out.push({
          foodId: f.id,
          name: f.name,
          detail: `${p.label} · ${m.kcal} kcal`,
          macros: m,
          warnings: [],
          caution,
        })
      }
    }
    return c.json(out)
  })

  // ─── Alternativas (reglas, sin IA) ────────────────────────────────────────────────────────────
  r.get("/ai/drafts/:draftId/rows/:rowId/alternatives", auth, own, async (c) => {
    const ctx = c.get("ctx")
    const { limit } = query(c, z.object({ limit: zLimit(6, 20) }))
    const rowId = c.req.param("rowId")
    const { thread, draft } = await loadDraft(deps, ctx, c.req.param("draftId"))
    const current = await currentVersion(deps, draft)
    if (!current) throw notFound("Todavía no hay borrador.")
    const world = await threadWorld(deps, ctx, thread, thread.request)
    const out: Alternative[] = []
    if (draftKindOf(thread.kind) === "routine") {
      const d = current.content as RoutineDraft
      const day = d.days.find((x) => x.rows.some((row) => row.rowId === rowId))
      const row = day?.rows.find((x) => x.rowId === rowId)
      if (!day || !row) throw notFound("No encontramos esa fila.")
      const inDay = new Set(day.rows.map((x) => x.exerciseId))
      const rank = { principiante: 0, intermedio: 1, avanzado: 2 } as const
      const list = world.exerciseList
        .filter(
          (ex) =>
            ex.safety?.pattern === row.exercise.pattern &&
            !inDay.has(ex.id) &&
            excludedBecause(ex, world.routineCtx) === null,
        )
        .map((ex, i) => ({
          ex,
          i,
          score:
            (ex.equipment === row.exercise.equipment ? 2 : 0) -
            Math.abs(rank[ex.level] - (rank[row.exercise.level as keyof typeof rank] ?? 0)),
        }))
        .sort((a, b) => b.score - a.score || a.i - b.i)
        .slice(0, limit)
      for (const { ex } of list)
        out.push({
          exerciseId: ex.id,
          name: ex.name,
          detail: EQUIPMENT_LABEL[ex.equipment] ?? ex.equipment,
          warnings: [],
        })
    } else {
      const d = current.content as DietDraft
      const item = d.meals.flatMap((m) => m.items).find((i) => i.rowId === rowId)
      if (!item) throw notFound("No encontramos esa fila.")
      const inDay = new Set(d.meals.flatMap((m) => m.items.map((i) => i.foodId)))
      const ctxDiet = world.dietCtx
      const list = world.foodList.filter(
        (f) =>
          f.group === item.food.group &&
          !inDay.has(f.id) &&
          f.per100.kcal > 0 &&
          (ctxDiet ? foodExcludedBecause(f, ctxDiet) === null : !!f.safety?.planner),
      )
      for (const f of list.slice(0, limit)) {
        const p = closestPortion(f, item.macros.kcal)
        const m = dietItem(f, p, "x").macros
        out.push({ foodId: f.id, name: f.name, detail: `${p.count} × ${p.label} · ${m.kcal}`, macros: m, warnings: [] })
      }
    }
    return c.json(out)
  })

  // ─── Versiones ────────────────────────────────────────────────────────────────────────────────
  r.get("/ai/drafts/:draftId/versions", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const { thread, draft } = await loadDraft(deps, ctx, c.req.param("draftId"))
    const rows = await deps.db
      .select()
      .from(aiDraftVersions)
      .where(eq(aiDraftVersions.draftId, draft.id))
      .orderBy(asc(aiDraftVersions.number))
    const out = await versionsOut(deps, ctx.org.timezone, draftKindOf(thread.kind), rows)
    return c.json(out.map(({ content: _content, ...meta }) => meta))
  })

  r.get("/ai/drafts/:draftId/versions/:number", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const { thread, draft } = await loadDraft(deps, ctx, c.req.param("draftId"))
    const [row] = await deps.db
      .select()
      .from(aiDraftVersions)
      .where(and(eq(aiDraftVersions.draftId, draft.id), eq(aiDraftVersions.number, Number(c.req.param("number")) || 0)))
    if (!row) throw notFound("No existe esa versión.")
    return c.json((await versionsOut(deps, ctx.org.timezone, draftKindOf(thread.kind), [row]))[0])
  })

  /** Deshacer y restaurar crean una versión NUEVA con el contenido viejo; nunca vuelven a preguntar a la IA. */
  async function backTo(ctx: OrgCtx, draftId: string, pick: (current: number) => number, cause: "undo" | "restore") {
    const { thread, draft } = await loadDraft(deps, ctx, draftId)
    requireOpen(thread)
    await requireNoRun(deps, thread.id)
    const target = pick(draft.currentVersion)
    if (target < 1 || target >= draft.currentVersion + (cause === "restore" ? 1 : 0))
      throw new HttpError("conflict", cause === "undo" ? "No hay nada que deshacer." : "No existe esa versión.", {
        reason: "NO_VERSION",
      })
    const [old] = await deps.db
      .select()
      .from(aiDraftVersions)
      .where(and(eq(aiDraftVersions.draftId, draft.id), eq(aiDraftVersions.number, target)))
    if (!old) throw notFound("No existe esa versión.")
    const world = await threadWorld(deps, ctx, thread, thread.request)
    // Vuelven las advertencias aceptadas de esa versión (si la advertencia sigue).
    return saveVersion(ctx, thread, draft, old, old.content as DraftContent, world, cause, [])
  }

  r.post("/ai/drafts/:draftId/undo", auth, own, async (c) => {
    const ctx = c.get("ctx")
    return c.json(await backTo(ctx, c.req.param("draftId"), (n) => n - 1, "undo"))
  })

  r.post("/ai/drafts/:draftId/restore", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const input = await body(c, z.object({ number: z.number().int().min(1) }))
    return c.json(await backTo(ctx, c.req.param("draftId"), () => input.number, "restore"))
  })

  r.post("/ai/drafts/:draftId/regenerate", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const input = await body(
      c,
      z.object({
        scope: z.union([z.literal("all"), z.object({ dayKey: z.string() }), z.object({ mealRowId: z.string() })]),
        request: z.string().trim().max(2000).optional(),
      }),
    )
    const { thread } = await loadDraft(deps, ctx, c.req.param("draftId"))
    requireOpen(thread)
    await requireNoRun(deps, thread.id)
    await requireGenerationQuota(deps, ctx)
    const runId = await startRun(
      deps,
      thread.id,
      "generate",
      { cause: "regenerate", scope: input.scope },
      ctx.user.id,
      generateJob(deps, ctx, thread.id, {
        cause: "regenerate",
        scope: input.scope,
        request: [thread.request, input.request].filter(Boolean).join(". ") || null,
        userId: ctx.user.id,
      }),
    )
    return c.json({ runId }, 202)
  })

  // ─── Advertencias aceptadas ───────────────────────────────────────────────────────────────────
  /** Se registra en la versión actual (no crea otra): quién, qué y por qué. */
  r.post("/ai/drafts/:draftId/overrides", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const input = await body(
      c,
      z.object({ code: z.string().min(1), rowId: z.string().optional(), reason: z.string().trim().min(3).max(300) }),
    )
    const { thread, draft } = await loadDraft(deps, ctx, c.req.param("draftId"))
    requireOpen(thread)
    const current = await currentVersion(deps, draft)
    if (!current) throw notFound("Todavía no hay borrador.")
    const warning = (
      current.warnings as { code: string; rowId: string | null; overridable: boolean; severity: string }[]
    ).find((w) => w.code === input.code && w.rowId === (input.rowId ?? null))
    if (!warning) throw invalid("Esa advertencia no está en la versión actual.")
    if (warning.severity === "block" || !warning.overridable)
      throw new HttpError("conflict", "Esto es un bloqueo: no se puede pasar por alto.", { reason: "SAFETY_BLOCK" })
    const overrides = [
      ...current.overrides.filter((o) => !(o.code === input.code && o.rowId === (input.rowId ?? null))),
      { code: input.code, rowId: input.rowId ?? null, reason: input.reason, byId: ctx.user.id },
    ]
    const [row] = await deps.db
      .update(aiDraftVersions)
      .set({ overrides })
      .where(eq(aiDraftVersions.id, current.id))
      .returning()
    const [out] = await versionsOut(deps, ctx.org.timezone, draftKindOf(thread.kind), [row as VersionRow])
    deps.aiRuns.publish(thread.id, "version", out)
    return c.json(out)
  })

  return r
}
