// Contratar a un profesional desde el catálogo y el traspaso de datos (docs/API-IA.md §9.3–9.5, D10).
import {
  changeRequests,
  checkins,
  clientActiveMonth,
  clients,
  diets,
  files,
  foodLogs,
  foodPhotos,
  hireRequests,
  isoInZone,
  memberships,
  monthInZone,
  orgs,
  planOverrides,
  proposals,
  riskSignals,
  routines,
  todayInZone,
  user,
  workoutSets,
  workouts,
} from "@easygym/db"
import type { DietDraft, HireRequest, PlanRef, RoutineDraft, SafetyWarning } from "@easygym/shared/api-ia-types"
import { and, desc, eq, gte, inArray, isNull, lte } from "drizzle-orm"
import { uuidv7 } from "uuidv7"
import type { Deps } from "../deps"
import type { OrgRow } from "../lib/context"
import { forbidden, HttpError, notFound } from "../lib/http"
import { evaluate, planWorld } from "./ai-threads"
import { recordAssignment } from "./assignments"
import { loadClientStats, workoutCompliance } from "./clients"
import { planDraftOf, supersedePending } from "./plan-draft"
import { insertDiet, insertRoutine } from "./plan-insert"
import { canHireInto, initialsOf, type ProProfileRow, staffDisciplines, staffOrgsOf } from "./pro-profiles"
import { getProfile, riskOut } from "./profile"
import { inboxChangedFor, publishInbox } from "./proposals"

type Tx = Parameters<Parameters<Deps["db"]["transaction"]>[0]>[0]
type HireRow = typeof hireRequests.$inferSelect

export const HIRE_TTL_DAYS = 7
/** La propuesta «Revisa el plan que trae…» espera más que una de ajuste: es el primer trabajo con el cliente. */
const INHERITED_TTL_DAYS = 30
const DAY_MS = 86_400_000

/** El espacio `personal` de una persona (usuario directo), si lo tiene. */
export async function personalOrgOf(db: Deps["db"] | Tx, userId: string): Promise<OrgRow | null> {
  const [row] = await db
    .select({ org: orgs })
    .from(memberships)
    .innerJoin(orgs, eq(orgs.id, memberships.orgId))
    .where(and(eq(memberships.userId, userId), eq(orgs.kind, "personal")))
  return row?.org ?? null
}

// ─── Salida ────────────────────────────────────────────────────────────────────────────────────

export async function hireRequestsOut(deps: Deps, rows: HireRow[], tz: string): Promise<HireRequest[]> {
  if (!rows.length) return []
  const ids = [...new Set(rows.flatMap((r) => [r.fromUserId, r.toUserId]))]
  const people = await deps.db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ids))
  const names = new Map(people.map((p) => [p.id, p.name]))
  const personalIds = [...new Set(rows.map((r) => r.personalOrgId).filter((x): x is string => !!x))]
  const personal = personalIds.length
    ? await deps.db.select({ id: orgs.id, district: orgs.district }).from(orgs).where(inArray(orgs.id, personalIds))
    : []
  const districts = new Map(personal.map((o) => [o.id, o.district]))
  return rows.map((r) => {
    const fromName = names.get(r.fromUserId) ?? "Cliente"
    const searched = r.searchedFor ?? null
    return {
      id: r.id,
      from: {
        id: r.fromUserId,
        name: fromName,
        initials: initialsOf(fromName),
        district: searched?.district ?? (r.personalOrgId ? (districts.get(r.personalOrgId) ?? null) : null),
      },
      to: { userId: r.toUserId, name: names.get(r.toUserId) ?? "" },
      status: r.status,
      message: r.message,
      shareHistory: r.shareHistory,
      snapshot: r.snapshot as HireRequest["snapshot"],
      searchedFor: searched,
      aiRecommended: r.aiRecommended,
      createdAt: isoInZone(r.createdAt, tz),
      expiresAt: isoInZone(r.expiresAt, tz),
      decidedAt: r.decidedAt ? isoInZone(r.decidedAt, tz) : null,
      rejectReason: r.rejectReason,
    }
  })
}

// ─── Pedir ─────────────────────────────────────────────────────────────────────────────────────

/**
 * Lo que ve el profesional al decidir. La ficha y las señales de riesgo son de la persona y van siempre (†);
 * sesiones, cumplimiento y plan solo si comparte su historial.
 */
async function snapshotOf(deps: Deps, personal: OrgRow, userId: string, shareHistory: boolean) {
  const profile = await getProfile(deps.db, userId, personal.timezone)
  const open = await deps.db
    .select()
    .from(riskSignals)
    .where(and(eq(riskSignals.userId, userId), isNull(riskSignals.closedAt)))
    .orderBy(desc(riskSignals.openedAt))
  const riskSignalsOut = open.map((r) => riskOut(r, new Map(), personal.timezone))
  if (!shareHistory) return { profile, riskSignals: riskSignalsOut, sessions: 0, compliancePct: null, plan: [] }
  const done = await deps.db
    .select({ id: workouts.id })
    .from(workouts)
    .where(and(eq(workouts.orgId, personal.id), eq(workouts.clientId, userId)))
  const stats = (await loadClientStats(deps, personal, [userId])).get(userId)
  const plan: PlanRef[] = []
  for (const kind of ["routine", "diet"] as const) {
    const t = kind === "routine" ? routines : diets
    const [row] = await deps.db
      .select({ id: t.id, version: t.version, name: t.name })
      .from(t)
      .where(and(eq(t.orgId, personal.id), eq(t.clientId, userId), eq(t.active, true), eq(t.isTemplate, false)))
    if (row) plan.push({ kind, ...row })
  }
  return {
    profile,
    riskSignals: riskSignalsOut,
    sessions: done.length,
    compliancePct: stats ? workoutCompliance(stats) : null,
    plan,
  }
}

export type HireInput = {
  message: string
  shareHistory: boolean
  searchedFor?: { goal?: string; joint?: string; district?: string } | null
  aiRecommended?: boolean
}

export async function createHireRequest(
  deps: Deps,
  from: { id: string; name: string },
  pro: ProProfileRow,
  input: HireInput,
) {
  if (pro.userId === from.id) throw forbidden("No puedes contratarte a ti mismo.")
  if (!pro.visible || !pro.acceptsClients || !pro.hireOrgId)
    throw new HttpError("conflict", "Este profesional no está recibiendo clientes ahora.", { reason: "NOT_ACCEPTING" })
  const target = (await staffOrgsOf(deps, pro.userId)).find((o) => o.org.id === pro.hireOrgId)
  if (!canHireInto(target))
    throw new HttpError("conflict", "Este profesional no está recibiendo clientes ahora.", { reason: "NOT_ACCEPTING" })
  const personal = await personalOrgOf(deps.db, from.id)
  if (!personal) throw forbidden("Para contratar desde el catálogo necesitas tu espacio propio en la app.")
  const [already] = await deps.db
    .select({ role: memberships.role, status: clients.status })
    .from(memberships)
    .leftJoin(clients, and(eq(clients.orgId, memberships.orgId), eq(clients.userId, memberships.userId)))
    .where(and(eq(memberships.orgId, pro.hireOrgId), eq(memberships.userId, from.id)))
  if (already && (already.role !== "client" || already.status === "active"))
    throw new HttpError("conflict", "Ya estás en ese espacio.", { reason: "ALREADY_MEMBER" })
  const now = deps.now()
  const snapshot = await snapshotOf(deps, personal, from.id, input.shareHistory)
  try {
    const [row] = await deps.db
      .insert(hireRequests)
      .values({
        fromUserId: from.id,
        toUserId: pro.userId,
        hireOrgId: pro.hireOrgId,
        personalOrgId: personal.id,
        message: input.message,
        shareHistory: input.shareHistory,
        snapshot,
        searchedFor: input.searchedFor ?? null,
        aiRecommended: input.aiRecommended ?? false,
        expiresAt: new Date(now.getTime() + HIRE_TTL_DAYS * DAY_MS),
        createdAt: now,
      })
      .returning()
    const created = row as HireRow
    deps.notifier.emit({
      userIds: [pro.userId],
      orgId: pro.hireOrgId,
      kind: "hire_request",
      category: "messages",
      title: `${from.name.split(" ")[0]} quiere entrenar contigo`,
      body: input.message.trim() ? input.message.trim().slice(0, 140) : "Te encontró en el catálogo de Rutina Club.",
      data: { hireRequestId: created.id },
    })
    publishInbox(deps, [pro.userId], ["hireRequests"])
    return created
  } catch (err) {
    if (isUniqueViolation(err))
      throw new HttpError("conflict", "Ya tienes una solicitud pendiente. Cancélala para pedir a otra persona.", {
        reason: "PENDING_EXISTS",
      })
    throw err
  }
}

function isUniqueViolation(err: unknown): boolean {
  let e: unknown = err
  for (let i = 0; i < 4 && e; i++) {
    const x = e as { code?: string; cause?: unknown; message?: string }
    if (x.code === "23505" || /duplicate key|unique constraint/i.test(x.message ?? "")) return true
    e = x.cause
  }
  return false
}

export async function cancelHireRequest(deps: Deps, userId: string, id: string) {
  const [row] = await deps.db.select().from(hireRequests).where(eq(hireRequests.id, id))
  if (!row || row.fromUserId !== userId) throw notFound("No encontramos esa solicitud.")
  if (row.status === "canceled") return row
  const [done] = await deps.db
    .update(hireRequests)
    .set({ status: "canceled", decidedAt: deps.now() })
    .where(and(eq(hireRequests.id, id), eq(hireRequests.status, "pending")))
    .returning()
  if (!done)
    throw new HttpError("conflict", "Esa solicitud ya se decidió.", { reason: "NOT_PENDING", status: row.status })
  publishInbox(deps, [row.toUserId], ["hireRequests"])
  return done
}

/** Vencen a los 7 días (lo corre el job de cada 10 minutos). */
export async function expireHireRequests(deps: Deps): Promise<number> {
  const done = await deps.db
    .update(hireRequests)
    .set({ status: "expired" })
    .where(and(eq(hireRequests.status, "pending"), lte(hireRequests.expiresAt, deps.now())))
    .returning({ id: hireRequests.id })
  return done.length
}

// ─── Decidir ───────────────────────────────────────────────────────────────────────────────────

/** Quién ve una solicitud en el espacio: la persona a quien va, y el owner o admin de ese espacio. */
export function canSeeHire(row: HireRow, viewer: { userId: string; orgId: string; role: string }): boolean {
  if (row.hireOrgId !== viewer.orgId) return false
  return row.toUserId === viewer.userId || viewer.role === "owner" || viewer.role === "admin"
}

async function pendingForDecision(deps: Deps, org: OrgRow, by: { id: string }, id: string) {
  const [row] = await deps.db.select().from(hireRequests).where(eq(hireRequests.id, id))
  if (!row || row.hireOrgId !== org.id) throw notFound("No encontramos esa solicitud.")
  if (row.toUserId !== by.id) throw forbidden("Solo la persona a quien va la solicitud puede decidirla.")
  return row
}

export async function rejectHireRequest(
  deps: Deps,
  org: OrgRow,
  by: { id: string; name: string },
  id: string,
  reason: string | null,
) {
  const row = await pendingForDecision(deps, org, by, id)
  if (row.status === "rejected") return row
  const now = deps.now()
  const [done] = await deps.db
    .update(hireRequests)
    .set({ status: "rejected", decidedAt: now, decidedBy: by.id, rejectReason: reason })
    .where(and(eq(hireRequests.id, id), eq(hireRequests.status, "pending")))
    .returning()
  if (!done)
    throw new HttpError("conflict", "Esa solicitud ya se decidió.", { reason: "NOT_PENDING", status: row.status })
  deps.notifier.emit({
    userIds: [row.fromUserId],
    orgId: row.personalOrgId,
    kind: "hire_decided",
    category: "messages",
    title: `${by.name.split(" ")[0]} no puede tomarte ahora`,
    body: reason?.trim() || "Busca a otra persona en el catálogo; tu plan sigue igual.",
    data: { hireRequestId: row.id, status: "rejected" },
  })
  publishInbox(deps, [row.toUserId], ["hireRequests"])
  return done
}

/**
 * Acepta y hace el traspaso en una sola transacción (§9.5). La solicitud se reclama con
 * `UPDATE … WHERE status = 'pending'`: dos aceptaciones a la vez no traspasan dos veces.
 */
export async function acceptHireRequest(deps: Deps, org: OrgRow, by: { id: string; name: string }, id: string) {
  const row = await pendingForDecision(deps, org, by, id)
  if (row.status !== "pending")
    throw new HttpError("conflict", "Esa solicitud ya se decidió.", { reason: "NOT_PENDING", status: row.status })
  const now = deps.now()
  if (row.expiresAt <= now) {
    await deps.db.update(hireRequests).set({ status: "expired" }).where(eq(hireRequests.id, id))
    throw new HttpError("conflict", "Esa solicitud venció.", { reason: "EXPIRED" })
  }
  const mine = (await staffOrgsOf(deps, by.id)).find((o) => o.org.id === org.id)
  if (!mine || !canHireInto(mine))
    throw new HttpError("conflict", "Este espacio ya no puede recibir clientes del catálogo.", {
      reason: "NOT_ACCEPTING",
    })
  const disciplines = staffDisciplines(mine.role, mine.disciplines)
  const personal = row.personalOrgId ? await personalOrgOf(deps.db, row.fromUserId) : null
  const inherited = await deps.db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(hireRequests)
      .set({ status: "accepted", decidedAt: now, decidedBy: by.id })
      .where(and(eq(hireRequests.id, id), eq(hireRequests.status, "pending")))
      .returning()
    if (!claimed) throw new HttpError("conflict", "Esa solicitud ya se decidió.", { reason: "NOT_PENDING" })
    return handover(tx, {
      dest: org,
      personal,
      clientId: row.fromUserId,
      proId: by.id,
      disciplines,
      shareHistory: row.shareHistory,
      now,
    })
  })
  for (const key of inherited.deletedKeys) await deps.storage.delete(key).catch(() => {})
  const [first] = (await deps.db.select({ name: user.name }).from(user).where(eq(user.id, row.fromUserId))).map(
    (u) => u.name.split(" ")[0],
  )
  deps.notifier.emit({
    userIds: [row.fromUserId],
    orgId: org.id,
    kind: "hire_decided",
    category: "messages",
    title: `${by.name.split(" ")[0]} aceptó entrenarte`,
    body: inherited.plans.length
      ? `Va a revisar el plan que traes, ${first}. Mientras tanto, sigue con él.`
      : "Ya puedes escribirle por el chat.",
    data: { hireRequestId: row.id, status: "accepted", orgId: org.id },
  })
  publishInbox(deps, [by.id], ["hireRequests", "proposals", "attention"])
  return { request: { ...row, status: "accepted" as const, decidedAt: now, decidedBy: by.id } }
}

export type HandoverInput = {
  dest: OrgRow
  personal: OrgRow | null
  clientId: string
  proId: string
  disciplines: ("training" | "nutrition")[]
  shareHistory: boolean
  now: Date
}

/**
 * El traspaso (§9.5) dentro de la transacción de quien acepta. Con `shareHistory: false` solo se hace lo marcado
 * con †: la membresía y el cliente en el destino, pausar el personal y quitar su mes en curso del cobro.
 */
export async function handover(tx: Tx, h: HandoverInput): Promise<{ plans: PlanRef[]; deletedKeys: string[] }> {
  const { dest, personal, clientId, now } = h
  // † Membresía y cliente en el destino (un cliente que vuelve reusa su fila).
  await tx
    .insert(memberships)
    .values({ orgId: dest.id, userId: clientId, role: "client" })
    .onConflictDoNothing({ target: [memberships.orgId, memberships.userId] })
  const assign = {
    trainerId: h.disciplines.includes("training") ? h.proId : null,
    nutritionistId: h.disciplines.includes("nutrition") ? h.proId : null,
  }
  const [existing] = await tx
    .select()
    .from(clients)
    .where(and(eq(clients.orgId, dest.id), eq(clients.userId, clientId)))
  const keepOther = {
    trainerId: assign.trainerId ?? existing?.trainerId ?? null,
    nutritionistId: assign.nutritionistId ?? existing?.nutritionistId ?? null,
  }
  await tx
    .insert(clients)
    .values({ orgId: dest.id, userId: clientId, status: "active", origin: "catalog", ...assign })
    .onConflictDoUpdate({
      target: [clients.orgId, clients.userId],
      set: { status: "active", endsAt: null, pausedAt: null, origin: "catalog", ...keepOther },
    })
  for (const d of h.disciplines) await recordAssignment(tx, dest.id, clientId, d, h.proId, now)

  const out = { plans: [] as PlanRef[], deletedKeys: [] as string[] }
  if (!personal) return out

  // † El espacio personal queda en pausa; su mes en curso sale del cobro (D4).
  await tx
    .update(clients)
    .set({ status: "inactive", pausedAt: now })
    .where(and(eq(clients.orgId, personal.id), eq(clients.userId, clientId)))
  await tx
    .delete(clientActiveMonth)
    .where(
      and(
        eq(clientActiveMonth.orgId, personal.id),
        eq(clientActiveMonth.clientUserId, clientId),
        eq(clientActiveMonth.month, monthInZone(now, personal.timezone)),
      ),
    )
  // Lo que esperaba decisión en el espacio personal ya no tiene quién la tome.
  await tx
    .update(proposals)
    .set({ status: "superseded" })
    .where(and(eq(proposals.orgId, personal.id), eq(proposals.clientId, clientId), eq(proposals.status, "pending")))
  await tx
    .update(changeRequests)
    .set({ status: "canceled", decidedAt: now })
    .where(
      and(
        eq(changeRequests.orgId, personal.id),
        eq(changeRequests.clientId, clientId),
        inArray(changeRequests.status, ["preparing", "waiting"]),
      ),
    )
  await tx
    .delete(planOverrides)
    .where(
      and(
        eq(planOverrides.orgId, personal.id),
        eq(planOverrides.clientId, clientId),
        gte(planOverrides.date, todayInZone(personal.timezone, now)),
      ),
    )
  if (!h.shareHistory) return out

  // Copias que vinieron de este mismo destino (al dejarlo antes): el original sigue allá, la copia se borra.
  const mine = (t: typeof workouts | typeof checkins | typeof foodLogs | typeof foodPhotos) =>
    and(eq(t.orgId, personal.id), eq(t.clientId, clientId))
  const copiedHere = (t: typeof workouts | typeof checkins | typeof foodLogs | typeof foodPhotos) =>
    and(mine(t), eq(t.copiedFromOrgId, dest.id))
  const copyCheckins = await tx.delete(checkins).where(copiedHere(checkins)).returning({ keys: checkins.photoKeys })
  const copyLogs = await tx.delete(foodLogs).where(copiedHere(foodLogs)).returning({ key: foodLogs.photoKey })
  const copyPhotos = await tx.delete(foodPhotos).where(copiedHere(foodPhotos)).returning({ key: foodPhotos.imageKey })
  await tx.delete(workouts).where(copiedHere(workouts))
  out.deletedKeys = [
    ...new Set([
      ...copyCheckins.flatMap((c) => c.keys),
      ...copyLogs.map((l) => l.key).filter((k): k is string => !!k),
      ...copyPhotos.map((p) => p.key),
    ]),
  ]
  if (out.deletedKeys.length) await tx.delete(files).where(inArray(files.key, out.deletedKeys))

  // Se mueven: entrenamientos (las series van con su entrenamiento), check-ins, comidas, fotos y sus archivos.
  await tx.update(workouts).set({ orgId: dest.id, copiedFromOrgId: null }).where(mine(workouts))
  await tx.update(checkins).set({ orgId: dest.id, copiedFromOrgId: null }).where(mine(checkins))
  await tx.update(foodLogs).set({ orgId: dest.id, copiedFromOrgId: null }).where(mine(foodLogs))
  await tx.update(foodPhotos).set({ orgId: dest.id, copiedFromOrgId: null }).where(mine(foodPhotos))
  await tx
    .update(files)
    .set({ orgId: dest.id })
    .where(
      and(
        eq(files.orgId, personal.id),
        eq(files.clientId, clientId),
        inArray(files.kind, ["checkin_photo", "food_photo"]),
      ),
    )

  // El plan vigente se mueve y el profesional lo revisa; el que tenía antes en el destino deja de estar vigente.
  for (const kind of ["routine", "diet"] as const) {
    const t = kind === "routine" ? routines : diets
    const [plan] = await tx
      .select()
      .from(t)
      .where(and(eq(t.orgId, personal.id), eq(t.clientId, clientId), eq(t.active, true), eq(t.isTemplate, false)))
    if (!plan) continue
    await tx
      .update(t)
      .set({ active: false })
      .where(and(eq(t.orgId, dest.id), eq(t.clientId, clientId), eq(t.active, true)))
    await supersedePending(tx, { orgId: dest.id, clientId, kind })
    await tx.update(t).set({ orgId: dest.id }).where(eq(t.id, plan.id))
    const ref: PlanRef = { kind, id: plan.id, version: plan.version, name: plan.name }
    const draft = await planDraftOf(tx, dest.id, ref)
    if (!draft) continue
    await tx.insert(proposals).values({
      orgId: dest.id,
      clientId,
      kind: "review_inherited_plan",
      source: "catalog",
      priority: "client_waiting",
      rule: "inherited_plan",
      target: plan.id,
      dedupeKey: `inherited:${plan.id}:${plan.version}`,
      title: kind === "routine" ? "Revisa la rutina que trae" : "Revisa el plan de alimentación que trae",
      reason:
        kind === "routine"
          ? `Viene con «${plan.name}», armada en su app. Sigue con ella hasta que la revises.`
          : `Viene con «${plan.name}», armado en su app. Sigue con él hasta que lo revises.`,
      why: "Llegó desde el catálogo y compartió su historial.",
      writtenBy: "plantilla",
      planKind: kind,
      planId: plan.id,
      planVersion: plan.version,
      before: draft.draft,
      after: draft.draft,
      changes: [],
      expiresAt: new Date(now.getTime() + INHERITED_TTL_DAYS * DAY_MS),
      createdAt: now,
    })
    out.plans.push(ref)
  }
  return out
}

// ─── Dejar al profesional ──────────────────────────────────────────────────────────────────────

type CopyPlan = { kind: "routine" | "diet"; draft: RoutineDraft | DietDraft; cut: number }

/**
 * La persona deja el espacio de su profesional (`POST /api/me/leave`). Allá queda como cliente inactivo con todo su
 * historial. Si tiene espacio personal, se reactiva y recibe una **copia** del historial (archivos duplicados) y
 * del plan vigente, revalidado como directo: se quitan las filas que el directo no puede tener.
 */
export async function leaveOrg(deps: Deps, userId: string, orgId: string) {
  const [org] = await deps.db.select().from(orgs).where(eq(orgs.id, orgId))
  if (!org || org.kind === "personal") throw notFound("No encontramos ese espacio.")
  const [row] = await deps.db
    .select()
    .from(clients)
    .where(and(eq(clients.orgId, orgId), eq(clients.userId, userId)))
  const [m] = await deps.db
    .select()
    .from(memberships)
    .where(and(eq(memberships.orgId, orgId), eq(memberships.userId, userId)))
  if (!row || !m || m.role !== "client") throw notFound("No encontramos ese espacio.")
  if (row.status !== "active")
    throw new HttpError("conflict", "Ya no estás activo en ese espacio.", { reason: "NOT_ACTIVE" })
  const now = deps.now()
  const personal = await personalOrgOf(deps.db, userId)

  // Fuera de la transacción: el plan revalidado y los archivos copiados (si algo falla, se borran los nuevos).
  const plans: CopyPlan[] = personal ? await plansForPersonal(deps, org, personal, userId) : []
  const copied = personal ? await copyFiles(deps, org, personal, userId) : new Map<string, string>()
  try {
    await deps.db.transaction(async (tx) => {
      await tx
        .update(clients)
        .set({ status: "inactive", pausedAt: now })
        .where(and(eq(clients.orgId, orgId), eq(clients.userId, userId)))
      for (const d of ["training", "nutrition"] as const) await recordAssignment(tx, orgId, userId, d, null, now)
      await tx
        .update(proposals)
        .set({ status: "superseded" })
        .where(and(eq(proposals.orgId, orgId), eq(proposals.clientId, userId), eq(proposals.status, "pending")))
      await tx
        .update(changeRequests)
        .set({ status: "canceled", decidedAt: now })
        .where(
          and(
            eq(changeRequests.orgId, orgId),
            eq(changeRequests.clientId, userId),
            inArray(changeRequests.status, ["preparing", "waiting"]),
          ),
        )
      if (!personal) return
      await tx
        .update(clients)
        .set({ status: "active", pausedAt: null, endsAt: null })
        .where(and(eq(clients.orgId, personal.id), eq(clients.userId, userId)))
      await copyHistory(tx, org, personal, userId, copied)
      for (const p of plans) {
        const meta = {
          orgId: personal.id,
          clientId: userId,
          startDate: todayInZone(personal.timezone, now),
          approvedBy: userId,
          approvedAt: now,
          threadId: null,
          draftVersionId: null,
          source: "manual" as const,
        }
        if (p.kind === "routine") await insertRoutine(tx, p.draft as RoutineDraft, meta)
        else await insertDiet(tx, p.draft as DietDraft, meta)
      }
    })
  } catch (err) {
    for (const key of copied.values()) await deps.storage.delete(key).catch(() => {})
    throw err
  }
  await inboxChangedFor(deps, orgId, userId, ["proposals", "attention"])
  return { personalOrgId: personal?.id ?? null, plans: plans.map((p) => ({ kind: p.kind, cutRows: p.cut })) }
}

/** El plan vigente del profesional, revalidado como directo en el espacio personal (§9.5). */
async function plansForPersonal(deps: Deps, from: OrgRow, personal: OrgRow, userId: string): Promise<CopyPlan[]> {
  const out: CopyPlan[] = []
  for (const kind of ["routine", "diet"] as const) {
    const t = kind === "routine" ? routines : diets
    const [plan] = await deps.db
      .select({ id: t.id, version: t.version, name: t.name })
      .from(t)
      .where(and(eq(t.orgId, from.id), eq(t.clientId, userId), eq(t.active, true), eq(t.isTemplate, false)))
    if (!plan) continue
    const got = await planDraftOf(deps.db, from.id, { kind, id: plan.id })
    if (!got) continue
    const world = await planWorld(deps, personal, kind, userId, null, "directo")
    let draft = got.draft as RoutineDraft | DietDraft
    let cut = 0
    for (let pass = 0; pass < 3; pass++) {
      const blocks = evaluate(kind, draft, world).filter((w: SafetyWarning) => w.severity === "block")
      if (!blocks.length) break
      if (blocks.some((w) => !w.rowId)) {
        draft = null as unknown as RoutineDraft
        break
      }
      const bad = new Set(blocks.map((w) => w.rowId as string))
      const r = cutRows(kind, draft, bad)
      draft = r.draft
      cut += r.cut
    }
    if (draft && !isEmpty(kind, draft)) out.push({ kind, draft, cut })
  }
  return out
}

function cutRows(kind: "routine" | "diet", d: RoutineDraft | DietDraft, bad: Set<string>) {
  let cut = 0
  if (kind === "routine") {
    const r = d as RoutineDraft
    const days = r.days.map((day) => {
      const rows = day.rows.filter((x) => !bad.has(x.rowId))
      cut += day.rows.length - rows.length
      return { ...day, rows }
    })
    return { draft: { ...r, days: days.filter((day) => day.rows.length) }, cut }
  }
  const t = d as DietDraft
  const meals = t.meals.map((meal) => {
    const items = meal.items.filter((x) => !bad.has(x.rowId))
    cut += meal.items.length - items.length
    return { ...meal, items }
  })
  return { draft: { ...t, meals: meals.filter((meal) => meal.items.length) }, cut }
}

const isEmpty = (kind: "routine" | "diet", d: RoutineDraft | DietDraft) =>
  kind === "routine" ? !(d as RoutineDraft).days.length : !(d as DietDraft).meals.length

/** Duplica en el almacenamiento las fotos de check-ins y comidas: clave vieja → clave nueva. */
async function copyFiles(deps: Deps, from: OrgRow, personal: OrgRow, userId: string) {
  const rows = await deps.db
    .select()
    .from(files)
    .where(
      and(eq(files.orgId, from.id), eq(files.clientId, userId), inArray(files.kind, ["checkin_photo", "food_photo"])),
    )
  const map = new Map<string, string>()
  try {
    for (const f of rows) {
      const data = await deps.storage.get(f.key)
      if (!data) continue
      const folder = f.kind === "checkin_photo" ? "checkins" : "food-photos"
      const key = `${folder}/${personal.id}/${userId}/${uuidv7()}.jpg`
      await deps.storage.put(key, data, f.contentType)
      map.set(f.key, key)
    }
  } catch (err) {
    for (const key of map.values()) await deps.storage.delete(key).catch(() => {})
    throw err
  }
  return map
}

/** Copia (no mueve) el historial del espacio del profesional al personal, marcando de dónde vino. */
async function copyHistory(tx: Tx, from: OrgRow, personal: OrgRow, userId: string, keys: Map<string, string>) {
  const fileRows = keys.size
    ? await tx
        .select()
        .from(files)
        .where(inArray(files.key, [...keys.keys()]))
    : []
  if (fileRows.length)
    await tx.insert(files).values(
      fileRows.map((f) => ({
        key: keys.get(f.key) as string,
        orgId: personal.id,
        clientId: userId,
        kind: f.kind,
        contentType: f.contentType,
        size: f.size,
        createdAt: f.createdAt,
      })),
    )
  const swap = (k: string | null) => (k ? (keys.get(k) ?? null) : null)
  const origin = { orgId: personal.id, copiedFromOrgId: from.id }
  const ws = await tx
    .select()
    .from(workouts)
    .where(and(eq(workouts.orgId, from.id), eq(workouts.clientId, userId)))
  if (ws.length) {
    const ids = new Map(ws.map((w) => [w.id, uuidv7()]))
    await tx.insert(workouts).values(ws.map((w) => ({ ...w, ...origin, id: ids.get(w.id) as string })))
    const sets = await tx
      .select()
      .from(workoutSets)
      .where(inArray(workoutSets.workoutId, [...ids.keys()]))
    if (sets.length)
      await tx
        .insert(workoutSets)
        .values(sets.map((s) => ({ ...s, id: uuidv7(), workoutId: ids.get(s.workoutId) as string })))
  }
  const cs = await tx
    .select()
    .from(checkins)
    .where(and(eq(checkins.orgId, from.id), eq(checkins.clientId, userId)))
  if (cs.length)
    await tx.insert(checkins).values(
      cs.map((c) => ({
        ...c,
        ...origin,
        id: uuidv7(),
        photoKeys: c.photoKeys.map(swap).filter((k): k is string => !!k),
      })),
    )
  const ls = await tx
    .select()
    .from(foodLogs)
    .where(and(eq(foodLogs.orgId, from.id), eq(foodLogs.clientId, userId)))
  const logIds = new Map(ls.map((l) => [l.id, uuidv7()]))
  if (ls.length)
    await tx
      .insert(foodLogs)
      .values(ls.map((l) => ({ ...l, ...origin, id: logIds.get(l.id) as string, photoKey: swap(l.photoKey) })))
  const ps = await tx
    .select()
    .from(foodPhotos)
    .where(and(eq(foodPhotos.orgId, from.id), eq(foodPhotos.clientId, userId)))
  const kept = ps.filter((p) => keys.has(p.imageKey))
  if (kept.length)
    await tx.insert(foodPhotos).values(
      kept.map((p) => ({
        ...p,
        ...origin,
        id: uuidv7(),
        imageKey: keys.get(p.imageKey) as string,
        foodLogId: p.foodLogId ? (logIds.get(p.foodLogId) ?? null) : null,
      })),
    )
}

// ─── Listas ────────────────────────────────────────────────────────────────────────────────────

export async function myHireRequests(deps: Deps, userId: string) {
  return deps.db
    .select()
    .from(hireRequests)
    .where(eq(hireRequests.fromUserId, userId))
    .orderBy(desc(hireRequests.createdAt))
    .limit(50)
}

export async function orgHireRequests(
  deps: Deps,
  viewer: { userId: string; orgId: string; role: string },
  status: HireRow["status"] | null,
) {
  const rows = await deps.db
    .select()
    .from(hireRequests)
    .where(
      and(
        eq(hireRequests.hireOrgId, viewer.orgId),
        status ? eq(hireRequests.status, status) : undefined,
        viewer.role === "owner" || viewer.role === "admin" ? undefined : eq(hireRequests.toUserId, viewer.userId),
      ),
    )
    .orderBy(desc(hireRequests.createdAt))
    .limit(100)
  return rows.filter((r) => canSeeHire(r, viewer))
}
