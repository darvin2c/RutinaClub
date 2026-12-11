// Reemplazos de un ejercicio por otro (chat, pedidos del cliente, vigilante y la ruta de alternativas).
//
// Regla dura: el reemplazo trabaja el MISMO músculo principal y le sirve al cliente (equipo, nivel, lesiones,
// impacto: `excludedBecause`). Primer nivel: el mismo patrón de movimiento. Segundo nivel, solo si no hay del primero:
// un patrón compatible (`COMPATIBLE`), y el porqué lo dice («parecido, no igual»). Quitar es el último recurso.
// Dentro de esa lista, el orden prefiere el equipo que el cliente dijo tener, luego lo que no necesita equipo, luego
// la misma familia del ejercicio («Sentadilla …» por otra sentadilla) y el nivel más parecido. Jev reordena encima.

import { type CatalogExercise, excludedBecause, type RoutineContext } from "./routine"

export type SwapSource = {
  exerciseId: string
  exercise: { name: string; primaryMuscle: string; equipment: string; level: string; pattern: string }
  durationS?: number | null
}

export type SwapOptions = {
  /** Ejercicios que ya están en el día (no se repiten). */
  exclude?: Set<string>
  /** Equipo que el cliente dijo tener, en el orden en que lo dijo («solo mancuernas»). */
  prefer?: string[]
}

/** Etiqueta del equipo en español (lo que ve la persona). */
export const EQUIPMENT_LABEL: Record<string, string> = {
  barra: "Barra",
  mancuernas: "Mancuernas",
  maquina: "Máquina",
  polea: "Polea",
  peso_corporal: "Peso corporal",
  kettlebell: "Pesa rusa",
  banda: "Banda elástica",
  banco: "Banco",
  otro: "Otro equipo",
}

/** Músculo principal en español, con tildes. */
export const MUSCLE_LABEL: Record<string, string> = {
  cuadriceps: "cuádriceps",
  isquiotibiales: "isquiotibiales",
  gluteos: "glúteos",
  aductores: "aductores",
  pantorrillas: "pantorrillas",
  pecho: "pecho",
  espalda: "espalda",
  hombros: "hombros",
  biceps: "bíceps",
  triceps: "tríceps",
  antebrazos: "antebrazos",
  abdomen: "abdomen",
  cardio: "cardio",
  cuerpo_completo: "cuerpo completo",
}

/** Patrones que se pueden cubrir entre sí cuando el músculo principal es el mismo (segundo nivel). */
export const COMPATIBLE: Record<string, string[]> = {
  aislamiento_pierna: ["zancada", "sentadilla", "bisagra"],
  sentadilla: ["zancada", "aislamiento_pierna"],
  zancada: ["sentadilla", "aislamiento_pierna"],
  bisagra: ["aislamiento_pierna", "core_estabilidad"],
  aislamiento_brazo: ["empuje_h", "empuje_v", "jalon_h"],
  empuje_h: ["aislamiento_brazo", "jalon_v"],
  empuje_v: ["aislamiento_brazo"],
  jalon_h: ["jalon_v", "aislamiento_brazo"],
  jalon_v: ["jalon_h", "empuje_h"],
  core_estabilidad: ["core_rotacion", "bisagra"],
  core_rotacion: ["core_estabilidad"],
  gemelo: [],
  cardio: [],
  movilidad: [],
}

/** Si el reemplazo es del mismo patrón (true) o solo parecido (segundo nivel). */
export function samePattern(src: SwapSource, ex: CatalogExercise): boolean {
  return ex.safety?.pattern === src.exercise.pattern
}

const LEVEL = { principiante: 0, intermedio: 1, avanzado: 2 } as const
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
const family = (name: string) => fold(name).split(/\s+/)[0] ?? ""

/** El puntaje con el que se ordenan los candidatos (más alto, mejor). */
export function swapScore(src: SwapSource, ex: CatalogExercise, prefer: string[] = []): number {
  let score = 0
  const at = prefer.indexOf(ex.equipment)
  if (prefer.length) {
    if (at >= 0) score += 6 - Math.min(at, 3)
    else if (ex.equipment === "peso_corporal") score += 2
  } else if (ex.equipment === src.exercise.equipment) score += 2
  if (family(ex.name) === family(src.exercise.name)) score += 1.5
  const timed = !!ex.safety?.timed
  if (timed === (src.durationS != null)) score += 0.5
  score -= Math.abs(LEVEL[ex.level] - (LEVEL[src.exercise.level as keyof typeof LEVEL] ?? 0))
  return score
}

/**
 * Candidatos válidos, de mejor a peor: primero todos los del mismo patrón, después los de un patrón compatible.
 * Vacío: no hay reemplazo honesto (se propone quitar).
 */
export function replacementCandidates(
  src: SwapSource,
  catalog: CatalogExercise[],
  ctx: RoutineContext,
  opts: SwapOptions = {},
): CatalogExercise[] {
  const exclude = opts.exclude ?? new Set<string>()
  return catalog
    .map((ex, i) => ({ ex, i }))
    .filter(
      ({ ex }) =>
        ex.id !== src.exerciseId &&
        !exclude.has(ex.id) &&
        ex.primaryMuscle === src.exercise.primaryMuscle &&
        !!ex.safety &&
        (ex.safety.pattern === src.exercise.pattern ||
          (COMPATIBLE[src.exercise.pattern] ?? []).includes(ex.safety.pattern)) &&
        excludedBecause(ex, ctx) === null,
    )
    .map(({ ex, i }) => ({ ex, i, tier: samePattern(src, ex) ? 0 : 1, score: swapScore(src, ex, opts.prefer) }))
    .sort((a, b) => a.tier - b.tier || b.score - a.score || a.i - b.i)
    .map((x) => x.ex)
}
