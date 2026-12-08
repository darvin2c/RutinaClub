import type { FoodClassifier } from "./classifier"
import { JevClassifier } from "./jev"
import { LunaWriter } from "./luna"
import { SimulatedClassifier, SimulatedWriter } from "./simulated"
import type { Writer } from "./writer"

export function aiFromEnv(log: (m: string) => void): { classifier: FoodClassifier; writer: Writer } {
  const typesafe = process.env.TYPESAFE_API_KEY
  const openai = process.env.OPENAI_API_KEY
  // Sin cualquiera de las dos claves, todo el flujo va en modo simulado (como pide la SPEC).
  if (typesafe && openai) {
    return {
      classifier: new JevClassifier(typesafe),
      writer: new LunaWriter(openai, process.env.OPENAI_TEXT_MODEL || "gpt-6-luna", log),
    }
  }
  log("IA en modo simulado (faltan TYPESAFE_API_KEY u OPENAI_API_KEY).")
  return { classifier: new SimulatedClassifier(), writer: new SimulatedWriter() }
}
