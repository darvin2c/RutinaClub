/** Jev (TypeSafe AI) clasifica la foto del plato. Ningún número nutricional sale de aquí: solo qué plato y qué porción. */

export type Box = { top: number; left: number; bottom: number; right: number }
export type CatalogItem = {
  foodId: string
  key: string | null
  name: string
  group: string
  /** Cómo se ve el plato (opcional). Ayuda a Jev a separar platos parecidos. */
  description?: string | null
}
export type PortionOption = { label: string; factor: number }

export type ClassifyInput = {
  /** JPEG ya normalizado (lado mayor ≤ 1568 px). */
  image: Uint8Array
  catalog: CatalogItem[]
  portions: PortionOption[]
}

export type Classification = {
  provider: "jev" | "simulado"
  hasFood: boolean
  /** Ordenados de mayor a menor confianza. */
  candidates: { foodId: string; confidence: number }[]
  components: { name: string; confidence: number; box: Box | null }[]
  portion: { factor: number; confidence: number }
}

export interface FoodClassifier {
  readonly provider: "jev" | "simulado"
  classify(input: ClassifyInput): Promise<Classification>
}

export const PORTION_OPTIONS: PortionOption[] = [
  { label: "medio", factor: 0.5 },
  { label: "1", factor: 1 },
  { label: "1½", factor: 1.5 },
  { label: "2", factor: 2 },
]
