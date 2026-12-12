/**
 * Plantillas en código (docs/API-IA.md §5.2 y §5.3): divisiones de la semana con huecos por patrón, y
 * estructuras de comidas con huecos por grupo. Jev elige entre las válidas; no las inventa.
 */
import type { MealType, MovementPattern } from "../api-ia-types"

// ─── Rutina ─────────────────────────────────────────────────────────────────────────────────────

/** `accessory`: se quita primero si el día no entra en el tiempo disponible. */
export type Slot = { pattern: MovementPattern; accessory?: boolean }
export type DayTemplate = { name: string; slots: Slot[] }

const main = (...p: MovementPattern[]): Slot[] => p.map((pattern) => ({ pattern }))
const acc = (...p: MovementPattern[]): Slot[] => p.map((pattern) => ({ pattern, accessory: true }))

export const DAYS: Record<string, DayTemplate> = {
  FB_A: {
    name: "Cuerpo completo A",
    slots: [...main("sentadilla", "empuje_h", "jalon_h", "bisagra", "core_estabilidad"), ...acc("aislamiento_brazo")],
  },
  FB_B: {
    name: "Cuerpo completo B",
    slots: [...main("bisagra", "empuje_v", "jalon_v", "zancada", "core_rotacion"), ...acc("gemelo")],
  },
  FB_C: {
    name: "Cuerpo completo C",
    slots: [...main("sentadilla", "empuje_h", "jalon_v", "bisagra", "core_estabilidad"), ...acc("aislamiento_pierna")],
  },
  UPPER_A: {
    name: "Torso A",
    slots: [...main("empuje_h", "jalon_h", "empuje_v", "jalon_v"), ...acc("aislamiento_brazo", "aislamiento_brazo")],
  },
  UPPER_B: {
    name: "Torso B",
    slots: [...main("empuje_v", "jalon_v", "empuje_h", "jalon_h"), ...acc("aislamiento_brazo", "core_estabilidad")],
  },
  LOWER_A: {
    name: "Pierna A",
    slots: [...main("sentadilla", "bisagra", "zancada"), ...acc("aislamiento_pierna", "gemelo", "core_estabilidad")],
  },
  LOWER_B: {
    name: "Pierna B",
    slots: [...main("bisagra", "sentadilla", "zancada"), ...acc("aislamiento_pierna", "core_rotacion", "gemelo")],
  },
  PUSH: {
    name: "Empuje",
    slots: [...main("empuje_h", "empuje_v", "empuje_h"), ...acc("aislamiento_brazo", "aislamiento_brazo")],
  },
  PULL: {
    name: "Jalón",
    slots: [...main("jalon_v", "jalon_h", "jalon_h"), ...acc("aislamiento_brazo", "core_estabilidad")],
  },
  LEGS: {
    name: "Pierna",
    slots: [...main("sentadilla", "bisagra", "zancada"), ...acc("aislamiento_pierna", "gemelo")],
  },
}

export type SplitTemplate = { key: string; name: string; description: string; days: string[] }

/** Divisiones válidas por días de entrenamiento a la semana (1 a 6). */
export const SPLITS: Record<number, SplitTemplate[]> = {
  1: [
    {
      key: "full_body_1",
      name: "Cuerpo completo 1 día",
      description: "cuerpo completo una vez por semana",
      days: ["FB_A"],
    },
  ],
  2: [
    {
      key: "full_body_2",
      name: "Cuerpo completo 2 días",
      description: "cuerpo completo dos veces",
      days: ["FB_A", "FB_B"],
    },
  ],
  3: [
    {
      key: "full_body_3",
      name: "Cuerpo completo 3 días",
      description: "cuerpo completo tres veces, lo mejor para empezar",
      days: ["FB_A", "FB_B", "FB_C"],
    },
    {
      key: "torso_pierna_full_3",
      name: "Torso, pierna y cuerpo completo",
      description: "torso, pierna y un día completo",
      days: ["UPPER_A", "LOWER_A", "FB_C"],
    },
  ],
  4: [
    {
      key: "torso_pierna_4",
      name: "Torso y pierna 4 días",
      description: "torso y pierna alternados",
      days: ["UPPER_A", "LOWER_A", "UPPER_B", "LOWER_B"],
    },
    {
      key: "full_body_4",
      name: "Cuerpo completo 4 días",
      description: "cuerpo completo cuatro veces",
      days: ["FB_A", "FB_B", "FB_C", "FB_B"],
    },
  ],
  5: [
    {
      key: "torso_pierna_full_5",
      name: "Torso, pierna y cuerpo completo 5 días",
      description: "torso y pierna con un día completo",
      days: ["UPPER_A", "LOWER_A", "FB_C", "UPPER_B", "LOWER_B"],
    },
    {
      key: "empuje_jalon_pierna_5",
      name: "Empuje, jalón y pierna 5 días",
      description: "empuje, jalón, pierna, torso y pierna",
      days: ["PUSH", "PULL", "LEGS", "UPPER_A", "LOWER_B"],
    },
  ],
  6: [
    {
      key: "empuje_jalon_pierna_6",
      name: "Empuje, jalón y pierna 6 días",
      description: "empuje, jalón y pierna dos veces",
      days: ["PUSH", "PULL", "LEGS", "PUSH", "PULL", "LEGS"],
    },
  ],
}

/** Si un patrón se queda sin ejercicios aptos (por una lesión o el equipo), se prueba con estos, en orden. */
export const PATTERN_FALLBACK: Partial<Record<MovementPattern, MovementPattern[]>> = {
  sentadilla: ["zancada", "aislamiento_pierna"],
  zancada: ["sentadilla", "aislamiento_pierna"],
  bisagra: ["aislamiento_pierna"],
  empuje_v: ["empuje_h", "aislamiento_brazo"],
  empuje_h: ["empuje_v", "aislamiento_brazo"],
  jalon_v: ["jalon_h"],
  jalon_h: ["jalon_v"],
  core_rotacion: ["core_estabilidad"],
  core_estabilidad: ["core_rotacion"],
  gemelo: ["aislamiento_pierna"],
}

export const LETTERS = "ABCDEF"

/** Días de la semana sugeridos (1 = lunes … 7 = domingo) por cantidad de días, con descanso intercalado. */
export const DEFAULT_WEEKDAYS: Record<number, number[]> = {
  1: [3],
  2: [2, 5],
  3: [1, 3, 5],
  4: [1, 2, 4, 5],
  5: [1, 2, 3, 5, 6],
  6: [1, 2, 3, 4, 5, 6],
}

// ─── Dieta: lo común primero ────────────────────────────────────────────────────────────────────

/**
 * Básicos de la cocina peruana, en orden. Los candidatos de cada hueco se ordenan así antes de preguntarle a Jev
 * (y el simulado toma el primero): lo habitual arriba, lo raro de la tabla abajo. Se comparan sin tildes.
 */
export const STAPLES: RegExp[] = [
  /^pollo, pechuga/,
  /^pollo, pierna/,
  /^huevo de gallina entero, sancochado/,
  /^huevo de gallina, clara/,
  /^atun/,
  /^bonito/,
  /^res, carne pulpa/,
  /^res, cuadril/,
  /^pescado (jurel|caballa|bonito|perico|merluza|lenguado|corvina)/,
  /^trucha/,
  /^lenteja/,
  /^frejol (canario|panamito)/,
  /^garbanzo/,
  /^pavo/,
  /^cerdo, pulpa/,
  /^yogurt (griego|natural)/,
  /^leche fresca de vaca, descremada/,
  /^leche (evaporada|fresca)/,
  /^queso fresco/,
  /^leche concentrada, sin lactosa/,
  /^bebida de soya|^frejol soya, bebida/,
  /^arroz (pilado o pulido cocido|integral)/,
  /^avena/,
  /^pan (frances|integral|de molde)/,
  /^quinua cocida/,
  /^quinua$/,
  /^fideo/,
  /^papa (amarilla|blanca|huayro|canchan)/,
  /^camote/,
  /^yuca/,
  /^choclo|^maiz, grano fresco/,
  /^platano (de seda|isla)/,
  /^manzana/,
  /^papaya/,
  /^naranja/,
  /^mandarina/,
  /^pina/,
  /^fresa/,
  /^mango/,
  /^granadilla/,
  /^sandia/,
  /^lechuga/,
  /^tomate/,
  /^zanahoria/,
  /^brocoli/,
  /^vainita/,
  /^espinaca/,
  /^pepinillo/,
  /^zapallo/,
  /^caigua/,
  /^betarraga/,
  /^palta/,
  /^aceite vegetal de oliva/,
  /^mani tostado/,
  /^almendra/,
  /^nuez/,
  /^pecana/,
  /^aceituna/,
  /^chia/,
  /^linaza/,
]
export function stapleRank(name: string, prefer: RegExp[] = []): number {
  const n = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
  const p = prefer.findIndex((re) => re.test(n))
  if (p >= 0) return p - prefer.length
  const i = STAPLES.findIndex((re) => re.test(n))
  return i < 0 ? STAPLES.length : i
}

// ─── Dieta ──────────────────────────────────────────────────────────────────────────────────────

/** `prefer`: lo habitual para ESTE hueco va primero (arroz en el almuerzo, pan o avena en el desayuno). */
export type MealSlot = { key: string; label: string; groups: string[]; prefer?: RegExp[] }
export type MealTemplate = { type: MealType; name: string; time: string; share: number; slots: MealSlot[] }
export type MealStructure = { key: string; description: string; meals: MealTemplate[] }

const PROTEIN = ["carnes", "pescados", "huevos", "leguminosas"]
const desayuno = (share: number): MealTemplate => ({
  type: "desayuno",
  name: "Desayuno",
  time: "07:30",
  share,
  slots: [
    {
      key: "cereal",
      label: "cereal o pan",
      groups: ["cereales"],
      prefer: [/^pan (frances|integral|de molde)/, /^avena/, /^quinua/, /^kiwicha/],
    },
    { key: "proteina", label: "lácteo o huevo", groups: ["lacteos", "huevos"] },
    { key: "fruta", label: "fruta", groups: ["frutas"] },
  ],
})
const almuerzo = (share: number): MealTemplate => ({
  type: "almuerzo",
  name: "Almuerzo",
  time: "13:00",
  share,
  slots: [
    { key: "proteina", label: "proteína", groups: PROTEIN },
    {
      key: "base",
      label: "arroz, fideos o tubérculo",
      groups: ["cereales", "tuberculos"],
      prefer: [
        /^arroz (pilado o pulido cocido|integral)/,
        /^papa (amarilla|blanca|huayro|canchan)/,
        /^fideo/,
        /^quinua cocida/,
        /^camote/,
        /^yuca/,
        /^choclo|^maiz, grano fresco/,
      ],
    },
    { key: "verdura", label: "verdura", groups: ["verduras"] },
    { key: "grasa", label: "grasa saludable", groups: ["grasas"] },
  ],
})
const cena = (share: number): MealTemplate => ({
  type: "cena",
  name: "Cena",
  time: "19:30",
  share,
  slots: [
    { key: "proteina", label: "proteína", groups: PROTEIN },
    {
      key: "base",
      label: "tubérculo o cereal",
      groups: ["tuberculos", "cereales"],
      prefer: [
        /^papa (amarilla|blanca|huayro|canchan)/,
        /^camote/,
        /^quinua cocida/,
        /^arroz (pilado o pulido cocido|integral)/,
        /^yuca/,
        /^choclo|^maiz, grano fresco/,
      ],
    },
    { key: "verdura", label: "verdura", groups: ["verduras"] },
  ],
})
const snack = (type: "media_manana" | "media_tarde", share: number): MealTemplate => ({
  type,
  name: type === "media_manana" ? "Media mañana" : "Media tarde",
  time: type === "media_manana" ? "10:30" : "16:30",
  share,
  slots: [
    { key: "fruta", label: "fruta", groups: ["frutas"] },
    { key: "proteina", label: "lácteo o frutos secos", groups: ["lacteos", "grasas"] },
  ],
})

/** Estructuras de comidas; el primero es el que se toma si no hay preferencia. */
export const MEAL_STRUCTURES: MealStructure[] = [
  {
    key: "cuatro",
    description: "cuatro comidas con media tarde",
    meals: [desayuno(0.25), almuerzo(0.35), snack("media_tarde", 0.15), cena(0.25)],
  },
  {
    key: "tres",
    description: "tres comidas sin entre comidas, desayuno, almuerzo y cena",
    meals: [desayuno(0.3), almuerzo(0.4), cena(0.3)],
  },
  {
    key: "cinco",
    description: "cinco comidas con media mañana y media tarde, porciones chicas",
    meals: [desayuno(0.25), snack("media_manana", 0.1), almuerzo(0.3), snack("media_tarde", 0.1), cena(0.25)],
  },
]
