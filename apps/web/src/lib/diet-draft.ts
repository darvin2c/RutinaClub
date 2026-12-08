import { z } from "zod"
import type { Diet, DietInput, Macros } from "./api-types"
import { newKey } from "./routine-draft"

export type MealDraft = {
  key: string
  name: string
  time: string
  exchanges: Record<string, number>
  exampleMenu: string
}
export type DietDraft = {
  name: string
  kcalTarget: number
  proteinG: number
  carbsG: number
  fatG: number
  notes: string
  meals: MealDraft[]
}

/**
 * Valores de referencia de un intercambio por grupo (aproximados, para ayudar a cuadrar la dieta;
 * no se guardan ni se muestran al cliente como dato). Un grupo sin valor suma 0.
 */
export const EXCHANGE_REFERENCE: Record<string, Macros> = {
  cereales: { kcal: 140, proteinG: 3, carbsG: 30, fatG: 1 },
  tuberculos: { kcal: 140, proteinG: 3, carbsG: 30, fatG: 1 },
  verduras: { kcal: 25, proteinG: 1, carbsG: 5, fatG: 0 },
  frutas: { kcal: 60, proteinG: 0, carbsG: 15, fatG: 0 },
  lacteos: { kcal: 110, proteinG: 8, carbsG: 12, fatG: 3 },
  carnes: { kcal: 75, proteinG: 7, carbsG: 0, fatG: 5 },
  grasas: { kcal: 45, proteinG: 0, carbsG: 0, fatG: 5 },
  azucares: { kcal: 40, proteinG: 0, carbsG: 10, fatG: 0 },
  leguminosas: { kcal: 120, proteinG: 8, carbsG: 20, fatG: 1 },
}

export const DEFAULT_MEALS: { name: string; time: string }[] = [
  { name: "Desayuno", time: "07:30" },
  { name: "Media mañana", time: "10:30" },
  { name: "Almuerzo", time: "13:30" },
  { name: "Media tarde", time: "16:30" },
  { name: "Cena", time: "20:00" },
]

export function emptyMeal(index: number): MealDraft {
  const preset = DEFAULT_MEALS[index] ?? { name: `Comida ${index + 1}`, time: "12:00" }
  return { key: newKey(), name: preset.name, time: preset.time, exchanges: {}, exampleMenu: "" }
}

export function dietToDraft(d: Diet | null | undefined): DietDraft {
  if (!d) {
    return {
      name: "",
      kcalTarget: 2000,
      proteinG: 120,
      carbsG: 230,
      fatG: 65,
      notes: "",
      meals: [0, 2, 4].map((i) => emptyMeal(i)),
    }
  }
  return {
    name: d.name,
    kcalTarget: d.kcalTarget,
    proteinG: d.proteinG,
    carbsG: d.carbsG,
    fatG: d.fatG,
    notes: d.notes ?? "",
    meals: [...d.meals]
      .sort((a, b) => a.order - b.order)
      .map((m) => ({
        key: m.id,
        name: m.name,
        time: m.time,
        exchanges: { ...m.exchanges },
        exampleMenu: m.exampleMenu ?? "",
      })),
  }
}

export function draftToDietInput(d: DietDraft, isTemplate: boolean): DietInput {
  return {
    name: d.name.trim(),
    isTemplate,
    kcalTarget: d.kcalTarget,
    proteinG: d.proteinG,
    carbsG: d.carbsG,
    fatG: d.fatG,
    notes: d.notes.trim() || undefined,
    meals: d.meals.map((m) => ({
      name: m.name.trim(),
      time: m.time,
      exchanges: Object.fromEntries(Object.entries(m.exchanges).filter(([, n]) => Number.isFinite(n) && n > 0)),
      exampleMenu: m.exampleMenu.trim() || undefined,
    })),
  }
}

const grams = (label: string, max: number) =>
  z
    .number({ error: `${label}: escribe un número.` })
    .min(0, `${label}: no puede ser negativo.`)
    .max(max, `${label}: máximo ${max}.`)

export const dietDraftSchema = z.object({
  name: z.string().trim().min(1, "Ponle un nombre a la dieta."),
  kcalTarget: z
    .number({ error: "Meta de kcal: escribe un número." })
    .int("Meta de kcal: sin decimales.")
    .min(800, "Meta de kcal: mínimo 800.")
    .max(6000, "Meta de kcal: máximo 6000."),
  proteinG: grams("Proteína", 500),
  carbsG: grams("Carbohidratos", 900),
  fatG: grams("Grasas", 300),
  notes: z.string().max(2000, "Notas: máximo 2000 caracteres."),
  meals: z
    .array(
      z.object({
        key: z.string(),
        name: z.string().trim().min(1, "Ponle nombre a cada comida."),
        time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Escribe la hora como 08:00."),
        exchanges: z.record(
          z.string(),
          z
            .number({ error: "Intercambios: escribe un número." })
            .min(0, "Intercambios: no pueden ser negativos.")
            .max(20),
        ),
        exampleMenu: z.string().max(1000, "Menú de ejemplo: máximo 1000 caracteres."),
      }),
    )
    .min(1, "Agrega al menos una comida."),
})

const ZERO: Macros = { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 }

export function addMacros(a: Macros, b: Macros, times = 1): Macros {
  return {
    kcal: a.kcal + b.kcal * times,
    proteinG: a.proteinG + b.proteinG * times,
    carbsG: a.carbsG + b.carbsG * times,
    fatG: a.fatG + b.fatG * times,
  }
}

/** Lo que suman los intercambios de una comida, con los valores de referencia. */
export function exchangesMacros(exchanges: Record<string, number>): Macros {
  let total = ZERO
  for (const [group, n] of Object.entries(exchanges)) {
    const ref = EXCHANGE_REFERENCE[group]
    if (ref && Number.isFinite(n) && n > 0) total = addMacros(total, ref, n)
  }
  return total
}

export function dietExchangesMacros(meals: Pick<MealDraft, "exchanges">[]): Macros {
  return meals.reduce((acc, m) => addMacros(acc, exchangesMacros(m.exchanges)), ZERO)
}

/** kcal de los macros: 4 por g de proteína y carbohidrato, 9 por g de grasa. */
export function macrosKcal(p: number, c: number, f: number): number {
  return Math.round((p || 0) * 4 + (c || 0) * 4 + (f || 0) * 9)
}
