// Movimientos propios de easyGym para ejercicios que tenset no trae. Ver ../../README.md.
import type { Group } from "three"
import type { MotionExercise, Poses } from "../../src/features/figure/motion/compose"
import type { Baked } from "../../src/motion/bake.ts"
import type { Skeleton } from "../../src/motion/skeleton.ts"

export type CustomMotion = {
  exercise: MotionExercise
  baked: Baked
  extra?: { root: Group; update: (poses: Poses, u: number) => void }
}

const REGISTRY: Record<string, (skel: Skeleton) => CustomMotion> = {}

export function customMotion(name: string, skel: Skeleton): CustomMotion {
  const make = REGISTRY[name]
  if (!make) throw new Error(`movimiento propio desconocido: ${name}`)
  return make(skel)
}
