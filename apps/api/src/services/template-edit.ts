/**
 * Editar a mano una plantilla de la biblioteca con la mesa de trabajo (sin cliente).
 *
 * Reusa el borrador de un ajuste (`adjust_routine` / `adjust_diet`) sin cliente: la versión 1 es la plantilla tal cual
 * y el borrador la guarda como base. Se edita con las rutas de siempre (`/api/ai/drafts/*`) y al aprobar el hilo
 * (`/api/ai/threads/:id/approve`) se guarda EN EL SITIO: la plantilla sube de versión y conserva su id.
 */
import { aiDrafts, aiDraftVersions, aiThreads } from "@easygym/db"
import { and, eq, isNull } from "drizzle-orm"
import type { Deps } from "../deps"
import type { OrgCtx } from "../lib/context"
import { invalid } from "../lib/http"
import { requireDietTemplate, requireRoutineTemplate } from "./ai-template"
import { type DraftRow, requireKindAccess, type ThreadRow, threadsOut } from "./ai-threads"
import { planDraftOf } from "./plan-draft"

type Kind = "routine" | "diet"
const ADJUST = { routine: "adjust_routine", diet: "adjust_diet" } as const

/**
 * Abre (o retoma) la edición de una plantilla. Si quedó una abierta sobre la misma versión, devuelve esa; si la
 * plantilla cambió desde entonces, la vieja se descarta y empieza otra sobre la de hoy.
 */
export async function openTemplateEdit(deps: Deps, ctx: OrgCtx, kind: Kind, templateId: string) {
  await requireKindAccess(deps, ctx, kind, null)
  if (kind === "routine") await requireRoutineTemplate(deps, ctx.org.id, templateId)
  else await requireDietTemplate(deps, ctx.org.id, templateId)
  const found = await planDraftOf(deps.db, ctx.org.id, { kind, id: templateId })
  if (!found) throw invalid("Esta plantilla no se puede editar aquí.", { reason: "NOT_EDITABLE" })
  const open = await deps.db
    .select()
    .from(aiThreads)
    .where(
      and(
        eq(aiThreads.orgId, ctx.org.id),
        isNull(aiThreads.clientId),
        eq(aiThreads.createdBy, ctx.user.id),
        eq(aiThreads.kind, ADJUST[kind]),
        eq(aiThreads.status, "open"),
      ),
    )
  for (const t of open) {
    const [d] = await deps.db.select().from(aiDrafts).where(eq(aiDrafts.threadId, t.id))
    if (d?.base?.id !== found.ref.id) continue
    if (d.base.version === found.ref.version) return { thread: await out(deps, ctx, t), created: false }
    await deps.db
      .update(aiThreads)
      .set({ status: "discarded", discardedAt: deps.now() })
      .where(and(eq(aiThreads.id, t.id), eq(aiThreads.status, "open")))
  }
  const thread = await deps.db.transaction(async (tx) => {
    const [t] = await tx
      .insert(aiThreads)
      .values({
        orgId: ctx.org.id,
        kind: ADJUST[kind],
        clientId: null,
        title: `Editar ${found.ref.name}`,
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
      why: "La plantilla como está hoy.",
      createdById: ctx.user.id,
    })
    return created
  })
  return { thread: await out(deps, ctx, thread), created: true }
}

async function out(deps: Deps, ctx: OrgCtx, t: ThreadRow) {
  return (await threadsOut(deps, ctx.org.timezone, [t]))[0]
}
