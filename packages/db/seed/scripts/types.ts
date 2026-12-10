// Tipos de los datos de semilla. Siguen `Exercise` y `Food` de docs/API.md, sin `id`/`orgId` y con `key` estable.

export const MUSCLES = [
  "pecho",
  "espalda",
  "hombros",
  "biceps",
  "triceps",
  "antebrazos",
  "abdomen",
  "gluteos",
  "cuadriceps",
  "isquiotibiales",
  "pantorrillas",
  "aductores",
  "cuerpo_completo",
  "cardio",
] as const
export type Muscle = (typeof MUSCLES)[number]

export const EQUIPMENT = [
  "barra",
  "mancuernas",
  "maquina",
  "polea",
  "peso_corporal",
  "kettlebell",
  "banda",
  "banco",
  "otro",
] as const
export type Equipment = (typeof EQUIPMENT)[number]

export const LEVELS = ["principiante", "intermedio", "avanzado"] as const
export type Level = (typeof LEVELS)[number]

/** Lo que se escribe a mano en scripts/exercises/*.ts */
export type ExerciseDraft = {
  key: string
  name: string
  primaryMuscle: Muscle
  secondaryMuscles: Muscle[]
  equipment: Equipment
  level: Level
  instructions: string[]
  tips: string[]
}

export type ExerciseSeed = ExerciseDraft & {
  mediaUrl: null
  source: "Rutina Club"
  license: "propio"
}

export const FOOD_GROUPS = [
  "cereales",
  "tuberculos",
  "leguminosas",
  "verduras",
  "frutas",
  "lacteos",
  "carnes",
  "huevos",
  "pescados",
  "grasas",
  "azucares",
  "bebidas",
  "otros",
] as const
export type FoodGroup = (typeof FOOD_GROUPS)[number]

export type Per100g = { kcal: number; proteinG: number; carbsG: number; fatG: number; fiberG: number | null }
export type Portion = { label: string; grams: number }

export type FoodSeed = {
  key: string
  name: string
  group: FoodGroup
  isDish: boolean
  per100g: Per100g
  portions: Portion[]
  source: string
}

export type ExchangeGroup = {
  key: FoodGroup
  name: string
  kcal: number
  proteinG: number
  carbsG: number
  fatG: number
}

export type DishCatalogEntry = { key: string; name: string; isDish: boolean; group: FoodGroup }
