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
import type { CatalogExercise } from "@easygym/shared/ai/routine"
import { EQUIPMENT_LABEL, MUSCLE_LABEL, samePattern } from "@easygym/shared/ai/swap"
import type {
  ChangeRequest,
  ChangeRequestKind,
  Joint,
  RoutineDraft,
  RoutineRow,
  SafetyWarning,
} from "@easygym/shared/api-ia-types"
import { and, desc, eq, inArray, isNotNull, isNull, ne, or } from "drizzle-orm"
import { uuidv7 } from "uuidv7"
import { trackDecider } from "../ai/decider"
import type { Deps } from "../deps"
import { HttpError } from "../lib/http"
import { alternativesFor, replaceRow } from "./ai-chat"
import { usageRecorder } from "./ai-generate"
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
export function equipmentFromText(text: string): { places: string[]; items: string[]; stated: string[] } {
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
  // `stated`: el equipo que dijo tener, en orden (los reemplazos lo prefieren).
  if (only.size) return { places: ["casa"], items: [...only], stated: [...only] }
  const has = [...mentioned].filter((k) => !missing.has(k))
  if (atHome) return { places: ["casa"], items: has, stated: has }
  return { places: ["casa"], items: ALL_EQUIPMENT.filter((k) => !missing.has(k)), stated: has }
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

type Built = {
  after: RoutineDraft
  title: string
  /** Para el profesional; nombra el pedido. */
  why: string
  /** Base de la nota al cliente (Luna la reescribe; el profesional la edita). */
  note: string
  /** Avisos para el profesional (dolor: lo que todavía usa esa zona). */
  warnings?: SafetyWarning[]
  onlyReplaced: boolean
}

/** Jev ordena: entre los candidatos válidos (mismo músculo y patrón), cuál va mejor con el pedido. */
export type SwapPicker = (row: RoutineRow, candidates: CatalogExercise[]) => Promise<CatalogExercise | undefined>
const firstPick: SwapPicker = async (_row, c) => c[0]

async function swapDay(
  plan: RoutineDraft,
  dayKey: string,
  w: ThreadWorld,
  bad: (row: RoutineRow) => boolean,
  opts: { prefer?: string[]; pick?: SwapPicker } = {},
): Promise<{
  after: RoutineDraft
  swaps: string[]
  removed: string[]
  swapped: { rowId: string; ex: CatalogExercise }[]
}> {
  const after = structuredClone(plan)
  const day = after.days.find((d) => d.key === dayKey)
  const swaps: string[] = []
  const removed: string[] = []
  const swapped: { rowId: string; ex: CatalogExercise }[] = []
  if (!day) return { after, swaps, removed, swapped }
  const inDay = new Set(day.rows.map((r) => r.exerciseId))
  const kept: RoutineRow[] = []
  for (const row of day.rows) {
    if (!bad(row)) {
      kept.push(row)
      continue
    }
    const alt = await (opts.pick ?? firstPick)(row, alternativesFor(row, inDay, w, opts.prefer))
    if (alt) {
      const before = row.exercise.name
      // Segundo nivel (mismo músculo, patrón compatible): se dice que es parecido, no igual.
      const close = samePattern(row, alt)
      replaceRow(row, alt, w, RULE_PICK)
      inDay.add(alt.id)
      kept.push(row)
      swapped.push({ rowId: row.rowId, ex: alt })
      swaps.push(`${before.toLowerCase()} por ${alt.name.toLowerCase()}${close ? "" : " (parecido, no igual)"}`)
    } else removed.push(row.exercise.name.toLowerCase())
  }
  day.rows = kept
  day.estMinutes = estimateDayMinutes(kept)
  return { after, swaps, removed, swapped }
}

function describe(swaps: string[], removed: string[]) {
  const parts = []
  if (swaps.length) parts.push(`cambio ${swaps.join("; ")}`)
  if (removed.length) parts.push(`quito ${removed.join(", ")} (no hay otro del mismo músculo que pueda hacer)`)
  return parts.join(" y ")
}

const JOINT_LABEL: Record<Joint, string> = {
  rodilla: "la rodilla",
  espalda_baja: "la espalda baja",
  hombro: "el hombro",
  codo: "el codo",
  muneca: "la muñeca",
  cadera: "la cadera",
  tobillo: "el tobillo",
  cuello: "el cuello",
}

const listEs = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} y ${xs.at(-1)}`)

export async function buildAlternative(
  kind: ChangeRequestKind,
  text: string,
  plan: RoutineDraft,
  dayKey: string,
  w: ThreadWorld,
  joint: Joint | null,
  pick?: SwapPicker,
): Promise<Built> {
  const day = plan.days.find((d) => d.key === dayKey)
  const dayName = day?.name ?? "día"
  if (kind === "equipment") {
    const equipment = equipmentFromText(text)
    const ctxW: ThreadWorld = { ...w, routineCtx: { ...w.routineCtx, equipment } }
    const allowed = new Set(["peso_corporal", ...equipment.items])
    const { after, swaps, removed } = await swapDay(plan, dayKey, ctxW, (r) => !allowed.has(r.exercise.equipment), {
      prefer: equipment.stated,
      pick,
    })
    const named = equipment.stated.map((k) => (EQUIPMENT_LABEL[k] ?? k).toLowerCase())
    const how = named.length ? `con ${listEs(named)}` : "sin ese equipo"
    const label = named.length ? `Con ${listEs(named)}` : "Sin equipo"
    const changed = swaps.length || removed.length
    return {
      after,
      title: `${label} · ${dayName}`,
      why: changed
        ? `Pidió entrenar ${how} el ${dayName}: ${describe(swaps, removed)}. Cada cambio trabaja el mismo músculo con el mismo movimiento.`
        : `Pidió entrenar ${how}: todo el ${dayName} se puede hacer así; no hace falta cambiar nada.`,
      note: changed
        ? `Ajusté tu ${dayName} para que lo hagas ${how}: ${describe(swaps, removed)}. ¡Buen entrenamiento!`
        : `Tu ${dayName} se puede hacer ${how} tal como está. ¡Buen entrenamiento!`,
      onlyReplaced: removed.length === 0,
    }
  }
  if (kind === "pain") {
    const loads = (r: RoutineRow) =>
      !!joint && (w.exercises.get(r.exerciseId)?.safety?.jointLoad[joint] ?? 0) >= INJURY_LOAD_MIN
    const painW: ThreadWorld = joint
      ? { ...w, routineCtx: { ...w.routineCtx, injuredJoints: [...new Set([...w.routineCtx.injuredJoints, joint])] } }
      : w
    const { after, swaps, removed, swapped } = await swapDay(plan, dayKey, painW, loads, { pick })
    const where = joint ? JOINT_LABEL[joint] : "la zona que le molesta"
    // Lo que queda y todavía usa esa articulación (aunque poco): pasa, pero con aviso al profesional.
    const warnings: SafetyWarning[] = joint
      ? swapped
          .filter(({ ex }) => (ex.safety?.jointLoad[joint] ?? 0) >= 1)
          .map(({ rowId, ex }) => ({
            code: "PAIN_REVIEW" as const,
            severity: "warn" as const,
            overridable: true,
            message: `Revisa: dolor de ${JOINT_LABEL[joint].replace(/^(el|la) /, "")}. ${ex.name} todavía usa esa zona, con poca carga.`,
            rowId,
            facts: { joint, exerciseId: ex.id, load: ex.safety?.jointLoad[joint] ?? 0 },
          }))
      : []
    return {
      warnings,
      after,
      title: `Cuidar la molestia · ${dayName}`,
      why:
        swaps.length || removed.length
          ? `Contó una molestia en ${where}: ${describe(swaps, removed)}, para no cargar esa zona.`
          : `Contó una molestia en ${where}, pero ningún ejercicio del ${dayName} la carga; revisa con el cliente antes de decidir.`,
      note:
        swaps.length || removed.length
          ? `Por la molestia en ${where}, ajusté tu ${dayName}: ${describe(swaps, removed)}. Si el dolor sigue o aumenta, para y me avisas.`
          : `Revisé tu ${dayName} por la molestia en ${where}: ningún ejercicio la carga. Si el dolor sigue o aumenta, para y me avisas.`,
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
        ? `Pidió hacerlo en ${minutes} minutos: quito ${listEs(dropped)} y dejo lo principal.`
        : minutes
          ? `Pidió hacerlo en ${minutes} minutos y el ${dayName} ya entra en ese tiempo.`
          : "Pidió un día más corto, pero no dijo cuánto tiempo tiene; ajusta las filas a mano.",
      note: dropped.length
        ? `Para que tu ${dayName} entre en ${minutes} minutos, hoy quité ${listEs(dropped)}. Lo demás sigue igual.`
        : `Tu ${dayName} queda como está. ¡Buen entrenamiento!`,
      onlyReplaced: false,
    }
  }
  return {
    after: structuredClone(plan),
    title: `Pedido · ${dayName}`,
    why: `Pidió: «${text.slice(0, 140)}». Lee el pedido y ajusta lo que haga falta.`,
    note: `Revisé tu pedido para el ${dayName}.`,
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

/**
 * Jev ordena los reemplazos de un pedido: elige, entre los 5 primeros candidatos válidos (todos del mismo músculo y
 * movimiento), el que va mejor con lo que escribió el cliente. Nunca sale de esa lista.
 */
function jevPicker(deps: Deps, orgId: string, clientId: string, request: string): SwapPicker {
  const decider = trackDecider(deps.decider, usageRecorder(deps), { orgId, userId: clientId, threadId: null })
  return async (row, candidates) => {
    const top = candidates.slice(0, 5)
    if (top.length < 2) return top[0]
    const { answers } = await decider.ask({
      purpose: "client_request",
      state: { request },
      questions: {
        replacement: {
          type: "choice",
          instructions: `El cliente pidió esto para hoy. ¿Qué ejercicio reemplaza mejor ${row.exercise.name} con lo que tiene? Todos trabajan ${MUSCLE_LABEL[row.exercise.primaryMuscle] ?? row.exercise.primaryMuscle} con el mismo movimiento.`,
          options: Object.fromEntries(
            top.map((ex) => [ex.id, `${ex.name} (${EQUIPMENT_LABEL[ex.equipment] ?? ex.equipment})`]),
          ),
        },
      },
    })
    return top.find((ex) => ex.id === answers.replacement.choice) ?? top[0]
  }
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
    const built: Built = alarm
      ? {
          after: structuredClone(base.draft),
          title: `Revisar a tiempo · ${day.name}`,
          why: `Pidió: «${input.text.slice(0, 140)}». Puede ser una señal de alarma: no se armó ninguna alternativa.`,
          note: "Vi lo que me contaste. Te escribo por el chat.",
          onlyReplaced: false,
        }
      : await buildAlternative(
          kind,
          input.text,
          base.draft,
          day.key,
          w,
          pain?.joint ?? null,
          jevPicker(deps, org.id, clientId, input.text),
        )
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
      note: built.note,
      extraWarnings: built.warnings,
      request: input.text,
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
          { auto: true },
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
