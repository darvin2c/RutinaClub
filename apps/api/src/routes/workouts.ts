import {
  addDays,
  checkins,
  clients,
  dayInZone,
  diets,
  exercises,
  foodLogs,
  mondayOf,
  routineDays,
  routineExercises,
  routines,
  startOfDayInZone,
  todayInZone,
  workoutSets,
  workouts,
} from "@easygym/db"
import type { RoutineRow } from "@easygym/shared/api-ia-types"
import type { MyPlan, Workout } from "@easygym/shared/api-types"
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, ne, or } from "drizzle-orm"
import { Hono } from "hono"
import { z } from "zod"
import type { Deps } from "../deps"
import { getAccessibleClient, requireActiveSelfClient, resolveClientId, visibleClientsWhere } from "../lib/access"
import { type AppEnv, type OrgCtx, requireAuth, requireOrg } from "../lib/context"
import { body, forbidden, invalid, notFound, query } from "../lib/http"
import { decodeCursor, encodeCursor, setNextCursor, timeCursor, zLimit } from "../lib/page"
import { iso } from "../lib/serialize"
import { overrideFor } from "../services/change-requests"
import { dietsOut } from "../services/diets"
import { inboxChangedFor } from "../services/proposals"
import { liveSets, routinesOut } from "../services/routines"

type WorkoutRow = typeof workouts.$inferSelect

async function workoutsOut(deps: Deps, ctx: OrgCtx, rows: WorkoutRow[]): Promise<Workout[]> {
  if (rows.length === 0) return []
  const sets = await deps.db
    .select()
    .from(workoutSets)
    .where(
      inArray(
        workoutSets.workoutId,
        rows.map((r) => r.id),
      ),
    )
    .orderBy(asc(workoutSets.exerciseOrder), asc(workoutSets.setNumber))
  const ids = [...new Set(sets.map((s) => s.exerciseId))]
  const names = new Map(
    (ids.length
      ? await deps.db
          .select({ id: exercises.id, name: exercises.name })
          .from(exercises)
          .where(inArray(exercises.id, ids))
      : []
    ).map((e) => [e.id, e.name]),
  )
  const out: Workout[] = []
  for (const w of rows) {
    const mine = sets.filter((s) => s.workoutId === w.id)
    // "previous": la última sesión terminada antes de esta con el mismo ejercicio.
    const exerciseIds = [...new Set(mine.map((s) => s.exerciseId))]
    const prior = exerciseIds.length
      ? await deps.db
          .select({ set: workoutSets, startedAt: workouts.startedAt })
          .from(workoutSets)
          .innerJoin(workouts, eq(workouts.id, workoutSets.workoutId))
          .where(
            and(
              eq(workouts.orgId, w.orgId),
              eq(workouts.clientId, w.clientId),
              ne(workouts.id, w.id),
              isNotNull(workouts.finishedAt),
              lt(workouts.startedAt, w.startedAt),
              inArray(workoutSets.exerciseId, exerciseIds),
            ),
          )
          .orderBy(desc(workouts.startedAt))
          .limit(500)
      : []
    const lastWorkoutFor = new Map<string, string>()
    for (const p of prior)
      if (!lastWorkoutFor.has(p.set.exerciseId)) lastWorkoutFor.set(p.set.exerciseId, p.set.workoutId)
    const prevOf = (exerciseId: string, setNumber: number) => {
      const wid = lastWorkoutFor.get(exerciseId)
      const hit = prior.find(
        (p) => p.set.workoutId === wid && p.set.exerciseId === exerciseId && p.set.setNumber === setNumber,
      )
      return hit ? { weightKg: hit.set.weightKg, reps: hit.set.reps } : null
    }
    out.push({
      id: w.id,
      clientId: w.clientId,
      routineDayId: w.routineDayId,
      dayName: w.dayName,
      startedAt: iso(w.startedAt, ctx.org.timezone) as string,
      finishedAt: iso(w.finishedAt, ctx.org.timezone),
      sets: mine.map((s) => ({
        id: s.id,
        routineExerciseId: s.routineExerciseId,
        exerciseId: s.exerciseId,
        exerciseName: names.get(s.exerciseId) ?? "",
        setNumber: s.setNumber,
        weightKg: s.weightKg,
        reps: s.reps,
        done: s.done,
        previous: prevOf(s.exerciseId, s.setNumber),
      })),
    })
  }
  return out
}

export function workoutRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  const auth = requireAuth(deps)
  const org = requireOrg(deps)

  const loadWorkout = async (ctx: OrgCtx, id: string) => {
    const [w] = await deps.db
      .select()
      .from(workouts)
      .where(and(eq(workouts.id, id), eq(workouts.orgId, ctx.org.id)))
    if (!w) throw notFound("No encontramos el entrenamiento.")
    if (ctx.role === "client" && w.clientId !== ctx.user.id) throw notFound("No encontramos el entrenamiento.")
    await getAccessibleClient(deps, ctx, w.clientId).catch(() => {
      throw notFound("No encontramos el entrenamiento.")
    })
    return w
  }

  r.get("/me/plan", auth, org, async (c) => {
    const ctx = c.get("ctx")
    if (ctx.role !== "client") throw forbidden("El plan es de los clientes.")
    const me = ctx.user.id
    const tz = ctx.org.timezone
    const [routine] = await deps.db
      .select()
      .from(routines)
      .where(
        and(
          eq(routines.orgId, ctx.org.id),
          eq(routines.clientId, me),
          eq(routines.active, true),
          eq(routines.isTemplate, false),
        ),
      )
      .orderBy(desc(routines.createdAt))
      .limit(1)
    const [diet] = await deps.db
      .select()
      .from(diets)
      .where(
        and(eq(diets.orgId, ctx.org.id), eq(diets.clientId, me), eq(diets.active, true), eq(diets.isTemplate, false)),
      )
      .orderBy(desc(diets.createdAt))
      .limit(1)
    const routineOut = routine ? ((await routinesOut(deps, [routine]))[0] ?? null) : null
    const dietOut = diet ? ((await dietsOut(deps, [diet]))[0] ?? null) : null

    // Próximo día: el que sigue al último terminado de esta rutina.
    let nextDayId: string | null = null
    if (routineOut?.days.length) {
      const [last] = await deps.db
        .select({ dayId: workouts.routineDayId })
        .from(workouts)
        .where(and(eq(workouts.orgId, ctx.org.id), eq(workouts.clientId, me), isNotNull(workouts.finishedAt)))
        .orderBy(desc(workouts.startedAt))
        .limit(1)
      const idx = last ? routineOut.days.findIndex((d) => d.id === last.dayId) : -1
      nextDayId = routineOut.days[(idx + 1) % routineOut.days.length]?.id ?? null
    }

    // Racha: días seguidos con actividad (entrenamiento, comida o check-in) hasta hoy (o ayer).
    const today = todayInZone(tz, deps.now())
    const since = addDays(today, -120)
    const sinceInstant = startOfDayInZone(since, tz)
    const [ws, fs, cs] = await Promise.all([
      deps.db
        .select({ startedAt: workouts.startedAt })
        .from(workouts)
        .where(
          and(
            eq(workouts.orgId, ctx.org.id),
            eq(workouts.clientId, me),
            isNotNull(workouts.finishedAt),
            gte(workouts.startedAt, sinceInstant),
          ),
        ),
      deps.db
        .selectDistinct({ date: foodLogs.date })
        .from(foodLogs)
        .where(and(eq(foodLogs.orgId, ctx.org.id), eq(foodLogs.clientId, me), gte(foodLogs.date, since))),
      deps.db
        .selectDistinct({ date: checkins.date })
        .from(checkins)
        .where(and(eq(checkins.orgId, ctx.org.id), eq(checkins.clientId, me), gte(checkins.date, since))),
    ])
    const workedDays = new Set(ws.map((w) => dayInZone(new Date(w.startedAt), tz)))
    const activeDays = new Set([...workedDays, ...fs.map((f) => f.date), ...cs.map((x) => x.date)])
    let streakDays = 0
    let cursor = activeDays.has(today) ? today : addDays(today, -1)
    while (activeDays.has(cursor)) {
      streakDays++
      cursor = addDays(cursor, -1)
    }
    const monday = mondayOf(today)
    const week = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(monday, i)
      return { date, workedOut: workedDays.has(date) }
    })
    // Cambio «solo por hoy» aprobado (§7.3): manda ese día y sus filas; mañana ya no aplica, sin hacer nada.
    const ovr = routineOut ? await overrideFor(deps, ctx.org.id, me, today) : null
    const todayOut = {
      date: today,
      routineDayId: ovr?.routineDayId ?? nextDayId,
      override: ovr
        ? {
            label: ovr.label,
            rows: ovr.rows,
            minutes: ovr.minutes,
            rounds: ovr.rounds,
            restBetweenRoundsS: ovr.restBetweenRoundsS,
          }
        : null,
    }
    const out: MyPlan = { routine: routineOut, diet: dietOut, nextDayId, today: todayOut, streakDays, week }
    return c.json(out)
  })

  r.post("/workouts", auth, org, async (c) => {
    const ctx = c.get("ctx")
    await requireActiveSelfClient(deps, ctx)
    const input = await body(c, z.object({ routineDayId: z.string().min(1) }))
    const [day] = await deps.db
      .select({ day: routineDays, routine: routines })
      .from(routineDays)
      .innerJoin(routines, eq(routines.id, routineDays.routineId))
      .where(
        and(
          eq(routineDays.id, input.routineDayId),
          eq(routines.orgId, ctx.org.id),
          eq(routines.clientId, ctx.user.id),
          eq(routines.active, true),
        ),
      )
    if (!day) throw invalid("Ese día no es de tu rutina.", [{ path: "routineDayId", message: "No encontrado" }])
    // Si ya hay una sesión abierta de ese día, se retoma.
    const [open] = await deps.db
      .select()
      .from(workouts)
      .where(
        and(
          eq(workouts.orgId, ctx.org.id),
          eq(workouts.clientId, ctx.user.id),
          eq(workouts.routineDayId, day.day.id),
          isNull(workouts.finishedAt),
        ),
      )
      .orderBy(desc(workouts.startedAt))
      .limit(1)
    if (open) return c.json((await workoutsOut(deps, ctx, [open]))[0])
    // Con un cambio de hoy aprobado para este día, la sesión usa esas filas (ids `ovr_…`, sin clave foránea).
    const ovr = await overrideFor(deps, ctx.org.id, ctx.user.id, todayInZone(ctx.org.timezone, deps.now()))
    const items =
      ovr && ovr.routineDayId === day.day.id
        ? (ovr.rows as RoutineRow[]).map((r, i) => ({
            id: r.rowId,
            exerciseId: r.exerciseId,
            order: i,
            sets: r.sets,
            targetWeightKg: r.targetWeightKg,
          }))
        : // Lo pausado por una señal de riesgo (§8.4) no entra; lo que volvió hace poco va con una serie menos.
          (
            await deps.db
              .select()
              .from(routineExercises)
              .where(and(eq(routineExercises.dayId, day.day.id), isNull(routineExercises.pausedAt)))
              .orderBy(asc(routineExercises.order))
          ).map((x) => ({ ...x, sets: liveSets(x, deps.now()) }))
    const w = await deps.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(workouts)
        .values({
          orgId: ctx.org.id,
          clientId: ctx.user.id,
          routineId: day.routine.id,
          routineDayId: day.day.id,
          dayName: day.day.name,
        })
        .returning()
      const created = row as WorkoutRow
      const sets = items.flatMap((it) =>
        Array.from({ length: it.sets }, (_, i) => ({
          workoutId: created.id,
          routineExerciseId: it.id,
          exerciseId: it.exerciseId,
          exerciseOrder: it.order,
          setNumber: i + 1,
          weightKg: it.targetWeightKg,
          reps: null,
          done: false,
        })),
      )
      if (sets.length) await tx.insert(workoutSets).values(sets)
      return created
    })
    return c.json((await workoutsOut(deps, ctx, [w]))[0], 201)
  })

  r.get("/workouts", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const q = query(
      c,
      z.object({
        clientId: z.string().optional(),
        limit: zLimit(20, 100),
        cursor: z.string().optional(),
      }),
    )
    const before = decodeCursor(q.cursor, timeCursor)
    const beforeAt = before ? new Date(before.t) : null
    const clientId = resolveClientId(ctx, q.clientId)
    let ids: string[]
    if (clientId) {
      await getAccessibleClient(deps, ctx, clientId)
      ids = [clientId]
    } else {
      ids = (await deps.db.select({ id: clients.userId }).from(clients).where(visibleClientsWhere(ctx))).map(
        (x) => x.id,
      )
    }
    if (ids.length === 0) return c.json([])
    const rows = await deps.db
      .select()
      .from(workouts)
      .where(
        and(
          eq(workouts.orgId, ctx.org.id),
          inArray(workouts.clientId, ids),
          beforeAt && before && !Number.isNaN(beforeAt.getTime())
            ? or(lt(workouts.startedAt, beforeAt), and(eq(workouts.startedAt, beforeAt), lt(workouts.id, before.id)))
            : undefined,
        ),
      )
      .orderBy(desc(workouts.startedAt), desc(workouts.id))
      .limit(q.limit + 1)
    const page = rows.slice(0, q.limit)
    const last = page[page.length - 1]
    setNextCursor(
      c,
      rows.length > q.limit && last ? encodeCursor({ t: last.startedAt.toISOString(), id: last.id }) : null,
    )
    return c.json(await workoutsOut(deps, ctx, page))
  })

  r.get("/workouts/:id", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const w = await loadWorkout(ctx, c.req.param("id"))
    return c.json((await workoutsOut(deps, ctx, [w]))[0])
  })

  /**
   * Guardar series: durante la sesión, o para corregir un entrenamiento ya terminado (peso, repeticiones, hecha).
   * Con `replace`, las series que no vienen se borran (quitar una serie de más al corregir).
   */
  r.put("/workouts/:id/sets", auth, org, async (c) => {
    const ctx = c.get("ctx")
    if (ctx.role !== "client") throw forbidden("Solo el cliente registra sus series.")
    const w = await loadWorkout(ctx, c.req.param("id"))
    // Lo ya entrenado se corrige aunque la membresía no esté activa; una sesión nueva, no.
    if (!w.finishedAt) await requireActiveSelfClient(deps, ctx)
    const input = await body(
      c,
      z.object({
        replace: z.boolean().optional(),
        sets: z
          .array(
            z.object({
              routineExerciseId: z.string().min(1),
              setNumber: z.number().int().min(1).max(30),
              weightKg: z.number().min(0).max(1000).nullable(),
              reps: z.number().int().min(0).max(500).nullable(),
              done: z.boolean(),
            }),
          )
          .max(300),
      }),
    )
    const reIds = [...new Set(input.sets.map((s) => s.routineExerciseId))]
    const known = reIds.length
      ? await deps.db
          .select({ id: routineExercises.id, exerciseId: routineExercises.exerciseId, order: routineExercises.order })
          .from(routineExercises)
          .where(and(inArray(routineExercises.id, reIds), eq(routineExercises.dayId, w.routineDayId)))
      : []
    // También se aceptan ejercicios que ya estaban en la sesión aunque la rutina haya cambiado.
    const existing = await deps.db.select().from(workoutSets).where(eq(workoutSets.workoutId, w.id))
    const info = new Map<string, { exerciseId: string; order: number }>()
    for (const k of known) info.set(k.id, { exerciseId: k.exerciseId, order: k.order })
    for (const e of existing)
      if (!info.has(e.routineExerciseId))
        info.set(e.routineExerciseId, { exerciseId: e.exerciseId, order: e.exerciseOrder })
    for (const s of input.sets)
      if (!info.has(s.routineExerciseId))
        throw invalid("Hay series de ejercicios que no son de este día.", [
          { path: "sets", message: "Ejercicio no encontrado" },
        ])
    await deps.db.transaction(async (tx) => {
      if (input.replace) {
        const keep = new Set(input.sets.map((s) => `${s.routineExerciseId}:${s.setNumber}`))
        const gone = existing.filter((e) => !keep.has(`${e.routineExerciseId}:${e.setNumber}`)).map((e) => e.id)
        if (gone.length) await tx.delete(workoutSets).where(inArray(workoutSets.id, gone))
      }
      for (const s of input.sets) {
        const meta = info.get(s.routineExerciseId) as { exerciseId: string; order: number }
        await tx
          .insert(workoutSets)
          .values({
            workoutId: w.id,
            routineExerciseId: s.routineExerciseId,
            exerciseId: meta.exerciseId,
            exerciseOrder: meta.order,
            setNumber: s.setNumber,
            weightKg: s.weightKg,
            reps: s.reps,
            done: s.done,
          })
          .onConflictDoUpdate({
            target: [workoutSets.workoutId, workoutSets.routineExerciseId, workoutSets.setNumber],
            set: { weightKg: s.weightKg, reps: s.reps, done: s.done },
          })
      }
    })
    if (w.finishedAt) {
      // Corregir lo terminado cambia récords, racha y cumplimiento (se calculan al leer); avisar a quien lo mira.
      deps.watcher.poke(deps, ctx.org.id, ctx.user.id)
      void inboxChangedFor(deps, ctx.org.id, ctx.user.id, ["day"]).catch(() => {})
    }
    return c.json((await workoutsOut(deps, ctx, [w]))[0])
  })

  /** Borrar un entrenamiento propio (terminado o a medias): sus series se van con él. */
  r.delete("/workouts/:id", auth, org, async (c) => {
    const ctx = c.get("ctx")
    if (ctx.role !== "client") throw forbidden("Solo el cliente borra sus entrenamientos.")
    const w = await loadWorkout(ctx, c.req.param("id"))
    await deps.db.delete(workouts).where(eq(workouts.id, w.id))
    deps.watcher.poke(deps, ctx.org.id, ctx.user.id)
    void inboxChangedFor(deps, ctx.org.id, ctx.user.id, ["attention", "day"]).catch(() => {})
    return c.body(null, 204)
  })

  r.post("/workouts/:id/finish", auth, org, async (c) => {
    const ctx = c.get("ctx")
    if (ctx.role !== "client") throw forbidden("Solo el cliente termina su entrenamiento.")
    const w = await loadWorkout(ctx, c.req.param("id"))
    if (w.finishedAt) return c.json((await workoutsOut(deps, ctx, [w]))[0])
    const [row] = await deps.db
      .update(workouts)
      .set({ finishedAt: new Date() })
      .where(eq(workouts.id, w.id))
      .returning()
    deps.watcher.poke(deps, ctx.org.id, ctx.user.id)
    void inboxChangedFor(deps, ctx.org.id, ctx.user.id, ["day"]).catch(() => {})
    return c.json((await workoutsOut(deps, ctx, [row as WorkoutRow]))[0])
  })

  return r
}
