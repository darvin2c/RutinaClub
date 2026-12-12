import type { Decider } from "@easygym/shared/ai/decider"
import { SimulatedDecider } from "@easygym/shared/ai/decider"
import { type Author, LunaAuthor, TemplateAuthor } from "./author"
import type { FoodClassifier } from "./classifier"
import { JevDecider } from "./decider"
import { JevClassifier } from "./jev"
import { LunaWriter } from "./luna"
import { SimulatedClassifier, SimulatedWriter } from "./simulated"
import type { Writer } from "./writer"

export type Ai = { classifier: FoodClassifier; writer: Writer; decider: Decider; author: Author }

/**
 * Sin cualquiera de las dos claves, o con `AI_MODE=simulado` (CI y e2e), todo va simulado y determinista
 * (docs/API-IA.md §18).
 */
export function aiFromEnv(log: (m: string) => void, env: NodeJS.ProcessEnv = process.env): Ai {
  const typesafe = env.TYPESAFE_API_KEY
  const openai = env.OPENAI_API_KEY
  if (typesafe && openai && env.AI_MODE !== "simulado") {
    const model = env.OPENAI_TEXT_MODEL || "gpt-6-luna"
    return {
      classifier: new JevClassifier(typesafe),
      writer: new LunaWriter(openai, model, log),
      decider: new JevDecider(typesafe),
      author: new LunaAuthor(openai, model, log),
    }
  }
  log(
    env.AI_MODE === "simulado"
      ? "IA en modo simulado (AI_MODE=simulado)."
      : "IA en modo simulado (faltan TYPESAFE_API_KEY u OPENAI_API_KEY).",
  )
  return {
    classifier: new SimulatedClassifier(),
    writer: new SimulatedWriter(),
    decider: new SimulatedDecider(),
    author: new TemplateAuthor(Number(env.AI_SIM_DELAY_MS ?? 0) || 0),
  }
}
