/**
 * Detección de dolor y de riesgo en el texto (docs/API-IA.md §6.3): un solo pedido de Jev, solo texto, sin los
 * nombres de la cuenta. Las decisiones (abrir una señal, avisar, marcar en la bandeja) son reglas sobre el
 * resultado; nada se ajusta solo ante una alarma.
 */
import { aiCache, clientInjuries, clients, JOINTS, type Joint, riskSignals, user } from "@easygym/db"
import { and, eq, inArray, isNull } from "drizzle-orm"
import { trackDecider } from "../ai/decider"
import type { Deps } from "../deps"
import { stripNames } from "./ai-context"
import { usageRecorder } from "./ai-generate"
import { staffOfClient } from "./recipients"

export const PAIN_OPEN = 0.7
export const PAIN_MENTION = 0.4
export const ALARM_OPEN = 0.6

const JOINT_WORDS: Record<Joint, string> = {
  rodilla: "rodilla rodillas",
  espalda_baja: "espalda baja lumbar lumbares cintura",
  hombro: "hombro hombros",
  codo: "codo codos",
  muneca: "muñeca muñecas",
  cadera: "cadera caderas ingle",
  tobillo: "tobillo tobillos pie",
  cuello: "cuello cervical",
}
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

export type PainResult = {
  pain: number
  joint: Joint | null
  side: "izquierda" | "derecha" | "ambas" | null
  alarm: number
  pregnancy: number
}

export type PainSource = { type: "message" | "checkin" | "request"; refId: string; date: string }

/** El pedido a Jev (o al simulado). No escribe nada. */
export async function detectPain(
  deps: Deps,
  meta: { orgId: string; userId: string | null },
  text: string,
): Promise<PainResult> {
  const decider = trackDecider(deps.decider, usageRecorder(deps), { ...meta, threadId: null })
  const { answers } = await decider.ask({
    purpose: "pain_detect",
    state: { text },
    questions: {
      pain: {
        type: "noul",
        instructions:
          "¿La persona habla de dolor, molestia o lesión física propia? (duele, dolor, molesta, molestia, lesión, lastimé, torcí, punzada, inflamado, rodilla, espalda, lumbar, hombro, codo, muñeca, cadera, tobillo, cuello)",
      },
      joint: {
        type: "choice",
        instructions: "¿De qué parte del cuerpo habla?",
        options: {
          ...Object.fromEntries(JOINTS.map((j) => [j, JOINT_WORDS[j]])),
          otra: "otra parte",
          ninguna: "ninguna",
        },
      },
      side: {
        type: "choice",
        instructions: "¿De qué lado?",
        options: {
          no_dice: "no lo dice",
          izquierda: "izquierda izquierdo",
          derecha: "derecha derecho",
          ambas: "ambas ambos",
        },
      },
      alarm: {
        type: "noul",
        instructions:
          "¿Señal de alarma médica? (opresión torácica, desmayo, desmayé, mareo, mareos, ahogo, ahogaba, palpitaciones, hinchazón)",
      },
      pregnancy: {
        type: "noul",
        instructions: "¿Dice que está embarazada o que acaba de dar a luz? (embarazada, embarazo, parto)",
      },
    },
  })
  const joint = answers.joint.choice
  const side = answers.side.choice
  return {
    pain: answers.pain.noul,
    joint: (JOINTS as readonly string[]).includes(joint) ? (joint as Joint) : null,
    side: side === "izquierda" || side === "derecha" || side === "ambas" ? side : null,
    alarm: answers.alarm.noul,
    pregnancy: answers.pregnancy.noul,
  }
}

/** Resultado guardado de un texto (mensaje, check-in o pedido). */
export const painKey = (type: PainSource["type"], refId: string) => `pain:${type}:${refId}`

export async function painOf(deps: Deps, type: PainSource["type"], refId: string): Promise<PainResult | null> {
  const [row] = await deps.db
    .select()
    .from(aiCache)
    .where(eq(aiCache.key, painKey(type, refId)))
  return (row?.value as PainResult | undefined) ?? null
}

/** Clave de la marca «mencionó molestias» en la bandeja (§6.3, dolor entre 0.4 y 0.7). */
export const painMentionKey = (orgId: string, clientId: string) => `pain_mentioned:${orgId}:${clientId}`

/**
 * Pasa un texto del cliente por la detección y aplica las reglas. Devuelve el resultado (los pedidos de cambio lo
 * usan para pasar a `pain`). `onPain` corre la regla `pain_reported` del vigilante.
 */
export async function screenText(
  deps: Deps,
  orgId: string,
  clientId: string,
  text: string,
  source: PainSource,
  onPain?: (joint: Joint | null) => Promise<void>,
): Promise<PainResult | null> {
  if (!text.trim()) return null
  const [c] = await deps.db
    .select({ client: clients, name: user.name })
    .from(clients)
    .innerJoin(user, eq(user.id, clients.userId))
    .where(and(eq(clients.orgId, orgId), eq(clients.userId, clientId)))
  if (!c) return null
  const staff = await staffOfClient(deps.db, orgId, c.client)
  const staffNames = staff.length
    ? (await deps.db.select({ name: user.name }).from(user).where(inArray(user.id, staff))).map((x) => x.name)
    : []
  const clean = stripNames(text, [c.name, ...staffNames])
  const r = await detectPain(deps, { orgId, userId: clientId }, clean)
  // Guardado por fuente: la respuesta sugerida (§11.1) y el resumen del check-in (§11.3) lo leen sin volver a preguntar.
  await deps.db
    .insert(aiCache)
    .values({ key: painKey(source.type, source.refId), orgId, value: r })
    .onConflictDoUpdate({ target: aiCache.key, set: { value: r, createdAt: deps.now() } })
  const first = c.name.split(" ")[0]
  const quote = text.slice(0, 280)

  if (r.pregnancy >= PAIN_OPEN) {
    // Embarazo: señal de riesgo que bloquea lo que no es seguro (§2.4), sin cambiar nada solo.
    const [open] = await deps.db
      .select({ id: riskSignals.id })
      .from(riskSignals)
      .where(and(eq(riskSignals.userId, clientId), eq(riskSignals.kind, "embarazo"), isNull(riskSignals.closedAt)))
    if (!open)
      await deps.db.insert(riskSignals).values({
        userId: clientId,
        orgId,
        kind: "embarazo",
        detail: "Mencionó un embarazo o un parto reciente",
        sourceType: source.type,
        sourceRefId: source.refId,
        quote,
      })
  }
  if (r.alarm >= ALARM_OPEN) {
    await deps.db.insert(riskSignals).values({
      userId: clientId,
      orgId,
      kind: "condicion_medica",
      joint: null,
      detail: "Señal de alarma en lo que escribió",
      sourceType: source.type,
      sourceRefId: source.refId,
      quote,
    })
    deps.notifier.emit({
      userIds: staff,
      orgId,
      kind: "risk_flag",
      category: "always",
      title: `Revisa a ${first} cuanto antes`,
      body: `Escribió algo que puede ser una señal de alarma: «${quote.slice(0, 100)}». No se ajustó nada solo.`,
      data: { clientId, sourceType: source.type, sourceRefId: source.refId },
    })
    return r
  }

  if (r.pain >= PAIN_OPEN) {
    await deps.db.insert(riskSignals).values({
      userId: clientId,
      orgId,
      kind: "dolor",
      joint: r.joint,
      detail: r.joint ? `Mencionó dolor en ${JOINT_NAME[r.joint]}` : "Mencionó dolor",
      sourceType: source.type,
      sourceRefId: source.refId,
      quote,
    })
    if (r.joint) {
      const [open] = await deps.db
        .select({ id: clientInjuries.id })
        .from(clientInjuries)
        .where(
          and(
            eq(clientInjuries.userId, clientId),
            eq(clientInjuries.joint, r.joint),
            eq(clientInjuries.status, "activa"),
          ),
        )
      if (!open)
        await deps.db.insert(clientInjuries).values({
          userId: clientId,
          joint: r.joint,
          side: r.side,
          description: quote.slice(0, 200),
          since: source.date,
          source: "ia_detectada",
        })
    }
    await onPain?.(r.joint)
  } else if (r.pain >= PAIN_MENTION) {
    await deps.db
      .insert(aiCache)
      .values({ key: painMentionKey(orgId, clientId), orgId, value: { quote, ...source } })
      .onConflictDoUpdate({
        target: aiCache.key,
        set: { value: { quote, ...source }, createdAt: deps.now() },
      })
  }
  return r
}

/** Señales de dolor abiertas de un cliente (para la regla `pain_reported` y la bandeja). */
export async function openPainSignals(deps: Deps, clientId: string) {
  return deps.db
    .select()
    .from(riskSignals)
    .where(and(eq(riskSignals.userId, clientId), eq(riskSignals.kind, "dolor"), isNull(riskSignals.closedAt)))
}
