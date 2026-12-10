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
    // Números ya redondeados: Luna solo los copia (no calcula ni inventa otros).
    const facts = {
      cliente: input.clientName.split(" ")[0] || input.clientName,
      plato: input.foodName,
      comida: input.mealName,
      gramos: Math.round(input.grams),
      kcalPlato: Math.round(input.kcal),
      kcalHoy: Math.round(input.totals.kcal),
      metaKcalHoy: input.targets ? Math.round(input.targets.kcal) : null,
      kcalQueQuedan: input.targets ? Math.round(input.targets.kcal - input.totals.kcal) : null,
      // Solo si falta bastante (más de 20 g); si no, Luna no habla de proteína.
      proteinaQueFaltaG:
        input.targets && input.targets.proteinG - input.totals.proteinG > 20
          ? Math.round(input.targets.proteinG - input.totals.proteinG)
          : null,
    }
    try {
      const response = await this.client.responses.create({
        model: this.model,
        reasoning: { effort: "none" },
        instructions:
          "Eres el asistente de un gym en Perú. Escribe UN mensaje breve al cliente que acaba de registrar una comida: " +
          "máximo 2 oraciones y 35 palabras, en español de Perú, cálido y llano, tuteando y en primera persona del plural (registramos). " +
          "Primera oración: qué se registró y sus kcal. Segunda: cómo va su día frente a su meta de kcal (cuántas le quedan o cuánto se pasó) " +
          "Si proteinaQueFaltaG no es null, añade en esa misma oración que hoy le faltan esos gramos de proteína; si es null, no menciones la proteína. " +
          "Usa SOLO los números del JSON, tal cual, sin decimales; " +
          "no menciones carbohidratos ni grasas. Si metaKcalHoy es null, solo di cuántas kcal lleva hoy. Sin emojis, sin listas.",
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
