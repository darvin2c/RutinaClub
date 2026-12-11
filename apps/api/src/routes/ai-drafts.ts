/**
 * Editar el borrador tocando la fila (no gasta IA), alternativas, versiones, deshacer y advertencias
 * (docs/API-IA.md §4.3). Toda edición exige `If-Match: <versión actual>`.
 */
import { aiDraftVersions } from "@easygym/db"
import { estimateDayMinutes } from "@easygym/shared/ai/clinical"
import {
  type CatalogFood,
  foodExcludedBecause,
  macrosOf,
  type PortionOption,
  portionOptions,
  recomputeDiet,
} from "@easygym/shared/ai/diet"
import { type CatalogExercise, excludedBecause, prescribe, startWeight } from "@easygym/shared/ai/routine"
import type {
  Alternative,
  DietDraft,
  DietItem,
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
import { generateJob, newRowId, startRun } from "../services/ai-generate"
import {
  addVersion,
  currentVersion,
  type DraftContent,
  type DraftRow,
  diffDrafts,
  draftKindOf,
  evaluate,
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
  const p = food.portions.find((x) => x.label === label)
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

/** Etiqueta en español del equipo (la clave `equipment` va sin tildes). */
const EQUIPMENT_LABEL: Record<string, string> = {
  barra: "Barra",
  mancuernas: "Mancuernas",
  maquina: "Máquina",
  polea: "Polea",
  peso_corporal: "Peso corporal",
  kettlebell: "Pesa rusa",
  banda: "Banda elástica",
  banco: "Banco",
  otro: "Otro equipo",
}

export function aiDraftRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  const auth = requireAuth(deps)
  const org = requireAiOrg(deps)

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
    return saveVersion(ctx, thread, draft, current, after, world, "row", diffDrafts(kind, before, after))
  }

  async function saveVersion(
    ctx: OrgCtx,
    thread: ThreadRow,
    draft: DraftRow,
    current: VersionRow | null,
    content: DraftContent,
    world: ThreadWorld,
    cause: VersionRow["cause"],
    changes: ReturnType<typeof diffDrafts>,
  ) {
    const kind = draftKindOf(thread.kind)
    const warnings = evaluate(kind, content, world)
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
  r.patch("/ai/drafts/:draftId/rows/:rowId", auth, org, async (c) => {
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

  r.post("/ai/drafts/:draftId/rows", auth, org, async (c) => {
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

  r.delete("/ai/drafts/:draftId/rows/:rowId", auth, org, async (c) => {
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

  // ─── Alternativas (reglas, sin IA) ────────────────────────────────────────────────────────────
  r.get("/ai/drafts/:draftId/rows/:rowId/alternatives", auth, org, async (c) => {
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

  r.post("/ai/drafts/:draftId/undo", auth, org, async (c) => {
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
