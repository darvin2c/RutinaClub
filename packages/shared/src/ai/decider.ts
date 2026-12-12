/**
 * Quien decide (docs/API-IA.md §1.1 y §1.5): Jev en producción o el simulado (determinista) sin claves.
 * Solo clasifica: elige entre opciones dadas (`choice`) o da la probabilidad de un «sí» (`noul`). Nunca escribe
 * ni inventa números: las opciones ya vienen acotadas por las reglas.
 */

export type AiPurpose =
  | "routine_generate"
  | "diet_generate"
  | "chat_edit"
  | "request_parse"
  | "proposal_reason"
  | "client_request"
  | "pain_detect"
  | "reply_suggest"
  | "progress_summary"
  | "checkin_summary"
  | "day_summary"
  | "hire_summary"
  | "proposal_note"
  | "review_moderate"
  | "coach_chat"
  | "report_summary"
  | "food_photo"
  | "client_note"

/** `options`: id → descripción que lee el modelo. Máximo 255. */
export type ChoiceQuestion = { type: "choice"; instructions: string; options: Record<string, string> }
export type NoulQuestion = { type: "noul"; instructions: string }
export type Question = ChoiceQuestion | NoulQuestion

export type ChoiceAnswer = { type: "choice"; choice: string; probabilities: Record<string, number> }
export type NoulAnswer = { type: "noul"; noul: number }
export type AnswerOf<Q extends Question> = Q extends ChoiceQuestion ? ChoiceAnswer : NoulAnswer
export type Answers<Q extends Record<string, Question>> = { [K in keyof Q]: AnswerOf<Q[K]> }

export type DeciderRequest<Q extends Record<string, Question>> = {
  purpose: AiPurpose
  /** Contexto compartido por todas las preguntas del pedido (sin nombres de personas, §17.2). */
  state: unknown
  questions: Q
}

export interface Decider {
  readonly provider: "jev" | "simulado"
  ask<Q extends Record<string, Question>>(
    req: DeciderRequest<Q>,
  ): Promise<{ answers: Answers<Q>; usage: { inputTokens: number } }>
}

export const MAX_CHOICE_OPTIONS = 255

/** Las opciones ordenadas de más a menos probable (empates: el orden en que se ofrecieron). */
export function ranked(answer: ChoiceAnswer): string[] {
  const order = Object.keys(answer.probabilities)
  return [...order].sort(
    (a, b) => (answer.probabilities[b] ?? 0) - (answer.probabilities[a] ?? 0) || order.indexOf(a) - order.indexOf(b),
  )
}

/**
 * Opciones con claves cortas (`a0`, `a1`…) en vez del id del catálogo: un UUID son ~20 tokens por opción y
 * Jev cobra la entrada. `byShortKey` traduce la respuesta de vuelta a los ids.
 */
export const shortOptions = <T extends { id: string }>(items: T[], label: (t: T) => string) =>
  Object.fromEntries(items.map((t, i) => [`a${i}`, label(t)]))

export function byShortKey(answer: ChoiceAnswer | undefined, items: { id: string }[]): ChoiceAnswer | undefined {
  if (!answer) return undefined
  const idOf = (key: string) => (/^a\d+$/.test(key) ? items[Number(key.slice(1))]?.id : undefined)
  return {
    type: "choice",
    choice: idOf(answer.choice) ?? answer.choice,
    probabilities: Object.fromEntries(
      Object.entries(answer.probabilities).flatMap(([k, v]) => {
        const id = idOf(k)
        return id ? [[id, v]] : []
      }),
    ),
  }
}

// ─── Simulado ───────────────────────────────────────────────────────────────────────────────────

const STOPWORDS = new Set([
  "sin",
  "con",
  "para",
  "que",
  "del",
  "las",
  "los",
  "una",
  "uno",
  "por",
  "como",
  "mas",
  "muy",
  "pero",
  "solo",
  "dia",
  "dias",
])

function words(text: string): Set<string> {
  return new Set(
    text
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .split(/[^a-z0-9ñ]+/)
      .filter((w) => w.length >= 3 && !STOPWORDS.has(w)),
  )
}

function stateText(state: unknown): string {
  if (state == null) return ""
  if (typeof state === "string") return state
  if (typeof state !== "object") return String(state)
  // Solo el pedido en texto y los gustos: el resto del estado (números, ids) no aporta palabras útiles.
  const s = state as Record<string, unknown>
  return [s.request, s.text, s.likes, s.preferences]
    .flat()
    .filter((x) => typeof x === "string")
    .join(" ")
}

/**
 * Determinista: elige la opción que más palabras comparte con el pedido y las instrucciones; sin coincidencias,
 * la primera ofrecida (las reglas ya ordenan las opciones de mejor a peor). `noul` cuenta palabras clave de la
 * instrucción presentes en el texto. Sirve para pruebas, e2e y el modo sin claves («Modo demostración»).
 */
export class SimulatedDecider implements Decider {
  readonly provider = "simulado" as const
  readonly calls: { purpose: AiPurpose; questions: string[] }[] = []

  async ask<Q extends Record<string, Question>>(req: DeciderRequest<Q>) {
    this.calls.push({ purpose: req.purpose, questions: Object.keys(req.questions) })
    const context = words(stateText(req.state))
    const answers = {} as Record<string, ChoiceAnswer | NoulAnswer>
    for (const [key, q] of Object.entries(req.questions)) {
      if (q.type === "noul") {
        const hits = [...words(q.instructions)].filter((w) => context.has(w)).length
        answers[key] = { type: "noul", noul: hits >= 2 ? 0.9 : hits === 1 ? 0.6 : 0.1 }
        continue
      }
      const ids = Object.keys(q.options)
      if (ids.length === 0) throw new Error(`La pregunta ${key} no tiene opciones`)
      const overlap = ids.map((id) => [...words(`${id} ${q.options[id]}`)].filter((w) => context.has(w)).length)
      // Más palabras en común primero; empate: el orden en que vienen (las reglas ponen lo mejor primero).
      const order = ids.map((_, i) => i).sort((a, b) => (overlap[b] as number) - (overlap[a] as number) || a - b)
      const probabilities = Object.fromEntries(ids.map((id) => [id, 0]))
      const matched = (overlap[order[0] as number] as number) > 0
      // §18: 0.78 / 0.12 / 0.05 con coincidencia; sin coincidencias 0.4, que fuerza la aclaración del §4.5.
      const head = matched ? [0.78, 0.12, 0.05] : [0.4, 0.3, 0.15]
      const rest = order.length > head.length ? (1 - head.reduce((x, y) => x + y, 0)) / (order.length - head.length) : 0
      order.forEach((i, rank) => {
        probabilities[ids[i] as string] = rank < head.length ? (head[rank] as number) : rest
      })
      const best = ids[order[0] as number] as string
      answers[key] = { type: "choice", choice: best, probabilities }
    }
    const inputTokens = Math.ceil(JSON.stringify({ s: req.state, q: req.questions }).length / 4)
    return { answers: answers as Answers<Q>, usage: { inputTokens } }
  }
}
