import { exercises, JOINTS, routines, workoutSets, workouts } from "@easygym/db"
import type { MovementPattern, RoutineDraft } from "@easygym/shared/api-ia-types"
import type { ExerciseHistory, RoutineInput } from "@easygym/shared/api-types"
import { and, asc, desc, eq, ilike, isNotNull, isNull, or, type SQL, sql } from "drizzle-orm"
import { Hono } from "hono"
import { z } from "zod"
import type { Deps } from "../deps"
import { getAccessibleClient, resolveClientId } from "../lib/access"
import { type AppEnv, type OrgCtx, requireAuth, requireOrg, requireRole } from "../lib/context"
import { body, deprecated, forbidden, invalid, notFound, query, zBoolString, zDay } from "../lib/http"
import { likeEscape } from "../lib/page"
import { iso } from "../lib/serialize"
import { afterPlanChanged } from "../services/change-requests"
import { planDraftOf, supersedePending } from "../services/plan-draft"
import { copyName, insertRoutine } from "../services/plan-insert"
import { checkExercises, exerciseOut, routinesOut, routineToInput, writeRoutineDays } from "../services/routines"

const MUSCLES = [
  "pecho",
  "espalda",
  "hombros",
  "biceps",
  "triceps",
  "antebrazos",
  "abdomen",
  "gluteos",
  "cuadriceps",
  "isquiotibiales",
  "pantorrillas",
  "aductores",
  "cuerpo_completo",
  "cardio",
] as const
const EQUIPMENT = [
  "barra",
  "mancuernas",
  "maquina",
  "polea",
  "peso_corporal",
  "kettlebell",
  "banda",
  "banco",
  "otro",
] as const

const MOVEMENT_PATTERNS = [
  "sentadilla",
  "bisagra",
  "zancada",
  "empuje_h",
  "empuje_v",
  "jalon_h",
  "jalon_v",
  "core_estabilidad",
  "core_rotacion",
  "gemelo",
  "aislamiento_brazo",
  "aislamiento_pierna",
  "cardio",
  "movilidad",
] as const satisfies readonly MovementPattern[]

const exerciseInput = z.object({
  name: z.string().trim().min(1).max(120),
  primaryMuscle: z.enum(MUSCLES),
  secondaryMuscles: z.array(z.enum(MUSCLES)).max(8).default([]),
  equipment: z.enum(EQUIPMENT),
  level: z.enum(["principiante", "intermedio", "avanzado"]),
  instructions: z.array(z.string().trim().min(1).max(500)).max(12).default([]),
  tips: z.array(z.string().trim().min(1).max(500)).max(8).default([]),
  mediaUrl: z.url().nullable().optional(),
  source: z.string().trim().max(120).optional(),
  license: z.string().trim().max(120).optional(),
  /**
   * Datos de seguridad (§5.1, §5.6). Sin ellos el ejercicio queda `UNTAGGED`: se puede poner a mano y la IA nunca
   * lo elige. `jointLoad`: las articulaciones que no vienen valen 0.
   */
  safety: z
    .object({
      pattern: z.enum(MOVEMENT_PATTERNS),
      jointLoad: z.partialRecord(z.enum(JOINTS), z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)])),
      impact: z.boolean(),
      timed: z.boolean(),
      stance: z.enum(["de_pie", "sentado", "apoyado", "suelo"]),
      freeWeight: z.boolean().default(false),
    })
    .optional(),
})

/** `safety` → columnas del catálogo. */
function safetyColumns(s: z.infer<typeof exerciseInput>["safety"]) {
  if (!s) return {}
  const jointLoad = Object.fromEntries(JOINTS.map((j) => [j, s.jointLoad[j] ?? 0])) as Record<string, 0 | 1 | 2 | 3>
  return { pattern: s.pattern, jointLoad, impact: s.impact, timed: s.timed, stance: s.stance, freeWeight: s.freeWeight }
}

export const routineInput = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().max(2000).optional().nullable(),
    isTemplate: z.boolean(),
    days: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(80),
          exercises: z
            .array(
              z
                .object({
                  exerciseId: z.string().min(1),
                  sets: z.number().int().min(1).max(20),
                  // Por tiempo (plancha «3 × 30 s»): `durationS` y las repeticiones en 0.
                  repsMin: z.number().int().min(0).max(200),
                  repsMax: z.number().int().min(0).max(200),
                  restSeconds: z.number().int().min(0).max(1800),
                  targetWeightKg: z.number().min(0).max(1000).nullable().optional(),
                  notes: z.string().max(500).nullable().optional(),
                  durationS: z.number().int().min(5).max(600).nullable().optional(),
                })
                .refine((e) => e.repsMax >= e.repsMin, { message: "repsMax debe ser ≥ repsMin", path: ["repsMax"] })
                .refine((e) => !!e.durationS || e.repsMin >= 1, {
                  message: "Indica las repeticiones (o los segundos, si es por tiempo)",
                  path: ["repsMin"],
                }),
            )
            .max(30),
        }),
      )
      .min(1)
      .max(7),
  })
  .transform((v) => ({ ...v, description: v.description ?? undefined }))

const WRITE_ROUTINES = ["owner", "admin", "trainer"] as const

export function routineRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  const auth = requireAuth(deps)
  const org = requireOrg(deps)

  // ── Ejercicios ────────────────────────────────────────────────────────────

  r.get("/exercises", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const q = query(
      c,
      z.object({ q: z.string().optional(), muscle: z.string().optional(), equipment: z.string().optional() }),
    )
    const conds: (SQL | undefined)[] = [
      or(isNull(exercises.orgId), eq(exercises.orgId, ctx.org.id)),
      isNull(exercises.archivedAt),
    ]
    if (q.q?.trim()) conds.push(ilike(exercises.name, `%${likeEscape(q.q.trim())}%`))
    if (q.muscle) conds.push(eq(exercises.primaryMuscle, q.muscle))
    if (q.equipment) conds.push(eq(exercises.equipment, q.equipment))
    const rows = await deps.db
      .select()
      .from(exercises)
      .where(and(...conds))
      .orderBy(asc(exercises.name))
    return c.json(rows.map((e) => exerciseOut(e, deps.config)))
  })

  /**
   * Un ejercicio con su técnica (la ficha de la app). Lo ve cualquiera del espacio, clientes incluidos, como la lista;
   * también uno archivado, porque un plan o un día cambiado pueden seguir usándolo.
   */
  r.get("/exercises/:id", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const [row] = await deps.db
      .select()
      .from(exercises)
      .where(and(eq(exercises.id, c.req.param("id")), or(isNull(exercises.orgId), eq(exercises.orgId, ctx.org.id))))
    if (!row) throw notFound("No encontramos ese ejercicio.")
    return c.json(exerciseOut(row, deps.config))
  })

  r.post("/exercises", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireRole(ctx, [...WRITE_ROUTINES])
    const { safety, ...input } = await body(c, exerciseInput)
    const [row] = await deps.db
      .insert(exercises)
      .values({
        ...input,
        ...safetyColumns(safety),
        orgId: ctx.org.id,
        mediaUrl: input.mediaUrl ?? null,
        source: input.source || ctx.org.name,
        license: input.license || "propio",
      })
      .returning()
    return c.json(exerciseOut(row as typeof exercises.$inferSelect, deps.config), 201)
  })

  const ownExercise = async (ctx: OrgCtx, id: string) => {
    const [row] = await deps.db
      .select()
      .from(exercises)
      .where(
        and(
          eq(exercises.id, id),
          isNull(exercises.archivedAt),
          or(isNull(exercises.orgId), eq(exercises.orgId, ctx.org.id)),
        ),
      )
    if (!row) throw notFound("No encontramos el ejercicio.")
    if (row.orgId !== ctx.org.id) throw forbidden("Los ejercicios de la biblioteca de Rutina Club no se editan.")
    return row
  }

  r.patch("/exercises/:id", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireRole(ctx, [...WRITE_ROUTINES])
    const row = await ownExercise(ctx, c.req.param("id"))
    const { safety, ...input } = await body(c, exerciseInput.partial())
    const patch = {
      ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)),
      ...safetyColumns(safety),
    }
    const [updated] = Object.keys(patch).length
      ? await deps.db.update(exercises).set(patch).where(eq(exercises.id, row.id)).returning()
      : [row]
    return c.json(exerciseOut(updated ?? row, deps.config))
  })

  r.delete("/exercises/:id", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireRole(ctx, [...WRITE_ROUTINES])
    const row = await ownExercise(ctx, c.req.param("id"))
    // Se archiva: las rutinas y el historial que lo usan siguen funcionando.
    await deps.db.update(exercises).set({ archivedAt: new Date() }).where(eq(exercises.id, row.id))
    return c.body(null, 204)
  })

  r.get("/exercises/:id/history", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const { clientId: rawClient } = query(c, z.object({ clientId: z.string().optional() }))
    const clientId = resolveClientId(ctx, rawClient)
    if (!clientId) throw forbidden("Indica el cliente.")
    await getAccessibleClient(deps, ctx, clientId)
    const rows = await deps.db
      .select({ set: workoutSets, startedAt: workouts.startedAt, workoutId: workouts.id })
      .from(workoutSets)
      .innerJoin(workouts, eq(workouts.id, workoutSets.workoutId))
      .where(
        and(
          eq(workouts.orgId, ctx.org.id),
          eq(workouts.clientId, clientId),
          eq(workoutSets.exerciseId, c.req.param("id")),
          eq(workoutSets.done, true),
          isNotNull(workouts.finishedAt),
        ),
      )
      .orderBy(desc(workouts.startedAt), asc(workoutSets.setNumber))
    const tz = ctx.org.timezone
    const day = (d: Date) => (iso(d, tz) as string).slice(0, 10)
    let record: ExerciseHistory["record"] = null
    const sessions = new Map<string, ExerciseHistory["sessions"][number]>()
    for (const row of rows) {
      const s = row.set
      if (s.weightKg !== null && (s.reps ?? 0) >= 1) {
        if (!record || s.weightKg > record.weightKg || (s.weightKg === record.weightKg && (s.reps ?? 0) > record.reps))
          record = { weightKg: s.weightKg, reps: s.reps ?? 0, date: day(row.startedAt) }
      }
      let session = sessions.get(row.workoutId)
      if (!session) {
        session = { date: day(row.startedAt), sets: [] }
        sessions.set(row.workoutId, session)
      }
      session.sets.push({ weightKg: s.weightKg, reps: s.reps })
    }
    return c.json({ record, sessions: [...sessions.values()].slice(0, 20) } satisfies ExerciseHistory)
  })

  // ── Rutinas ──────────────────────────────────────────────────────────────

  const loadRoutine = async (ctx: OrgCtx, id: string) => {
    const [row] = await deps.db
      .select()
      .from(routines)
      .where(and(eq(routines.id, id), eq(routines.orgId, ctx.org.id)))
    if (!row) throw notFound("No encontramos la rutina.")
    if (row.clientId) {
      if (ctx.role === "client" && row.clientId !== ctx.user.id) throw notFound("No encontramos la rutina.")
      await getAccessibleClient(deps, ctx, row.clientId).catch(() => {
        throw notFound("No encontramos la rutina.")
      })
    } else if (ctx.role === "client") {
      throw notFound("No encontramos la rutina.")
    }
    return row
  }

  r.get("/routines", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const q = query(c, z.object({ templates: zBoolString, clientId: z.string().optional() }))
    const clientId = ctx.role === "client" ? resolveClientId(ctx, q.clientId) : q.clientId
    if (clientId) {
      await getAccessibleClient(deps, ctx, clientId)
      const rows = await deps.db
        .select()
        .from(routines)
        .where(
          and(
            eq(routines.orgId, ctx.org.id),
            eq(routines.clientId, clientId),
            eq(routines.active, true),
            eq(routines.isTemplate, false),
          ),
        )
        .orderBy(desc(routines.createdAt))
      return c.json(await routinesOut(deps, rows))
    }
    const rows = await deps.db
      .select()
      .from(routines)
      .where(and(eq(routines.orgId, ctx.org.id), isNull(routines.clientId)))
      .orderBy(asc(routines.name))
    return c.json(await routinesOut(deps, rows))
  })

  r.post("/routines", auth, org, deprecated, async (c) => {
    const ctx = c.get("ctx")
    requireRole(ctx, [...WRITE_ROUTINES], "Solo el equipo de entrenamiento crea rutinas.")
    const input = (await body(c, routineInput)) as RoutineInput
    await checkExercises(deps, ctx.org.id, input)
    const id = await deps.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(routines)
        .values({
          orgId: ctx.org.id,
          name: input.name,
          description: input.description ?? null,
          isTemplate: input.isTemplate,
          createdBy: ctx.user.id,
        })
        .returning()
      const routineId = (row as typeof routines.$inferSelect).id
      await writeRoutineDays(tx, routineId, input)
      return routineId
    })
    const [row] = await deps.db.select().from(routines).where(eq(routines.id, id))
    const [out] = await routinesOut(deps, [row as typeof routines.$inferSelect])
    return c.json(out, 201)
  })

  r.get("/routines/:id", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const row = await loadRoutine(ctx, c.req.param("id"))
    const [out] = await routinesOut(deps, [row])
    return c.json(out)
  })

  r.put("/routines/:id", auth, org, deprecated, async (c) => {
    const ctx = c.get("ctx")
    requireRole(ctx, [...WRITE_ROUTINES], "Solo el equipo de entrenamiento edita rutinas.")
    const row = await loadRoutine(ctx, c.req.param("id"))
    const input = (await body(c, routineInput)) as RoutineInput
    await checkExercises(deps, ctx.org.id, input)
    await deps.db.transaction(async (tx) => {
      await tx
        .update(routines)
        .set({
          name: input.name,
          description: input.description ?? null,
          isTemplate: row.clientId ? false : input.isTemplate,
          // Cada edición a mano es otra versión: lo que la IA preparó sobre la anterior queda superado (D19).
          version: sql`${routines.version} + 1`,
        })
        .where(eq(routines.id, row.id))
      await supersedePending(tx, { planId: row.id })
      await writeRoutineDays(tx, row.id, input)
    })
    if (row.clientId) afterPlanChanged(deps, ctx.org.id, row.clientId)
    const [fresh] = await deps.db.select().from(routines).where(eq(routines.id, row.id))
    const [out] = await routinesOut(deps, [fresh as typeof routines.$inferSelect])
    if (row.clientId && row.active)
      deps.notifier.emit({
        userIds: [row.clientId],
        orgId: ctx.org.id,
        kind: "routine_changed",
        category: "plan",
        title: "Tu rutina cambió",
        body: `${ctx.user.name} actualizó tu rutina ${input.name}.`,
        data: { clientId: row.clientId, routineId: row.id },
      })
    return c.json(out)
  })

  r.delete("/routines/:id", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireRole(ctx, [...WRITE_ROUTINES], "Solo el equipo de entrenamiento borra rutinas.")
    const row = await loadRoutine(ctx, c.req.param("id"))
    await deps.db.delete(routines).where(eq(routines.id, row.id))
    return c.body(null, 204)
  })

  // ── Plantillas a mano (la biblioteca): renombrar y duplicar, sin la IA ──────────────────────────────────────────

  r.patch("/routines/:id", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireRole(ctx, [...WRITE_ROUTINES], "Solo el equipo de entrenamiento cambia rutinas.")
    const row = await loadRoutine(ctx, c.req.param("id"))
    if (!row.isTemplate) throw invalid("Solo se renombran plantillas.")
    const input = await body(c, z.object({ name: z.string().trim().min(1).max(120) }).strict())
    // Otra versión: un ajuste abierto sobre la anterior no le devuelve el nombre viejo al guardarse (D19).
    const updated = await deps.db.transaction(async (tx) => {
      const [u] = await tx
        .update(routines)
        .set({ name: input.name, version: sql`${routines.version} + 1` })
        .where(eq(routines.id, row.id))
        .returning()
      await supersedePending(tx, { planId: row.id })
      return u
    })
    const [out] = await routinesOut(deps, [updated as typeof routines.$inferSelect])
    return c.json(out)
  })

  r.post("/routines/:id/duplicate", auth, org, async (c) => {
    const ctx = c.get("ctx")
    requireRole(ctx, [...WRITE_ROUTINES], "Solo el equipo de entrenamiento duplica rutinas.")
    const source = await loadRoutine(ctx, c.req.param("id"))
    if (!source.isTemplate) throw invalid("Solo se duplican plantillas.")
    // Desde su borrador (días con su enfoque y duración, series y descansos); una rutina vieja, fila por fila.
    const found = await planDraftOf(deps.db, ctx.org.id, { kind: "routine", id: source.id })
    // Se lee antes: dentro de la transacción no se usa otra conexión (PGlite tiene una sola).
    const full = found ? null : (await routinesOut(deps, [source]))[0]
    const id = found
      ? await deps.db.transaction((tx) =>
          insertRoutine(
            tx,
            { ...(found.draft as RoutineDraft), name: copyName(source.name) },
            {
              orgId: ctx.org.id,
              clientId: null,
              startDate: null,
              approvedBy: ctx.user.id,
              approvedAt: deps.now(),
              threadId: null,
              draftVersionId: null,
              source: "manual",
            },
          ),
        )
      : await deps.db.transaction(async (tx) => {
          const [row] = await tx
            .insert(routines)
            .values({
              orgId: ctx.org.id,
              name: copyName(source.name),
              description: source.description,
              isTemplate: true,
              clientId: null,
              active: false,
              source: "manual",
              sourceId: source.id,
              createdBy: ctx.user.id,
            })
            .returning()
          const routineId = (row as typeof routines.$inferSelect).id
          await writeRoutineDays(tx, routineId, routineToInput(full as NonNullable<typeof full>))
          return routineId
        })
    // La descripción no va en el borrador: se copia aparte.
    if (found && source.description)
      await deps.db.update(routines).set({ description: source.description }).where(eq(routines.id, id))
    const [row] = await deps.db.select().from(routines).where(eq(routines.id, id))
    const [out] = await routinesOut(deps, [row as typeof routines.$inferSelect])
    return c.json(out, 201)
  })

  r.post("/routines/:id/assign", auth, org, deprecated, async (c) => {
    const ctx = c.get("ctx")
    requireRole(ctx, [...WRITE_ROUTINES], "Solo el equipo de entrenamiento asigna rutinas.")
    const source = await loadRoutine(ctx, c.req.param("id"))
    const input = await body(c, z.object({ clientId: z.string().min(1), startDate: zDay }))
    await getAccessibleClient(deps, ctx, input.clientId)
    const [full] = await routinesOut(deps, [source])
    const copy = routineToInput(full as NonNullable<typeof full>)
    const id = await deps.db.transaction(async (tx) => {
      await tx
        .update(routines)
        .set({ active: false })
        .where(and(eq(routines.orgId, ctx.org.id), eq(routines.clientId, input.clientId), eq(routines.active, true)))
      await supersedePending(tx, { orgId: ctx.org.id, clientId: input.clientId, kind: "routine" })
      const [row] = await tx
        .insert(routines)
        .values({
          orgId: ctx.org.id,
          name: source.name,
          description: source.description,
          isTemplate: false,
          clientId: input.clientId,
          startDate: input.startDate,
          active: true,
          sourceId: source.id,
          createdBy: ctx.user.id,
        })
        .returning()
      const routineId = (row as typeof routines.$inferSelect).id
      await writeRoutineDays(tx, routineId, copy)
      return routineId
    })
    afterPlanChanged(deps, ctx.org.id, input.clientId)
    const [row] = await deps.db.select().from(routines).where(eq(routines.id, id))
    const [out] = await routinesOut(deps, [row as typeof routines.$inferSelect])
    deps.notifier.emit({
      userIds: [input.clientId],
      orgId: ctx.org.id,
      kind: "routine_assigned",
      category: "plan",
      title: "Tienes una rutina nueva",
      body: `${ctx.user.name} te asignó ${source.name}.`,
      data: { clientId: input.clientId, routineId: id },
    })
    return c.json(out, 201)
  })

  return r
}
