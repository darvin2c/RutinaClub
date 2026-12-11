/**
 * Aprobar y asignar un borrador, la nota al cliente y pasar al otro profesional (docs/API-IA.md §4.3).
 */
import {
  aiApprovals,
  aiDrafts,
  aiThreads,
  dietMealItems,
  dietMeals,
  diets,
  memberships,
  routineDays,
  routineExercises,
  routines,
  todayInZone,
  user,
} from "@easygym/db"
import { pendingWarnings } from "@easygym/shared/ai/safety"
import type { AiPart, DietDraft, PlanRef, RoutineDraft } from "@easygym/shared/api-ia-types"
import { and, eq } from "drizzle-orm"
import { Hono } from "hono"
import { z } from "zod"
import type { Deps } from "../deps"
import { type AppEnv, requireAuth, requireOrg } from "../lib/context"
import { body, HttpError, invalid, zDay } from "../lib/http"
import { loadSubject } from "../services/ai-context"
import { authorText } from "../services/ai-generate"
import {
  addMessage,
  clientInOrg,
  currentVersion,
  draftKindOf,
  evaluate,
  loadThread,
  messagesOut,
  requireAiOrg,
  requireKindAccess,
  requireNoRun,
  requireOpen,
  threadsOut,
  threadWorld,
  versionChanged,
} from "../services/ai-threads"
import { dietsOut } from "../services/diets"
import { routinesOut } from "../services/routines"

type Tx = Parameters<Parameters<Deps["db"]["transaction"]>[0]>[0]

export function aiApproveRoutes(deps: Deps) {
  const r = new Hono<AppEnv>()
  const auth = requireAuth(deps)
  const org = requireAiOrg(deps)

  r.post("/ai/threads/:id/approve", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const input = await body(
      c,
      z.object({
        version: z.number().int().min(1),
        startDate: zDay,
        clientNote: z.string().trim().max(600).default(""),
        notifyClient: z.boolean().default(true),
        idempotencyKey: z.string().min(8).max(100),
      }),
    )
    const { thread, draft } = await loadThread(deps, ctx, c.req.param("id"))
    // Repetir con la misma clave devuelve lo mismo.
    const [prior] = await deps.db
      .select()
      .from(aiApprovals)
      .where(and(eq(aiApprovals.threadId, thread.id), eq(aiApprovals.key, input.idempotencyKey)))
    if (prior?.result) return c.json(prior.result)
    if (prior) throw new HttpError("conflict", "Ya se está aprobando.", { reason: "IN_PROGRESS" })
    requireOpen(thread)
    if (!draft) throw new HttpError("conflict", "Todavía no hay borrador.", { reason: "NO_DRAFT" })
    await requireNoRun(deps, thread.id)
    if (input.version !== draft.currentVersion) throw versionChanged(draft.currentVersion)
    const current = await currentVersion(deps, draft)
    if (!current) throw new HttpError("conflict", "Todavía no hay borrador.", { reason: "NO_DRAFT" })
    const today = todayInZone(ctx.org.timezone, deps.now())
    if (thread.clientId) {
      if (input.startDate < today) throw invalid("La fecha de inicio no puede ser antes de hoy.")
      await clientInOrg(deps, ctx.org.id, thread.clientId)
    }

    // 1. Seguridad otra vez, con la ficha de HOY (una lesión anotada después de generar cuenta).
    const kind = draftKindOf(thread.kind)
    const world = await threadWorld(deps, ctx, thread, thread.request)
    const warnings = evaluate(kind, current.content as RoutineDraft | DietDraft, world)
    const pending = pendingWarnings(warnings, current.overrides)
    if (pending.blocks.length)
      throw new HttpError("conflict", "Hay algo que no se puede asignar.", {
        reason: "SAFETY_BLOCK",
        warnings: pending.blocks,
      })
    if (pending.needsOverride.length)
      throw new HttpError("conflict", "Hay advertencias sin aceptar.", {
        reason: "NEEDS_OVERRIDE",
        warnings: pending.needsOverride,
      })

    // 2. El plan, en una transacción que empieza por la clave (los reintentos simultáneos chocan aquí).
    const now = deps.now()
    const approved = await deps.db.transaction(async (tx) => {
      const [key] = await tx
        .insert(aiApprovals)
        .values({ threadId: thread.id, key: input.idempotencyKey, result: null })
        .onConflictDoNothing()
        .returning()
      if (!key) throw new HttpError("conflict", "Ya se está aprobando.", { reason: "IN_PROGRESS" })
      const [locked] = await tx
        .update(aiThreads)
        .set({ status: "approved", lastActivityAt: now })
        .where(and(eq(aiThreads.id, thread.id), eq(aiThreads.status, thread.status)))
        .returning()
      if (!locked) throw new HttpError("conflict", "El hilo cambió mientras aprobabas.", { reason: "VERSION_CHANGED" })
      const meta = {
        orgId: ctx.org.id,
        clientId: thread.clientId,
        startDate: thread.clientId ? input.startDate : null,
        approvedBy: ctx.user.id,
        approvedAt: now,
        threadId: thread.id,
        draftVersionId: current.id,
      }
      const planId =
        kind === "routine"
          ? await insertRoutine(tx, current.content as RoutineDraft, meta)
          : await insertDiet(tx, current.content as DietDraft, meta)
      await tx.update(aiDrafts).set({ approvedVersion: current.number }).where(eq(aiDrafts.id, draft.id))
      return { planId }
    })

    const plan =
      kind === "routine"
        ? (await routinesOut(deps, await deps.db.select().from(routines).where(eq(routines.id, approved.planId))))[0]
        : (await dietsOut(deps, await deps.db.select().from(diets).where(eq(diets.id, approved.planId))))[0]
    const ref: PlanRef = { kind, id: approved.planId, version: 1, name: (plan as { name: string }).name }
    const parts: AiPart[] = [{ type: "assigned", plan: ref, startDate: input.startDate, at: now.toISOString() }]
    const subject = thread.clientId ? await loadSubject(deps, ctx.org, thread.clientId) : null
    const msg = await addMessage(deps, thread.id, {
      authorKind: "system",
      body: subject ? `Asignado a ${subject.firstName} desde el ${input.startDate}.` : "Guardado como plantilla.",
      parts,
    })
    const [message] = await messagesOut(deps, ctx.org.timezone, [msg])
    const result = { plan, message }
    await deps.db
      .update(aiApprovals)
      .set({ result })
      .where(and(eq(aiApprovals.threadId, thread.id), eq(aiApprovals.key, input.idempotencyKey)))

    // 3. Después de confirmar: aviso al cliente y eventos del hilo.
    if (thread.clientId && input.notifyClient)
      deps.notifier.emit({
        userIds: [thread.clientId],
        orgId: ctx.org.id,
        kind: kind === "routine" ? "routine_assigned" : "diet_assigned",
        category: "plan",
        title: kind === "routine" ? "Tienes una rutina nueva" : "Tienes un plan de alimentación nuevo",
        body: input.clientNote || `${ctx.user.name} te asignó ${ref.name}.`,
        data: { clientId: thread.clientId, [kind === "routine" ? "routineId" : "dietId"]: approved.planId },
      })
    const [t] = await deps.db.select().from(aiThreads).where(eq(aiThreads.id, thread.id))
    deps.aiRuns.publish(thread.id, "message", message)
    if (t) deps.aiRuns.publish(thread.id, "thread", (await threadsOut(deps, ctx.org.timezone, [t]))[0])
    return c.json(result)
  })

  /** La nota que leerá el cliente: se redacta la primera vez y queda guardada en el hilo. */
  r.post("/ai/threads/:id/client-note", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const { thread, draft } = await loadThread(deps, ctx, c.req.param("id"))
    if (thread.clientNote) return c.json(thread.clientNote)
    if (!thread.clientId) throw invalid("Una plantilla no tiene cliente a quien escribir.")
    const current = draft ? await currentVersion(deps, draft) : null
    if (!current) throw new HttpError("conflict", "Todavía no hay borrador.", { reason: "NO_DRAFT" })
    const subject = await loadSubject(deps, ctx.org, thread.clientId)
    const kind = draftKindOf(thread.kind)
    const content = current.content as RoutineDraft & DietDraft
    const facts =
      kind === "routine"
        ? { kind, firstName: subject.firstName, planName: content.name, daysPerWeek: content.days.length }
        : {
            kind,
            firstName: subject.firstName,
            planName: content.name,
            kcal: content.targets.kcal,
            meals: content.meals.length,
          }
    const out = await authorText(
      deps,
      null,
      { orgId: ctx.org.id, userId: ctx.user.id, threadId: thread.id },
      "client_note",
      facts,
      60,
      null,
    )
    const note = { text: out.text, writtenBy: out.writtenBy }
    await deps.db.update(aiThreads).set({ clientNote: note }).where(eq(aiThreads.id, thread.id))
    return c.json(note)
  })

  /** «¿Le aviso a Valeria?»: un hilo nuevo para el otro profesional, con el mismo cliente. */
  r.post("/ai/threads/:id/handoff", auth, org, async (c) => {
    const ctx = c.get("ctx")
    const input = await body(c, z.object({ toUserId: z.string().min(1), kind: z.enum(["diet", "routine"]) }))
    const { thread } = await loadThread(deps, ctx, c.req.param("id"), "read")
    if (!thread.clientId) throw invalid("Una plantilla no se pasa a otra persona.")
    const discipline = input.kind === "diet" ? "nutrition" : "training"
    const [m] = await deps.db
      .select({ role: memberships.role, disciplines: memberships.disciplines, name: user.name })
      .from(memberships)
      .innerJoin(user, eq(user.id, memberships.userId))
      .where(and(eq(memberships.orgId, ctx.org.id), eq(memberships.userId, input.toUserId)))
    if (!m || m.role === "client") throw invalid("Esa persona no es del equipo.")
    if (!m.disciplines.includes(discipline))
      throw invalid(input.kind === "diet" ? "Esa persona no hace nutrición." : "Esa persona no hace entrenamiento.")
    await requireKindAccess(deps, ctx, draftKindOf(thread.kind), thread.clientId)
    const subject = await loadSubject(deps, ctx.org, thread.clientId)
    const [created] = await deps.db
      .insert(aiThreads)
      .values({
        orgId: ctx.org.id,
        kind: input.kind,
        clientId: thread.clientId,
        title: `${input.kind === "diet" ? "Dieta" : "Rutina"} para ${subject.firstName}`,
        request: null,
        provider: deps.decider.provider === "jev" ? "ia" : "simulado",
        createdBy: input.toUserId,
        lastActivityAt: deps.now(),
      })
      .returning()
    const newThread = created as typeof aiThreads.$inferSelect
    await deps.db.insert(aiDrafts).values({ threadId: newThread.id, kind: input.kind })
    const part: AiPart = {
      type: "handoff",
      to: { id: input.toUserId, name: m.name, discipline },
      kind: input.kind,
      status: "sent",
    }
    const msg = await addMessage(deps, thread.id, {
      authorKind: "system",
      body: `Le avisé a ${m.name.split(" ")[0]}.`,
      parts: [part],
    })
    deps.aiRuns.publish(thread.id, "message", (await messagesOut(deps, ctx.org.timezone, [msg]))[0])
    deps.notifier.emit({
      userIds: [input.toUserId],
      orgId: ctx.org.id,
      kind: "ai_handoff",
      category: "plan",
      title: input.kind === "diet" ? "Te pasaron una dieta" : "Te pasaron una rutina",
      body: `${ctx.user.name} te pidió ${input.kind === "diet" ? "la dieta" : "la rutina"} de ${subject.firstName}.`,
      data: { clientId: thread.clientId, threadId: newThread.id },
    })
    const [out] = await threadsOut(deps, ctx.org.timezone, [newThread])
    return c.json({ thread: out }, 201)
  })

  return r
}

type PlanMeta = {
  orgId: string
  clientId: string | null
  startDate: string | null
  approvedBy: string
  approvedAt: Date
  threadId: string
  draftVersionId: string
}

/** Una copia nueva que reemplaza a la rutina activa (como `assign`); sin cliente, una plantilla. */
async function insertRoutine(tx: Tx, d: RoutineDraft, m: PlanMeta): Promise<string> {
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
      source: "ia",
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
      .values({ routineId, name: day.name, order: di, weekday: day.weekday, estMinutes: day.estMinutes })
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

async function insertDiet(tx: Tx, d: DietDraft, m: PlanMeta): Promise<string> {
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
      source: "ia",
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
