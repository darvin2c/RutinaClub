import {
  ALLERGENS,
  type clients,
  diets,
  exchangeGroups,
  files,
  foodLogs,
  foodPhotos,
  foods,
  memberships,
  todayInZone,
  user,
} from "@easygym/db"
import type { DietDraft } from "@easygym/shared/api-ia-types"
import type { DietInput, FoodLog, FoodLogDay, Macros, PhotoAnalysis } from "@easygym/shared/api-types"
import { and, asc, count, desc, eq, isNotNull, isNull, or, type SQL, sql } from "drizzle-orm"
import { Hono } from "hono"
import { uuidv7 } from "uuidv7"
import { z } from "zod"
import { type CatalogItem, PORTION_OPTIONS } from "../ai/classifier"
import { normalizeImage } from "../ai/image"
import type { Deps } from "../deps"
import { getAccessibleClient, requireActiveSelfClient, resolveClientId } from "../lib/access"
import { type AppEnv, isManager, type OrgCtx, requireAuth, requireOrg } from "../lib/context"
import {
  body,
  conflict,
  deprecated,
  forbidden,
  HttpError,
  invalid,
  notFound,
  query,
  zBoolString,
  zDay,
} from "../lib/http"
import { decodeCursor, encodeCursor, likeEscape, offsetCursor, setNextCursor, zLimit } from "../lib/page"
import { limited } from "../lib/rate-limit"
import { fileUrl, iso, round1 } from "../lib/serialize"
import { readImageFile } from "../lib/upload"
import { afterPlanChanged } from "../services/change-requests"
import { dietsOut, dietToInput, foodOut, writeDietMeals } from "../services/diets"
import { planDraftOf, supersedePending } from "../services/plan-draft"
import { copyName, insertDiet } from "../services/plan-insert"

type FoodRow = typeof foods.$inferSelect
type ClientRowDb = typeof clients.$inferSelect

const dietInput = z.object({
  name: z.string().trim().min(1).max(120),
  isTemplate: z.boolean(),
  kcalTarget: z.number().min(500).max(8000),
  proteinG: z.number().min(0).max(800),
  carbsG: z.number().min(0).max(1500),
  fatG: z.number().min(0).max(500),
  notes: z.string().max(4000).optional(),
  meals: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(60),
        time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Usa HH:MM"),
        exchanges: z.record(z.string(), z.number().min(0).max(20)),
        exampleMenu: z.string().max(2000).optional(),
      }),
    )
    .min(1)
    .max(10),
})

const foodInput = z.object({
  name: z.string().trim().min(1).max(160),
  group: z.string().trim().min(1).max(40),
  isDish: z.boolean().default(false),
  per100g: z.object({
    kcal: z.number().min(0).max(900),
    proteinG: z.number().min(0).max(100),
    carbsG: z.number().min(0).max(100),
    fatG: z.number().min(0).max(100),
    fiberG: z.number().min(0).max(100).nullable().optional(),
  }),
  portions: z
    .array(z.object({ label: z.string().trim().min(1).max(60), grams: z.number().positive().max(5000) }))
    .max(10)
    .default([]),
  source: z.string().trim().max(160).optional(),
  /**
   * Alérgenos (lista vacía explícita si no tiene) y si sirve para planes (§5.1, §5.6). Sin ellos el alimento queda
   * `UNTAGGED`: se puede poner a mano y la IA nunca lo elige.
   */
  safety: z
    .object({
      allergens: z.array(z.enum(ALLERGENS)).max(ALLERGENS.length),
      planner: z.boolean(),
      diet: z
        .array(z.enum(["vegetariana", "vegana"]))
        .max(2)
        .default([]),
      mealTypes: z
        .array(z.enum(["desayuno", "media_manana", "almuerzo", "media_tarde", "cena"]))
        .max(5)
        .default([]),
      defaultPortion: z.string().trim().min(1).max(60).nullable().default(null),
    })
    .optional(),
})

function foodSafetyColumns(s: z.infer<typeof foodInput>["safety"]) {
  if (!s) return {}
  return {
    allergens: [...new Set(s.allergens)],
    planner: s.planner,
    diet: s.diet,
    mealTypes: s.mealTypes,
    defaultPortion: s.defaultPortion,
  }
}

const macrosOf = (food: Pick<FoodRow, "kcal" | "proteinG" | "carbsG" | "fatG">, grams: number): Macros => {
  const f = grams / 100
  return {
    kcal: Math.round(food.kcal * f),
    proteinG: round1(food.proteinG * f),
    carbsG: round1(food.carbsG * f),
    fatG: round1(food.fatG * f),
  }
}

const sumMacros = (xs: Macros[]): Macros => {
  const t = xs.reduce(
    (a, m) => ({
      kcal: a.kcal + m.kcal,
      proteinG: a.proteinG + m.proteinG,
      carbsG: a.carbsG + m.carbsG,
      fatG: a.fatG + m.fatG,
    }),
    { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 },
  )
  return { kcal: Math.round(t.kcal), proteinG: round1(t.proteinG), carbsG: round1(t.carbsG), fatG: round1(t.fatG) }
}

/** La porción de referencia para la foto: "1 plato" si hay, si no la primera casera, si no 100 g. */
export function basePortion(food: Pick<FoodRow, "portions">): { label: string; grams: number } {
  const ps = food.portions ?? []
  return (
    ps.find((p) => /^1 plato/i.test(p.label)) ??
    ps.find((p) => /^1 (porci|unidad|taza)/i.test(p.label)) ??
    ps.find((p) => p.label !== "100 g") ?? { label: "100 g", grams: 100 }
  )
}

/** Plural de la primera palabra de una medida casera ("plato" → "platos", "porción" → "porciones"). */
function pluralUnit(unit: string) {
  const [word = "", ...rest] = unit.split(" ")
  let p: string
  if (/ión$/.test(word)) p = `${word.slice(0, -3)}iones`
  else if (/[aeiouáéó]$/i.test(word)) p = `${word}s`
  else if (/s$/.test(word)) p = word
  else p = `${word}es`
  return [p, ...rest].join(" ")
}

function portionLabel(base: { label: string }, factor: number, raw: string) {
  const m = base.label.match(/^1 (.+)$/)
  if (!m) return factor === 1 ? base.label : `${raw === "medio" ? "½" : raw} × ${base.label}`
  const unit = m[1] as string
  if (factor === 0.5) return `${/^(porción|unidad|taza)/.test(unit) ? "Media" : "Medio"} ${unit}`
  if (factor === 1) return `1 ${unit}`
  return `${raw} ${pluralUnit(unit)}`
}

function portionOptions(food: Pick<FoodRow, "portions">) {
  const base = basePortion(food)
  return PORTION_OPTIONS.map((p) => ({
    label: portionLabel(base, p.factor, p.label),
    factor: p.factor,
    grams: Math.round(base.grams * p.factor),
  }))
}

// Con las mayúsculas: con collation "C", `lower()` de Postgres no baja "Á" ni "Ñ".
const ACCENTS = "áàäâéèëêíìïîóòöôúùüûñÁÀÄÂÉÈËÊÍÌÏÎÓÒÖÔÚÙÜÛÑ"
const PLAIN = "aaaaeeeeiiiioooouuuunaaaaeeeeiiiioooouuuun"
/** El nombre sin mayúsculas ni tildes, en SQL (`translate` funciona igual en Postgres y en PGlite). */
const foldedName = sql`translate(lower(${foods.name}), ${ACCENTS}, ${PLAIN})`
const foldSearch = (s: string) =>
  [...s.toLowerCase()]
    .map((ch) => {
      const i = ACCENTS.indexOf(ch)
      return i >= 0 ? PLAIN[i] : ch
    })
    .join("")

export function nutritionRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  const auth = requireAuth(deps)
  const aiBurst = limited<AppEnv>(
    [deps.authLimits.aiUser, (c) => c.get("user").id],
    [deps.authLimits.aiUserHour, (c) => c.get("user").id],
  )
  const org = requireOrg(deps)

  const orgHasNutritionist = async (orgId: string) => {
    const [x] = await deps.db
      .select({ n: count() })
      .from(memberships)
      .where(and(eq(memberships.orgId, orgId), eq(memberships.role, "nutritionist")))
    return (x?.n ?? 0) > 0
  }

  /** Dietas y alimentos propios: owner/admin/nutricionista; entrenador si no hay nutricionista asignado. */
  const requireDietWriter = async (ctx: OrgCtx, client?: ClientRowDb | null) => {
    if (isManager(ctx.role) || ctx.role === "nutritionist") return
    if (ctx.role === "trainer") {
      if (client ? !client.nutritionistId : !(await orgHasNutritionist(ctx.org.id))) return
      throw forbidden("Las dietas las maneja el nutricionista.")
    }
    throw forbidden("No tienes permiso para esto.")
  }

  const findFood = async (ctx: OrgCtx, id: string) => {
    const [f] = await deps.db
      .select()
      .from(foods)
      .where(and(eq(foods.id, id), or(isNull(foods.orgId), eq(foods.orgId, ctx.org.id))))
    if (!f) throw invalid("Ese alimento no existe.", [{ path: "foodId", message: "No encontrado" }])
    return f
  }

  const activeDiet = async (orgId: string, clientId: string) => {
    const [d] = await deps.db
      .select()
      .from(diets)
      .where(
        and(eq(diets.orgId, orgId), eq(diets.clientId, clientId), eq(diets.active, true), eq(diets.isTemplate, false)),
      )
      .orderBy(desc(diets.createdAt))
      .limit(1)
    return d ?? null
  }

  const foodLogOut = (ctx: OrgCtx, l: typeof foodLogs.$inferSelect): FoodLog => ({
    id: l.id,
    date: l.date,
    mealName: l.mealName,
    food: { id: l.foodId, name: l.foodName },
    grams: l.grams,
    macros: { kcal: l.kcal, proteinG: l.proteinG, carbsG: l.carbsG, fatG: l.fatG },
    source: l.source,
    photoUrl: l.photoKey ? fileUrl(deps.config, l.photoKey) : null,
    createdAt: iso(l.createdAt, ctx.org.timezone) as string,
  })

  const dayLog = async (ctx: OrgCtx, clientId: string, date: string): Promise<FoodLogDay> => {
    const rows = await deps.db
      .select()
      .from(foodLogs)
      .where(and(eq(foodLogs.orgId, ctx.org.id), eq(foodLogs.clientId, clientId), eq(foodLogs.date, date)))
      .orderBy(asc(foodLogs.createdAt))
    const entries = rows.map((l) => foodLogOut(ctx, l))
    const d = await activeDiet(ctx.org.id, clientId)
    return {
      date,
      entries,
      totals: sumMacros(entries.map((e) => e.macros)),
      targets: d ? { kcal: d.kcalTarget, proteinG: d.proteinG, carbsG: d.carbsG, fatG: d.fatG } : null,
    }
  }

  // ── Catálogo ──────────────────────────────────────────────────────────────

  r.get("/exchange-groups", auth, org, async (c) => {
    const rows = await deps.db.select().from(exchangeGroups).orderBy(asc(exchangeGroups.order))
    return c.json(rows.map((g) => ({ key: g.key, name: g.name })))
  })

  r.get("/foods", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const q = query(
      c,
      z.object({
        q: z.string().max(200).optional(),
        group: z.string().optional(),
        dishes: zBoolString,
        limit: zLimit(50, 200),
        cursor: z.string().optional(),
      }),
    )
    const offset = decodeCursor(q.cursor, offsetCursor)?.o ?? 0
    const conds: (SQL | undefined)[] = [or(isNull(foods.orgId), eq(foods.orgId, ctx.org.id))]
    const term = q.q?.trim()
    if (term) {
      // Cada palabra debe aparecer (sin importar el orden, las mayúsculas ni las tildes: «platano» → «Plátano»).
      for (const word of foldSearch(term).split(/\s+/).slice(0, 5))
        conds.push(sql`${foldedName} like ${`%${likeEscape(word)}%`}`)
    }
    if (q.group) conds.push(eq(foods.group, q.group))
    if (q.dishes) conds.push(eq(foods.isDish, true))
    const rows = await deps.db
      .select()
      .from(foods)
      .where(and(...conds))
      .orderBy(
        ...(term ? [desc(sql`${foldedName} like ${`${likeEscape(foldSearch(term))}%`}`)] : []),
        asc(foods.catalogRank),
        asc(foods.name),
        asc(foods.id),
      )
      .limit(q.limit + 1)
      .offset(offset)
    setNextCursor(c, rows.length > q.limit ? encodeCursor({ o: offset + q.limit }) : null)
    return c.json(rows.slice(0, q.limit).map(foodOut))
  })

  /** Un alimento de la tabla (los generales o los del espacio): la hoja para corregir lo registrado lo necesita. */
  r.get("/foods/:id", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const [f] = await deps.db
      .select()
      .from(foods)
      .where(and(eq(foods.id, c.req.param("id")), or(isNull(foods.orgId), eq(foods.orgId, ctx.org.id))))
    if (!f) throw notFound("No encontramos ese alimento.")
    return c.json(foodOut(f))
  })

  r.post("/foods", auth, org, async (c) => {
    const ctx = c.get("ctx")
    await requireDietWriter(ctx)
    const input = await body(c, foodInput)
    const [row] = await deps.db
      .insert(foods)
      .values({
        orgId: ctx.org.id,
        name: input.name,
        group: input.group,
        isDish: input.isDish,
        kcal: input.per100g.kcal,
        proteinG: input.per100g.proteinG,
        carbsG: input.per100g.carbsG,
        fatG: input.per100g.fatG,
        fiberG: input.per100g.fiberG ?? null,
        portions: input.portions.length ? input.portions : [{ label: "100 g", grams: 100 }],
        source: input.source || ctx.org.name,
        ...foodSafetyColumns(input.safety),
      })
      .returning()
    return c.json(foodOut(row as FoodRow), 201)
  })

  /** Solo los alimentos propios del espacio; sirve también para completar los datos de seguridad (`UNTAGGED`). */
  r.patch("/foods/:id", auth, org, async (c) => {
    const ctx = c.get("ctx")
    await requireDietWriter(ctx)
    const [row] = await deps.db
      .select()
      .from(foods)
      .where(and(eq(foods.id, c.req.param("id")), eq(foods.orgId, ctx.org.id)))
    if (!row) throw notFound("No encontramos ese alimento en tu espacio.")
    const input = await body(c, foodInput.partial().strict())
    const portions = input.portions?.length ? input.portions : undefined
    const set = Object.fromEntries(
      Object.entries({
        name: input.name,
        group: input.group,
        isDish: input.isDish,
        kcal: input.per100g?.kcal,
        proteinG: input.per100g?.proteinG,
        carbsG: input.per100g?.carbsG,
        fatG: input.per100g?.fatG,
        fiberG: input.per100g ? (input.per100g.fiberG ?? null) : undefined,
        portions,
        source: input.source,
        ...foodSafetyColumns(input.safety),
      }).filter(([, v]) => v !== undefined),
    )
    const [updated] = Object.keys(set).length
      ? await deps.db.update(foods).set(set).where(eq(foods.id, row.id)).returning()
      : [row]
    return c.json(foodOut((updated ?? row) as FoodRow))
  })

  // ── Dietas ────────────────────────────────────────────────────────────────

  const loadDiet = async (ctx: OrgCtx, id: string) => {
    const [row] = await deps.db
      .select()
      .from(diets)
      .where(and(eq(diets.id, id), eq(diets.orgId, ctx.org.id)))
    if (!row) throw notFound("No encontramos la dieta.")
    let client: ClientRowDb | null = null
    if (row.clientId) {
      client = await getAccessibleClient(deps, ctx, row.clientId).catch(() => {
        throw notFound("No encontramos la dieta.")
      })
    } else if (ctx.role === "client") throw notFound("No encontramos la dieta.")
    return { row, client }
  }

  r.get("/diets", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const q = query(c, z.object({ templates: zBoolString, clientId: z.string().optional() }))
    const clientId = ctx.role === "client" ? resolveClientId(ctx, q.clientId) : q.clientId
    if (clientId) {
      await getAccessibleClient(deps, ctx, clientId)
      const d = await activeDiet(ctx.org.id, clientId)
      return c.json(await dietsOut(deps, d ? [d] : []))
    }
    const rows = await deps.db
      .select()
      .from(diets)
      .where(and(eq(diets.orgId, ctx.org.id), isNull(diets.clientId)))
      .orderBy(asc(diets.name))
    return c.json(await dietsOut(deps, rows))
  })

  r.post("/diets", auth, org, deprecated, async (c) => {
    const ctx = c.get("ctx")
    await requireDietWriter(ctx)
    const input = (await body(c, dietInput)) as DietInput
    const id = await deps.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(diets)
        .values({
          orgId: ctx.org.id,
          name: input.name,
          isTemplate: input.isTemplate,
          kcalTarget: input.kcalTarget,
          proteinG: input.proteinG,
          carbsG: input.carbsG,
          fatG: input.fatG,
          notes: input.notes ?? null,
          createdBy: ctx.user.id,
        })
        .returning()
      const dietId = (row as typeof diets.$inferSelect).id
      await writeDietMeals(tx, dietId, input)
      return dietId
    })
    const [row] = await deps.db.select().from(diets).where(eq(diets.id, id))
    return c.json((await dietsOut(deps, [row as typeof diets.$inferSelect]))[0], 201)
  })

  r.get("/diets/:id", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const { row } = await loadDiet(ctx, c.req.param("id"))
    return c.json((await dietsOut(deps, [row]))[0])
  })

  r.put("/diets/:id", auth, org, deprecated, async (c) => {
    const ctx = c.get("ctx")
    const { row, client } = await loadDiet(ctx, c.req.param("id"))
    await requireDietWriter(ctx, client)
    const input = (await body(c, dietInput)) as DietInput
    await deps.db.transaction(async (tx) => {
      await tx
        .update(diets)
        .set({
          name: input.name,
          isTemplate: row.clientId ? false : input.isTemplate,
          version: sql`${diets.version} + 1`,
          kcalTarget: input.kcalTarget,
          proteinG: input.proteinG,
          carbsG: input.carbsG,
          fatG: input.fatG,
          notes: input.notes ?? null,
        })
        .where(eq(diets.id, row.id))
      await supersedePending(tx, { planId: row.id })
      await writeDietMeals(tx, row.id, input)
    })
    if (row.clientId) afterPlanChanged(deps, ctx.org.id, row.clientId)
    const [fresh] = await deps.db.select().from(diets).where(eq(diets.id, row.id))
    if (row.clientId && row.active)
      deps.notifier.emit({
        userIds: [row.clientId],
        orgId: ctx.org.id,
        kind: "diet_changed",
        category: "plan",
        title: "Tu dieta cambió",
        body: `${ctx.user.name} actualizó tu plan ${input.name}.`,
        data: { clientId: row.clientId, dietId: row.id },
      })
    return c.json((await dietsOut(deps, [fresh as typeof diets.$inferSelect]))[0])
  })

  r.delete("/diets/:id", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const { row, client } = await loadDiet(ctx, c.req.param("id"))
    await requireDietWriter(ctx, client)
    await deps.db.delete(diets).where(eq(diets.id, row.id))
    return c.body(null, 204)
  })

  // ── Plantillas a mano (la biblioteca): renombrar y duplicar, sin la IA ──────────────────────────────────────────

  r.patch("/diets/:id", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const { row, client } = await loadDiet(ctx, c.req.param("id"))
    await requireDietWriter(ctx, client)
    if (!row.isTemplate) throw invalid("Solo se renombran plantillas.")
    const input = await body(c, z.object({ name: z.string().trim().min(1).max(120) }).strict())
    // Otra versión: un ajuste abierto sobre la anterior no le devuelve el nombre viejo al guardarse (D19).
    const updated = await deps.db.transaction(async (tx) => {
      const [u] = await tx
        .update(diets)
        .set({ name: input.name, version: sql`${diets.version} + 1` })
        .where(eq(diets.id, row.id))
        .returning()
      await supersedePending(tx, { planId: row.id })
      return u
    })
    return c.json((await dietsOut(deps, [updated as typeof diets.$inferSelect]))[0])
  })

  r.post("/diets/:id/duplicate", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const { row, client } = await loadDiet(ctx, c.req.param("id"))
    await requireDietWriter(ctx, client)
    if (!row.isTemplate) throw invalid("Solo se duplican plantillas.")
    // Una dieta por alimentos, desde su borrador (comidas, alimentos y porciones); una por intercambios, tal cual.
    const found = await planDraftOf(deps.db, ctx.org.id, { kind: "diet", id: row.id })
    // Se lee antes: dentro de la transacción no se usa otra conexión (PGlite tiene una sola).
    const full = found ? null : (await dietsOut(deps, [row]))[0]
    const copy = full ? dietToInput(full) : null
    const id = found
      ? await deps.db.transaction((tx) =>
          insertDiet(
            tx,
            { ...(found.draft as DietDraft), name: copyName(row.name) },
            {
              orgId: ctx.org.id,
              clientId: null,
              startDate: null,
              approvedBy: ctx.user.id,
              approvedAt: deps.now(),
              threadId: null,
              draftVersionId: null,
              // El de la original: por él se sabe que es una dieta por alimentos (`dietsOut` muestra sus porciones).
              source: row.source,
            },
          ),
        )
      : await deps.db.transaction(async (tx) => {
          const meals = copy as NonNullable<typeof copy>
          const [created] = await tx
            .insert(diets)
            .values({
              orgId: ctx.org.id,
              name: copyName(row.name),
              isTemplate: true,
              clientId: null,
              active: false,
              sourceId: row.id,
              kcalTarget: meals.kcalTarget,
              proteinG: meals.proteinG,
              carbsG: meals.carbsG,
              fatG: meals.fatG,
              notes: meals.notes ?? null,
              source: row.source,
              createdBy: ctx.user.id,
            })
            .returning()
          const dietId = (created as typeof diets.$inferSelect).id
          await writeDietMeals(tx, dietId, meals)
          return dietId
        })
    const [fresh] = await deps.db.select().from(diets).where(eq(diets.id, id))
    return c.json((await dietsOut(deps, [fresh as typeof diets.$inferSelect]))[0], 201)
  })

  r.post("/diets/:id/assign", auth, org, deprecated, async (c) => {
    const ctx = c.get("ctx")
    const { row } = await loadDiet(ctx, c.req.param("id"))
    const input = await body(c, z.object({ clientId: z.string().min(1), startDate: zDay }))
    const client = await getAccessibleClient(deps, ctx, input.clientId)
    await requireDietWriter(ctx, client)
    const [full] = await dietsOut(deps, [row])
    const copy = dietToInput(full as NonNullable<typeof full>)
    const id = await deps.db.transaction(async (tx) => {
      await tx
        .update(diets)
        .set({ active: false })
        .where(and(eq(diets.orgId, ctx.org.id), eq(diets.clientId, input.clientId), eq(diets.active, true)))
      await supersedePending(tx, { orgId: ctx.org.id, clientId: input.clientId, kind: "diet" })
      const [created] = await tx
        .insert(diets)
        .values({
          orgId: ctx.org.id,
          name: copy.name,
          isTemplate: false,
          clientId: input.clientId,
          startDate: input.startDate,
          active: true,
          sourceId: row.id,
          kcalTarget: copy.kcalTarget,
          proteinG: copy.proteinG,
          carbsG: copy.carbsG,
          fatG: copy.fatG,
          notes: copy.notes ?? null,
          createdBy: ctx.user.id,
        })
        .returning()
      const dietId = (created as typeof diets.$inferSelect).id
      await writeDietMeals(tx, dietId, copy)
      return dietId
    })
    afterPlanChanged(deps, ctx.org.id, input.clientId)
    const [fresh] = await deps.db.select().from(diets).where(eq(diets.id, id))
    deps.notifier.emit({
      userIds: [input.clientId],
      orgId: ctx.org.id,
      kind: "diet_assigned",
      category: "plan",
      title: "Tienes un plan de alimentación nuevo",
      body: `${ctx.user.name} te asignó ${copy.name}.`,
      data: { clientId: input.clientId, dietId: id },
    })
    return c.json((await dietsOut(deps, [fresh as typeof diets.$inferSelect]))[0], 201)
  })

  // ── Registro de comidas ───────────────────────────────────────────────────

  r.get("/food-logs", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const q = query(c, z.object({ clientId: z.string().optional(), date: zDay.optional() }))
    const clientId = resolveClientId(ctx, q.clientId)
    if (!clientId) throw invalid("Indica el cliente.", [{ path: "clientId", message: "Requerido" }])
    await getAccessibleClient(deps, ctx, clientId)
    return c.json(await dayLog(ctx, clientId, q.date ?? todayInZone(ctx.org.timezone)))
  })

  r.post("/food-logs", auth, org, async (c) => {
    const ctx = c.get("ctx")
    await requireActiveSelfClient(deps, ctx)
    const input = await body(
      c,
      z.object({
        date: zDay,
        mealName: z.string().trim().min(1).max(60),
        foodId: z.string().min(1),
        grams: z.number().positive().max(5000),
      }),
    )
    const food = await findFood(ctx, input.foodId)
    const m = macrosOf(food, input.grams)
    const [row] = await deps.db
      .insert(foodLogs)
      .values({
        orgId: ctx.org.id,
        clientId: ctx.user.id,
        date: input.date,
        mealName: input.mealName,
        foodId: food.id,
        foodName: food.name,
        grams: input.grams,
        ...m,
        source: "manual",
      })
      .returning()
    return c.json(foodLogOut(ctx, row as typeof foodLogs.$inferSelect), 201)
  })

  /** Corregir lo registrado: los gramos (o la porción, en gramos) y la comida. Los macros salen otra vez de la tabla. */
  r.patch("/food-logs/:id", auth, org, async (c) => {
    const ctx = c.get("ctx")
    if (ctx.role !== "client") throw forbidden("Solo el cliente corrige sus registros.")
    const [row] = await deps.db
      .select()
      .from(foodLogs)
      .where(
        and(eq(foodLogs.id, c.req.param("id")), eq(foodLogs.orgId, ctx.org.id), eq(foodLogs.clientId, ctx.user.id)),
      )
    if (!row) throw notFound("No encontramos ese registro.")
    const input = await body(
      c,
      z
        .object({
          grams: z.number().positive().max(5000).optional(),
          mealName: z.string().trim().min(1).max(60).optional(),
        })
        .refine((x) => x.grams !== undefined || x.mealName !== undefined, { message: "Indica qué corregir." }),
    )
    const grams = input.grams ?? row.grams
    // El alimento del registro, aunque venga de otro espacio (historial copiado); si ya no está, se escala lo guardado.
    const [food] = await deps.db.select().from(foods).where(eq(foods.id, row.foodId))
    const k = row.grams > 0 ? grams / row.grams : 1
    const m = food
      ? macrosOf(food, grams)
      : {
          kcal: Math.round(row.kcal * k),
          proteinG: round1(row.proteinG * k),
          carbsG: round1(row.carbsG * k),
          fatG: round1(row.fatG * k),
        }
    const [updated] = await deps.db
      .update(foodLogs)
      .set({ grams, mealName: input.mealName ?? row.mealName, ...m })
      .where(eq(foodLogs.id, row.id))
      .returning()
    if (input.mealName)
      await deps.db.update(foodPhotos).set({ mealName: input.mealName }).where(eq(foodPhotos.foodLogId, row.id))
    return c.json(foodLogOut(ctx, updated as typeof foodLogs.$inferSelect))
  })

  r.delete("/food-logs/:id", auth, org, async (c) => {
    const ctx = c.get("ctx")
    if (ctx.role !== "client") throw forbidden("Solo el cliente borra sus registros.")
    const [row] = await deps.db
      .select()
      .from(foodLogs)
      .where(
        and(eq(foodLogs.id, c.req.param("id")), eq(foodLogs.orgId, ctx.org.id), eq(foodLogs.clientId, ctx.user.id)),
      )
    if (!row) throw notFound("No encontramos ese registro.")
    await deps.db.delete(foodLogs).where(eq(foodLogs.id, row.id))
    await deps.db.update(foodPhotos).set({ foodLogId: null }).where(eq(foodPhotos.foodLogId, row.id))
    return c.body(null, 204)
  })

  // ── Foto del plato ────────────────────────────────────────────────────────

  r.post("/food-photos", auth, org, async (c) => {
    const ctx = c.get("ctx")
    await requireActiveSelfClient(deps, ctx)
    const today = todayInZone(ctx.org.timezone)
    const limit = ctx.org.dailyPhotoLimit
    const usedToday = async () => {
      const [x] = await deps.db
        .select({ n: count() })
        .from(foodPhotos)
        .where(and(eq(foodPhotos.orgId, ctx.org.id), eq(foodPhotos.clientId, ctx.user.id), eq(foodPhotos.date, today)))
      return x?.n ?? 0
    }
    if ((await usedToday()) >= limit)
      throw new HttpError(
        "limit_reached",
        `Ya usaste tus ${limit} fotos de hoy. Registra el plato a mano o vuelve mañana.`,
      )
    const form = await c.req.formData().catch(() => null)
    const raw = await readImageFile(form?.get("image"), deps.config.maxUploadBytes, "image")
    const mealNameRaw = form?.get("mealName")
    const mealName = typeof mealNameRaw === "string" && mealNameRaw.trim() ? mealNameRaw.trim().slice(0, 60) : null
    const image = await normalizeImage(raw)

    const catalogRows = await deps.db
      .select()
      .from(foods)
      .where(and(isNull(foods.orgId), isNotNull(foods.catalogRank)))
      .orderBy(asc(foods.catalogRank))
    const catalog: CatalogItem[] = catalogRows.map((f) => ({ foodId: f.id, key: f.key, name: f.name, group: f.group }))
    let result: Awaited<ReturnType<Deps["classifier"]["classify"]>>
    try {
      result = await deps.classifier.classify({ image: image.data, catalog, portions: PORTION_OPTIONS })
    } catch (err) {
      deps.log(`Clasificador falló: ${(err as Error).message}`)
      throw new HttpError("conflict", "No pudimos analizar la foto. Intenta de nuevo o registra el plato a mano.")
    }

    const key = `food-photos/${ctx.org.id}/${ctx.user.id}/${uuidv7()}.jpg`
    await deps.storage.put(key, image.data, "image/jpeg")
    await deps.db.insert(files).values({
      key,
      orgId: ctx.org.id,
      clientId: ctx.user.id,
      kind: "food_photo",
      contentType: "image/jpeg",
      size: image.data.length,
    })
    const byId = new Map(catalogRows.map((f) => [f.id, f]))
    const candidates = result.candidates
      .filter((x) => byId.has(x.foodId))
      .map((x) => ({ foodId: x.foodId, name: (byId.get(x.foodId) as FoodRow).name, confidence: x.confidence }))
    const top = candidates[0] ? (byId.get(candidates[0].foodId) as FoodRow) : null
    const options = portionOptions(top ?? { portions: [] })
    const id = uuidv7()
    const stored = {
      hasFood: result.hasFood,
      candidates,
      components: result.components,
      portion: { options, suggestedFactor: result.portion.factor, confidence: result.portion.confidence },
    }
    await deps.db.insert(foodPhotos).values({
      id,
      orgId: ctx.org.id,
      clientId: ctx.user.id,
      date: today,
      imageKey: key,
      mealName,
      provider: result.provider,
      result: stored,
    })
    const out: PhotoAnalysis = {
      id,
      provider: result.provider,
      imageUrl: fileUrl(deps.config, key),
      ...stored,
      remainingToday: Math.max(0, limit - (await usedToday())),
    }
    return c.json(out, 201)
  })

  r.post("/food-photos/:id/confirm", auth, aiBurst, org, async (c) => {
    const ctx = c.get("ctx")
    await requireActiveSelfClient(deps, ctx)
    const [photo] = await deps.db
      .select()
      .from(foodPhotos)
      .where(
        and(
          eq(foodPhotos.id, c.req.param("id")),
          eq(foodPhotos.orgId, ctx.org.id),
          eq(foodPhotos.clientId, ctx.user.id),
        ),
      )
    if (!photo) throw notFound("No encontramos la foto.")
    if (photo.foodLogId) throw conflict("Esta foto ya está registrada.")
    const input = await body(
      c,
      z.object({
        foodId: z.string().min(1),
        portionFactor: z.number().min(0.25).max(5),
        mealName: z.string().trim().min(1).max(60),
      }),
    )
    const food = await findFood(ctx, input.foodId)
    const grams = Math.round(basePortion(food).grams * input.portionFactor)
    const m = macrosOf(food, grams)
    const log = await deps.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(foodLogs)
        .values({
          orgId: ctx.org.id,
          clientId: ctx.user.id,
          date: photo.date,
          mealName: input.mealName,
          foodId: food.id,
          foodName: food.name,
          grams,
          ...m,
          source: "photo",
          photoKey: photo.imageKey,
        })
        .returning()
      const created = row as typeof foodLogs.$inferSelect
      await tx
        .update(foodPhotos)
        .set({ foodLogId: created.id, mealName: input.mealName })
        .where(eq(foodPhotos.id, photo.id))
      return created
    })
    const day = await dayLog(ctx, ctx.user.id, photo.date)
    const [me] = await deps.db.select({ name: user.name }).from(user).where(eq(user.id, ctx.user.id))
    const message = await deps.writer.write({
      clientName: me?.name ?? ctx.user.name,
      foodName: food.name,
      grams,
      mealName: input.mealName,
      kcal: m.kcal,
      totals: day.totals,
      targets: day.targets,
    })
    return c.json({ foodLog: foodLogOut(ctx, log), totals: day.totals, targets: day.targets, message })
  })

  return r
}
