import type { Box, CatalogItem, Classification, ClassifyInput, FoodClassifier } from "./classifier"

/**
 * Jev vía TypeSafe System One (`POST https://api.typesafe.ai/v1/systemone`).
 * Primitivas: Choice (hasta 255 opciones), Box (caja 0..1) y su confianza.
 * Imágenes por multipart: el JSON va en la parte `request` y la foto en su propia parte.
 * Docs: https://docs.typesafe.ai/api/system-one.md, /images.md, /primitives/{choice,box}.md
 */

const MAX_OPTIONS = 255

type ChoiceAnswer = {
  type: "choice"
  choice: string
  confidence: number | null
  probabilities?: Record<string, number>
}
type BoxAnswer = { type: "box"; box: Box | null; confidence: number | null }
type SystemOneResponse = { model: string; answers: Record<string, ChoiceAnswer | BoxAnswer> }
type Question =
  | { type: "choice"; instructions: string; criteria: Record<string, string | null> }
  | { type: "box"; instructions: string }

export class JevClassifier implements FoodClassifier {
  readonly provider = "jev" as const
  constructor(
    private readonly apiKey: string,
    private readonly options: { model?: string; baseUrl?: string; fetch?: typeof fetch; timeoutMs?: number } = {},
  ) {}

  private async ask(image: Uint8Array, questions: Record<string, Question>): Promise<SystemOneResponse> {
    const request = {
      model: this.options.model ?? "jev-1.14.0",
      state: "Foto `photo` que sube un cliente de un gym en Perú para registrar lo que va a comer.",
      questions,
      assets: { photo: { type: "image", format: "jpeg", part: "photo" } },
    }
    const form = new FormData()
    form.append("request", new Blob([JSON.stringify(request)], { type: "application/json" }))
    form.append("photo", new Blob([image as Uint8Array<ArrayBuffer>], { type: "image/jpeg" }), "photo.jpg")
    const doFetch = this.options.fetch ?? fetch
    let lastError: Error | null = null
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await doFetch(`${this.options.baseUrl ?? "https://api.typesafe.ai"}/v1/systemone`, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.apiKey}`, "TypeSafe-Danger-Zone-Images": "true" },
        body: form,
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 30000),
      })
      if (res.ok) return (await res.json()) as SystemOneResponse
      lastError = new Error(`TypeSafe respondió ${res.status}: ${(await res.text()).slice(0, 300)}`)
      if (res.status !== 429 && res.status !== 529) break
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt))
    }
    throw lastError ?? new Error("TypeSafe no respondió")
  }

  /** Nombre de opción estable y único para cada alimento del catálogo. */
  private optionName(item: CatalogItem, index: number) {
    return item.key ?? `food_${index}`
  }

  async classify({ image, catalog, portions }: ClassifyInput): Promise<Classification> {
    let options = catalog
    // Más de 255: primero el grupo y luego el plato dentro del grupo.
    if (catalog.length > MAX_OPTIONS) {
      const groups = [...new Set(catalog.map((c) => c.group))].slice(0, MAX_OPTIONS)
      const first = await this.ask(image, {
        group: {
          type: "choice",
          instructions: "¿A qué grupo de alimentos pertenece el plato principal de `photo`?",
          criteria: Object.fromEntries(groups.map((g) => [g, null])),
        },
      })
      const g = first.answers.group as ChoiceAnswer | undefined
      options = catalog.filter((c) => c.group === g?.choice).slice(0, MAX_OPTIONS)
      if (options.length === 0) options = catalog.slice(0, MAX_OPTIONS)
    }
    const named = options.map((item, i) => ({ name: this.optionName(item, i), item }))
    const byName = new Map(named.map((x) => [x.name, x.item]))
    const portionCriteria = Object.fromEntries(
      portions.map((p) => [
        p.label,
        `${p.label === "medio" ? "media" : p.label} porción estándar (plato de restaurante peruano)`,
      ]),
    )
    const out = await this.ask(image, {
      has_food: {
        type: "choice",
        instructions: "¿`photo` muestra comida o un plato listo para comer?",
        criteria: { si: "Hay comida o bebida para consumir", no: "No hay comida" },
      },
      dish: {
        type: "choice",
        instructions: "¿Qué plato o alimento principal se ve en `photo`?",
        criteria: Object.fromEntries(named.map((x) => [x.name, `${x.item.name} (${x.item.group})`])),
      },
      portion: {
        type: "choice",
        instructions: "¿Cuánta porción del plato principal hay en `photo`, en medidas caseras?",
        criteria: portionCriteria,
      },
      dish_box: { type: "box", instructions: "el plato principal de comida en `photo`" },
    })
    const hasFood = (out.answers.has_food as ChoiceAnswer | undefined)?.choice !== "no"
    const dish = out.answers.dish as ChoiceAnswer | undefined
    const probs = dish?.probabilities ?? (dish ? { [dish.choice]: dish.confidence ?? 1 } : {})
    const candidates = Object.entries(probs)
      .flatMap(([name, p]) => {
        const item = byName.get(name)
        return item ? [{ item, confidence: Math.round(p * 1000) / 1000 }] : []
      })
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, 3)
    const box = out.answers.dish_box as BoxAnswer | undefined
    const portion = out.answers.portion as ChoiceAnswer | undefined
    const portionFactor = portions.find((p) => p.label === portion?.choice)?.factor ?? 1
    const top = candidates[0]
    return {
      provider: this.provider,
      hasFood,
      candidates: candidates.map((x) => ({ foodId: x.item.foodId, confidence: x.confidence })),
      components: top ? [{ name: top.item.name, confidence: top.confidence, box: box?.box ?? null }] : [],
      portion: { factor: portionFactor, confidence: portion?.confidence ?? 0 },
    }
  }
}
