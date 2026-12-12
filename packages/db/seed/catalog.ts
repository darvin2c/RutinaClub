import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { and, eq, isNull, sql } from "drizzle-orm"
import type { Db } from "../src/client"
import { type Demo3dSeed, exchangeGroups, exercises, foods } from "../src/schema"

type ExerciseSeed = {
  key: string
  name: string
  primaryMuscle: string
  secondaryMuscles?: string[]
  equipment: string
  level: "principiante" | "intermedio" | "avanzado"
  instructions?: string[]
  tips?: string[]
  mediaUrl?: string | null
  demo3d?: Demo3dSeed | null
  source?: string
  license?: string
}
type FoodSeed = {
  key: string
  name: string
  group: string
  isDish?: boolean
  per100g: { kcal: number; proteinG: number; carbsG: number; fatG: number; fiberG?: number | null }
  portions?: { label: string; grams: number }[]
  source?: string
}
type ExerciseSafetySeed = {
  pattern: string
  jointLoad: Record<string, 0 | 1 | 2 | 3>
  impact: boolean
  timed: boolean
  stance: "de_pie" | "sentado" | "apoyado" | "suelo"
  freeWeight: boolean
}
type FoodSafetySeed = {
  allergens: string[]
  planner: boolean
  diet: string[]
  mealTypes: string[]
  defaultPortion: string | null
}

const exerciseSafetyColumns = (s: ExerciseSafetySeed | undefined) => ({
  pattern: s?.pattern ?? null,
  jointLoad: s?.jointLoad ?? null,
  impact: s?.impact ?? null,
  timed: s?.timed ?? null,
  stance: s?.stance ?? null,
  freeWeight: s?.freeWeight ?? null,
})
const foodSafetyColumns = (s: FoodSafetySeed | undefined) => ({
  allergens: s?.allergens ?? null,
  planner: s?.planner ?? null,
  diet: s?.diet ?? null,
  mealTypes: s?.mealTypes ?? null,
  defaultPortion: s?.defaultPortion ?? null,
})
type ExchangeGroupSeed = { key: string; name: string; kcal?: number; proteinG?: number; carbsG?: number; fatG?: number }
type CatalogEntry = string | { key: string }

const DATA_DIR = fileURLToPath(new URL("./data/", import.meta.url))
const FIXTURES_DIR = fileURLToPath(new URL("./fixtures/", import.meta.url))

/** Lee `seed/data/<name>` (tarea 02) y si no existe, el fixture mínimo de prueba. */
export function readSeedFile<T>(name: string, preferFixtures = false): { data: T; from: "data" | "fixtures" } {
  const dataPath = `${DATA_DIR}${name}`
  if (!preferFixtures && existsSync(dataPath)) {
    return { data: JSON.parse(readFileSync(dataPath, "utf8")) as T, from: "data" }
  }
  return { data: JSON.parse(readFileSync(`${FIXTURES_DIR}${name}`, "utf8")) as T, from: "fixtures" }
}

/** Clave de ejercicio válida como carpeta de sus demostraciones (`seed/data/3d/<key>/`). */
export const DEMO3D_KEY = /^[a-z0-9][a-z0-9-]*$/
/**
 * Archivos de una demostración, por ángulo: video cuadrado, video vertical (9:16), máscara del cuerpo
 * (para resaltar músculos) y póster (primer cuadro).
 */
export const DEMO3D_FILE = /^(?:(?:front|side)(?:-vertical)?\.mp4|mask-(?:front|side)\.mp4|poster-(?:front|side)\.png)$/

/**
 * Ruta de un archivo de demostración 3D: `<DEMO3D_DIR | seed/data/3d | seed/fixtures/3d>/<key>/<file>`
 * (el primero que exista). null si el nombre no es válido o el archivo no existe.
 */
export function demo3dPath(key: string, file: string): string | null {
  if (!DEMO3D_KEY.test(key) || !DEMO3D_FILE.test(file)) return null
  const dirs = [process.env.DEMO3D_DIR, `${DATA_DIR}3d`, `${FIXTURES_DIR}3d`].filter(Boolean) as string[]
  for (const dir of dirs) {
    const path = join(dir, key, file)
    if (existsSync(path)) return path
  }
  return null
}

const chunk = <T>(list: T[], size: number) => {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

/** Siembra ejercicios, alimentos, grupos de intercambio y el catálogo del clasificador. Idempotente (por `key`). */
export async function seedCatalog(db: Db, options: { fixturesOnly?: boolean; log?: (msg: string) => void } = {}) {
  const log = options.log ?? (() => {})
  const ex = readSeedFile<ExerciseSeed[]>("exercises.json", options.fixturesOnly)
  const fd = readSeedFile<FoodSeed[]>("foods.json", options.fixturesOnly)
  const eg = readSeedFile<ExchangeGroupSeed[]>("exchange-groups.json", options.fixturesOnly)
  const cat = readSeedFile<CatalogEntry[]>("dish-catalog.json", options.fixturesOnly)
  // Datos de seguridad (docs/catalogo/): por clave; lo que falte queda null (`UNTAGGED`).
  const exSafety = readSeedFile<Record<string, ExerciseSafetySeed>>("exercise-safety.json", options.fixturesOnly).data
  const foodSafety = readSeedFile<Record<string, FoodSafetySeed>>("food-safety.json", options.fixturesOnly).data

  for (const part of chunk(ex.data, 100)) {
    await db
      .insert(exercises)
      .values(
        part.map((e) => ({
          ...exerciseSafetyColumns(exSafety[e.key]),
          key: e.key,
          orgId: null,
          name: e.name,
          primaryMuscle: e.primaryMuscle,
          secondaryMuscles: e.secondaryMuscles ?? [],
          equipment: e.equipment,
          level: e.level,
          instructions: e.instructions ?? [],
          tips: e.tips ?? [],
          mediaUrl: e.mediaUrl ?? null,
          demo3d: e.demo3d ?? null,
          source: e.source ?? "Rutina Club",
          license: e.license ?? "propio",
        })),
      )
      .onConflictDoUpdate({
        target: exercises.key,
        targetWhere: isNull(exercises.orgId),
        set: {
          name: sql`excluded.name`,
          primaryMuscle: sql`excluded.primary_muscle`,
          secondaryMuscles: sql`excluded.secondary_muscles`,
          equipment: sql`excluded.equipment`,
          level: sql`excluded.level`,
          instructions: sql`excluded.instructions`,
          tips: sql`excluded.tips`,
          mediaUrl: sql`excluded.media_url`,
          demo3d: sql`excluded.demo3d`,
          source: sql`excluded.source`,
          license: sql`excluded.license`,
          pattern: sql`excluded.pattern`,
          jointLoad: sql`excluded.joint_load`,
          impact: sql`excluded.impact`,
          timed: sql`excluded.timed`,
          stance: sql`excluded.stance`,
          freeWeight: sql`excluded.free_weight`,
        },
      })
  }
  log(`Ejercicios: ${ex.data.length} (${ex.from})`)

  const rank = new Map<string, number>()
  cat.data.forEach((entry, i) => {
    rank.set(typeof entry === "string" ? entry : entry.key, i)
  })
  for (const part of chunk(fd.data, 100)) {
    await db
      .insert(foods)
      .values(
        part.map((f) => ({
          ...foodSafetyColumns(foodSafety[f.key]),
          key: f.key,
          orgId: null,
          name: f.name,
          group: f.group,
          isDish: f.isDish ?? false,
          kcal: f.per100g.kcal,
          proteinG: f.per100g.proteinG,
          carbsG: f.per100g.carbsG,
          fatG: f.per100g.fatG,
          fiberG: f.per100g.fiberG ?? null,
          portions: f.portions ?? [],
          source: f.source ?? "INS/CENAN TPCA 2023",
          catalogRank: rank.get(f.key) ?? null,
        })),
      )
      .onConflictDoUpdate({
        target: foods.key,
        targetWhere: isNull(foods.orgId),
        set: {
          name: sql`excluded.name`,
          group: sql`excluded.group`,
          isDish: sql`excluded.is_dish`,
          kcal: sql`excluded.kcal`,
          proteinG: sql`excluded.protein_g`,
          carbsG: sql`excluded.carbs_g`,
          fatG: sql`excluded.fat_g`,
          fiberG: sql`excluded.fiber_g`,
          portions: sql`excluded.portions`,
          source: sql`excluded.source`,
          catalogRank: sql`excluded.catalog_rank`,
          allergens: sql`excluded.allergens`,
          planner: sql`excluded.planner`,
          diet: sql`excluded.diet`,
          mealTypes: sql`excluded.meal_types`,
          defaultPortion: sql`excluded.default_portion`,
        },
      })
  }
  log(`Alimentos: ${fd.data.length} (${fd.from}); en catálogo de fotos: ${rank.size}`)

  for (const [i, g] of eg.data.entries()) {
    const values = {
      key: g.key,
      name: g.name,
      kcal: g.kcal ?? null,
      proteinG: g.proteinG ?? null,
      carbsG: g.carbsG ?? null,
      fatG: g.fatG ?? null,
      order: i,
    }
    await db.insert(exchangeGroups).values(values).onConflictDoUpdate({ target: exchangeGroups.key, set: values })
  }
  log(`Grupos de intercambio: ${eg.data.length} (${eg.from})`)
}

export async function globalExerciseByKey(db: Db, key: string) {
  const [row] = await db
    .select()
    .from(exercises)
    .where(and(eq(exercises.key, key), isNull(exercises.orgId)))
  return row ?? null
}
