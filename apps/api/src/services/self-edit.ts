/**
 * El usuario directo edita a mano su propio plan (quitar, agregar, ordenar y cambiar ejercicios, días y comidas).
 *
 * Reusa el borrador de un ajuste (`adjust_routine` / `adjust_diet`) y sus rutas de edición a mano (`/api/ai/drafts/*`,
 * que le abren la puerta solo para su propio hilo). Al guardar, nadie aprueba: se aplica en el sitio si pasa la
 * seguridad del directo (lesiones, alergias, PAR-Q). Él no acepta advertencias como un profesional: lo que avisa o
 * bloquea no se guarda.
 */
import { aiApprovals, aiDrafts, aiDraftVersions, aiThreads } from "@easygym/db"
import { pendingWarnings } from "@easygym/shared/ai/safety"
import type { DietDraft, RoutineDraft } from "@easygym/shared/api-ia-types"
import type { Diet, Routine } from "@easygym/shared/api-types"
import { and, eq, isNull } from "drizzle-orm"
import type { Deps } from "../deps"
import type { OrgCtx } from "../lib/context"
import { HttpError, invalid } from "../lib/http"
import {
  adjustBase,
  currentVersion,
  type DraftRow,
  draftKindOf,
  evaluateChange,
  loadThread,
  requireNoRun,
  requireOpen,
  type ThreadRow,
  threadWorld,
  type VersionRow,
  versionsOut,
} from "./ai-threads"
import { afterPlanChanged } from "./change-requests"
import { activePlanId, applyInPlace, planDraftOf, planOut } from "./plan-draft"
import { latestParq } from "./profile"

type Kind = "routine" | "diet"
const ADJUST = { routine: "adjust_routine", diet: "adjust_diet" } as const

/** Un intento de aprobar que quedó a medias hace más de esto libera su clave. */
const STALE_KEY_MS = 2 * 60 * 1000

/**
 * Abre la edición a mano de su rutina o su dieta: la que dejó abierta, o una nueva cuya versión 1 es el plan tal cual.
 * Si el plan cambió desde que la abrió (el entrenador IA lo ajustó), la vieja se descarta y empieza otra sobre el de hoy.
 */
export async function openSelfEdit(deps: Deps, ctx: OrgCtx, kind: Kind) {
  const planId = await activePlanId(deps.db, ctx.org.id, ctx.user.id, kind)
  const found = planId ? await planDraftOf(deps.db, ctx.org.id, { kind, id: planId }) : null
  if (!found)
    throw new HttpError(
      "conflict",
      kind === "routine" ? "Aún no tienes rutina que editar." : "Aún no tienes un plan de comidas que editar.",
      { reason: "NO_PLAN" },
    )
  const open = await deps.db
    .select()
    .from(aiThreads)
    .where(
      and(
        eq(aiThreads.orgId, ctx.org.id),
        eq(aiThreads.clientId, ctx.user.id),
        eq(aiThreads.createdBy, ctx.user.id),
        eq(aiThreads.kind, ADJUST[kind]),
        eq(aiThreads.status, "open"),
        isNull(aiThreads.proposalId),
      ),
    )
  for (const t of open) {
    const [d] = await deps.db.select().from(aiDrafts).where(eq(aiDrafts.threadId, t.id))
    if (d?.base && d.base.id === found.ref.id && d.base.version === found.ref.version) return out(deps, ctx, t, d)
    await deps.db
      .update(aiThreads)
      .set({ status: "discarded", discardedAt: deps.now() })
      .where(and(eq(aiThreads.id, t.id), eq(aiThreads.status, "open")))
  }
  const { thread, draft } = await deps.db.transaction(async (tx) => {
    const [t] = await tx
      .insert(aiThreads)
      .values({
        orgId: ctx.org.id,
        kind: ADJUST[kind],
        clientId: ctx.user.id,
        title: kind === "routine" ? "Editar mi rutina" : "Editar mi plan de comidas",
        request: null,
        provider: deps.decider.provider === "jev" ? "ia" : "simulado",
        createdBy: ctx.user.id,
        lastActivityAt: deps.now(),
      })
      .returning()
    const created = t as ThreadRow
    const [d] = await tx
      .insert(aiDrafts)
      .values({ threadId: created.id, kind, base: found.ref, currentVersion: 1 })
      .returning()
    await tx.insert(aiDraftVersions).values({
      draftId: (d as DraftRow).id,
      number: 1,
      content: found.draft,
      cause: "restore",
      changes: [],
      warnings: [],
      overrides: [],
      why: "Tu plan como está hoy.",
      createdById: ctx.user.id,
    })
    return { thread: created, draft: d as DraftRow }
  })
  return out(deps, ctx, thread, draft)
}

async function out(deps: Deps, ctx: OrgCtx, thread: ThreadRow, draft: DraftRow) {
  const v = (await currentVersion(deps, draft)) as VersionRow
  const [version] = await versionsOut(deps, ctx.org.timezone, draftKindOf(thread.kind), [v])
  return { threadId: thread.id, draftId: draft.id, version }
}

/** Ejercicios que la versión agrega y el plan no tenía. */
function addedExercises(before: RoutineDraft, after: RoutineDraft) {
  const had = new Set(before.days.flatMap((d) => d.rows.map((r) => r.exerciseId)))
  return after.days.flatMap((d) => d.rows).filter((r) => !had.has(r.exerciseId))
}

/** Guarda lo editado en su plan (sin aprobación de nadie). Repetir con la misma clave devuelve lo mismo. */
export async function applySelfEdit(
  deps: Deps,
  ctx: OrgCtx,
  threadId: string,
  input: { version: number; idempotencyKey: string },
): Promise<{ plan: Routine | Diet; version: number }> {
  const { thread, draft } = await loadThread(deps, ctx, threadId)
  const [prior] = await deps.db
    .select()
    .from(aiApprovals)
    .where(and(eq(aiApprovals.threadId, thread.id), eq(aiApprovals.key, input.idempotencyKey)))
  if (prior?.result) return prior.result as { plan: Routine | Diet; version: number }
  if (prior) {
    if (deps.now().getTime() - prior.createdAt.getTime() < STALE_KEY_MS)
      throw new HttpError("conflict", "Ya se está guardando.", { reason: "IN_PROGRESS" })
    await deps.db
      .delete(aiApprovals)
      .where(and(eq(aiApprovals.threadId, thread.id), eq(aiApprovals.key, input.idempotencyKey)))
  }
  requireOpen(thread)
  if (!draft?.base) throw new HttpError("conflict", "No hay nada que guardar.", { reason: "NO_DRAFT" })
  await requireNoRun(deps, thread.id)
  if (input.version !== draft.currentVersion)
    throw new HttpError("conflict", "Tu edición cambió en otro lado; vuelve a abrirla.", {
      reason: "VERSION_CHANGED",
      currentVersion: draft.currentVersion,
    })
  const current = await currentVersion(deps, draft)
  if (!current) throw new HttpError("conflict", "No hay nada que guardar.", { reason: "NO_DRAFT" })
  const kind = draftKindOf(thread.kind)
  const content = current.content as RoutineDraft | DietDraft
  const base = (await adjustBase(deps, thread, draft.id)) as RoutineDraft | DietDraft | null
  if (base && JSON.stringify(base) === JSON.stringify(content)) throw invalid("No cambiaste nada.")

  // Seguridad otra vez, con la ficha de hoy y las reglas del directo. Sin profesional, nada se acepta a mano.
  const world = await threadWorld(deps, ctx, thread, null)
  const pending = pendingWarnings(evaluateChange(kind, content, world, base), [])
  const stops = [...pending.blocks, ...pending.needsOverride]
  if (stops.length)
    throw new HttpError("conflict", stops[0]?.message ?? "Hay algo que no te conviene.", {
      reason: "SAFETY_BLOCK",
      warnings: stops,
    })
  // PAR-Q con algún «sí» y sin visto bueno: puede quitar, ordenar o bajar, pero no sumar ejercicios nuevos.
  if (kind === "routine" && base && (await latestParq(deps.db, ctx.user.id))?.status === "needs_clearance") {
    const added = addedExercises(base as RoutineDraft, content as RoutineDraft)
    if (added.length)
      throw new HttpError(
        "conflict",
        "Por lo que marcaste en el filtro de salud, para sumar ejercicios nuevos necesitas el visto bueno de un médico o un profesional. Puedes quitar, ordenar o cambiar series de lo que ya tienes.",
        { reason: "NEEDS_CLEARANCE" },
      )
  }

  const now = deps.now()
  const result = await deps.db.transaction(async (tx) => {
    const [key] = await tx
      .insert(aiApprovals)
      .values({ threadId: thread.id, key: input.idempotencyKey, result: null })
      .onConflictDoNothing()
      .returning()
    if (!key) throw new HttpError("conflict", "Ya se está guardando.", { reason: "IN_PROGRESS" })
    const [locked] = await tx
      .update(aiThreads)
      .set({ status: "approved", lastActivityAt: now })
      .where(and(eq(aiThreads.id, thread.id), eq(aiThreads.status, "open")))
      .returning()
    if (!locked) throw new HttpError("conflict", "Tu edición cambió mientras guardabas.", { reason: "VERSION_CHANGED" })
    // Si el entrenador IA cambió el plan mientras editabas: 409 SUPERSEDED (no se pisa lo suyo).
    const version = await applyInPlace(tx, draft.base as NonNullable<DraftRow["base"]>, content, {
      approvedBy: ctx.user.id,
      approvedAt: now,
      threadId: thread.id,
      draftVersionId: current.id,
    })
    await tx.update(aiDrafts).set({ approvedVersion: current.number }).where(eq(aiDrafts.id, draft.id))
    const txDeps: Deps = { ...deps, db: tx as unknown as Deps["db"] }
    const plan = await planOut(txDeps, kind, (draft.base as NonNullable<DraftRow["base"]>).id)
    const done = { plan, version }
    await tx
      .update(aiApprovals)
      .set({ result: done })
      .where(and(eq(aiApprovals.threadId, thread.id), eq(aiApprovals.key, input.idempotencyKey)))
    return done
  })
  afterPlanChanged(deps, ctx.org.id, ctx.user.id)
  return result
}

/** Deja la edición sin guardar (el plan queda como estaba). */
export async function discardSelfEdit(deps: Deps, ctx: OrgCtx, threadId: string) {
  const { thread } = await loadThread(deps, ctx, threadId)
  if (thread.status !== "open") return
  await requireNoRun(deps, thread.id)
  await deps.db
    .update(aiThreads)
    .set({ status: "discarded", discardedAt: deps.now() })
    .where(and(eq(aiThreads.id, thread.id), eq(aiThreads.status, "open")))
}
