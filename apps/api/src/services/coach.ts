/**
 * Entrenador IA del usuario directo (docs/API-IA.md §8): su hilo `coach`, el plan inicial, el chat con intención
 * (Jev elige, Luna redacta), los ajustes que aplica solo dentro de los límites del §8.3 y el camino de riesgo del
 * §8.4 (no ajusta solo: pausa lo que carga esa zona y recomienda un profesional).
 */
import {
  addDays,
  aiMessages,
  aiThreads,
  clientInjuries,
  clients,
  isoInZone,
  mondayOf,
  orgs,
  planOverrides,
  proposals,
  riskSignals,
  routineDays,
  routineExercises,
  routines,
  todayInZone,
} from "@easygym/db"
import { estimateDayMinutes, INJURY_LOAD_MIN, KCAL_FLOOR } from "@easygym/shared/ai/clinical"
import { ranked } from "@easygym/shared/ai/decider"
import { generateDiet } from "@easygym/shared/ai/diet"
import { generateRoutine, type RoutineContext } from "@easygym/shared/ai/routine"
import type {
  AiPart,
  CoachIntent,
  DietDraft,
  Joint,
  PlanRef,
  RoutineDraft,
  RoutineRow,
  RunStep,
  Subscription,
} from "@easygym/shared/api-ia-types"
import { and, desc, eq, gt, gte, inArray, isNotNull, isNull } from "drizzle-orm"
import { trackDecider, type UsageMeta } from "../ai/decider"
import type { Deps } from "../deps"
import type { OrgCtx, OrgRow } from "../lib/context"
import { forbidden, HttpError } from "../lib/http"
import { aiContext, loadSubject } from "./ai-context"
import { authorText, newRowId, usageRecorder } from "./ai-generate"
import { ALARM_OPEN, PAIN_MENTION, PAIN_OPEN, type PainResult, screenText } from "./ai-pain"
import { RunCanceled, type RunHandle } from "./ai-runs"
import { addMessage, evaluate, messagesOut, planWorld, type ThreadRow } from "./ai-threads"
import { buildAlternative, dayForDate, minutesFromText, overrideFor } from "./change-requests"
import { COACH_MAX_PER_WEEK, withinDirectLimits } from "./coach-limits"
import { cutBlocked, personalOrgOf } from "./hire"
import { activePlanId, type PlanDraft, planDraftOf, supersedePending } from "./plan-draft"
import { insertDiet, insertRoutine } from "./plan-insert"
import { latestParq } from "./profile"
import { approveProposal, createProposal, type ProposalRow, proposalsOut } from "./proposals"
import type { Draft } from "./watcher"

export const COACH_NAME = "Tu entrenador IA"

const JOINT_NAME: Record<Joint, string> = {
  rodilla: "la rodilla",
  espalda_baja: "la espalda baja",
  hombro: "el hombro",
  codo: "el codo",
  muneca: "la muñeca",
  cadera: "la cadera",
  tobillo: "el tobillo",
  cuello: "el cuello",
}
const LOWER: Joint[] = ["rodilla", "cadera", "tobillo"]
const WEEKDAYS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"] as const
/** Días que una señal sin articulación frena los ajustes solos (con articulación: hasta resolverla). */
const RISK_DAYS: Record<string, number> = { alarm: 7, pain: 7, pregnancy: 270, weight_fast: 14 }
const NO_EXPIRY_DAYS = 3650

export const ALARM_TEXT = "Si el dolor es fuerte, se hincha, no puedes apoyar o te despierta de noche, ve a un médico."

const listEs = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} y ${xs.at(-1)}`)
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()

// ─── Acceso y el hilo ───────────────────────────────────────────────────────────────────────────

/** Solo la persona en su espacio `personal`, y si no está en pausa por una contratación. */
/** Días de prueba del entrenador IA para el directo. */
export const TRIAL_DAYS = 14

/** La prueba que empieza en [now]. */
export const trialFrom = (now: Date) => ({
  trialStartedAt: now,
  trialEndsAt: new Date(now.getTime() + TRIAL_DAYS * 86_400_000),
})

/**
 * La prueba la arranca la API, no la app: al crear el espacio personal (onboarding directo) y, para
 * los espacios de antes que nunca la tuvieron, la primera vez que la persona usa a su entrenador.
 * Una sola por espacio; si ya pagó, no hace falta.
 */
export async function ensureTrial(deps: Deps, ctx: OrgCtx) {
  const org = ctx.org
  if (org.kind !== "personal" || org.trialStartedAt || org.paidUntil) return
  const [row] = await deps.db
    .update(orgs)
    .set(trialFrom(deps.now()))
    .where(and(eq(orgs.id, org.id), isNull(orgs.trialStartedAt)))
    .returning()
  if (row) Object.assign(org, row)
}

/** La suscripción del espacio personal: pagada, en prueba, vencida o sin empezar (sin montos). */
export function subscriptionOf(org: OrgRow, now: Date): Subscription {
  const trialEndsAt = org.trialEndsAt ? isoInZone(org.trialEndsAt, org.timezone) : null
  if (org.paidUntil && org.paidUntil > now) return { status: "active", trialEndsAt }
  if (!org.trialEndsAt) return { status: "none", trialEndsAt: null }
  return { status: org.trialEndsAt > now ? "trial" : "lapsed", trialEndsAt }
}

export async function requireCoach(deps: Deps, ctx: OrgCtx) {
  if (ctx.org.kind !== "personal") throw forbidden("El entrenador IA está en tu espacio personal.")
  if (ctx.role !== "client") throw forbidden()
  const [c] = await deps.db
    .select({ status: clients.status })
    .from(clients)
    .where(and(eq(clients.orgId, ctx.org.id), eq(clients.userId, ctx.user.id)))
  if (c?.status !== "active")
    throw new HttpError("conflict", "Mientras entrenas con tu profesional, tu entrenador IA está en pausa.", {
      reason: "PAUSED",
    })
}

/** Su único hilo `coach` (se crea la primera vez; dos pedidos a la vez no crean dos). */
export async function coachThread(deps: Deps, org: OrgRow, userId: string): Promise<ThreadRow> {
  const find = async () =>
    (
      await deps.db
        .select()
        .from(aiThreads)
        .where(and(eq(aiThreads.orgId, org.id), eq(aiThreads.clientId, userId), eq(aiThreads.kind, "coach")))
    )[0]
  const found = await find()
  if (found) return found
  await deps.db
    .insert(aiThreads)
    .values({
      orgId: org.id,
      kind: "coach",
      clientId: userId,
      title: COACH_NAME,
      provider: deps.decider.provider === "jev" ? "ia" : "simulado",
      createdBy: userId,
    })
    .onConflictDoNothing()
  return (await find()) as ThreadRow
}

/** `GET /api/me/coach`: lo que aplicó solo en las últimas 4 semanas y lo que quedó bloqueado por riesgo. */
export async function coachState(deps: Deps, org: OrgRow, userId: string) {
  const thread = await coachThread(deps, org, userId)
  const since = new Date(deps.now().getTime() - 28 * 86_400_000)
  const adjusted = await deps.db
    .select()
    .from(proposals)
    .where(
      and(
        eq(proposals.orgId, org.id),
        eq(proposals.clientId, userId),
        eq(proposals.status, "auto_applied"),
        gte(proposals.decidedAt, since),
      ),
    )
    .orderBy(desc(proposals.decidedAt))
    .limit(20)
  const blocked = await deps.db
    .select()
    .from(proposals)
    .where(and(eq(proposals.orgId, org.id), eq(proposals.clientId, userId), eq(proposals.status, "blocked_risk")))
    .orderBy(desc(proposals.createdAt))
  return {
    threadId: thread.id,
    adjustments: await proposalsOut(deps, org.timezone, adjusted),
    riskBlocked: await proposalsOut(deps, org.timezone, blocked),
  }
}

// ─── Respuesta en el hilo ───────────────────────────────────────────────────────────────────────

/** Mensaje de la IA: Luna redacta desde el texto base (con plantilla de respaldo); `fixed` no pasa por Luna. */
async function reply(
  deps: Deps,
  run: RunHandle,
  org: OrgRow,
  threadId: string,
  meta: UsageMeta,
  out: { base: string; parts?: AiPart[]; fixed?: boolean; request?: string },
) {
  const msg = await addMessage(deps, threadId, { authorKind: "ai", body: "", status: "streaming", runId: run.runId })
  const text = out.fixed
    ? { text: out.base, writtenBy: "plantilla" as const }
    : await authorText(
        deps,
        run,
        meta,
        "coach_chat",
        { text: out.base, ...(out.request ? { request: out.request } : {}) },
        70,
        msg.id,
      )
  const [done] = await deps.db
    .update(aiMessages)
    .set({ body: text.text, writtenBy: text.writtenBy, parts: out.parts ?? [], status: "done" })
    .where(eq(aiMessages.id, msg.id))
    .returning()
  await run.emit("message", (await messagesOut(deps, org.timezone, [done as typeof msg]))[0])
}

// ─── Plan inicial (§8.2) ────────────────────────────────────────────────────────────────────────

const PLACE: Record<string, string> = { casa: "en casa", gym: "en el gym", parque: "al aire libre" }

/** Qué falta generar: null si ya tiene rutina y dieta vigentes. */
export async function missingPlans(deps: Deps, orgId: string, userId: string) {
  const out: ("routine" | "diet")[] = []
  for (const kind of ["routine", "diet"] as const)
    if (!(await activePlanId(deps.db, orgId, userId, kind))) out.push(kind)
  return out
}

export function coachPlanJob(deps: Deps, ctx: OrgCtx, threadId: string, wanted: ("routine" | "diet")[]) {
  return async (run: RunHandle) => {
    const org = ctx.org
    const userId = ctx.user.id
    const now = deps.now()
    const today = todayInZone(org.timezone, now)
    const meta: UsageMeta = { orgId: org.id, userId, threadId }
    const decider = trackDecider(deps.decider, usageRecorder(deps), meta)
    const steps: RunStep[] = []
    const step = async (s: RunStep) => {
      steps.push(s)
      await run.emit("step", { runId: run.runId, ...s })
    }
    let kinds = wanted
    // Dos pedidos a la vez: el segundo no duplica lo que el primero ya dejó.
    const still = await missingPlans(deps, org.id, userId)
    kinds = kinds.filter((k) => still.includes(k))
    if (!kinds.length) {
      await reply(deps, run, org, threadId, meta, { base: "Ya tienes tu plan en Mi plan.", fixed: true })
      return
    }
    const subject = await loadSubject(deps, org, userId)
    const missing = kinds.flatMap((k) => aiContext(subject, k, today).missing.filter((m) => m.required))
    if (missing.length) {
      const fields = [...new Map(missing.map((m) => [m.field, m])).values()]
      await reply(deps, run, org, threadId, meta, {
        base: `Antes de armar tu plan me falta saber: ${listEs(fields.map((m) => m.label.toLowerCase()))}. Complétalo en tu ficha y me lo vuelves a pedir.`,
        fixed: true,
        parts: fields.map((m) => ({
          type: "question" as const,
          field: m.field,
          prompt: `${m.label}: ${m.impact}`,
          chips: m.chips,
          canAskClient: false,
          answered: false,
        })),
      })
      return
    }
    const made: { ref: PlanRef; cut: number }[] = []
    const needsPro: string[] = []
    const failed: string[] = []
    if (kinds.includes("routine")) {
      // Si esta parte falla (p. ej. el modelo no responde), lo ya hecho se queda y se dice qué faltó:
      // al volver a pedir el plan solo se arma lo que falta (`missingPlans`).
      try {
        const world = await planWorld(deps, org, "routine", userId, null, "directo")
        const r = await generateRoutine(world.exerciseList, firstPlanContext(world.routineCtx), decider, newRowId)
        run.check()
        const { draft, cut } = cutBlocked("routine", r.draft, world)
        if (draft) {
          const place = PLACE[world.routineCtx.equipment.places[0] ?? ""] ?? ""
          await step({
            key: "split",
            label: `Rutina de ${draft.days.length} días${place ? ` ${place}` : ""}`,
            detail: `Unos ${draft.sessionMinutes} minutos por sesión`,
            status: "done",
          })
          const ref = await save(deps, org, userId, threadId, "routine", draft, now, today)
          made.push({ ref, cut })
        } else {
          needsPro.push("tu rutina")
          await step({ key: "split", label: "Rutina", detail: "Necesita un profesional", status: "skipped" })
        }
        await step({
          key: "validate",
          label: world.routineCtx.newToTraining
            ? "Sin saltos ni impacto los primeros días"
            : "Revisé que cada ejercicio te sirva",
          detail: cut
            ? `Quité ${cut} ${cut === 1 ? "ejercicio que no te conviene" : "ejercicios que no te convienen"}`
            : null,
          status: "done",
        })
      } catch (err) {
        if (err instanceof RunCanceled) throw err
        deps.log(`Plan del directo: falló tu rutina: ${(err as Error).stack ?? (err as Error).message}`)
        failed.push("tu rutina")
        await step({ key: "split", label: "Rutina", detail: "No se pudo armar ahora", status: "skipped" })
      }
    }
    if (kinds.includes("diet")) {
      // Si esta parte falla (p. ej. el modelo no responde), lo ya hecho se queda y se dice qué faltó:
      // al volver a pedir el plan solo se arma lo que falta (`missingPlans`).
      try {
        const world = await planWorld(deps, org, "diet", userId, null, "directo")
        if (!world.dietCtx) {
          needsPro.push("tu dieta")
          await step({ key: "energy", label: "Dieta", detail: "Me falta tu peso y tu talla", status: "skipped" })
        } else {
          const r = await generateDiet(world.foodList, world.dietCtx, decider, newRowId)
          run.check()
          const { draft, cut } = cutBlocked("diet", r.draft, world)
          if (draft) {
            const avoid = world.dietCtx.avoidAllergens.includes("lactosa")
              ? "sin lactosa "
              : world.dietCtx.diet
                ? `${world.dietCtx.diet} `
                : ""
            await step({
              key: "energy",
              label: `Dieta ${avoid}de unas ${Math.round(draft.targets.kcal / 50) * 50} kcal`,
              detail: `${draft.meals.length} comidas al día`,
              status: "done",
            })
            const ref = await save(deps, org, userId, threadId, "diet", draft, now, today)
            made.push({ ref, cut })
          } else {
            needsPro.push("tu dieta")
            await step({ key: "energy", label: "Dieta", detail: "Necesita un profesional", status: "skipped" })
          }
        }
      } catch (err) {
        if (err instanceof RunCanceled) throw err
        deps.log(`Plan del directo: falló tu dieta: ${(err as Error).stack ?? (err as Error).message}`)
        failed.push("tu dieta")
        await step({ key: "energy", label: "Dieta", detail: "No se pudo armar ahora", status: "skipped" })
      }
    }
    if (made.length)
      await step({
        key: "apply",
        label: "Cuándo revisar tu avance",
        detail: `El ${weekdayName(addDays(today, 7))} ${Number(addDays(today, 7).slice(8))} miro cómo entrenaste y ajusto si hace falta`,
        status: "done",
      })
    const parts: AiPart[] = [{ type: "steps", steps }]
    for (const m of made) parts.push({ type: "assigned", plan: m.ref, startDate: today, at: now.toISOString() })
    const actions: Extract<AiPart, { type: "actions" }>["items"] = []
    // Lo que no se pudo armar: «Reintentar» vuelve a pedir el plan (POST /api/me/coach/plan), que arma solo eso.
    if (failed.length)
      actions.push({
        label: `Reintentar ${failed.length > 1 ? "lo que falta" : (failed[0] as string).replace("tu ", "la ")}`,
        action: "retry_plan",
      })
    if (needsPro.length)
      actions.push({
        label: "Buscar un profesional",
        action: "open_catalog",
        query: subject.profile.goal ? { goal: subject.profile.goal } : {},
      })
    if (actions.length) parts.push({ type: "actions", items: actions })
    const names = made.map((m) => m.ref.name)
    const notNow = failed.length ? `No pude armar ${listEs(failed)} ahora; reinténtalo en un momento. ` : ""
    const base = made.length
      ? `Listo, ${subject.firstName}: ya tienes ${listEs(names)} en Mi plan. ${
          needsPro.length ? `Para ${listEs(needsPro)} te conviene un profesional. ` : ""
        }${notNow}En una semana miro cómo te fue y ajusto si hace falta.`
      : failed.length
        ? `${notNow}${needsPro.length ? `Para ${listEs(needsPro)} te conviene un profesional.` : ""}`.trim()
        : `No puedo armar ${listEs(needsPro)} por mi cuenta con lo que hay en tu ficha: te conviene un profesional.`
    // Si algo falló, el texto va tal cual: la app y la persona tienen que leer qué faltó.
    await reply(deps, run, org, threadId, meta, { base, parts, fixed: !made.length || failed.length > 0 })
  }
}

/**
 * El primer plan del directo empieza un nivel más abajo de lo que declaró («Algo» → ejercicios de
 * principiante; avanzado → intermedio): nadie lo revisa antes de que entrene, y lo que falte de carga
 * lo pone la progresión del plan. Con un profesional, el nivel es el de la ficha.
 */
export function firstPlanContext(ctx: RoutineContext): RoutineContext {
  const level = ctx.level === "avanzado" ? "intermedio" : "principiante"
  return { ...ctx, level }
}

/** Guarda el plan como vigente (aprobado solo: el directo no pasa por nadie). */
async function save(
  deps: Deps,
  org: OrgRow,
  userId: string,
  threadId: string,
  kind: "routine" | "diet",
  draft: RoutineDraft | DietDraft,
  now: Date,
  today: string,
): Promise<PlanRef> {
  const meta = {
    orgId: org.id,
    clientId: userId,
    startDate: today,
    approvedBy: userId,
    approvedAt: now,
    threadId,
    draftVersionId: null,
    source: "ia" as const,
  }
  const id = await deps.db.transaction(async (tx) => {
    const planId =
      kind === "routine"
        ? await insertRoutine(tx, draft as RoutineDraft, meta)
        : await insertDiet(tx, draft as DietDraft, meta)
    await supersedePending(tx, { orgId: org.id, clientId: userId, kind })
    return planId
  })
  return { kind, id, version: 1, name: draft.name }
}

// ─── Chat (§8.2) ────────────────────────────────────────────────────────────────────────────────

const INTENTS: Record<CoachIntent, string> = {
  question_general:
    "Pregunta sobre su plan o su entrenamiento: qué toca hoy, cómo se hace un ejercicio, cuántos días, por qué así.",
  shorten_today: "Tiene poco tiempo hoy y quiere entrenar menos minutos, algo rápido o corto, un circuito.",
  swap_equipment:
    "Hoy no tiene el equipo o el lugar: no tiene barra, solo mancuernas, está en casa, en un hotel, de viaje, sin máquinas.",
  move_session:
    "Quiere mover o cambiar de día su sesión: entrenar otro día, pasar al sábado, domingo, mañana, no puede ese día.",
  pain_report: "Cuenta dolor, molestia, lesión o que algo le duele: rodilla, espalda, hombro, se lastimó.",
  diet_question: "Pregunta sobre su dieta o comida: qué comer, calorías, kcal, proteína, desayuno, almuerzo, cena.",
  plan_change:
    "Quiere un cambio permanente del plan: siempre, de ahora en adelante, más días, más difícil, subir peso, otra rutina.",
  other: "Otra cosa: saludo, gracias, ánimo.",
}

/** Lo que Jev clasifica (el simulado elige por palabras compartidas). */
export async function classifyIntent(deps: Deps, meta: UsageMeta, text: string): Promise<CoachIntent> {
  const decider = trackDecider(deps.decider, usageRecorder(deps), meta)
  const { answers } = await decider.ask({
    purpose: "coach_chat",
    state: { text },
    questions: {
      intent: {
        type: "choice",
        instructions: "¿Qué quiere la persona con este mensaje a su entrenador?",
        options: INTENTS,
      },
    },
  })
  const pick = ranked(answers.intent)[0] as CoachIntent | undefined
  return pick && pick in INTENTS ? pick : "other"
}

/** «Mejor hago el plan completo hoy»: quita el cambio de hoy (regla, sin IA). */
const RESTORE = /\b(plan (completo|normal)|como estaba|sin cambios? hoy|lo de siempre)\b/

export function coachChatJob(deps: Deps, ctx: OrgCtx, threadId: string, messageId: string, text: string) {
  return async (run: RunHandle) => {
    const org = ctx.org
    const userId = ctx.user.id
    const today = todayInZone(org.timezone, deps.now())
    const meta: UsageMeta = { orgId: org.id, userId, threadId }
    const say = (out: Parameters<typeof reply>[5]) => reply(deps, run, org, threadId, meta, { request: text, ...out })
    // Primero, el riesgo (§8.4): la detección de dolor corre siempre, diga lo que diga la intención.
    const pain = await screenText(deps, org.id, userId, text, { type: "message", refId: messageId, date: today })
    run.check()
    const intent = await classifyIntent(deps, meta, text)
    run.check()
    const risky = !!pain && (pain.alarm >= ALARM_OPEN || pain.pain >= PAIN_OPEN || pain.pregnancy >= PAIN_OPEN)
    if (risky || intent === "pain_report") return say(await riskPath(deps, org, userId, text, pain, messageId))

    const routine = await currentRoutine(deps, org.id, userId)
    if (RESTORE.test(norm(text))) {
      const removed = await deps.db
        .delete(planOverrides)
        .where(and(eq(planOverrides.orgId, org.id), eq(planOverrides.clientId, userId), eq(planOverrides.date, today)))
        .returning({ id: planOverrides.id })
      return say({
        base: removed.length
          ? "Listo, hoy vuelves a tu plan completo."
          : "Hoy ya tienes tu plan completo, sin cambios.",
        parts: [{ type: "actions", items: [{ label: "Ver Hoy", action: "open_today" }] }],
      })
    }
    if (intent === "shorten_today" || intent === "swap_equipment" || intent === "move_session") {
      if (!routine)
        return say({
          base: "Todavía no tienes rutina. Pídeme tu plan y lo armo.",
          fixed: true,
        })
      if (intent === "shorten_today") return say(await shortenToday(deps, org, userId, routine, text, today))
      if (intent === "swap_equipment") return say(await swapEquipment(deps, org, userId, routine, text, today))
      return say(await moveSession(deps, org, userId, routine, text, today))
    }
    if (intent === "plan_change") return say(await planChange(deps, org, userId))
    return say({ base: await planFacts(deps, org.id, userId, intent, today) })
  }
}

async function currentRoutine(deps: Deps, orgId: string, userId: string) {
  const id = await activePlanId(deps.db, orgId, userId, "routine")
  if (!id) return null
  const got = await planDraftOf(deps.db, orgId, { kind: "routine", id })
  return got?.kind === "routine" ? got : null
}

/** Hechos del plan para que Luna responda (nunca inventa: todo sale de aquí). */
async function planFacts(deps: Deps, orgId: string, userId: string, intent: CoachIntent, today: string) {
  const routine = await currentRoutine(deps, orgId, userId)
  const dietId = await activePlanId(deps.db, orgId, userId, "diet")
  const diet = dietId ? await planDraftOf(deps.db, orgId, { kind: "diet", id: dietId }) : null
  if (intent === "diet_question") {
    if (diet?.kind !== "diet") return "Todavía no tienes dieta. Pídeme tu plan y la armo."
    const d = diet.draft
    return `Tu dieta es de unas ${Math.round(d.targets.kcal / 50) * 50} kcal con ${Math.round(d.targets.proteinG)} g de proteína, en ${d.meals.length} comidas: ${listEs(d.meals.map((m) => m.name.toLowerCase()))}.`
  }
  if (!routine) return "Todavía no tienes rutina. Pídeme tu plan y la armo."
  const day = await dayForDate(deps, orgId, userId, routine.draft, today)
  const ovr = await overrideFor(deps, orgId, userId, today)
  const todayText = ovr
    ? `Hoy tienes «${ovr.label}».`
    : day
      ? `Hoy toca ${day.name}${day.focus ? ` (${day.focus.toLowerCase()})` : ""}: ${listEs(day.rows.map((r) => r.exercise.name.toLowerCase()))}.`
      : ""
  const base = `Tu plan tiene ${routine.draft.days.length} días por semana. ${todayText}`
  return intent === "other"
    ? `${base} Puedo acortar tu sesión de hoy, adaptarla al equipo que tengas, moverla de día o responder dudas de tu plan.`
    : `${base} Si me cuentas qué necesitas hoy, lo ajusto.`
}

// ─── Cambios de un día ─────────────────────────────────────────────────────────────────────────

type Reply = { base: string; parts?: AiPart[]; fixed?: boolean }

/** Deja el cambio de un día y su propuesta `auto_applied` (cuenta para «Ajusté tu plan», no para el tope semanal). */
async function applyDay(
  deps: Deps,
  org: OrgRow,
  userId: string,
  plan: Extract<PlanDraft, { kind: "routine" }>,
  o: {
    date: string
    dayKey: string
    dayName: string
    rows: RoutineRow[]
    label: string
    why: string
    rule: string
    circuit?: { minutes: number; rounds: number; restBetweenRoundsS: number }
    after?: RoutineDraft
    extraDates?: { date: string; label: string }[]
  },
) {
  const now = deps.now()
  const rows = o.rows.map((r) => ({ ...r, rowId: r.rowId.startsWith("ovr_") ? r.rowId : `ovr_${r.rowId}` }))
  const after = o.after ?? {
    ...plan.draft,
    days: plan.draft.days.map((d) => (d.key === o.dayKey ? { ...d, rows: o.rows } : d)),
  }
  await deps.db.transaction(async (tx) => {
    const [p] = await tx
      .insert(proposals)
      .values({
        orgId: org.id,
        clientId: userId,
        kind: "change_request",
        source: "coach",
        status: "auto_applied",
        rule: o.rule,
        target: o.dayKey,
        dedupeKey: `coach:${o.rule}:${o.date}:${now.getTime()}`,
        title: o.label,
        reason: o.why,
        why: o.why,
        writtenBy: "plantilla",
        planKind: "routine",
        planId: plan.ref.id,
        planVersion: plan.ref.version,
        scope: { dayId: o.dayKey, dayName: o.dayName },
        before: plan.draft,
        after,
        changes: [],
        appliesTo: { kind: "date", date: o.date },
        expiresAt: new Date(now.getTime() + 86_400_000),
        decidedBy: userId,
        decidedAt: now,
      })
      .returning({ id: proposals.id })
    const values = {
      routineDayId: o.dayKey,
      rows,
      proposalId: p?.id ?? null,
      label: o.label,
      minutes: o.circuit?.minutes ?? null,
      rounds: o.circuit?.rounds ?? null,
      restBetweenRoundsS: o.circuit?.restBetweenRoundsS ?? null,
      createdAt: now,
    }
    await tx
      .insert(planOverrides)
      .values({ orgId: org.id, clientId: userId, date: o.date, ...values })
      .onConflictDoUpdate({ target: [planOverrides.orgId, planOverrides.clientId, planOverrides.date], set: values })
    for (const x of o.extraDates ?? []) {
      const empty = { ...values, rows: [], label: x.label, minutes: null, rounds: null, restBetweenRoundsS: null }
      await tx
        .insert(planOverrides)
        .values({ orgId: org.id, clientId: userId, date: x.date, ...empty })
        .onConflictDoUpdate({
          target: [planOverrides.orgId, planOverrides.clientId, planOverrides.date],
          set: empty,
        })
    }
  })
  return rows
}

const SECONDS_PER_REP = 3
const TRANSITION_S = 15

/** Circuito de lo más importante del día, con el tiempo como límite (§8.2 `shorten_today`). */
export function buildCircuit(rows: RoutineRow[], minutes: number) {
  const rounds = minutes < 15 ? 2 : 3
  const restBetweenRoundsS = minutes >= 30 ? 60 : 45
  const work = (r: RoutineRow) => (r.durationS ?? (r.repsMax ?? 10) * SECONDS_PER_REP) + TRANSITION_S
  const budget = minutes * 60
  const picked: RoutineRow[] = []
  const total = (list: RoutineRow[]) =>
    rounds * list.reduce((a, x) => a + work(x), 0) + (rounds - 1) * restBetweenRoundsS
  // El orden del día ya pone primero lo principal (multiarticulares); el tiempo dice cuántos entran.
  for (const r of rows) {
    if (picked.length >= 2 && total([...picked, r]) > budget) break
    picked.push(r)
    if (picked.length >= 5) break
  }
  return {
    rounds,
    restBetweenRoundsS,
    /** Lo que dura de verdad (no lo que pidió): con pocos ejercicios puede quedar por debajo. */
    minutes: Math.max(1, Math.round(total(picked) / 60)),
    rows: picked.map((r) => ({ ...r, sets: rounds, restS: 0 })),
  }
}

async function shortenToday(
  deps: Deps,
  org: OrgRow,
  userId: string,
  plan: Extract<PlanDraft, { kind: "routine" }>,
  text: string,
  today: string,
): Promise<Reply> {
  const day = await dayForDate(deps, org.id, userId, plan.draft, today)
  if (!day?.rows.length) return { base: "Hoy no tienes sesión en tu plan: descansa.", fixed: true }
  const asked = minutesFromText(text)
  const minutes = Math.max(10, Math.min(asked ?? 20, 45))
  if (asked && estimateDayMinutes(day.rows) <= asked)
    return {
      base: `Tu ${day.name} ya entra en ${asked} minutos tal como está: no hace falta cambiarlo.`,
      parts: [{ type: "actions", items: [{ label: "Ver Hoy", action: "open_today" }] }],
    }
  const c = buildCircuit(day.rows, minutes)
  const label = "Hoy · circuito"
  const rows = await applyDay(deps, org, userId, plan, {
    date: today,
    dayKey: day.key,
    dayName: day.name,
    rows: c.rows,
    label,
    rule: "shorten_today",
    why: `Pidió entrenar ${minutes} minutos: circuito de ${c.rows.length} ejercicios, ${c.rounds} vueltas, unos ${c.minutes} minutos.`,
    circuit: { minutes: c.minutes, rounds: c.rounds, restBetweenRoundsS: c.restBetweenRoundsS },
  })
  return {
    base: `Haz un circuito con lo más importante de tu ${day.name}: ${listEs(c.rows.map((r) => r.exercise.name.toLowerCase()))}, ${c.rounds} vueltas con ${c.restBetweenRoundsS} segundos entre vueltas. Son unos ${c.minutes} minutos${
      c.minutes > minutes ? ", lo mínimo para que valga la pena" : ""
    }. Te lo dejé listo en Hoy, solo por esta vez.`,
    parts: [
      {
        type: "today_override",
        date: today,
        label,
        minutes: c.minutes,
        rows,
        rounds: c.rounds,
        restBetweenRoundsS: c.restBetweenRoundsS,
      },
      {
        type: "actions",
        items: [
          { label: "Ver Hoy", action: "open_today" },
          { label: "Mejor el plan completo", action: "send", request: "Mejor hago el plan completo hoy" },
        ],
      },
    ],
  }
}

async function swapEquipment(
  deps: Deps,
  org: OrgRow,
  userId: string,
  plan: Extract<PlanDraft, { kind: "routine" }>,
  text: string,
  today: string,
): Promise<Reply> {
  const day = await dayForDate(deps, org.id, userId, plan.draft, today)
  if (!day?.rows.length) return { base: "Hoy no tienes sesión en tu plan: descansa.", fixed: true }
  const world = await planWorld(deps, org, "routine", userId, text, "directo")
  const alt = await buildAlternative("equipment", text, plan.draft, day.key, world, null)
  const newDay = alt.after.days.find((d) => d.key === day.key)
  const changed =
    JSON.stringify(newDay?.rows.map((r) => r.exerciseId)) !== JSON.stringify(day.rows.map((r) => r.exerciseId))
  if (!newDay || !changed)
    return {
      base: alt.note,
      parts: [{ type: "actions", items: [{ label: "Ver Hoy", action: "open_today" }] }],
    }
  // Lo que quedó tiene que pasar como directo (§8.3); si algo bloquea, se quita.
  const safe = cutBlocked("routine", alt.after, world).draft
  const rowsSafe = safe?.days.find((d) => d.key === day.key)?.rows ?? []
  if (!rowsSafe.length)
    return { base: "Con ese equipo no puedo armar tu día de hoy sin riesgo: mejor descansa hoy.", fixed: true }
  const label = alt.title
  const rows = await applyDay(deps, org, userId, plan, {
    date: today,
    dayKey: day.key,
    dayName: day.name,
    rows: rowsSafe,
    label,
    rule: "swap_equipment",
    why: alt.why,
    after: safe ?? alt.after,
  })
  return {
    base: `${alt.note.replace(/ ¡Buen entrenamiento!$/, "")} Te lo dejé listo en Hoy, solo por esta vez.`,
    parts: [
      { type: "today_override", date: today, label, minutes: estimateDayMinutes(rowsSafe), rows },
      { type: "actions", items: [{ label: "Ver Hoy", action: "open_today" }] },
    ],
  }
}

/** «al domingo», «para el sábado», «mañana»: la fecha de esta semana (o la que viene si ya pasó). */
export function weekdayDates(text: string, today: string) {
  const t = norm(text)
  const idx = (w: string) => WEEKDAYS.findIndex((d) => norm(d) === w)
  const dateOf = (i: number) => {
    const d = addDays(mondayOf(today), i)
    return d < today ? addDays(d, 7) : d
  }
  const named = [...t.matchAll(/\b(lunes|martes|miercoles|jueves|viernes|sabado|domingo|manana|hoy)\b/g)].map((m) => ({
    word: m[1] as string,
    at: m.index ?? 0,
  }))
  const toDate = (w: string) => (w === "hoy" ? today : w === "manana" ? addDays(today, 1) : dateOf(idx(w)))
  const DAYS_RE = "(lunes|martes|miercoles|jueves|viernes|sabado|domingo|manana)"
  // «al domingo» / «para el domingo» manda sobre un «el sábado» suelto («quiero correr el sábado, ¿la paso al domingo?»).
  const target =
    t.match(new RegExp(`\\b(?:al|para el|para)\\s+${DAYS_RE}\\b`))?.[1] ??
    t.match(new RegExp(`\\bel\\s+${DAYS_RE}\\b`))?.[1] ??
    null
  const source = t.match(/\bdel\s+(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/)?.[1] ?? null
  const to = target ?? named.at(-1)?.word ?? null
  const from = source ?? named.find((n) => n.word !== to)?.word ?? "hoy"
  return { from: toDate(from), to: to ? toDate(to) : null }
}

const weekdayName = (date: string) => WEEKDAYS[(new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7] as string

async function moveSession(
  deps: Deps,
  org: OrgRow,
  userId: string,
  plan: Extract<PlanDraft, { kind: "routine" }>,
  text: string,
  today: string,
): Promise<Reply> {
  const { from, to } = weekdayDates(text, today)
  if (!to || to === from)
    return { base: "¿A qué día quieres mover tu sesión? Dime, por ejemplo, «al domingo».", fixed: true }
  const day = await dayForDate(deps, org.id, userId, plan.draft, from)
  const usesWeekdays = plan.draft.days.some((d) => d.weekday)
  if (!day?.rows.length || (usesWeekdays && day.weekday !== ((new Date(`${from}T12:00:00Z`).getUTCDay() + 6) % 7) + 1))
    return { base: `El ${weekdayName(from)} no tienes sesión en tu plan, así que no hay nada que mover.`, fixed: true }
  const busy = plan.draft.days.find((d) => d.weekday === ((new Date(`${to}T12:00:00Z`).getUTCDay() + 6) % 7) + 1)
  if (busy)
    return {
      base: `El ${weekdayName(to)} ya tienes tu ${busy.name}; dos sesiones juntas no te convienen. ¿Prefieres otro día?`,
      fixed: true,
    }
  const label = `${day.name} · movido del ${weekdayName(from)}`
  const rows = await applyDay(deps, org, userId, plan, {
    date: to,
    dayKey: day.key,
    dayName: day.name,
    rows: day.rows,
    label,
    rule: "move_session",
    why: `Movió su ${day.name} del ${weekdayName(from)} al ${weekdayName(to)}.`,
    extraDates: [{ date: from, label: `Descanso · tu ${day.name} pasó al ${weekdayName(to)}` }],
  })
  return {
    base: `Moví tu ${day.name} del ${weekdayName(from)} al ${weekdayName(to)}, solo esta semana. El ${weekdayName(from)} queda de descanso.`,
    parts: [
      { type: "today_override", date: to, label, minutes: estimateDayMinutes(day.rows), rows },
      { type: "actions", items: [{ label: "Ver Hoy", action: "open_today" }] },
    ],
  }
}

// ─── Riesgo (§8.4) ─────────────────────────────────────────────────────────────────────────────

/** Pausa lo que carga esa articulación (`jointLoad ≥ 2`) en la rutina vigente. Devuelve lo pausado. */
export async function pauseForJoint(deps: Deps, org: OrgRow, userId: string, joint: Joint) {
  const id = await activePlanId(deps.db, org.id, userId, "routine")
  if (!id) return []
  const world = await planWorld(deps, org, "routine", null, null)
  const rows = await deps.db
    .select({ row: routineExercises })
    .from(routineExercises)
    .innerJoin(routineDays, eq(routineDays.id, routineExercises.dayId))
    .where(and(eq(routineDays.routineId, id), isNull(routineExercises.pausedAt)))
  const now = deps.now()
  const out: { exerciseName: string; rowId: string }[] = []
  for (const { row } of rows) {
    const ex = world.exercises.get(row.exerciseId)
    if ((ex?.safety?.jointLoad[joint] ?? 0) < INJURY_LOAD_MIN) continue
    await deps.db
      .update(routineExercises)
      .set({ pausedAt: now, pausedReason: `dolor:${joint}`, resumedAt: null })
      .where(eq(routineExercises.id, row.id))
    out.push({ exerciseName: ex?.name ?? "", rowId: row.id })
  }
  // Un cambio de un día ya guardado (circuito, sesión movida) tampoco puede traer lo que carga esa zona.
  const loads = (exerciseId: string) =>
    (world.exercises.get(exerciseId)?.safety?.jointLoad[joint] ?? 0) >= INJURY_LOAD_MIN
  const ahead = await deps.db
    .select()
    .from(planOverrides)
    .where(
      and(
        eq(planOverrides.orgId, org.id),
        eq(planOverrides.clientId, userId),
        gte(planOverrides.date, todayInZone(org.timezone, now)),
      ),
    )
  for (const o of ahead) {
    const all = o.rows as RoutineRow[]
    const rows = all.filter((r) => !loads(r.exerciseId))
    if (rows.length === all.length) continue
    // Si no queda nada, el día vuelve a su plan (ya sin lo pausado); un override vacío se leería como descanso.
    if (rows.length) await deps.db.update(planOverrides).set({ rows }).where(eq(planOverrides.id, o.id))
    else await deps.db.delete(planOverrides).where(eq(planOverrides.id, o.id))
  }
  return out
}

/**
 * El camino de riesgo: no ajusta nada solo. Pausa lo que carga la zona, deja la propuesta `blocked_risk` (la tarjeta
 * «Esto no lo ajusto por mi cuenta») y responde con plantilla fija, más «ve a un médico» si es una señal de alarma.
 */
async function riskPath(
  deps: Deps,
  org: OrgRow,
  userId: string,
  text: string,
  pain: PainResult | null,
  sourceRefId: string,
): Promise<Reply> {
  const alarm = !!pain && pain.alarm >= ALARM_OPEN
  const pregnant = !!pain && pain.pregnancy >= PAIN_OPEN
  // La articulación solo cuenta si el texto habla de dolor (una alarma sin dolor no pausa nada).
  const joint = pain && pain.pain >= PAIN_MENTION ? pain.joint : null
  // Jev vio dolor pero el detector no llegó a abrir la señal: se abre igual (es lo prudente).
  if (!alarm && !pregnant && (!pain || pain.pain < PAIN_OPEN)) {
    await deps.db.insert(riskSignals).values({
      userId,
      orgId: org.id,
      kind: "dolor",
      joint,
      detail: joint ? `Mencionó dolor en ${JOINT_NAME[joint]}` : "Mencionó dolor",
      sourceType: "coach",
      sourceRefId,
      quote: text.slice(0, 280),
    })
  }
  // Con alarma o embarazo la detección no anota la lesión; sin ella, lo pausado no tendría cómo volver.
  if (joint) await ensureInjury(deps, userId, joint, text, todayInZone(org.timezone, deps.now()))
  const paused = joint ? await pauseForJoint(deps, org, userId, joint) : []
  await blockRisk(deps, org, userId, {
    ...(joint ? { days: NO_EXPIRY_DAYS } : {}),
    rule: alarm ? "alarm" : pregnant ? "pregnancy" : "pain_reported",
    target: joint ? `joint:${joint}` : alarm ? "alarm" : pregnant ? "pregnancy" : "pain",
    title: joint ? `Molestia en ${JOINT_NAME[joint]}` : alarm ? "Señal de alarma" : "Una señal a cuidar",
    reason: `Escribió: «${text.slice(0, 140)}»`,
  })
  const where = joint ? JOINT_NAME[joint] : "esa zona"
  const body = pregnant
    ? "Un embarazo cambia lo que conviene entrenar, y eso no lo ajusto por mi cuenta: necesitas un profesional que te acompañe. No subo ni agrego nada hasta entonces."
    : paused.length
      ? `No sé si es por un ejercicio o por otra cosa, y cambiarte el plan a ciegas podría empeorarlo. Mientras tanto pausé lo que carga ${where}:`
      : `No sé si es por un ejercicio o por otra cosa, y cambiarte el plan a ciegas podría empeorarlo. Ningún ejercicio de tu plan carga ${where}; si molesta al entrenar, para.`
  const keep =
    joint && LOWER.includes(joint)
      ? "Seguir con el torso por ahora"
      : joint
        ? "Seguir con lo demás por ahora"
        : "Seguir por ahora"
  return {
    base: alarm
      ? `Lo que me cuentas puede ser serio: ve a un médico antes de volver a entrenar. ${body}`
      : `Una molestia así necesita a una persona, no la ajusto por mi cuenta. ${body}`,
    fixed: true,
    parts: [
      {
        type: "risk",
        title: alarm ? "Esto necesita un médico" : "Esto no lo ajusto por mi cuenta",
        body,
        paused,
        alarm: alarm || joint ? ALARM_TEXT : null,
        joint,
      },
      {
        type: "actions",
        items: [
          { label: "Buscar un profesional", action: "open_catalog", query: joint ? { joint } : {} },
          ...(alarm ? [] : [{ label: keep, action: "keep_going" as const }]),
        ],
      },
    ],
  }
}

async function ensureInjury(deps: Deps, userId: string, joint: Joint, text: string, today: string) {
  const [open] = await deps.db
    .select({ id: clientInjuries.id })
    .from(clientInjuries)
    .where(and(eq(clientInjuries.userId, userId), eq(clientInjuries.joint, joint), eq(clientInjuries.status, "activa")))
  if (!open)
    await deps.db.insert(clientInjuries).values({
      userId,
      joint,
      side: null,
      description: text.slice(0, 200),
      since: today,
      source: "ia_detectada",
    })
}

/** La propuesta `blocked_risk` (una abierta por motivo): no se aplica ni vence; se cierra al resolver la señal. */
async function blockRisk(
  deps: Deps,
  org: OrgRow,
  userId: string,
  o: { rule: string; target: string; title: string; reason: string; days?: number },
) {
  const [open] = await deps.db
    .select({ id: proposals.id })
    .from(proposals)
    .where(
      and(
        eq(proposals.orgId, org.id),
        eq(proposals.clientId, userId),
        eq(proposals.target, o.target),
        eq(proposals.status, "blocked_risk"),
      ),
    )
  if (open) return
  const plan = await currentRoutine(deps, org.id, userId)
  const dietId = plan ? null : await activePlanId(deps.db, org.id, userId, "diet")
  const any = plan ?? (dietId ? await planDraftOf(deps.db, org.id, { kind: "diet", id: dietId }) : null)
  if (!any) return
  const now = deps.now()
  await deps.db.insert(proposals).values({
    orgId: org.id,
    clientId: userId,
    kind: any.kind === "routine" ? "routine_adjust" : "diet_adjust",
    source: "coach",
    status: "blocked_risk",
    priority: "risk",
    rule: o.rule,
    target: o.target,
    dedupeKey: `coach:risk:${o.target}:${now.getTime()}`,
    title: o.title,
    reason: o.reason,
    why: "Con una señal de riesgo no ajusto el plan por mi cuenta: recomiendo un profesional.",
    writtenBy: "plantilla",
    planKind: any.kind,
    planId: any.ref.id,
    planVersion: any.ref.version,
    before: any.draft,
    after: any.draft,
    changes: [],
    // Con articulación no vence: sigue hasta que la persona marca resuelta la molestia. Sin ella (alarma, embarazo,
    // pérdida rápida) vence sola: `expireDue` la pasa a `expired` y el entrenador vuelve a ajustar.
    expiresAt: new Date(now.getTime() + (o.days ?? RISK_DAYS[o.target] ?? 7) * 86_400_000),
  })
}

/**
 * La persona marcó resuelta su molestia (§8.4 punto 5): se cierran sus señales de dolor de esa articulación, la
 * propuesta bloqueada queda superada y lo pausado vuelve con una serie menos la primera semana.
 */
export async function resolveJoint(deps: Deps, userId: string, joint: Joint) {
  // Solo lo del entrenador IA, en su espacio personal: las señales de un espacio con profesional las cierra él.
  const personal = await personalOrgOf(deps.db, userId)
  if (!personal) return 0
  const now = deps.now()
  const [still] = await deps.db
    .select({ id: clientInjuries.id })
    .from(clientInjuries)
    .where(and(eq(clientInjuries.userId, userId), eq(clientInjuries.joint, joint), eq(clientInjuries.status, "activa")))
  if (still) return 0
  await deps.db
    .update(riskSignals)
    .set({ closedAt: now })
    .where(
      and(
        eq(riskSignals.userId, userId),
        eq(riskSignals.orgId, personal.id),
        eq(riskSignals.kind, "dolor"),
        eq(riskSignals.joint, joint),
        isNull(riskSignals.closedAt),
      ),
    )
  await deps.db
    .update(proposals)
    .set({ status: "superseded", decidedAt: now })
    .where(
      and(
        eq(proposals.orgId, personal.id),
        eq(proposals.clientId, userId),
        eq(proposals.source, "coach"),
        eq(proposals.status, "blocked_risk"),
        eq(proposals.target, `joint:${joint}`),
      ),
    )
  const back = await deps.db
    .update(routineExercises)
    .set({ pausedAt: null, pausedReason: null, resumedAt: now })
    .where(
      and(
        isNotNull(routineExercises.pausedAt),
        eq(routineExercises.pausedReason, `dolor:${joint}`),
        inArray(
          routineExercises.dayId,
          deps.db
            .select({ id: routineDays.id })
            .from(routineDays)
            .innerJoin(routines, eq(routines.id, routineDays.routineId))
            .where(and(eq(routines.orgId, personal.id), eq(routines.clientId, userId), eq(routines.active, true))),
        ),
      ),
    )
    .returning({ id: routineExercises.id })
  return back.length
}

// ─── Ajustes solos dentro de los límites (§8.1, §8.3) ──────────────────────────────────────────

/** Ajustes permanentes que aplicó solo esta semana, por plan. */
async function autoThisWeek(deps: Deps, org: OrgRow, userId: string, kind: "routine" | "diet") {
  const monday = mondayOf(todayInZone(org.timezone, deps.now()))
  const rows = await deps.db
    .select({ appliesTo: proposals.appliesTo, decidedAt: proposals.decidedAt })
    .from(proposals)
    .where(
      and(
        eq(proposals.orgId, org.id),
        eq(proposals.clientId, userId),
        eq(proposals.planKind, kind),
        eq(proposals.status, "auto_applied"),
        gte(proposals.decidedAt, new Date(`${addDays(monday, -1)}T00:00:00Z`)),
      ),
    )
  return rows.filter(
    (r) => r.appliesTo.kind === "permanent" && r.decidedAt && todayInZone(org.timezone, r.decidedAt) >= monday,
  ).length
}

async function lastKcalChange(deps: Deps, org: OrgRow, userId: string) {
  const rows = await deps.db
    .select({ before: proposals.before, after: proposals.after, decidedAt: proposals.decidedAt })
    .from(proposals)
    .where(
      and(
        eq(proposals.orgId, org.id),
        eq(proposals.clientId, userId),
        eq(proposals.planKind, "diet"),
        eq(proposals.status, "auto_applied"),
      ),
    )
    .orderBy(desc(proposals.decidedAt))
    .limit(10)
  const hit = rows.find((r) => (r.before as DietDraft).targets.kcal !== (r.after as DietDraft).targets.kcal)
  return hit?.decidedAt ? todayInZone(org.timezone, hit.decidedAt) : null
}

type WatchDraft = Draft

/**
 * El vigilante en un espacio `personal` (lo llama `watchClient`): lo de riesgo queda bloqueado (y, con dolor, pausa);
 * lo demás se aplica solo si pasa los límites del §8.3 y la seguridad del directo. Devuelve lo aplicado.
 */
export async function coachApply(deps: Deps, org: OrgRow, userId: string, drafts: WatchDraft[]) {
  const applied: ProposalRow[] = []
  const today = todayInZone(org.timezone, deps.now())
  const isRisk = (d: WatchDraft) => d.rule === "pain_reported" || d.rule === "weight_fast" || d.priority === "risk"
  // §8.4: con una señal de riesgo abierta, pausar es lo único automático; nada más se aplica.
  const blocked = (await riskOpen(deps, org, userId)) || drafts.some(isRisk)
  // §2.4: con un embarazo marcado (en el filtro de salud o contado en el chat), la dieta no se ajusta sola.
  const pregnant = await pregnancyOpen(deps, userId)
  // Prueba vencida sin suscripción: el entrenador IA no ajusta nada (lo de riesgo sí se registra y pausa).
  const lapsed = subscriptionOf(org, deps.now()).status === "lapsed"
  // §2.4: un «sí» en el filtro de salud sin visto bueno frena el plan nuevo y también los ajustes solos, aunque ya
  // tuviera plan (lo marcó después, desde «Actualizar mi salud»). Lo de riesgo sí se registra y pausa.
  const uncleared = (await latestParq(deps.db, userId))?.status === "needs_clearance"
  for (const d of drafts) {
    if (isRisk(d)) {
      const joint = d.target.startsWith("joint:") ? (d.target.slice(6) as Joint) : null
      const painJoint = d.rule === "pain_reported" ? (joint ?? jointOfEvidence(d)) : null
      if (painJoint) await pauseForJoint(deps, org, userId, painJoint)
      await blockRisk(deps, org, userId, {
        rule: d.rule,
        target: painJoint ? `joint:${painJoint}` : d.rule,
        ...(painJoint ? { days: NO_EXPIRY_DAYS } : {}),
        title: d.title,
        reason: d.reason,
      })
      continue
    }
    if (blocked || lapsed || uncleared) continue
    const kind = d.base.kind
    if (kind === "diet" && pregnant) continue
    const world = await planWorld(deps, org, kind, userId, null, "directo")
    const subject = world.subject
    const check =
      kind === "routine"
        ? withinDirectLimits({
            kind,
            rule: d.rule,
            before: d.base.draft as RoutineDraft,
            after: d.after as RoutineDraft,
            exercises: world.exercises,
            autoThisWeek: await autoThisWeek(deps, org, userId, kind),
          })
        : withinDirectLimits({
            kind,
            rule: d.rule,
            before: d.base.draft as DietDraft,
            after: d.after as DietDraft,
            autoThisWeek: await autoThisWeek(deps, org, userId, kind),
            lastKcalChange: await lastKcalChange(deps, org, userId),
            today,
            kcalFloor: KCAL_FLOOR[subject?.profile.sex ?? "x"],
          })
    if (!check.ok) continue
    if (d.appliesTo?.kind === "date") continue
    if (evaluate(kind, d.after, world).some((w) => w.severity === "block")) continue
    const title = d.title.charAt(0).toLowerCase() + d.title.slice(1)
    const row = await createProposal(deps, org, {
      ...d,
      clientId: userId,
      source: "coach",
      clientNote: `Ajusté tu ${kind === "routine" ? "rutina" : "dieta"}: ${title}.`,
    })
    if (!row) continue
    const done = await approveProposal(deps, org, row, { id: userId, name: COACH_NAME }, { auto: true }).catch(
      async (err: Error) => {
        deps.log(`El entrenador IA no pudo aplicar ${row.id}: ${err.message}`)
        // Aquí nadie aprueba: no puede quedar pendiente.
        await deps.db
          .update(proposals)
          .set({ status: "superseded" })
          .where(and(eq(proposals.id, row.id), eq(proposals.status, "pending")))
        return null
      },
    )
    if (done) applied.push(done.proposal)
  }
  return applied
}

function jointOfEvidence(d: WatchDraft): Joint | null {
  for (const e of d.evidence as { joint?: Joint }[]) if (e.joint) return e.joint
  return null
}

/** Señal de embarazo abierta (del filtro de salud o del chat). */
async function pregnancyOpen(deps: Deps, userId: string) {
  const [row] = await deps.db
    .select({ id: riskSignals.id })
    .from(riskSignals)
    .where(and(eq(riskSignals.userId, userId), eq(riskSignals.kind, "embarazo"), isNull(riskSignals.closedAt)))
    .limit(1)
  return !!row
}

/** `plan_change`: corre el vigilante ahora, con los límites; dice qué aplicó o por qué no. */
/** Hay una `blocked_risk` vigente: el entrenador no ajusta nada solo (§8.4). */
export async function riskOpen(deps: Deps, org: OrgRow, userId: string) {
  const [row] = await deps.db
    .select({ id: proposals.id })
    .from(proposals)
    .where(
      and(
        eq(proposals.orgId, org.id),
        eq(proposals.clientId, userId),
        eq(proposals.status, "blocked_risk"),
        gt(proposals.expiresAt, deps.now()),
      ),
    )
    .limit(1)
  return !!row
}

/** La señal abierta es de una articulación (se cierra al marcar resuelta la molestia) y no de las que vencen solas. */
async function riskJoint(deps: Deps, org: OrgRow, userId: string) {
  const rows = await deps.db
    .select({ target: proposals.target })
    .from(proposals)
    .where(
      and(
        eq(proposals.orgId, org.id),
        eq(proposals.clientId, userId),
        eq(proposals.status, "blocked_risk"),
        gt(proposals.expiresAt, deps.now()),
      ),
    )
  return rows.some((r) => String(r.target ?? "").startsWith("joint:"))
}

async function planChange(deps: Deps, org: OrgRow, userId: string): Promise<Reply> {
  if (await riskOpen(deps, org, userId))
    return {
      base: (await riskJoint(deps, org, userId))
        ? "Mientras tengas una molestia abierta no cambio tu plan por mi cuenta. Cuando la marques resuelta en tu ficha, vuelvo a ajustarlo; si quieres, busca un profesional."
        : "Por lo que me contaste hace poco, por unos días no cambio tu plan por mi cuenta. Pasado ese tiempo vuelvo a ajustarlo; si quieres, busca un profesional.",
      fixed: true,
      parts: [{ type: "actions", items: [{ label: "Buscar un profesional", action: "open_catalog", query: {} }] }],
    }
  const { watchClient } = await import("./watcher")
  const applied = (await watchClient(deps, org, userId)) as ProposalRow[]
  const done = applied.filter((p) => p.status === "auto_applied")
  if (done.length)
    return {
      base: `Revisé cómo vienes y ajusté tu plan: ${listEs(done.map((p) => p.title.charAt(0).toLowerCase() + p.title.slice(1)))}.`,
      parts: [{ type: "actions", items: [{ label: "Ver Hoy", action: "open_today" }] }],
    }
  const full =
    (await autoThisWeek(deps, org, userId, "routine")) >= COACH_MAX_PER_WEEK &&
    (await autoThisWeek(deps, org, userId, "diet")) >= COACH_MAX_PER_WEEK
  return {
    base: full
      ? "Ya ajusté tu plan esta semana: hago como mucho un cambio por semana para que tu cuerpo se adapte. La próxima semana lo vuelvo a mirar."
      : "Los cambios permanentes los hago mirando tus entrenamientos: subo la carga cuando completas todo fácil en 2 sesiones. Por ahora tu plan sigue igual; si hoy necesitas algo distinto, dime y lo ajusto solo por hoy.",
  }
}
