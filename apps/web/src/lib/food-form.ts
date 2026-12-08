import { z } from "zod"
import type { FoodInput } from "./api-types"

const n = (label: string, max: number) =>
  z
    .number({ error: `${label}: escribe un número.` })
    .min(0, `${label}: no puede ser negativo.`)
    .max(max, `${label}: máximo ${max}.`)

export const foodFormSchema = z.object({
  name: z.string().trim().min(2, "Escribe el nombre."),
  group: z.string().min(1, "Elige el grupo."),
  isDish: z.boolean(),
  kcal: n("Calorías", 900),
  proteinG: n("Proteína", 100),
  carbsG: n("Carbohidratos", 100),
  fatG: n("Grasas", 100),
  fiberG: z.number().min(0).max(100).nullable(),
  portions: z.string().refine((t) => parsePortions(t) !== null, "Escribe cada porción como «1 taza = 160»."),
})
export type FoodForm = z.infer<typeof foodFormSchema>

/** "1 taza = 160\n1 plato = 350" → porciones; null si alguna línea no se entiende. */
export function parsePortions(text: string): { label: string; grams: number }[] | null {
  const out: { label: string; grams: number }[] = []
  for (const raw of text.split("\n")) {
    const line = raw.trim()
    if (!line) continue
    const m = line.match(/^(.+?)\s*=\s*(\d+(?:[.,]\d+)?)\s*g?$/i)
    if (!m?.[1] || !m[2]) return null
    const grams = Number(m[2].replace(",", "."))
    if (!(grams > 0)) return null
    out.push({ label: m[1].trim(), grams })
  }
  return out
}

export function foodFormToInput(v: FoodForm): FoodInput {
  return {
    name: v.name.trim(),
    group: v.group,
    isDish: v.isDish,
    per100g: { kcal: v.kcal, proteinG: v.proteinG, carbsG: v.carbsG, fatG: v.fatG, fiberG: v.fiberG },
    portions: parsePortions(v.portions) ?? [],
  }
}
