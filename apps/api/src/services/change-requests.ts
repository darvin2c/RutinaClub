/**
 * Pedido de cambio del cliente (docs/API-IA.md §7): «No tengo el equipo», «Me duele algo», «Tengo menos tiempo»,
 * «Otra cosa». Se arma la alternativa con el motor (reglas deterministas sobre el texto + los filtros de seguridad) y
 * queda como propuesta para el profesional. El cliente ve «Esperando a Karla» y su pedido, NUNCA la alternativa (D1).
 */
import {
  changeRequests,
  clients,
  isoInZone,
  planOverrides,
  proposals,
  riskSignals,
  todayInZone,
  user,
  workouts,
} from "@easygym/db"
import { estimateDayMinutes, INJURY_LOAD_MIN } from "@easygym/shared/ai/clinical"
import type { ChangeRequest, ChangeRequestKind, Joint, RoutineDraft, RoutineRow } from "@easygym/shared/api-ia-types"
import { and, desc, eq, inArray, isNotNull, isNull, ne, or } from "drizzle-orm"
import { uuidv7 } from "uuidv7"
import type { Deps } from "../deps"
import { HttpError } from "../lib/http"
import { alternativesFor, replaceRow } from "./ai-chat"
import { type PainResult, painOf, screenText } from "./ai-pain"
import { planWorld, type ThreadWorld } from "./ai-threads"
import { activePlanId, type PlanDraft, planDraftOf } from "./plan-draft"
import { approveProposal, createProposal, inboxChangedFor, orgRow } from "./proposals"
import { managersOf } from "./recipients"
import { RULE_PICK } from "./watcher"

export const MAX_OPEN_REQUESTS = 3
type RequestRow = typeof changeRequests.$inferSelect
type OrgRow = Awaited<ReturnType<typeof orgRow>>

const EQUIPMENT_WORDS: Record<string, RegExp> = {
  barra: /\bbarras?\b/,
  mancuernas: /\bmancuernas?\b/,
  maquina: /\bm[aá]quinas?\b/,
  polea: /\bpoleas?\b/,
  kettlebell: /\b(kettlebells?|pesas? rusas?)\b/,
  banda: /\b(bandas?|ligas?)\b/,
  banco: /\bbancos?\b/,
}
const ALL_EQUIPMENT = Object.keys(EQUIPMENT_WORDS)
const NEGATION = /\b(no tengo|no hay|sin|me falta|falta|no est[aá]n?|ocupad[oa]s?|malograd[oa]s?)\b/
const ONLY = /\bs[oó]lo\b/

const norm = (s: string) => s.toLowerCase()

/** Qué equipo hay ese día según el texto (regla, no IA): «no tengo barra», «solo mancuernas», «en casa». */
export function equipmentFromText(text: string): { places: string[]; items: string[] } {
  const clauses = norm(text).split(/[.,;]|\by\b|\bpero\b/)
  const missing = new Set<string>()
  const only = new Set<string>()
  const mentioned = new Set<string>()
  for (const c of clauses) {
    const neg = NEGATION.test(c)
    const isOnly = ONLY.test(c)
    for (const [key, re] of Object.entries(EQUIPMENT_WORDS))
      if (re.test(c)) {
        if (neg) missing.add(key)
        else {
          mentioned.add(key)
          if (isOnly) only.add(key)
        }
      }
  }
  const atHome = /\b(en casa|casa|hotel|parque|viaje|viajando)\b/.test(norm(text))
  if (only.size) return { places: ["casa"], items: [...only] }
  if (atHome) return { places: ["casa"], items: [...mentioned].filter((k) => !missing.has(k)) }
  return { places: ["casa"], items: ALL_EQUIPMENT.filter((k) => !missing.has(k)) }
}

/** Minutos que tiene hoy: «tengo 30 minutos», «media hora», «una hora». */
export function minutesFromText(text: string): number | null {
  const t = norm(text)
  const m = t.match(/(\d{1,3})\s*(min|minutos?)\b/)
  if (m) return Number(m[1])
  if (/media hora/.test(t)) return 30
  if (/\b(una|1) hora\b/.test(t)) return 60
  if (/\bun cuarto de hora\b/.test(t)) return 15
  return null
}

const PERMANENT = /\b(siempre|de ahora en adelante|desde ahora|para siempre|todas las semanas|cada semana)\b/

/** El día de la rutina que toca esa fecha: el de ese día de la semana o, si no, el que sigue al último hecho. */
export async function dayForDate(deps: Deps, orgId: string, clientId: string, plan: RoutineDraft, date: string) {
  const weekday = ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1
  const byWeekday = plan.days.find((d) => d.weekday === weekday)
  if (byWeekday) return byWeekday
  const [last] = await deps.db
    .select({ dayId: workouts.routineDayId })
    .from(workouts)
    .where(and(eq(workouts.orgId, orgId), eq(workouts.clientId, clientId), isNotNull(workouts.finishedAt)))
    .orderBy(desc(workouts.startedAt))
    .limit(1)
  const idx = last ? plan.days.findIndex((d) => d.key === last.dayId) : -1
  return plan.days[(idx + 1) % plan.days.length] ?? null
}

type Built = { after: RoutineDraft; title: string; why: string; onlyReplaced: boolean }

function swapDay(
  plan: RoutineDraft,
  dayKey: string,
  w: ThreadWorld,
  bad: (row: RoutineRow) => boolean,
): { after: RoutineDraft; swaps: string[]; removed: string[] } {
  const after = structuredClone(plan)
  const day = after.days.find((d) => d.key === dayKey)
  const swaps: string[] = []
  const removed: string[] = []
  if (!day) return { after, swaps, removed }
  const inDay = new Set(day.rows.map((r) => r.exerciseId))
  const kept: RoutineRow[] = []
  for (const row of day.rows) {
    if (!bad(row)) {
      kept.push(row)
      continue
    }
    const alt = alternativesFor(row, inDay, w)[0]
    if (alt) {
      const before = row.exercise.name
      replaceRow(row, alt, w, RULE_PICK)
      inDay.add(alt.id)
      kept.push(row)
      swaps.push(`${before.toLowerCase()} por ${alt.name.toLowerCase()}`)
    } else removed.push(row.exercise.name.toLowerCase())
  }
  day.rows = kept
  day.estMinutes = estimateDayMinutes(kept)
  return { after, swaps, removed }
}

function describe(swaps: string[], removed: string[]) {
  const parts = []
  if (swaps.length) parts.push(`cambio ${swaps.join("; ")}`)
  if (removed.length) parts.push(`quito ${removed.join(", ")}`)
  return parts.join(" y ")
}

export function buildAlternative(
  kind: ChangeRequestKind,
  text: string,
  plan: RoutineDraft,
  dayKey: string,
  w: ThreadWorld,
  joint: Joint | null,
): Built {
  const day = plan.days.find((d) => d.key === dayKey)
  const dayName = day?.name ?? "día"
  if (kind === "equipment") {
    const equipment = equipmentFromText(text)
    const ctxW: ThreadWorld = { ...w, routineCtx: { ...w.routineCtx, equipment } }
    const allowed = new Set(["peso_corporal", ...equipment.items])
    const { after, swaps, removed } = swapDay(plan, dayKey, ctxW, (r) => !allowed.has(r.exercise.equipment))
    const label = equipment.items.length ? `Con ${equipment.items.join(", ")}` : "Sin equipo"
    return {
      after,
      title: `${label} · ${dayName}`,
      why:
        swaps.length || removed.length
          ? `Para el ${dayName} sin ese equipo: ${describe(swaps, removed)}. Mismo patrón de movimiento.`
          : `Todo el ${dayName} se puede hacer con lo que tiene; no hace falta cambiar nada.`,
      onlyReplaced: removed.length === 0,
    }
  }
  if (kind === "pain") {
    const loads = (r: RoutineRow) =>
      !!joint && (w.exercises.get(r.exerciseId)?.safety?.jointLoad[joint] ?? 0) >= INJURY_LOAD_MIN
    const { after, swaps, removed } = swapDay(plan, dayKey, w, loads)
    return {
      after,
      title: `Cuidar la molestia · ${dayName}`,
      why:
        swaps.length || removed.length
          ? `Por la molestia que contó: ${describe(swaps, removed)}.`
          : `Ningún ejercicio del ${dayName} carga esa zona; revisa con el cliente antes de decidir.`,
      onlyReplaced: false,
    }
  }
  if (kind === "time") {
    const minutes = minutesFromText(text)
    const after = structuredClone(plan)
    const d = after.days.find((x) => x.key === dayKey)
    const dropped: string[] = []
    if (d && minutes) {
      while (d.rows.length > 2 && estimateDayMinutes(d.rows) > minutes)
        dropped.push((d.rows.pop() as RoutineRow).exercise.name.toLowerCase())
      d.estMinutes = estimateDayMinutes(d.rows)
    }
    return {
      after,
      title: minutes ? `${dayName} en ${minutes} min` : `${dayName} más corto`,
      why: dropped.length
        ? `Para que entre en ${minutes} minutos quito ${dropped.join(", ")} y dejo lo principal.`
        : "No pude leer cuánto tiempo tiene; ajusta las filas a mano.",
      onlyReplaced: false,
    }
  }
  return {
    after: structuredClone(plan),
    title: `Pedido · ${dayName}`,
    why: "Lee el pedido y ajusta lo que haga falta.",
    onlyReplaced: false,
  }
}

// ─── Salida ─────────────────────────────────────────────────────────────────────────────────────

/** Mediana de minutos que tardó en decidir sus últimos pedidos (null si no hay historia). */
async function typicalMinutes(deps: Deps, orgId: string, professionalId: string) {
  // Lo aplicado solo (D6) no cuenta: nadie lo decidió.
  const rows = await deps.db
    .select({ createdAt: changeRequests.createdAt, decidedAt: changeRequests.decidedAt })
    .from(changeRequests)
    .leftJoin(proposals, eq(proposals.id, changeRequests.proposalId))
    .where(
      and(
        eq(changeRequests.orgId, orgId),
        eq(changeRequests.decidedBy, professionalId),
        inArray(changeRequests.status, ["approved", "rejected"]),
        or(isNull(proposals.status), ne(proposals.status, "auto_applied")),
      ),
    )
    .orderBy(desc(changeRequests.decidedAt))
    .limit(20)
  const mins = rows
    .filter((r) => r.decidedAt)
    .map((r) => Math.round(((r.decidedAt as Date).getTime() - r.createdAt.getTime()) / 60_000))
    .sort((a, b) => a - b)
  return mins.length ? (mins[Math.floor(mins.length / 2)] as number) : null
}

/** Lo que ve el cliente: su pedido y quién lo revisa. Sin filas ni propuesta (D1). */
export async function requestsOut(deps: Deps, tz: string, rows: RequestRow[]): Promise<ChangeRequest[]> {
  const ids = [...new Set(rows.flatMap((r) => [r.professionalId, r.decidedBy]).filter((x): x is string => !!x))]
  const names = ids.length
    ? await deps.db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ids))
    : []
  const name = (id: string | null) => names.find((n) => n.id === id)?.name ?? "Tu profesional"
  const typical = new Map<string, number | null>()
  for (const r of rows)
    if (r.professionalId && !typical.has(r.professionalId))
      typical.set(r.professionalId, await typicalMinutes(deps, r.orgId, r.professionalId))
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    text: r.text,
    date: r.date,
    status: r.status,
    professional: {
      id: r.professionalId ?? "",
      name: name(r.professionalId),
      typicalResponseMinutes: r.professionalId ? (typical.get(r.professionalId) ?? null) : null,
    },
    decision:
      r.decidedBy && r.decidedAt
        ? { by: { id: r.decidedBy, name: name(r.decidedBy) }, note: r.decisionNote, at: isoInZone(r.decidedAt, tz) }
        : null,
    createdAt: isoInZone(r.createdAt, tz),
  }))
}

// ─── Crear ──────────────────────────────────────────────────────────────────────────────────────

export async function createChangeRequest(
  deps: Deps,
  org: OrgRow,
  clientId: string,
  input: { kind: ChangeRequestKind; text: string; date?: string },
): Promise<RequestRow> {
  const today = todayInZone(org.timezone, deps.now())
  const date = input.date ?? today
  if (date < today) throw new HttpError("invalid", "El pedido es para hoy o un día que viene.")
  const open = await deps.db
    .select({ id: changeRequests.id })
    .from(changeRequests)
    .where(
      and(
        eq(changeRequests.orgId, org.id),
        eq(changeRequests.clientId, clientId),
        inArray(changeRequests.status, ["preparing", "waiting"]),
      ),
    )
  if (open.length >= MAX_OPEN_REQUESTS) {
    const err = new HttpError("limit_reached", "Ya tienes 3 pedidos esperando respuesta.")
    ;(err as HttpError & { retryAfter?: number }).retryAfter = 3600
    throw err
  }
  // 1. Dolor (§6.3), en el momento y antes que nada: una alarma avisa al equipo aunque el pedido no pueda seguir.
  const requestId = uuidv7()
  const pain = await screenText(deps, org.id, clientId, input.text, { type: "request", refId: requestId, date })
  // Sin rutina activa no hay sobre qué armar el cambio: se lo pide por el chat.
  if (!(await activePlanId(deps.db, org.id, clientId, "routine")))
    throw new HttpError("invalid", "Todavía no tienes una rutina activa. Escríbele a tu profesional por el chat.")
  const [c] = await deps.db
    .select()
    .from(clients)
    .where(and(eq(clients.orgId, org.id), eq(clients.userId, clientId)))
  const professionalId = c?.trainerId ?? (await managersOf(deps.db, org.id))[0] ?? null
  const kind: ChangeRequestKind = (pain?.pain ?? 0) >= 0.7 ? "pain" : input.kind
  const [row] = await deps.db
    .insert(changeRequests)
    .values({
      id: requestId,
      orgId: org.id,
      clientId,
      kind,
      text: input.text,
      date,
      status: "preparing",
      professionalId,
    })
    .returning()
  let req = row as RequestRow

  // 2. La alternativa sobre el día de la rutina que toca esa fecha.
  const { proposalId, auto } = await proposeForRequest(deps, org, req, pain, professionalId, true)
  const [updated] = await deps.db
    .update(changeRequests)
    .set({ status: auto ? "approved" : "waiting", proposalId })
    .where(eq(changeRequests.id, req.id))
    .returning()
  req = updated as RequestRow

  // 3. Aviso al profesional.
  const [who] = await deps.db.select({ name: user.name }).from(user).where(eq(user.id, clientId))
  const first = (who?.name ?? "").split(" ")[0]
  if (professionalId)
    deps.notifier.emit({
      userIds: [professionalId],
      orgId: org.id,
      kind: auto ? "plan_auto_adjusted" : "change_request_submitted",
      category: "plan",
      title: auto ? `Se ajustó solo el día de ${first}` : `${first} pidió un cambio`,
      body: input.text.slice(0, 140),
      data: { clientId, requestId: req.id, ...(proposalId ? { proposalId } : {}) },
    })
  await inboxChangedFor(deps, org.id, clientId, ["proposals"])
  return req
}

/** De fondo, después de confirmar un cambio de plan: rearma los pedidos que esperan y refresca la bandeja. */
export function afterPlanChanged(deps: Deps, orgId: string, clientId: string) {
  deps.background.run("Pedidos tras cambiar el plan", () => rebuildWaitingRequests(deps, orgId, clientId))
}

/**
 * Después de cambiar la rutina (a mano, al aprobar un ajuste o una propuesta): los pedidos que siguen esperando y cuya
 * tarjeta quedó superada se vuelven a armar sobre el plan nuevo, para que el profesional tenga algo que decidir.
 */
export async function rebuildWaitingRequests(deps: Deps, orgId: string, clientId: string) {
  const waiting = await deps.db
    .select({ req: changeRequests, status: proposals.status })
    .from(changeRequests)
    .leftJoin(proposals, eq(proposals.id, changeRequests.proposalId))
    .where(
      and(eq(changeRequests.orgId, orgId), eq(changeRequests.clientId, clientId), eq(changeRequests.status, "waiting")),
    )
  const stale = waiting.filter((x) => x.status === "superseded" || x.status === null)
  if (!stale.length) return inboxChangedFor(deps, orgId, clientId, ["proposals"])
  const org = await orgRow(deps, orgId)
  const today = todayInZone(org.timezone, deps.now())
  for (const { req } of stale) {
    if (req.date < today) continue
    const pain = await painOf(deps, "request", req.id)
    const { proposalId } = await proposeForRequest(deps, org, req, pain, req.professionalId, false)
    if (proposalId) await deps.db.update(changeRequests).set({ proposalId }).where(eq(changeRequests.id, req.id))
  }
  await inboxChangedFor(deps, orgId, clientId, ["proposals"])
}

/** Arma la tarjeta de un pedido sobre el día que toca esa fecha (y la aplica sola si D6 lo permite). */
async function proposeForRequest(
  deps: Deps,
  org: OrgRow,
  req: RequestRow,
  pain: PainResult | null,
  professionalId: string | null,
  allowAuto: boolean,
): Promise<{ proposalId: string | null; auto: boolean }> {
  const { clientId, date, kind } = req
  const input = { text: req.text }
  const alarm = (pain?.alarm ?? 0) >= 0.6
  const routineId = await activePlanId(deps.db, org.id, clientId, "routine")
  const base = routineId ? await planDraftOf(deps.db, org.id, { kind: "routine", id: routineId }) : null
  const day = base?.kind === "routine" ? await dayForDate(deps, org.id, clientId, base.draft, date) : null
  let proposalId: string | null = null
  let auto = false
  if (base?.kind === "routine" && day) {
    const w = await planWorld(deps, org, "routine", clientId, null)
    const built = alarm
      ? {
          after: structuredClone(base.draft),
          title: `Revisar a tiempo · ${day.name}`,
          why: "Escribió algo que puede ser una señal de alarma. No se armó ninguna alternativa.",
          onlyReplaced: false,
        }
      : buildAlternative(kind, input.text, base.draft, day.key, w, pain?.joint ?? null)
    const permanent = PERMANENT.test(norm(input.text))
    const proposal = await createProposal(deps, org, {
      clientId,
      kind: "change_request",
      source: "client",
      priority: kind === "pain" || alarm ? "risk" : "client_waiting",
      rule: `request_${kind}`,
      target: req.id,
      title: built.title,
      reason: `Pidió: «${input.text.slice(0, 140)}»`,
      why: built.why,
      evidence: [{ type: "quote", source: "request", refId: req.id, date, text: input.text }],
      base: base as PlanDraft,
      after: built.after,
      scope: { dayId: day.key, dayName: day.name },
      appliesTo: permanent ? { kind: "permanent" } : { kind: "date", date },
      requestId: req.id,
      status: alarm ? "blocked_risk" : "pending",
    })
    proposalId = proposal?.id ?? null
    // D6: reemplazos simples de equipo, solo ese día, sin riesgo abierto, todo del mismo patrón y seguro.
    if (
      allowAuto &&
      proposal &&
      proposal.status === "pending" &&
      org.autoApproveEquipmentSwaps &&
      kind === "equipment" &&
      !permanent &&
      built.onlyReplaced &&
      proposal.changes.length
    ) {
      const [risk] = await deps.db
        .select({ id: riskSignals.id })
        .from(riskSignals)
        .where(and(eq(riskSignals.userId, clientId), isNull(riskSignals.closedAt)))
        .limit(1)
      const swapsOnly = (proposal.changes as { op: string }[]).every((ch) => ch.op === "replace")
      if (!risk && swapsOnly && professionalId) {
        const [pro] = await deps.db.select({ name: user.name }).from(user).where(eq(user.id, professionalId))
        await approveProposal(
          deps,
          org,
          proposal,
          { id: professionalId, name: pro?.name ?? "Tu profesional" },
          {
            auto: true,
            clientNote: "Se ajustó tu día al equipo que tienes.",
          },
        )
        auto = true
      }
    }
  }
  return { proposalId, auto }
}

export async function cancelChangeRequest(deps: Deps, org: OrgRow, req: RequestRow) {
  if (req.status !== "preparing" && req.status !== "waiting") return req
  const [done] = await deps.db
    .update(changeRequests)
    .set({ status: "canceled" })
    .where(and(eq(changeRequests.id, req.id), inArray(changeRequests.status, ["preparing", "waiting"])))
    .returning()
  if (req.proposalId)
    await deps.db
      .update(proposals)
      .set({
        status: "discarded",
        discardReason: "otro",
        discardNote: "El cliente canceló el pedido.",
        decidedAt: deps.now(),
      })
      .where(and(eq(proposals.id, req.proposalId), eq(proposals.status, "pending")))
  await inboxChangedFor(deps, org.id, req.clientId, ["proposals"])
  return done ?? req
}

/** El cambio «solo por hoy» de una fecha (§7.3), si lo hay. */
export async function overrideFor(deps: Deps, orgId: string, clientId: string, date: string) {
  const [o] = await deps.db
    .select()
    .from(planOverrides)
    .where(and(eq(planOverrides.orgId, orgId), eq(planOverrides.clientId, clientId), eq(planOverrides.date, date)))
  return o ?? null
}
