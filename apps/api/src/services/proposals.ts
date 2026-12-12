/**
 * Propuestas (docs/API-IA.md §6): las arma el vigilante o un pedido del cliente, las decide el profesional.
 * Una propuesta guarda el plan ANTES y DESPUÉS; aprobar aplica `after` en el sitio (D19) o, si es «solo por hoy»,
 * deja un `plan_override` (§7.3). El cliente NUNCA ve la alternativa mientras espera (D1).
 */
import {
  addDays,
  changeRequests,
  clients,
  diets,
  isoInZone,
  mondayOf,
  orgs,
  planOverrides,
  proposals,
  routines,
  startOfDayInZone,
  todayInZone,
  user,
} from "@easygym/db"
import { onlyNewWarnings, pendingWarnings } from "@easygym/shared/ai/safety"
import type {
  DietDraft,
  Evidence,
  PlanRef,
  Proposal,
  RoutineDraft,
  RoutineRow,
  RowChange,
  SafetyWarning,
} from "@easygym/shared/api-ia-types"
import { and, count, eq, gt, inArray, lt } from "drizzle-orm"
import type { Deps } from "../deps"
import { HttpError } from "../lib/http"
import type { InboxPart } from "../realtime"
import { authorText } from "./ai-generate"
import { diffDrafts, evaluate, people, planWorld } from "./ai-threads"
import { applyInPlace, type PlanDraft, planOut, planState } from "./plan-draft"
import { staffOfClient } from "./recipients"

export type ProposalRow = typeof proposals.$inferSelect
type OrgRow = typeof orgs.$inferSelect
type DraftContent = RoutineDraft | DietDraft

export const MAX_PENDING_PER_CLIENT = 3
export const COOLDOWN_DAYS = 14
export const EXPIRES_DAYS = 7

export type NewProposal = {
  clientId: string
  kind: ProposalRow["kind"]
  source: ProposalRow["source"]
  priority?: ProposalRow["priority"]
  rule: string
  target: string
  title: string
  /** Una línea, la arma el código. */
  reason: string
  /** Texto base del «por qué» (Luna lo reescribe si está; si no, queda este). */
  why: string
  /** Base de la nota al cliente, sin saludo (Luna la reescribe; queda como borrador en `clientNote`). */
  note?: string
  /** Lo que escribió el cliente, si la propuesta nace de un pedido: el «por qué» tiene que nombrarlo. */
  request?: string
  /** Avisos que arma quien propone (p. ej. `PAIN_REVIEW`), además de los de seguridad. */
  extraWarnings?: SafetyWarning[]
  evidence: Evidence[]
  base: PlanDraft
  after: DraftContent
  scope?: { dayId?: string; dayName?: string; mealId?: string }
  appliesTo?: { kind: "permanent" } | { kind: "date"; date: string }
  clientNote?: string | null
  requestId?: string | null
  followUpAt?: string | null
  status?: "pending" | "blocked_risk"
}

export async function orgRow(deps: Deps, orgId: string): Promise<OrgRow> {
  const [o] = await deps.db.select().from(orgs).where(eq(orgs.id, orgId))
  if (!o) throw new Error(`No existe el espacio ${orgId}`)
  return o
}

/**
 * Crea la propuesta si no está repetida, no está en enfriamiento y el cliente no tiene ya 3 pendientes (salvo que la
 * pida el cliente). Devuelve null si no corresponde crearla.
 */
export async function createProposal(deps: Deps, org: OrgRow, p: NewProposal): Promise<ProposalRow | null> {
  const now = deps.now()
  const today = todayInZone(org.timezone, now)
  const fromClient = p.source === "client"
  if (!fromClient) {
    const [pending] = await deps.db
      .select({ n: count() })
      .from(proposals)
      .where(and(eq(proposals.orgId, org.id), eq(proposals.clientId, p.clientId), eq(proposals.status, "pending")))
    // Lo de riesgo (dolor, pérdida rápida) entra aunque ya haya 3: no puede quedar tapado.
    if ((pending?.n ?? 0) >= MAX_PENDING_PER_CLIENT && p.priority !== "risk") return null
    // Enfriamiento: tras «Descartar», la misma regla y objetivo no vuelven en 14 días.
    const [cooling] = await deps.db
      .select({ id: proposals.id })
      .from(proposals)
      .where(
        and(
          eq(proposals.orgId, org.id),
          eq(proposals.clientId, p.clientId),
          eq(proposals.rule, p.rule),
          eq(proposals.target, p.target),
          eq(proposals.status, "discarded"),
          gt(proposals.decidedAt, new Date(now.getTime() - COOLDOWN_DAYS * 86_400_000)),
        ),
      )
      .limit(1)
    if (cooling) return null
  }
  const dedupeKey = p.requestId ? `request:${p.requestId}` : `${p.clientId}:${p.rule}:${p.target}:${mondayOf(today)}`
  // Ya hay una pendiente igual: no se gasta en redactar otra.
  const [same] = await deps.db
    .select({ id: proposals.id })
    .from(proposals)
    .where(and(eq(proposals.orgId, org.id), eq(proposals.dedupeKey, dedupeKey), eq(proposals.status, "pending")))
  if (same) return null
  const kind = p.base.kind
  const changes = diffDrafts(kind, p.base.draft, p.after)
  if (!changes.length && p.kind !== "change_request") return null
  const world = await planWorld(deps, org, kind, p.clientId, null)
  // Solo los avisos que trae el cambio: los de filas que no cambian ya estaban en el plan aprobado.
  const warnings = [
    ...onlyNewWarnings(evaluate(kind, p.after, world), evaluate(kind, p.base.draft, world)),
    ...(p.extraWarnings ?? []),
  ]
  const subject = world.subject
  const appliesTo = p.appliesTo ?? { kind: "permanent" as const }
  const expiresAt =
    appliesTo.kind === "date"
      ? startOfDayInZone(addDays(appliesTo.date, 1), org.timezone)
      : new Date(now.getTime() + EXPIRES_DAYS * 86_400_000)
  const meta = { orgId: org.id, userId: null, threadId: null }
  const first = subject?.firstName ?? ""
  const why = await authorText(
    deps,
    null,
    meta,
    "proposal_reason",
    { text: p.why, firstName: first, ...(p.request ? { request: p.request } : {}) },
    60,
    null,
  )
  // Borrador de la nota al cliente: lo ve y lo edita el profesional; si aprueba sin nota, sale este.
  const noteBase =
    p.note ??
    (kind === "routine"
      ? `Hice un ajuste en tu rutina: ${p.title.charAt(0).toLowerCase()}${p.title.slice(1)}. Cualquier duda me escribes.`
      : `Hice un ajuste en tu plan de alimentación: ${p.title.charAt(0).toLowerCase()}${p.title.slice(1)}. Cualquier duda me escribes.`)
  const note =
    p.clientNote ??
    (
      await authorText(
        deps,
        null,
        meta,
        "proposal_note",
        {
          text: first ? `Hola ${first}, ${noteBase.charAt(0).toLowerCase()}${noteBase.slice(1)}` : noteBase,
          firstName: first,
        },
        70,
        null,
      )
    ).text
  const [row] = await deps.db
    .insert(proposals)
    .values({
      orgId: org.id,
      clientId: p.clientId,
      kind: p.kind,
      source: p.source,
      status: p.status ?? "pending",
      priority: p.priority ?? (warnings.some((w) => w.severity === "block") ? "risk" : "normal"),
      rule: p.rule,
      target: p.target,
      dedupeKey,
      title: p.title,
      reason: p.reason,
      why: why.text,
      writtenBy: why.writtenBy,
      evidence: p.evidence,
      planKind: kind,
      planId: p.base.ref.id,
      planVersion: p.base.ref.version,
      scope: p.scope ?? {},
      before: p.base.draft,
      after: p.after,
      changes,
      appliesTo,
      warnings,
      clientNote: note,
      requestId: p.requestId ?? null,
      followUpAt: p.followUpAt ?? null,
      expiresAt,
    })
    .onConflictDoNothing()
    .returning()
  if (!row) return null
  if (row.status === "pending") await announceProposal(deps, org, row)
  return row
}

async function clientRow(deps: Deps, orgId: string, clientId: string) {
  const [c] = await deps.db
    .select({ client: clients, name: user.name })
    .from(clients)
    .innerJoin(user, eq(user.id, clients.userId))
    .where(and(eq(clients.orgId, orgId), eq(clients.userId, clientId)))
  return c ?? null
}

/** Avisa al equipo del cliente: aviso `proposal_created` y evento `inbox`. Nunca al cliente (D1). */
async function announceProposal(deps: Deps, org: OrgRow, row: ProposalRow) {
  const c = await clientRow(deps, org.id, row.clientId)
  if (!c) return
  const staff = await staffOfClient(deps.db, org.id, c.client)
  const first = c.name.split(" ")[0]
  if (row.source !== "client")
    deps.notifier.emit({
      userIds: staff,
      orgId: org.id,
      kind: "proposal_created",
      category: "plan",
      title: `Propuesta para ${first}`,
      body: `${row.title}. ${row.reason}`,
      data: { clientId: row.clientId, proposalId: row.id },
    })
  publishInbox(deps, staff, ["proposals"])
}

export function publishInbox(deps: Deps, userIds: string[], changed: InboxPart[]) {
  for (const id of new Set(userIds)) deps.realtime.publishUser(id, { type: "inbox", changed })
}

export async function inboxChangedFor(deps: Deps, orgId: string, clientId: string, changed: InboxPart[]) {
  const c = await clientRow(deps, orgId, clientId)
  if (c) publishInbox(deps, await staffOfClient(deps.db, orgId, c.client), changed)
}

// ─── Salida ─────────────────────────────────────────────────────────────────────────────────────

export async function proposalsOut(deps: Deps, tz: string, rows: ProposalRow[]): Promise<Proposal[]> {
  if (!rows.length) return []
  const names = await people(
    deps,
    rows.flatMap((r) => [r.clientId, r.decidedBy]),
  )
  const reqIds = rows.map((r) => r.requestId).filter((x): x is string => !!x)
  const reqs = reqIds.length
    ? await deps.db.select().from(changeRequests).where(inArray(changeRequests.id, reqIds))
    : []
  return rows.map((r) => {
    const client = names.get(r.clientId)
    const req = reqs.find((x) => x.id === r.requestId)
    return {
      id: r.id,
      client: { id: r.clientId, name: client?.name ?? "Cuenta eliminada", image: client?.image ?? null },
      kind: r.kind,
      source: r.source,
      status: r.status,
      priority: r.priority,
      title: r.title,
      reason: r.reason,
      why: r.why,
      evidence: r.evidence as Evidence[],
      plan: {
        kind: r.planKind,
        id: r.planId,
        version: r.planVersion,
        name: (r.before as DraftContent).name,
        scope: r.scope,
      },
      changes: r.changes as RowChange[],
      appliesTo: r.appliesTo,
      warnings: r.warnings as SafetyWarning[],
      clientNote: r.clientNote,
      request: req ? { kind: req.kind, text: req.text, createdAt: isoInZone(req.createdAt, tz) } : null,
      threadId: r.threadId,
      followUpAt: r.followUpAt,
      createdAt: isoInZone(r.createdAt, tz),
      expiresAt: isoInZone(r.expiresAt, tz),
      decidedBy: r.decidedBy ? { id: r.decidedBy, name: names.get(r.decidedBy)?.name ?? "Cuenta eliminada" } : null,
      decidedAt: r.decidedAt ? isoInZone(r.decidedAt, tz) : null,
    }
  })
}

/** Orden del mazo: riesgo → cliente esperando → la más antigua primero. */
export function deckOrder(a: ProposalRow, b: ProposalRow) {
  const rank = { risk: 0, client_waiting: 1, normal: 2 } as const
  return rank[a.priority] - rank[b.priority] || a.createdAt.getTime() - b.createdAt.getTime()
}

// ─── Decidir ────────────────────────────────────────────────────────────────────────────────────

type Decider = { id: string; name: string }

const DECIDED = new Set(["approved", "edited_approved", "auto_applied"])

/** Filas del día con ids `ovr_<rowId>` (el historial guarda ese id; la columna no tiene clave foránea). */
export function overrideRows(after: RoutineDraft, dayId: string): RoutineRow[] {
  const day = after.days.find((d) => d.key === dayId)
  return (day?.rows ?? []).map((r) => ({ ...r, rowId: r.rowId.startsWith("ovr_") ? r.rowId : `ovr_${r.rowId}` }))
}

type Tx = Parameters<Parameters<Deps["db"]["transaction"]>[0]>[0]

/** Deja (o reemplaza) el cambio «solo por hoy» de la fecha de la propuesta con las filas de `after`. */
export async function writeOverride(tx: Tx, row: ProposalRow, after: RoutineDraft, now: Date) {
  const appliesTo = row.appliesTo
  const dayId = row.scope.dayId
  if (appliesTo.kind !== "date" || row.planKind !== "routine" || !dayId)
    throw new Error("Un cambio de un día es sobre un día de la rutina")
  const values = {
    orgId: row.orgId,
    clientId: row.clientId,
    date: appliesTo.date,
    routineDayId: dayId,
    rows: overrideRows(after, dayId),
    proposalId: row.id,
    label: row.title,
  }
  await tx
    .insert(planOverrides)
    .values(values)
    .onConflictDoUpdate({
      target: [planOverrides.orgId, planOverrides.clientId, planOverrides.date],
      set: { routineDayId: dayId, rows: values.rows, proposalId: row.id, label: row.title, createdAt: now },
    })
}

/**
 * Aprueba (o aplica sola, D6) una propuesta pendiente. Idempotente: una ya aprobada devuelve lo mismo.
 * 409 EXPIRED / SUPERSEDED / SAFETY_BLOCK / NOT_PENDING.
 */
export async function approveProposal(
  deps: Deps,
  org: OrgRow,
  row: ProposalRow,
  by: Decider,
  opts: { clientNote?: string; auto?: boolean } = {},
) {
  if (DECIDED.has(row.status)) return { proposal: row, plan: await planOut(deps, row.planKind, row.planId) }
  if (row.status === "superseded")
    throw new HttpError("conflict", "El plan cambió desde que se armó esta propuesta.", { reason: "SUPERSEDED" })
  if (row.status !== "pending")
    throw new HttpError("conflict", "Esta propuesta ya se decidió.", { reason: "NOT_PENDING", status: row.status })
  const now = deps.now()
  if (row.expiresAt <= now) {
    await deps.db.update(proposals).set({ status: "expired" }).where(eq(proposals.id, row.id))
    throw new HttpError("conflict", "Esta propuesta venció.", { reason: "EXPIRED" })
  }
  if (row.kind === "review_inherited_plan") return approveInherited(deps, org, row, by, now)
  const appliesTo = row.appliesTo
  const after = row.after as DraftContent
  const ref: PlanRef = { kind: row.planKind, id: row.planId, version: row.planVersion, name: after.name }
  // Base de versión (§6.2): si alguien cambió el plan, la propuesta queda superada y el vigilante la recalcula.
  const state = await planState(deps.db, row.planKind, row.planId)
  const currentVersion = state?.version ?? null
  if (!state?.active || currentVersion !== row.planVersion) {
    await deps.db.update(proposals).set({ status: "superseded" }).where(eq(proposals.id, row.id))
    throw new HttpError("conflict", "El plan cambió desde que se armó esta propuesta.", {
      reason: "SUPERSEDED",
      current: currentVersion,
    })
  }
  const world = await planWorld(deps, org, row.planKind, row.clientId, null)
  const pending = pendingWarnings(evaluate(row.planKind, after, world), [])
  if (pending.blocks.length)
    throw new HttpError("conflict", "La ficha de hoy no permite este cambio.", {
      reason: "SAFETY_BLOCK",
      warnings: pending.blocks,
    })
  const note = opts.clientNote ?? row.clientNote
  const status = opts.auto ? ("auto_applied" as const) : ("approved" as const)
  const decided = await deps.db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(proposals)
      .set({ status, decidedBy: by.id, decidedAt: now, clientNote: note })
      .where(and(eq(proposals.id, row.id), eq(proposals.status, "pending")))
      .returning()
    if (!claimed) return null
    if (appliesTo.kind === "date") {
      await writeOverride(tx, row, after as RoutineDraft, now)
    } else {
      await applyInPlace(tx, ref, after, { approvedBy: by.id, approvedAt: now })
    }
    if (row.requestId)
      await tx
        .update(changeRequests)
        .set({ status: "approved", decidedBy: by.id, decisionNote: note, decidedAt: now })
        .where(eq(changeRequests.id, row.requestId))
    return claimed
  })
  const [fresh] = await deps.db.select().from(proposals).where(eq(proposals.id, row.id))
  const proposal = fresh ?? row
  if (decided) await afterDecision(deps, org, proposal, by, note, { auto: opts.auto })
  return { proposal, plan: await planOut(deps, row.planKind, row.planId) }
}

/**
 * «Revisa el plan que trae» (§9.5): aprobar solo marca el plan como revisado por el profesional. No sube la versión
 * ni avisa al cliente (su plan no cambió); si el profesional quiere cambiar algo, lo edita aparte.
 */
async function approveInherited(deps: Deps, org: OrgRow, row: ProposalRow, by: Decider, now: Date) {
  const t = row.planKind === "routine" ? routines : diets
  await deps.db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(proposals)
      .set({ status: "approved", decidedBy: by.id, decidedAt: now })
      .where(and(eq(proposals.id, row.id), eq(proposals.status, "pending")))
      .returning({ id: proposals.id })
    if (!claimed) return
    await tx.update(t).set({ approvedBy: by.id, approvedAt: now }).where(eq(t.id, row.planId))
  })
  const [fresh] = await deps.db.select().from(proposals).where(eq(proposals.id, row.id))
  await inboxChangedFor(deps, org.id, row.clientId, ["proposals"])
  return { proposal: fresh ?? row, plan: await planOut(deps, row.planKind, row.planId) }
}

export async function afterDecision(
  deps: Deps,
  org: OrgRow,
  row: ProposalRow,
  by: Decider,
  note: string | null,
  opts: { auto?: boolean } = {},
) {
  const first = by.name.split(" ")[0]
  if (row.requestId)
    deps.notifier.emit({
      userIds: [row.clientId],
      orgId: org.id,
      kind: "change_request_decided",
      category: "plan",
      // D6: aplicado solo, sin que nadie lo decida; no se le atribuye a una persona.
      title: opts.auto ? "Tu día ya tiene el cambio" : `${first} aprobó tu cambio`,
      body: note || "Tu plan de hoy ya tiene el cambio.",
      data: { requestId: row.requestId, status: "approved" },
    })
  else
    deps.notifier.emit({
      userIds: [row.clientId],
      orgId: org.id,
      kind: row.planKind === "routine" ? "routine_assigned" : "diet_assigned",
      category: "plan",
      title: row.planKind === "routine" ? "Tu rutina tiene cambios" : "Tu plan de alimentación tiene cambios",
      body: note || `${first} ajustó tu plan.`,
      data: { clientId: row.clientId, [row.planKind === "routine" ? "routineId" : "dietId"]: row.planId },
    })
  await inboxChangedFor(deps, org.id, row.clientId, ["proposals"])
}

export async function discardProposal(
  deps: Deps,
  org: OrgRow,
  row: ProposalRow,
  by: Decider,
  input: { reason: "no_aplica" | "ya_lo_hice" | "otro"; note?: string },
) {
  if (row.status === "discarded") return row
  // Una con señal de alarma (`blocked_risk`) no se aprueba, pero el profesional la cierra con una nota.
  if (row.status !== "pending" && row.status !== "blocked_risk")
    throw new HttpError("conflict", "Esta propuesta ya se decidió.", { reason: "NOT_PENDING", status: row.status })
  const now = deps.now()
  const [done] = await deps.db
    .update(proposals)
    .set({
      status: "discarded",
      discardReason: input.reason,
      discardNote: input.note ?? null,
      decidedBy: by.id,
      decidedAt: now,
    })
    .where(and(eq(proposals.id, row.id), inArray(proposals.status, ["pending", "blocked_risk"])))
    .returning()
  if (!done) return (await deps.db.select().from(proposals).where(eq(proposals.id, row.id)))[0] ?? row
  if (row.requestId) {
    await deps.db
      .update(changeRequests)
      .set({ status: "rejected", decidedBy: by.id, decisionNote: input.note ?? null, decidedAt: now })
      .where(eq(changeRequests.id, row.requestId))
    deps.notifier.emit({
      userIds: [row.clientId],
      orgId: org.id,
      kind: "change_request_decided",
      category: "plan",
      title: `${by.name.split(" ")[0]} revisó tu pedido`,
      body: input.note || (row.status === "blocked_risk" ? "Te escribo por el chat." : "Hoy sigue tu plan normal."),
      data: { requestId: row.requestId, status: "rejected" },
    })
  }
  await inboxChangedFor(deps, org.id, row.clientId, ["proposals"])
  return done
}

/**
 * Vencimientos (lo corre el vigilante): propuestas pendientes pasadas de fecha → `expired`; sus pedidos de cambio
 * → `expired` y el cliente recibe «Hoy sigue tu plan normal».
 */
export async function expireDue(deps: Deps): Promise<number> {
  const now = deps.now()
  const due = await deps.db
    .update(proposals)
    .set({ status: "expired" })
    .where(and(eq(proposals.status, "pending"), lt(proposals.expiresAt, now)))
    .returning()
  // Las señales del entrenador IA sin articulación (alarma, embarazo, pérdida rápida) vencen solas (§8.4).
  await deps.db
    .update(proposals)
    .set({ status: "expired" })
    .where(and(eq(proposals.status, "blocked_risk"), eq(proposals.source, "coach"), lt(proposals.expiresAt, now)))
  const reqIds = due.map((d) => d.requestId).filter((x): x is string => !!x)
  // Los pedidos con alarma no reciben «Hoy sigue tu plan normal»: los resuelve el profesional en persona.
  const alarmed = new Set(
    (await deps.db.select({ id: proposals.requestId }).from(proposals).where(eq(proposals.status, "blocked_risk")))
      .map((x) => x.id)
      .filter((x): x is string => !!x),
  )
  // Pedidos sin propuesta (se cayó al prepararla) que ya pasaron su día.
  const stale = await deps.db
    .select()
    .from(changeRequests)
    .where(inArray(changeRequests.status, ["preparing", "waiting"]))
  const orgsById = new Map<string, OrgRow>()
  for (const r of stale) {
    const org = orgsById.get(r.orgId) ?? (await orgRow(deps, r.orgId))
    orgsById.set(r.orgId, org)
    if (reqIds.includes(r.id) || todayInZone(org.timezone, now) > r.date) {
      const [done] = await deps.db
        .update(changeRequests)
        .set({ status: "expired", decidedAt: now })
        .where(and(eq(changeRequests.id, r.id), inArray(changeRequests.status, ["preparing", "waiting"])))
        .returning()
      if (done && !alarmed.has(r.id))
        deps.notifier.emit({
          userIds: [r.clientId],
          orgId: r.orgId,
          kind: "change_request_decided",
          category: "plan",
          title: "Tu pedido no alcanzó a revisarse",
          body: "Hoy sigue tu plan normal.",
          data: { requestId: r.id, status: "expired" },
        })
    }
  }
  for (const d of due) await inboxChangedFor(deps, d.orgId, d.clientId, ["proposals"])
  return due.length
}
