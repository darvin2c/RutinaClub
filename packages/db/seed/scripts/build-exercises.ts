// Genera data/exercises.json a partir de los ejercicios redactados en scripts/exercises/*.ts.
// Textos propios de Rutina Club (no copiados de ninguna base pública).

import { resolve } from "node:path"
import { exercises as brazosCore } from "./exercises/brazos-core.ts"
import { exercises as piernasCardio } from "./exercises/piernas-cardio.ts"
import { exercises as trenSuperior } from "./exercises/tren-superior.ts"
import { dataDir, writeJson } from "./lib.ts"
import type { ExerciseSeed } from "./types.ts"

export function buildExercises(): ExerciseSeed[] {
  return [...trenSuperior, ...brazosCore, ...piernasCardio].map((e) => ({
    key: e.key,
    name: e.name,
    primaryMuscle: e.primaryMuscle,
    secondaryMuscles: e.secondaryMuscles,
    equipment: e.equipment,
    level: e.level,
    instructions: e.instructions,
    tips: e.tips,
    mediaUrl: null,
    source: "Rutina Club",
    license: "propio",
  }))
}

export function writeExercises(): number {
  const list = buildExercises()
  const keys = new Set<string>()
  for (const e of list) {
    if (keys.has(e.key)) throw new Error(`Ejercicio repetido: ${e.key}`)
    keys.add(e.key)
  }
  writeJson(resolve(dataDir, "exercises.json"), list)
  return list.length
}
