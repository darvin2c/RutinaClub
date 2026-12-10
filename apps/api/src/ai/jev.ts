import { randomUUID } from "node:crypto"
import type { Box, CatalogItem, Classification, ClassifyInput, FoodClassifier } from "./classifier"
import { DISH_LOOKS } from "./dish-looks"
import { imageForClassifier } from "./image"

/**
 * Jev vía TypeSafe System One (`POST https://api.typesafe.ai/v1/systemone`).
 * Primitivas: Choice (hasta 255 opciones), Box (caja 0..1) y su confianza.
 * Imágenes por multipart: el JSON va en la parte `request` y la foto en su propia parte.
 * Docs: https://docs.typesafe.ai/api/system-one.md, /images.md, /primitives/{choice,box}.md
 */

const MAX_OPTIONS = 255
/** Probabilidad mínima (Noul) para listar un componente. Con 0.75 se van los falsos positivos medidos (p. ej. "pollo" 0.72 en una papa a la huancaína). */
const COMPONENT_THRESHOLD = 0.75

/** Componentes que se buscan en la foto (nombre para la persona, pregunta y caja). */
const COMPONENTS = [
  { id: "arroz", name: "Arroz", ask: "arroz", box: "el arroz" },
  { id: "papa", name: "Papa", ask: "papa sancochada o en trozos (no frita)", box: "la papa" },
  { id: "papas_fritas", name: "Papas fritas", ask: "papas fritas", box: "las papas fritas" },
  { id: "camote_yuca", name: "Camote o yuca", ask: "camote o yuca", box: "el camote o la yuca" },
  { id: "choclo", name: "Choclo", ask: "choclo (maíz)", box: "el choclo" },
  { id: "pollo", name: "Pollo", ask: "pollo", box: "el pollo" },
  { id: "carne", name: "Carne", ask: "carne de res o de cerdo", box: "la carne" },
  { id: "pescado", name: "Pescado o mariscos", ask: "pescado o mariscos", box: "el pescado o los mariscos" },
  { id: "huevo", name: "Huevo", ask: "huevo", box: "el huevo" },
  { id: "fideos", name: "Fideos", ask: "fideos o tallarines", box: "los fideos" },
  { id: "menestra", name: "Menestras", ask: "menestras (frejoles, lentejas o pallares)", box: "las menestras" },
  { id: "verduras", name: "Verduras o ensalada", ask: "verduras crudas o ensalada", box: "las verduras o la ensalada" },
  { id: "salsa", name: "Salsa cremosa", ask: "una salsa cremosa encima (huancaína, ají o similar)", box: "la salsa" },
] as const

const GROUP_NAMES: Record<string, string> = {
  carnes: "Carnes y aves",
  pescados: "Pescados y mariscos",
  cereales: "Cereales, arroz, pastas y panes",
  tuberculos: "Tubérculos (papa, camote, yuca)",
  verduras: "Verduras y ensaladas",
  frutas: "Frutas",
  lacteos: "Lácteos",
  huevos: "Huevos",
  leguminosas: "Menestras",
  grasas: "Grasas y aceites",
  azucares: "Dulces y postres",
  bebidas: "Bebidas",
  otros: "Otros",
}

type ChoiceAnswer = {
  type: "choice"
  choice: string
  confidence: number | null
  probabilities?: Record<string, number>
}
type BoxAnswer = { type: "box"; box: Box | null; confidence: number | null }
type NoulAnswer = { type: "noul"; noul: number }
type SystemOneResponse = {
  model: string
  answers: Record<string, ChoiceAnswer | BoxAnswer | NoulAnswer>
  usage?: { input_tokens: number; output_tokens: number }
}
type Question =
  | { type: "choice"; instructions: string; criteria: Record<string, string | null> }
  | { type: "box"; instructions: string }
  | { type: "noul"; instructions: string }

export class JevClassifier implements FoodClassifier {
  readonly provider = "jev" as const
  constructor(
    private readonly apiKey: string,
    private readonly options: {
      model?: string
      baseUrl?: string
      fetch?: typeof fetch
      timeoutMs?: number
      /** Lado mayor de la copia que se manda a Jev (menos px = menos tokens). */
      imageMaxSide?: number
    } = {},
  ) {}

  private async ask(image: Uint8Array, questions: Record<string, Question>): Promise<SystemOneResponse> {
    // La foto va una sola vez en `state` (con una referencia opaca que se reemplaza por la imagen) y las preguntas
    // la nombran por su ruta, `foto`. Si la referencia apareciera en cada pregunta, la imagen se cobraría por pregunta.
    const ref = `img-${randomUUID()}`
    const request = {
      model: this.options.model ?? "jev-1.14.0",
      state: {
        foto: ref,
        contexto: "Foto que sube un cliente de un gym en Perú para registrar lo que va a comer.",
      },
      questions,
      assets: { [ref]: { type: "image", format: "jpeg", part: "photo" } },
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

  /**
   * Catálogo de más de 255: primero el grupo (Choice) y luego el plato dentro de los grupos más probables.
   * No se queda solo con el primer grupo: suma grupos por probabilidad hasta cubrir el 90 % o llenar 255 opciones,
   * para que un grupo dudoso (p. ej. "carnes" frente a "cereales" en un arroz con pollo) no deje fuera al plato.
   */
  private async narrowByGroup(image: Uint8Array, catalog: CatalogItem[]): Promise<CatalogItem[]> {
    const groups = [...new Set(catalog.map((c) => c.group))].slice(0, MAX_OPTIONS)
    const first = await this.ask(image, {
      group: {
        type: "choice",
        instructions: "¿A qué grupo de alimentos pertenece el plato principal de `foto`?",
        criteria: Object.fromEntries(groups.map((g) => [g, GROUP_NAMES[g] ?? g])),
      },
    })
    const answer = first.answers.group as ChoiceAnswer | undefined
    const ranked = Object.entries(answer?.probabilities ?? (answer ? { [answer.choice]: 1 } : {})).sort(
      (a, b) => b[1] - a[1],
    )
    const picked: CatalogItem[] = []
    let covered = 0
    for (const [group, p] of ranked) {
      const items = catalog.filter((c) => c.group === group)
      if (picked.length > 0 && (covered >= 0.9 || picked.length + items.length > MAX_OPTIONS)) break
      picked.push(...items.slice(0, MAX_OPTIONS - picked.length))
      covered += p
    }
    return picked.length ? picked : catalog.slice(0, MAX_OPTIONS)
  }

  /** Qué componentes hay y dónde (cajas 0..1). Probabilidad ≥ COMPONENT_THRESHOLD. */
  private async components(original: Uint8Array): Promise<Classification["components"]> {
    const image = await imageForClassifier(original, 768)
    const questions: Record<string, Question> = {}
    for (const comp of COMPONENTS) {
      questions[`has_${comp.id}`] = { type: "noul", instructions: `¿Hay ${comp.ask} en \`foto\`?` }
      questions[`box_${comp.id}`] = { type: "box", instructions: `${comp.box} en \`foto\`` }
    }
    const out = await this.ask(image, questions)
    return COMPONENTS.flatMap((comp) => {
      const p = (out.answers[`has_${comp.id}`] as NoulAnswer | undefined)?.noul ?? 0
      if (p < COMPONENT_THRESHOLD) return []
      const box = (out.answers[`box_${comp.id}`] as BoxAnswer | undefined)?.box ?? null
      return [{ name: comp.name as string, confidence: Math.round(p * 100) / 100, box }]
    }).sort((a, b) => b.confidence - a.confidence)
  }

  /** Nombre de opción estable y único para cada alimento del catálogo. */
  private optionName(item: CatalogItem, index: number) {
    return item.key ?? `food_${index}`
  }

  async classify({ image: original, catalog, portions }: ClassifyInput): Promise<Classification> {
    const image = await imageForClassifier(original, this.options.imageMaxSide ?? 1024)
    const options = catalog.length > MAX_OPTIONS ? await this.narrowByGroup(image, catalog) : catalog
    const named = options.map((item, i) => ({ name: this.optionName(item, i), item }))
    const byName = new Map(named.map((x) => [x.name, x.item]))
    const portionCriteria = Object.fromEntries(
      portions.map((p) => [
        p.label,
        `${p.label === "medio" ? "media" : p.label} porción estándar (plato de restaurante peruano)`,
      ]),
    )
    // Componentes: preguntas especulativas (Noul + Box por cada uno) en un pedido aparte que va en paralelo.
    // Cada pregunta "ve" la foto completa y cuesta sus tokens, así que van con una copia más chica (768 px)
    // y sin sumar al tope de contexto del pedido del plato.
    const componentsPromise = this.components(original).catch(() => null)
    const out = await this.ask(image, {
      has_food: {
        type: "choice",
        instructions: "¿`foto` muestra comida o un plato listo para comer?",
        criteria: { si: "Hay comida o bebida para consumir", no: "No hay comida" },
      },
      dish: {
        type: "choice",
        instructions:
          "¿Qué plato se ve en `foto`? Compara la proteína, la salsa y la guarnición que se ven con cada opción.",
        criteria: Object.fromEntries(
          named.map((x) => {
            const look = x.item.description ?? (x.item.key ? DISH_LOOKS[x.item.key] : undefined)
            return [x.name, look ? `${x.item.name}: ${look}` : x.item.name]
          }),
        ),
      },
      portion: {
        type: "choice",
        instructions: "¿Cuánta porción del plato principal hay en `foto`, en medidas caseras?",
        criteria: portionCriteria,
      },
      dish_box: { type: "box", instructions: "el plato principal de comida en `foto`" },
    })
    const found = await componentsPromise
    const hasFood = (out.answers.has_food as ChoiceAnswer | undefined)?.choice !== "no"
    const dish = out.answers.dish as ChoiceAnswer | undefined
    const probs: Record<string, number> = dish?.probabilities ?? (dish ? { [dish.choice]: dish.confidence ?? 1 } : {})
    const candidates = Object.entries(probs)
      .flatMap(([name, p]) => {
        const item = byName.get(name)
        return item ? [{ item, confidence: Math.round(p * 1000) / 1000 }] : []
      })
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, 3)
    const portion = out.answers.portion as ChoiceAnswer | undefined
    const portionFactor = portions.find((p) => p.label === portion?.choice)?.factor ?? 1
    const components = found ? [...found] : []
    if (components.length === 0 && candidates[0]) {
      // Sin componentes claros: el plato entero con su caja.
      const box = (out.answers.dish_box as BoxAnswer | undefined)?.box ?? null
      components.push({ name: candidates[0].item.name, confidence: candidates[0].confidence, box })
    }
    return {
      provider: this.provider,
      hasFood,
      candidates: candidates.map((x) => ({ foodId: x.item.foodId, confidence: x.confidence })),
      components: hasFood ? components : [],
      portion: { factor: portionFactor, confidence: portion?.confidence ?? 0 },
    }
  }
}
