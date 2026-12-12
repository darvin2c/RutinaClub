/**
 * Editar conversando (docs/API-IA.md §4.5). Jev clasifica el pedido (operación y fila) en un solo pedido y, si
 * hace falta, elige el reemplazo entre candidatos que YA pasaron las reglas. Los números salen de opciones
 * discretas acotadas. Con confianza < 0.5 no cambia nada: pregunta con las 3 opciones más probables.
 */
import { aiDrafts, aiDraftVersions, aiMessages, aiThreads } from "@easygym/db"
import { estimateDayMinutes } from "@easygym/shared/ai/clinical"
import { type ChoiceQuestion, type Decider, ranked } from "@easygym/shared/ai/decider"
import { type CatalogFood, foodExcludedBecause, macrosOf, portionOptions, recomputeDiet } from "@easygym/shared/ai/diet"
import { type CatalogExercise, excludedBecause, prescribe, startWeight } from "@easygym/shared/ai/routine"
import { EQUIPMENT_LABEL, MUSCLE_LABEL, replacementCandidates } from "@easygym/shared/ai/swap"
import type {
  AiPart,
  Allergen,
  DietDraft,
  DietItem,
  Joint,
  MovementPattern,
  RoutineDraft,
  RoutineRow,
} from "@easygym/shared/api-ia-types"
import { and, eq } from "drizzle-orm"
import { trackDecider } from "../ai/decider"
import type { Deps } from "../deps"
import type { OrgCtx } from "../lib/context"
import { DIET_OPS_MORE, dietMore, numberBefore, OP_LABEL_MORE, ROUTINE_OPS_MORE, routineMore } from "./ai-chat-more"
import { stripNames } from "./ai-context"
import { authorText, newRowId, usageRecorder } from "./ai-generate"
import type { RunHandle } from "./ai-runs"
import {
  addMessage,
  addVersion,
  adjustBase,
  currentVersion,
  type DraftContent,
  diffDrafts,
  draftKindOf,
  evaluateChange,
  messagesOut,
  type ThreadWorld,
  threadWorld,
  versionsOut,
} from "./ai-threads"

const CONFIDENCE_MIN = 0.5

const ROUTINE_OPS: Record<string, string> = {
  replace_exercise: "cambiar o reemplazar un ejercicio por otro (cambia, cambiar, reemplaza, por otro, en vez de)",
  update_prescription:
    "cambiar series, repeticiones, descanso (sube, baja, pon, más, menos series, repeticiones, descanso)",
  remove_exercise: "quitar o eliminar un ejercicio (quita, saca, elimina, borra)",
  add_exercise: "agregar un ejercicio a un día (agrega, añade, suma, mete)",
  avoid:
    "evitar en toda la rutina una articulación o un equipo (evita, nada de, cuida, duele, rodilla, espalda, hombro, barra, máquina)",
  ...ROUTINE_OPS_MORE,
  question: "una pregunta sobre la rutina, sin cambiar nada (por qué, qué, cómo)",
  other: "otra cosa",
}
const DIET_OPS: Record<string, string> = {
  exclude:
    "excluir de toda la dieta un alimento, grupo o alérgeno (excluye, quita, saca, evita, no come, no toma, lácteos, lactosa, gluten, mariscos, pescado, huevo, maní, soya, carnes)",
  replace_food: "cambiar un alimento por otro (cambia, reemplaza, por otro, en vez de)",
  change_portion: "cambiar la porción de un alimento (porción, más, menos, mitad, doble)",
  more_protein: "subir la proteína del día (más proteína, proteínas)",
  ...DIET_OPS_MORE,
  question: "una pregunta sobre la dieta, sin cambiar nada (por qué, qué, cómo)",
  other: "otra cosa",
}
const OP_LABEL: Record<string, string> = {
  replace_exercise: "Cambiar un ejercicio",
  update_prescription: "Cambiar series o repeticiones",
  remove_exercise: "Quitar un ejercicio",
  add_exercise: "Agregar un ejercicio",
  avoid: "Evitar algo en toda la rutina",
  exclude: "Quitar un alimento o grupo",
  replace_food: "Cambiar un alimento",
  change_portion: "Cambiar una porción",
  more_protein: "Más proteína",
  ...OP_LABEL_MORE,
}

const JOINTS: Record<Joint, string> = {
  rodilla: "rodilla rodillas",
  espalda_baja: "espalda baja lumbar",
  hombro: "hombro hombros",
  codo: "codo codos",
  muneca: "muñeca muñecas",
  cadera: "cadera",
  tobillo: "tobillo tobillos",
  cuello: "cuello",
}
const EQUIPMENT: Record<string, string> = {
  barra: "barra",
  mancuernas: "mancuernas",
  maquina: "máquina máquinas",
  polea: "polea poleas",
  kettlebell: "kettlebell pesa rusa",
  banda: "banda ligas",
}
const ALLERGENS: Record<Allergen, string> = {
  lactosa: "lácteos leche queso yogur lactosa",
  gluten: "gluten trigo pan harina",
  mariscos: "mariscos camarones",
  pescado: "pescado",
  mani: "maní",
  frutos_secos: "frutos secos nueces almendras",
  huevo: "huevo huevos",
  soya: "soya",
}

const SETS = [1, 2, 3, 4, 5, 6]
const REPS: [number, number][] = [
  [4, 6],
  [6, 8],
  [8, 10],
  [10, 12],
  [12, 15],
  [15, 20],
]
const RESTS = [30, 45, 60, 75, 90, 120, 150, 180]

type Outcome =
  | { content: DraftContent; summary: string; parts: AiPart[] }
  | { ask: string; parts: AiPart[] }
  | { reply: string }

function rowLabel(day: RoutineDraft["days"][number], row: RoutineRow) {
  return `${day.name} · ${row.exercise.name}`
}

/** Filas que cambiaron entre la versión 1 del borrador (el plan tal cual, en un ajuste) y la actual. */
async function changedSinceBase(
  deps: Deps,
  draftId: string,
  kind: "routine" | "diet",
  now: DraftContent,
): Promise<string[]> {
  const [base] = await deps.db
    .select({ content: aiDraftVersions.content })
    .from(aiDraftVersions)
    .where(and(eq(aiDraftVersions.draftId, draftId), eq(aiDraftVersions.number, 1)))
  if (!base) return []
  return diffDrafts(kind, base.content as DraftContent, now)
    .filter((c) => c.op !== "remove")
    .map((c) => c.rowId)
}

/** Corrida de un mensaje del profesional sobre un borrador que ya existe. */
export function chatJob(deps: Deps, ctx: OrgCtx, threadId: string, messageId: string, text: string) {
  return async (run: RunHandle) => {
    const tz = ctx.org.timezone
    const [thread] = await deps.db.select().from(aiThreads).where(eq(aiThreads.id, threadId))
    const [draft] = await deps.db.select().from(aiDrafts).where(eq(aiDrafts.threadId, threadId))
    if (!thread || !draft) throw new Error("Hilo sin borrador")
    const current = await currentVersion(deps, draft)
    if (!current) throw new Error("Sin versión")
    const kind = draftKindOf(thread.kind)
    const world = await threadWorld(deps, ctx, thread, thread.request)
    const names = [world.subject?.fullName ?? "", ctx.user.name]
    const request = stripNames(text, names)
    const decider = trackDecider(deps.decider, usageRecorder(deps), {
      orgId: ctx.org.id,
      userId: ctx.user.id,
      threadId,
    })
    await run.emit("step", {
      runId: run.runId,
      key: "interpret",
      label: "Entendí el pedido",
      detail: null,
      status: "running",
    })
    const before = current.content as DraftContent
    // En un ajuste (D19), las filas que ya cambiaron respecto del plan: «déjalo igual pero con 4 series» habla de esas.
    const focus = thread.kind.startsWith("adjust_") ? await changedSinceBase(deps, draft.id, kind, before) : []
    // El editor cambia su propia copia; `before` queda intacto para la diferencia.
    const working = structuredClone(before)
    const outcome =
      kind === "routine"
        ? await routineEdit(decider, request, working as RoutineDraft, world, focus)
        : await dietEdit(decider, request, working as DietDraft, world, focus)
    await run.emit("step", {
      runId: run.runId,
      key: "interpret",
      label: "Entendí el pedido",
      detail: null,
      status: "done",
    })
    run.check()
    const meta = { orgId: ctx.org.id, userId: ctx.user.id, threadId }

    if (!("content" in outcome)) {
      const body = "ask" in outcome ? outcome.ask : outcome.reply
      const msg = await addMessage(deps, threadId, {
        authorKind: "ai",
        body,
        writtenBy: "plantilla",
        parts: "ask" in outcome ? outcome.parts : [],
        runId: run.runId,
      })
      await run.emit("message", (await messagesOut(deps, tz, [msg]))[0])
      return
    }

    await run.emit("step", { runId: run.runId, key: "apply", label: "Apliqué el cambio", detail: null, status: "done" })
    const changes = diffDrafts(kind, before, outcome.content)
    const warnings = evaluateChange(kind, outcome.content, world, await adjustBase(deps, thread, draft.id))
    const msg = await addMessage(deps, threadId, { authorKind: "ai", body: "", status: "streaming", runId: run.runId })
    const facts: Record<string, unknown> = {
      summary: outcome.summary,
      changedRows: changes.length,
      plan: kind === "routine" ? "rutina" : "dieta",
    }
    if (kind === "diet") {
      facts.kcalBefore = (before as DietDraft).totals.kcal
      facts.kcalAfter = (outcome.content as DietDraft).totals.kcal
      facts.proteinBefore = Math.round((before as DietDraft).totals.proteinG)
      facts.proteinAfter = Math.round((outcome.content as DietDraft).totals.proteinG)
    }
    const said = await authorText(deps, run, meta, "chat_edit", facts, 50, msg.id)
    run.check()
    const version = await addVersion(deps, draft.id, draft.currentVersion, {
      content: outcome.content,
      cause: "chat",
      changes,
      warnings,
      overrides: current.overrides.filter((o) => warnings.some((w) => w.code === o.code && w.rowId === o.rowId)),
      facts,
      why: current.why,
      createdById: null,
      messageId,
    })
    await run.emit("version", (await versionsOut(deps, tz, kind, [version]))[0])
    const parts: AiPart[] = [{ type: "change", versionId: version.id, changes, undoable: true }, ...outcome.parts]
    if (warnings.length) parts.push({ type: "warnings", items: warnings })
    const [done] = await deps.db
      .update(aiMessages)
      .set({ body: said.text, writtenBy: said.writtenBy, parts, status: "done" })
      .where(eq(aiMessages.id, msg.id))
      .returning()
    await run.emit("message", (await messagesOut(deps, tz, [done as typeof msg]))[0])
  }
}

/** Pregunta de aclaración con las 3 operaciones más probables. */
function clarify(order: string[], noun: string): Outcome {
  const chips = order
    .filter((o) => OP_LABEL[o])
    .slice(0, 3)
    .map((o) => ({ label: OP_LABEL[o] as string, request: `${OP_LABEL[o]}: ` }))
  return {
    ask: `No estoy seguro de qué cambiar. ¿Qué quieres hacer con ${noun}?`,
    parts: [{ type: "suggest", prompt: "Elige una opción y dime cuál", chips }],
  }
}

// ─── Rutina ─────────────────────────────────────────────────────────────────────────────────────

/**
 * Reemplazos válidos de una fila, de mejor a peor: mismo músculo principal y mismo patrón, que le sirvan al cliente
 * (regla dura de `@easygym/shared/ai/swap`). `prefer`: el equipo que el cliente dijo tener.
 */
export function alternativesFor(
  row: RoutineRow,
  inDay: Set<string>,
  w: ThreadWorld,
  prefer?: string[],
): CatalogExercise[] {
  return replacementCandidates(row, w.exerciseList, w.routineCtx, { exclude: inDay, prefer }).slice(0, 255)
}

export function replaceRow(row: RoutineRow, ex: CatalogExercise, w: ThreadWorld, by: RoutineRow["pick"]) {
  const wasTimed = row.durationS != null
  const isTimed = !!ex.safety?.timed || ex.safety?.pattern === "cardio"
  Object.assign(row, {
    exerciseId: ex.id,
    exercise: {
      name: ex.name,
      primaryMuscle: ex.primaryMuscle,
      equipment: ex.equipment,
      level: ex.level,
      pattern: (ex.safety?.pattern ?? row.exercise.pattern) as MovementPattern,
    },
    pick: by,
  })
  if (wasTimed !== isTimed)
    Object.assign(row, prescribe(ex, {}, w.routineCtx), { targetWeightKg: startWeight(ex, w.routineCtx) })
}

/**
 * La fila de la que habla un pedido sin nombrarla («déjalo igual pero con 4 series»): la única que cambió respecto
 * del plan base (en un ajuste), o la única del día pedido, o la única del borrador. Si hay más de una, null.
 */
function soleRow<T extends { row: { rowId: string }; day: { key: string } }>(
  rows: T[],
  focus: string[],
  dayKey: string | null,
): T | null {
  const changed = rows.filter((x) => focus.includes(x.row.rowId))
  if (changed.length === 1) return changed[0] as T
  const inDay = dayKey ? rows.filter((x) => x.day.key === dayKey) : []
  if (inDay.length === 1) return inDay[0] as T
  return rows.length === 1 ? (rows[0] as T) : null
}

function prescriptionRule(text: string): [string, string] | null {
  const sets = numberBefore(text, /series?\b/)
  if (sets && sets >= 1 && sets <= 10) return ["sets", String(sets)]
  const range = text.match(/(\d+)\s*(?:a|-)\s*(\d+)\s*rep/i)
  if (range) return ["reps", `${range[1]}-${range[2]}`]
  const reps = numberBefore(text, /rep(?:eticiones)?\b/)
  if (reps) return ["reps", `${reps}-${reps}`]
  const rest = numberBefore(text, /s(?:eg(?:undos)?)?\b/)
  if (rest && /descans/i.test(text)) return ["rest", String(rest)]
  return null
}

async function routineEdit(
  decider: Decider,
  request: string,
  d: RoutineDraft,
  w: ThreadWorld,
  focus: string[] = [],
): Promise<Outcome> {
  const rows = d.days.flatMap((day) => day.rows.map((row) => ({ day, row })))
  const state = { request, rows: rows.map((x) => rowLabel(x.day, x.row)) }
  const first = await decider.ask({
    purpose: "chat_edit",
    state,
    questions: {
      operation: {
        type: "choice",
        instructions: "¿Qué cambio pide el profesional en la rutina?",
        options: ROUTINE_OPS,
      },
      target: {
        type: "choice",
        instructions: "¿Sobre qué fila (o día) es el pedido?",
        options: Object.fromEntries(rows.map((x) => [x.row.rowId, rowLabel(x.day, x.row)])),
      },
      day: {
        type: "choice",
        instructions: "¿De qué día habla el pedido?",
        options: Object.fromEntries(d.days.map((day) => [day.key, day.name])),
      },
      avoid: {
        type: "choice",
        instructions: "Si pide evitar algo en toda la rutina, ¿qué?",
        options: {
          ...Object.fromEntries(Object.entries(JOINTS).map(([k, v]) => [`joint:${k}`, v])),
          ...Object.fromEntries(Object.entries(EQUIPMENT).map(([k, v]) => [`equipment:${k}`, v])),
        },
      },
      value: {
        type: "choice",
        instructions: "Si cambia la prescripción, ¿a cuánto?",
        options: {
          ...Object.fromEntries(SETS.map((n) => [`sets:${n}`, `${n} series`])),
          ...Object.fromEntries(REPS.map(([a, b]) => [`reps:${a}-${b}`, `${a} a ${b} repeticiones`])),
          ...Object.fromEntries(RESTS.map((n) => [`rest:${n}`, `${n} segundos de descanso`])),
        },
      },
    },
  })
  const op = first.answers.operation
  const opConfidence = op.probabilities[op.choice] ?? 0
  if (op.choice === "question" || op.choice === "other")
    return {
      reply:
        "Esto no cambia el borrador. Si quieres un cambio, dime qué fila y qué hacer (por ejemplo, «cambia la sentadilla por prensa»).",
    }
  if (opConfidence < CONFIDENCE_MIN) return clarify(ranked(op), "la rutina")
  // «Día B»: la letra la lee una regla (es muy corta para comparar palabras); si no, lo que eligió el decisor.
  const dayRule = request.match(/d[ií]a\s+([a-f])\b/i)?.[1]?.toUpperCase()
  const dayChoice = first.answers.day
  const dayKey =
    dayRule && d.days.some((x) => x.key === dayRule)
      ? dayRule
      : (dayChoice.probabilities[dayChoice.choice] ?? 0) >= CONFIDENCE_MIN
        ? dayChoice.choice
        : null
  const more = await routineMore(op.choice, request, d, w, decider, dayKey)
  if (more) return more
  const picked = rows.find((x) => x.row.rowId === first.answers.target.choice)
  const pickedConfidence = first.answers.target.probabilities[first.answers.target.choice] ?? 0
  // Si el decisor duda pero solo hay una fila posible (la que cambió en el ajuste), es esa.
  const target = picked && pickedConfidence >= CONFIDENCE_MIN ? picked : (soleRow(rows, focus, dayKey) ?? picked)
  const targetConfidence = target === picked ? pickedConfidence : 1

  if (op.choice === "avoid") {
    const [what, key] = first.answers.avoid.choice.split(":") as [string, string]
    const hits = rows.filter(({ row }) => {
      const ex = w.exercises.get(row.exerciseId)
      return what === "joint" ? (ex?.safety?.jointLoad[key as Joint] ?? 0) >= 2 : row.exercise.equipment === key
    })
    if (!hits.length) return { reply: "Ningún ejercicio del borrador tiene eso: no cambié nada." }
    const avoidCtx: ThreadWorld = {
      ...w,
      routineCtx:
        what === "joint"
          ? { ...w.routineCtx, injuredJoints: [...new Set([...w.routineCtx.injuredJoints, key as Joint])] }
          : { ...w.routineCtx, dislikes: [...w.routineCtx.dislikes] },
    }
    let replaced = 0
    let removed = 0
    for (const { day, row } of hits) {
      const inDay = new Set(day.rows.map((x) => x.exerciseId))
      const alt = alternativesFor(row, inDay, avoidCtx).find((ex) =>
        what === "equipment" ? ex.equipment !== key : true,
      )
      if (alt) {
        replaceRow(row, alt, w, { by: "regla", confidence: null, slot: row.exercise.pattern })
        replaced++
      } else {
        day.rows = day.rows.filter((x) => x.rowId !== row.rowId)
        removed++
      }
      day.estMinutes = estimateDayMinutes(day.rows)
    }
    const label = (what === "joint" ? JOINTS[key as Joint] : EQUIPMENT[key])?.split(" ")[0] ?? key
    return {
      content: d,
      summary: `Cambié ${replaced} ejercicios${removed ? ` y quité ${removed}` : ""} para evitar ${label}`,
      parts: [],
    }
  }

  if (op.choice === "add_exercise") {
    const day = d.days.find((x) => x.key === first.answers.day.choice) ?? d.days[0]
    if (!day) return { reply: "No hay días en el borrador." }
    const inDay = new Set(day.rows.map((x) => x.exerciseId))
    const candidates = w.exerciseList
      .filter((ex) => !inDay.has(ex.id) && excludedBecause(ex, w.routineCtx) === null)
      .slice(0, 255)
    if (!candidates.length) return { reply: "No encontré ejercicios que le sirvan para agregar." }
    const pick = await decider.ask({
      purpose: "chat_edit",
      state: { request },
      questions: {
        exercise: {
          type: "choice",
          instructions: "¿Qué ejercicio pide agregar?",
          options: Object.fromEntries(candidates.map((ex) => [ex.id, `${ex.name} (${ex.equipment})`])),
        } satisfies ChoiceQuestion,
      },
    })
    const ex = w.exercises.get(pick.answers.exercise.choice) as CatalogExercise
    day.rows.push({
      rowId: newRowId(),
      exerciseId: ex.id,
      exercise: {
        name: ex.name,
        primaryMuscle: ex.primaryMuscle,
        equipment: ex.equipment,
        level: ex.level,
        pattern: ex.safety?.pattern as MovementPattern,
      },
      ...prescribe(ex, { accessory: true }, w.routineCtx),
      targetWeightKg: startWeight(ex, w.routineCtx),
      notes: null,
      pick: {
        by: decider.provider === "jev" ? "jev" : "simulado",
        confidence: pick.answers.exercise.probabilities[ex.id] ?? null,
        slot: null,
      },
    })
    day.estMinutes = estimateDayMinutes(day.rows)
    return { content: d, summary: `Agregué ${ex.name} al ${day.name}`, parts: [] }
  }

  if (!target || targetConfidence < CONFIDENCE_MIN)
    return {
      ask: "¿Sobre qué ejercicio es el cambio?",
      parts: [
        {
          type: "suggest",
          prompt: "Elige el ejercicio",
          chips: ranked(first.answers.target)
            .slice(0, 3)
            .map((id) => rows.find((x) => x.row.rowId === id))
            .filter((x): x is (typeof rows)[number] => !!x)
            .map((x) => ({ label: rowLabel(x.day, x.row), request: `${request} (${x.row.exercise.name})` })),
        },
      ],
    }
  const { day, row } = target

  if (op.choice === "remove_exercise") {
    day.rows = day.rows.filter((x) => x.rowId !== row.rowId)
    day.estMinutes = estimateDayMinutes(day.rows)
    return { content: d, summary: `Quité ${row.exercise.name} del ${day.name}`, parts: [] }
  }

  if (op.choice === "update_prescription") {
    // Los números los lee una regla («4 series», «10 a 12 repeticiones», «90 segundos»): son muy cortos para el decisor.
    const [field, raw] = prescriptionRule(request) ?? (first.answers.value.choice.split(":") as [string, string])
    if (field === "sets") row.sets = Number(raw)
    else if (field === "rest") row.restS = Number(raw)
    else if (field === "reps" && row.durationS == null) {
      const [a, b] = raw.split("-").map(Number) as [number, number]
      row.repsMin = a
      row.repsMax = b
    }
    day.estMinutes = estimateDayMinutes(day.rows)
    const what =
      field === "sets"
        ? `${raw} series`
        : field === "rest"
          ? `${raw} s de descanso`
          : `${raw.replace("-", " a ")} repeticiones`
    return { content: d, summary: `Dejé ${row.exercise.name} en ${what}`, parts: [] }
  }

  // replace_exercise
  const inDay = new Set(day.rows.map((x) => x.exerciseId))
  // Primero los equivalentes (mismo músculo y movimiento); después todo lo demás que le sirve, por si pide otra
  // cosa («cámbialo por remo», «por uno de espalda»). Nunca se cambia por otra cosa sin decirlo.
  const same = alternativesFor(row, inDay, w)
  const sameIds = new Set(same.map((ex) => ex.id))
  const rest = w.exerciseList.filter(
    (ex) => !inDay.has(ex.id) && !sameIds.has(ex.id) && excludedBecause(ex, w.routineCtx) === null,
  )
  const pool = [...same, ...rest].slice(0, 255)
  // Sin nada que le sirva no se inventa: se ofrece quitarlo.
  if (!pool.length)
    return {
      ask: `No hay otro ejercicio que le sirva en lugar de ${row.exercise.name}. ¿Lo quito del ${day.name}?`,
      parts: [
        {
          type: "suggest",
          prompt: "Elige",
          chips: [{ label: "Sí, quítalo", request: `Quita ${row.exercise.name} del ${day.name}` }],
        },
      ],
    }
  const pick = await decider.ask({
    purpose: "chat_edit",
    state: { request },
    questions: {
      replacement: {
        type: "choice",
        instructions:
          `¿Por cuál ejercicio pide cambiar ${row.exercise.name}? Los ${same.length} primeros trabajan el mismo músculo ` +
          "con el mismo movimiento; si el pedido nombra otro ejercicio, otro músculo u otro movimiento, elige ese.",
        options: Object.fromEntries(
          pool.map((ex) => [
            ex.id,
            `${ex.name} (${MUSCLE_LABEL[ex.primaryMuscle] ?? ex.primaryMuscle}, ${EQUIPMENT_LABEL[ex.equipment] ?? ex.equipment})`,
          ]),
        ),
      } satisfies ChoiceQuestion,
    },
  })
  const answer = pick.answers.replacement
  const ex = w.exercises.get(answer.choice) as CatalogExercise
  const equivalent = sameIds.has(ex.id)
  // Otra cosa, sin estar seguro de cuál: se pregunta con lo más probable (y el mejor equivalente).
  if (!equivalent && (answer.probabilities[ex.id] ?? 0) < CONFIDENCE_MIN) {
    const options = [
      ...new Set([...ranked(answer).slice(0, 2), ...(same[0] ? [same[0].id] : []), ...ranked(answer).slice(2, 3)]),
    ]
      .slice(0, 3)
      .map((id) => w.exercises.get(id))
      .filter((x): x is CatalogExercise => !!x)
    return {
      ask: `¿Por cuál cambio ${row.exercise.name} del ${day.name}?`,
      parts: [
        {
          type: "suggest",
          prompt: "Elige el ejercicio",
          chips: options.map((o) => ({
            label: sameIds.has(o.id) ? `${o.name} (equivalente)` : o.name,
            request: `Cambia ${row.exercise.name} del ${day.name} por ${o.name}`,
          })),
        },
      ],
    }
  }
  const oldName = row.exercise.name
  const oldMuscle = row.exercise.primaryMuscle
  replaceRow(row, ex, w, {
    by: decider.provider === "jev" ? "jev" : "simulado",
    confidence: answer.probabilities[ex.id] ?? null,
    slot: equivalent ? row.exercise.pattern : null,
  })
  if (!equivalent) {
    // Otro ejercicio: su peso de partida, no el del que se fue.
    row.targetWeightKg = startWeight(ex, w.routineCtx)
    day.estMinutes = estimateDayMinutes(day.rows)
    const muscle = (m: string) => MUSCLE_LABEL[m] ?? m
    const why =
      ex.primaryMuscle === oldMuscle
        ? `es otro movimiento para ${muscle(oldMuscle)}`
        : `trabaja ${muscle(ex.primaryMuscle)}, no ${muscle(oldMuscle)}`
    return {
      content: d,
      summary: `Cambié ${oldName} por ${ex.name} en el ${day.name}, como pediste. No es un reemplazo equivalente: ${why}`,
      parts: [],
    }
  }
  // «¿La cambio también?»: otras filas del mismo patrón con el mismo equipo que el que se cambió.
  const others = d.days.flatMap((dd) =>
    dd.rows
      .filter((x) => x.rowId !== row.rowId && x.exerciseId !== ex.id && x.exercise.pattern === row.exercise.pattern)
      .map((x) => ({ dd, x })),
  )
  const parts: AiPart[] = others.length
    ? [
        {
          type: "suggest",
          prompt: "¿Cambio también estos?",
          chips: others.slice(0, 3).map(({ dd, x }) => ({
            label: `${x.exercise.name} (${dd.name})`,
            request: `Cambia ${x.exercise.name} del ${dd.name} por otro`,
          })),
        },
      ]
    : []
  const close = ex.safety?.pattern === row.exercise.pattern
  return {
    content: d,
    summary: `Cambié ${oldName} por ${ex.name} en el ${day.name}${close ? "" : " (parecido, no igual: mismo músculo, otro movimiento)"}`,
    parts,
  }
}

// ─── Dieta ──────────────────────────────────────────────────────────────────────────────────────

const GROUPS: Record<string, string> = {
  lacteos: "lácteos leche yogur queso",
  carnes: "carnes res pollo cerdo",
  pescados: "pescados mariscos",
  huevos: "huevos",
  cereales: "cereales pan arroz fideos avena",
  tuberculos: "tubérculos papa camote yuca",
  frutas: "frutas",
  azucares: "dulces azúcar",
}

function closestPortion(food: CatalogFood, kcal: number) {
  const options = portionOptions(food)
  if (!options.length) return { label: "100 g", grams: 100, count: 1 }
  return options.reduce((best, o) =>
    Math.abs(macrosOf(food, o.grams).kcal - kcal) < Math.abs(macrosOf(food, best.grams).kcal - kcal) ? o : best,
  )
}

function swapItem(item: DietItem, food: CatalogFood, pick: DietItem["pick"]): DietItem {
  const p = closestPortion(food, item.macros.kcal)
  return {
    ...item,
    foodId: food.id,
    food: { name: food.name, group: food.group },
    portion: { label: p.label, grams: p.grams, count: p.count },
    pick,
  }
}

async function dietEdit(
  decider: Decider,
  request: string,
  d: DietDraft,
  w: ThreadWorld,
  focus: string[] = [],
): Promise<Outcome> {
  const ctx = w.dietCtx
  if (!ctx) return { reply: "Faltan datos de su ficha para recalcular la dieta." }
  const items = d.meals.flatMap((m) => m.items.map((item) => ({ meal: m, item })))
  const first = await decider.ask({
    purpose: "chat_edit",
    state: { request, rows: items.map((x) => `${x.meal.name} · ${x.item.food.name}`) },
    questions: {
      operation: { type: "choice", instructions: "¿Qué cambio pide el profesional en la dieta?", options: DIET_OPS },
      meal: {
        type: "choice",
        instructions: "¿De qué comida habla el pedido?",
        options: Object.fromEntries(d.meals.map((m) => [m.rowId, m.name])),
      },
      target: {
        type: "choice",
        instructions: "¿Sobre qué alimento es el pedido?",
        options: Object.fromEntries(items.map((x) => [x.item.rowId, `${x.meal.name} · ${x.item.food.name}`])),
      },
      exclude: {
        type: "choice",
        instructions: "Si pide quitar algo de toda la dieta, ¿qué?",
        options: {
          ...Object.fromEntries(Object.entries(ALLERGENS).map(([k, v]) => [`allergen:${k}`, v])),
          ...Object.fromEntries(Object.entries(GROUPS).map(([k, v]) => [`group:${k}`, v])),
        },
      },
      portion: {
        type: "choice",
        instructions: "Si cambia una porción, ¿cómo?",
        options: { half: "la mitad, menos", more: "más, un poco más", double: "el doble" },
      },
    },
  })
  const op = first.answers.operation
  if (op.choice === "question" || op.choice === "other")
    return {
      reply:
        "Esto no cambia el borrador. Si quieres un cambio, dime qué alimento y qué hacer (por ejemplo, «sin lácteos»).",
    }
  if ((op.probabilities[op.choice] ?? 0) < CONFIDENCE_MIN) return clarify(ranked(op), "la dieta")
  const mealChoice = first.answers.meal
  const more = await dietMore(
    op.choice,
    request,
    d,
    w,
    (mealChoice.probabilities[mealChoice.choice] ?? 0) >= CONFIDENCE_MIN ? mealChoice.choice : null,
  )
  if (more) return more
  const vote = decider.provider === "jev" ? ("jev" as const) : ("simulado" as const)

  if (op.choice === "exclude") {
    const [what, key] = first.answers.exclude.choice.split(":") as [string, string]
    const matches = (f: CatalogFood | undefined) =>
      !!f && (what === "allergen" ? (f.safety?.allergens ?? []).includes(key as Allergen) : f.group === key)
    const hits = items.filter((x) => matches(w.foods.get(x.item.foodId)))
    if (!hits.length) return { reply: "La dieta no tiene eso: no cambié nada." }
    const used = new Set(items.map((x) => x.item.foodId))
    let replaced = 0
    let removed = 0
    for (const { meal, item } of hits) {
      const alt = w.foodList.find(
        (f) =>
          !used.has(f.id) &&
          !matches(f) &&
          f.per100.kcal > 0 &&
          f.portions.length > 0 &&
          (f.group === item.food.group || sameRole(item.food.group, f.group)) &&
          foodExcludedBecause(f, ctx) === null,
      )
      const index = meal.items.findIndex((i) => i.rowId === item.rowId)
      if (alt) {
        used.add(alt.id)
        meal.items[index] = swapItem(item, alt, { by: "regla", confidence: null, slot: null })
        replaced++
      } else {
        meal.items.splice(index, 1)
        removed++
      }
    }
    const content = recomputeDiet(d, w.foods)
    const label = (what === "allergen" ? ALLERGENS[key as Allergen] : GROUPS[key])?.split(" ")[0] ?? key
    return {
      content,
      summary: `Quité ${label}: cambié ${replaced} alimentos${removed ? ` y saqué ${removed}` : ""}`,
      parts: [],
    }
  }

  if (op.choice === "more_protein") {
    const protein = new Set(["carnes", "pescados", "huevos", "leguminosas", "lacteos"])
    let changed = 0
    for (const m of d.meals)
      m.items = m.items.map((it) => {
        if (!protein.has(it.food.group)) return it
        const f = w.foods.get(it.foodId)
        if (!f) return it
        const bigger = portionOptions(f)
          .filter((o) => o.grams > it.portion.grams)
          .sort((a, b) => a.grams - b.grams)[0]
        if (!bigger) return it
        changed++
        return { ...it, portion: { label: bigger.label, grams: bigger.grams, count: bigger.count } }
      })
    if (!changed) return { reply: "Las porciones de proteína ya están en su máximo." }
    return { content: recomputeDiet(d, w.foods), summary: `Subí ${changed} porciones de proteína`, parts: [] }
  }

  const picked = items.find((x) => x.item.rowId === first.answers.target.choice)
  const sure = !!picked && (first.answers.target.probabilities[first.answers.target.choice] ?? 0) >= CONFIDENCE_MIN
  const changedItems = items.filter((x) => focus.includes(x.item.rowId))
  const sole = changedItems.length === 1 ? changedItems[0] : items.length === 1 ? items[0] : undefined
  const target = sure ? picked : (sole ?? picked)
  if (!target || (!sure && target !== sole))
    return {
      ask: "¿Sobre qué alimento es el cambio?",
      parts: [
        {
          type: "suggest",
          prompt: "Elige el alimento",
          chips: ranked(first.answers.target)
            .slice(0, 3)
            .map((id) => items.find((x) => x.item.rowId === id))
            .filter((x): x is (typeof items)[number] => !!x)
            .map((x) => ({
              label: `${x.meal.name} · ${x.item.food.name}`,
              request: `${request} (${x.item.food.name})`,
            })),
        },
      ],
    }
  const { meal, item } = target
  const index = meal.items.findIndex((i) => i.rowId === item.rowId)

  if (op.choice === "change_portion") {
    const f = w.foods.get(item.foodId)
    if (!f) return { reply: "Ese alimento ya no está en el catálogo." }
    const factor = { half: 0.5, more: 1.5, double: 2 }[first.answers.portion.choice as "half" | "more" | "double"] ?? 1
    const count = Math.max(0.5, Math.round(item.portion.count * factor * 2) / 2)
    const base = f.portions.find((p) => p.label === item.portion.label)
    const grams = base ? base.grams * count : (item.portion.grams / item.portion.count) * count
    meal.items[index] = { ...item, portion: { ...item.portion, count, grams: Math.round(grams * 10) / 10 } }
    return {
      content: recomputeDiet(d, w.foods),
      summary: `Dejé ${item.food.name} en ${count} × ${item.portion.label}`,
      parts: [],
    }
  }

  // replace_food
  const used = new Set(items.map((x) => x.item.foodId))
  const candidates = w.foodList
    .filter(
      (f) =>
        f.group === item.food.group &&
        !used.has(f.id) &&
        f.per100.kcal > 0 &&
        f.portions.length > 0 &&
        foodExcludedBecause(f, ctx) === null,
    )
    .slice(0, 255)
  if (!candidates.length) return { reply: `No encontré otro alimento parecido a ${item.food.name}.` }
  const pick = await decider.ask({
    purpose: "chat_edit",
    state: { request },
    questions: {
      replacement: {
        type: "choice",
        instructions: `¿Por qué alimento cambia ${item.food.name}?`,
        options: Object.fromEntries(candidates.map((f) => [f.id, f.name])),
      } satisfies ChoiceQuestion,
    },
  })
  const food = w.foods.get(pick.answers.replacement.choice) as CatalogFood
  meal.items[index] = swapItem(item, food, {
    by: vote,
    confidence: pick.answers.replacement.probabilities[food.id] ?? null,
    slot: null,
  })
  return {
    content: recomputeDiet(d, w.foods),
    summary: `Cambié ${item.food.name} por ${food.name} en ${meal.name.toLowerCase()}`,
    parts: [],
  }
}

/** Al quitar un grupo entero: un reemplazo que cumpla el mismo papel (proteína por proteína, base por base). */
function sameRole(a: string, b: string) {
  const roles = [
    ["carnes", "pescados", "huevos", "leguminosas", "lacteos"],
    ["cereales", "tuberculos"],
    ["frutas"],
    ["verduras"],
    ["grasas"],
  ]
  return roles.some((r) => r.includes(a) && r.includes(b))
}
