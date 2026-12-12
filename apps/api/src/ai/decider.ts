import type {
  AiPurpose,
  Answers,
  ChoiceAnswer,
  Decider,
  DeciderRequest,
  NoulAnswer,
  Question,
} from "@easygym/shared/ai/decider"

type SystemOneAnswer =
  | { type: "choice"; choice: string; confidence: number; probabilities: Record<string, number> }
  | { type: "noul"; noul: number }
type SystemOneResponse = { model: string; answers: Record<string, SystemOneAnswer>; usage: { input_tokens: number } }

/**
 * Jev (TypeSafe System One) para decidir sin imagen: un pedido JSON con `state` compartido y varias preguntas
 * (docs/API-IA.md §1.1). Modelo fijo `jev-1.14.0`, nunca `jev-latest`.
 */
export class JevDecider implements Decider {
  readonly provider = "jev" as const
  constructor(
    private readonly apiKey: string,
    private readonly options: { model?: string; baseUrl?: string; fetch?: typeof fetch; timeoutMs?: number } = {},
  ) {}

  async ask<Q extends Record<string, Question>>(req: DeciderRequest<Q>) {
    const questions = Object.fromEntries(
      Object.entries(req.questions).map(([key, q]) => [
        key,
        q.type === "choice"
          ? { type: "choice", instructions: q.instructions, criteria: q.options }
          : { type: "noul", instructions: q.instructions },
      ]),
    )
    const request = { model: this.options.model ?? "jev-1.14.0", state: req.state, questions }
    const doFetch = this.options.fetch ?? fetch
    let lastError: Error | null = null
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await doFetch(`${this.options.baseUrl ?? "https://api.typesafe.ai"}/v1/systemone`, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 30000),
      })
      if (res.ok) {
        const out = (await res.json()) as SystemOneResponse
        const answers = {} as Record<string, ChoiceAnswer | NoulAnswer>
        for (const [key, q] of Object.entries(req.questions)) {
          const a = out.answers[key]
          if (!a || a.type !== q.type) throw new Error(`Jev no respondió la pregunta ${key}`)
          if (a.type === "choice") {
            if (!(a.choice in (q as { options: Record<string, string> }).options))
              throw new Error(`Jev eligió una opción que no existe en ${key}`)
            answers[key] = { type: "choice", choice: a.choice, probabilities: a.probabilities ?? { [a.choice]: 1 } }
          } else answers[key] = { type: "noul", noul: a.noul }
        }
        return { answers: answers as Answers<Q>, usage: { inputTokens: out.usage?.input_tokens ?? 0 } }
      }
      lastError = new Error(`TypeSafe respondió ${res.status}: ${(await res.text()).slice(0, 300)}`)
      if (res.status !== 429 && res.status < 500) break
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt))
    }
    throw lastError ?? new Error("TypeSafe no respondió")
  }
}

export type UsageMeta = { orgId: string | null; userId: string | null; threadId?: string | null }
export type UsageRecorder = (row: {
  purpose: AiPurpose
  provider: string
  model: string | null
  inputTokens: number
  outputTokens: number
  meta: UsageMeta
}) => Promise<void>

/** Envuelve un decisor para dejar una fila en `ai_usage` por llamada (§16). */
export function trackDecider(decider: Decider, record: UsageRecorder, meta: UsageMeta): Decider {
  return {
    provider: decider.provider,
    async ask(req) {
      const out = await decider.ask(req)
      await record({
        purpose: req.purpose,
        provider: decider.provider,
        model: decider.provider === "jev" ? "jev-1.14.0" : null,
        inputTokens: out.usage.inputTokens,
        outputTokens: 0,
        meta,
      })
      return out
    },
  }
}
