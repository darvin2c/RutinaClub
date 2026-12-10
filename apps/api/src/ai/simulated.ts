import { createHash } from "node:crypto"
import type { CatalogItem, Classification, ClassifyInput, FoodClassifier } from "./classifier"
import type { Writer, WriterInput } from "./writer"
import { templateMessage } from "./writer"

/** Sin claves: resultados deterministas por hash de la imagen (la misma foto da el mismo plato). */
export class SimulatedClassifier implements FoodClassifier {
  readonly provider = "simulado" as const
  async classify({ image, catalog, portions }: ClassifyInput): Promise<Classification> {
    const hash = createHash("sha256").update(image).digest()
    if (catalog.length === 0) {
      return {
        provider: this.provider,
        hasFood: false,
        candidates: [],
        components: [],
        portion: { factor: 1, confidence: 0 },
      }
    }
    const n = catalog.length
    const first = hash.readUInt32BE(0) % n
    const stride = 1 + (hash.readUInt32BE(4) % 7919)
    const picks: CatalogItem[] = []
    for (let k = 0; k < n && picks.length < 3; k++) {
      const item = catalog[(first + k * stride) % n]
      if (item && !picks.includes(item)) picks.push(item)
    }
    const confidences = [0.78, 0.12, 0.05]
    const candidates = picks.map((item, i) => ({ foodId: item.foodId, confidence: confidences[i] ?? 0.02 }))
    const top = picks[0] as CatalogItem
    const portion = portions[(hash[5] ?? 0) % 2 === 0 ? 1 : 0] ?? portions[0] ?? { label: "1", factor: 1 }
    return {
      provider: this.provider,
      hasFood: true,
      candidates,
      components: [{ name: top.name, confidence: 0.78, box: { top: 0.18, left: 0.14, bottom: 0.86, right: 0.88 } }],
      portion: { factor: portion.factor, confidence: 0.6 },
    }
  }
}

export class SimulatedWriter implements Writer {
  readonly provider = "simulado" as const
  async write(input: WriterInput) {
    return templateMessage(input)
  }
}
