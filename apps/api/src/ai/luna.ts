import OpenAI from "openai"
import { templateMessage, type Writer, type WriterInput } from "./writer"

export class LunaWriter implements Writer {
  readonly provider = "luna" as const
  private readonly client: OpenAI
  constructor(
    apiKey: string,
    private readonly model = "gpt-6-luna",
    private readonly log: (message: string) => void = console.error,
  ) {
    this.client = new OpenAI({ apiKey, timeout: 15000, maxRetries: 1 })
  }

  async write(input: WriterInput): Promise<string> {
    const facts = {
      cliente: input.clientName,
      plato: input.foodName,
      gramos: Math.round(input.grams),
      comida: input.mealName,
      kcalPlato: Math.round(input.kcal),
      totalesHoy: input.totals,
      metasHoy: input.targets,
    }
    try {
      const response = await this.client.responses.create({
        model: this.model,
        instructions:
          "Eres el asistente de un gym en Perú. Escribe UN mensaje breve (máximo 2 oraciones) en español de Perú, cálido y llano, " +
          "para el cliente que acaba de registrar una comida. Usa SOLO los números que te dan (no calcules ni inventes otros). " +
          "Di qué se registró y cómo va su día frente a su meta. Sin emojis, sin listas.",
        input: JSON.stringify(facts),
      })
      const text = response.output_text?.trim()
      return text || templateMessage(input)
    } catch (err) {
      this.log(`Luna no respondió, uso la plantilla: ${(err as Error).message}`)
      return templateMessage(input)
    }
  }
}
