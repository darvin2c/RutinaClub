// Valida los JSON de packages/db/seed/data/.
// Uso: node --test packages/db/seed/scripts/seed-data.test.ts

import assert from "node:assert/strict"
import { resolve } from "node:path"
import { describe, it } from "node:test"
import { EXCHANGE_GROUPS } from "./build-exchange-groups.ts"
import { buildExercises } from "./build-exercises.ts"
import { buildDishCatalog, buildFoods, INS_SOURCE, RECIPE_SOURCE, readRecipes } from "./build-foods.ts"
import { parseCsv, parseNum } from "./ins-foods.ts"
import { KCAL_EXCEPTIONS, kcalCoherent } from "./kcal-check.ts"
import { atwater, dataDir, readText } from "./lib.ts"
import {
  type DishCatalogEntry,
  EQUIPMENT,
  type ExchangeGroup,
  type ExerciseSeed,
  FOOD_GROUPS,
  type FoodSeed,
  LEVELS,
  MUSCLES,
} from "./types.ts"

const load = <T>(file: string): T => JSON.parse(readText(resolve(dataDir, file))) as T
const exercises = load<ExerciseSeed[]>("exercises.json")
const foods = load<FoodSeed[]>("foods.json")
const exchangeGroups = load<ExchangeGroup[]>("exchange-groups.json")
const catalog = load<DishCatalogEntry[]>("dish-catalog.json")

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/
const nonEmpty = (s: unknown) => typeof s === "string" && s.trim().length > 0

describe("exercises.json", () => {
  it("tiene 160 o más ejercicios con clave y nombre únicos", () => {
    assert.ok(exercises.length >= 160, `solo hay ${exercises.length}`)
    assert.equal(new Set(exercises.map((e) => e.key)).size, exercises.length)
    const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    assert.equal(new Set(exercises.map((e) => norm(e.name))).size, exercises.length)
  })

  it("cumple el esquema de Exercise (sin id/orgId)", () => {
    for (const e of exercises) {
      const where = `ejercicio ${e.key}`
      assert.match(e.key, SLUG, where)
      assert.ok(nonEmpty(e.name), where)
      assert.ok((MUSCLES as readonly string[]).includes(e.primaryMuscle), `${where}: músculo ${e.primaryMuscle}`)
      for (const m of e.secondaryMuscles) {
        assert.ok((MUSCLES as readonly string[]).includes(m), `${where}: músculo secundario ${m}`)
        assert.notEqual(m, e.primaryMuscle, `${where}: el secundario repite el principal`)
      }
      assert.ok((EQUIPMENT as readonly string[]).includes(e.equipment), `${where}: equipo ${e.equipment}`)
      assert.ok((LEVELS as readonly string[]).includes(e.level), `${where}: nivel ${e.level}`)
      assert.ok(e.instructions.length >= 3 && e.instructions.length <= 6, `${where}: instrucciones`)
      assert.ok(e.tips.length >= 1 && e.tips.length <= 3, `${where}: consejos`)
      assert.ok([...e.instructions, ...e.tips].every(nonEmpty), `${where}: texto vacío`)
      assert.equal(e.source, "Rutina Club")
      assert.equal(e.license, "propio")
      assert.equal(e.mediaUrl, null)
      assert.ok(!("id" in e) && !("orgId" in e), `${where}: no debe traer id/orgId`)
    }
  })

  it("cubre todos los músculos y equipos del contrato", () => {
    for (const m of MUSCLES)
      assert.ok(
        exercises.some((e) => e.primaryMuscle === m),
        `falta músculo ${m}`,
      )
    for (const q of EQUIPMENT)
      assert.ok(
        exercises.some((e) => e.equipment === q),
        `falta equipo ${q}`,
      )
  })

  it("coincide con lo que generan los scripts", () => {
    assert.deepEqual(exercises, buildExercises())
  })
})

describe("foods.json", () => {
  it("tiene claves únicas y el esquema de Food (sin id/orgId)", () => {
    assert.equal(new Set(foods.map((f) => f.key)).size, foods.length)
    for (const f of foods) {
      const where = `alimento ${f.key}`
      assert.match(f.key, SLUG, where)
      assert.ok(nonEmpty(f.name), where)
      assert.ok(!f.name.includes("*"), `${where}: nombre con asterisco`)
      assert.ok((FOOD_GROUPS as readonly string[]).includes(f.group), `${where}: grupo ${f.group}`)
      assert.equal(typeof f.isDish, "boolean")
      assert.ok([INS_SOURCE, RECIPE_SOURCE].includes(f.source), `${where}: fuente ${f.source}`)
      assert.ok(f.portions.length >= 1, `${where}: sin porciones`)
      for (const p of f.portions) assert.ok(nonEmpty(p.label) && p.grams > 0 && p.grams <= 1000, `${where}: porción`)
      assert.ok(!("id" in f) && !("orgId" in f))
    }
  })

  it("tiene valores por 100 g en rango", () => {
    for (const f of foods) {
      const p = f.per100g
      const where = `alimento ${f.key}: ${JSON.stringify(p)}`
      assert.ok(Number.isFinite(p.kcal) && p.kcal >= 0 && p.kcal <= 900, where)
      for (const v of [p.proteinG, p.carbsG, p.fatG]) assert.ok(Number.isFinite(v) && v >= 0 && v <= 100, where)
      assert.ok(p.fiberG === null || (p.fiberG >= 0 && p.fiberG <= 100), where)
      assert.ok(p.proteinG + p.carbsG + p.fatG <= 100.5, `${where}: macros suman más de 100 g`)
    }
  })

  it("tiene macros coherentes con las kcal: 4P + 4C + 9G ≈ kcal (±15 %)", () => {
    const bad = foods.filter((f) => !kcalCoherent(f.per100g) && !(f.key in KCAL_EXCEPTIONS))
    assert.deepEqual(
      bad.map((f) => `${f.key}: ${f.per100g.kcal} kcal vs ${Math.round(atwater(f.per100g))}`),
      [],
    )
    // Las excepciones existen, son del INS y están documentadas.
    for (const key of Object.keys(KCAL_EXCEPTIONS)) {
      const f = foods.find((x) => x.key === key)
      assert.ok(f, `excepción ${key} no está en foods.json`)
      assert.equal(f.source, INS_SOURCE)
    }
  })

  it("usa los alimentos del INS y cubre los grupos de intercambio", () => {
    assert.ok(foods.filter((f) => f.source === INS_SOURCE && !f.isDish).length > 1000)
    for (const g of FOOD_GROUPS)
      assert.ok(
        foods.some((f) => f.group === g),
        `grupo sin alimentos: ${g}`,
      )
    const arroz = foods.find((f) => f.key === "arroz-pilado-o-pulido-cocido")
    assert.deepEqual(arroz?.per100g, { kcal: 115, proteinG: 2.4, carbsG: 25.2, fatG: 0.1, fiberG: null })
  })

  it("trae 60 o más platos peruanos, incluidos los clásicos", () => {
    const dishes = foods.filter((f) => f.isDish)
    assert.ok(dishes.length >= 60, `solo hay ${dishes.length} platos`)
    const classics = [
      "lomo-saltado-con-arroz",
      "aji-de-gallina-con-arroz",
      "arroz-con-pollo",
      "cebiche-de-pescado",
      "causa-rellena",
      "tallarines-saltado",
      "arroz-con-frejol-y-seco-de-res",
      "papa-a-la-huancaina",
      "arroz-chaufa-de-pollo",
      "pollo-a-la-brasa-con-papas-fritas",
    ]
    for (const k of classics)
      assert.ok(
        dishes.some((d) => d.key === k),
        `falta el plato ${k}`,
      )
    for (const d of dishes)
      assert.ok(
        d.portions.some((p) => /plato|unidad|porción|pollo/.test(p.label)),
        d.key,
      )
    const brasa = dishes.find((d) => d.key === "pollo-a-la-brasa-con-papas-fritas")
    assert.equal(brasa?.portions[0]?.label, "1/4 de pollo con papas")
  })

  it("calcula las recetas con ingredientes que existen en foods.json", () => {
    const keys = new Set(foods.map((f) => f.key))
    for (const r of readRecipes()) {
      assert.match(r.key, SLUG)
      assert.ok(r.ingredients.length >= 2, `receta ${r.key}: pocos ingredientes`)
      for (const i of r.ingredients) assert.ok(keys.has(i.food) && i.grams > 0, `receta ${r.key}: ${i.food}`)
      const food = foods.find((f) => f.key === r.key)
      assert.ok(
        food?.source === RECIPE_SOURCE && food.isDish === (r.isDish ?? true),
        `receta ${r.key} no está en foods.json`,
      )
    }
  })

  it("coincide con lo que generan los scripts", () => {
    assert.deepEqual(foods, buildFoods().foods)
  })
})

describe("exchange-groups.json", () => {
  it("tiene un grupo por cada grupo de alimentos planificable y macros coherentes", () => {
    assert.deepEqual(exchangeGroups, EXCHANGE_GROUPS)
    assert.equal(new Set(exchangeGroups.map((g) => g.key)).size, exchangeGroups.length)
    for (const g of exchangeGroups) {
      assert.ok((FOOD_GROUPS as readonly string[]).includes(g.key), g.key)
      assert.ok(nonEmpty(g.name))
      assert.ok(Math.abs(atwater(g) - g.kcal) <= g.kcal * 0.15, `${g.key}: macros no explican ${g.kcal} kcal`)
    }
    for (const g of FOOD_GROUPS.filter((x) => x !== "otros")) {
      assert.ok(
        exchangeGroups.some((x) => x.key === g),
        `falta intercambio de ${g}`,
      )
    }
  })
})

describe("dish-catalog.json", () => {
  it("tiene hasta 255 opciones, todas con clave de foods.json", () => {
    assert.ok(catalog.length > 60 && catalog.length <= 255, `${catalog.length} opciones`)
    assert.equal(new Set(catalog.map((c) => c.key)).size, catalog.length)
    assert.equal(new Set(catalog.map((c) => c.name.toLowerCase())).size, catalog.length, "nombres repetidos")
    const byKey = new Map(foods.map((f) => [f.key, f]))
    for (const c of catalog) {
      const f = byKey.get(c.key)
      assert.ok(f, `${c.key} no está en foods.json`)
      assert.equal(c.name, f.name)
      assert.equal(c.isDish, f.isDish)
      assert.equal(c.group, f.group)
    }
    assert.ok(catalog.filter((c) => c.isDish).length >= 60)
    assert.ok(
      catalog.some((c) => !c.isDish),
      "faltan alimentos sueltos (arroz, huevo, palta…)",
    )
    assert.deepEqual(catalog, buildDishCatalog(foods))
  })
})

describe("lectura del CSV del INS", () => {
  it("entiende comas decimales, corchetes, paréntesis y vacíos", () => {
    assert.equal(parseNum("12,5"), 12.5)
    assert.equal(parseNum("[3.1]"), 3.1)
    assert.equal(parseNum("(0,4)"), 0.4)
    assert.equal(parseNum(""), null)
    assert.equal(parseNum("tr"), null)
    assert.equal(parseNum(undefined), null)
  })

  it("respeta comillas con saltos de línea y punto y coma", () => {
    const rows = parseCsv('A;"Nombre\ncon salto";1\nB;"x;y";"2"\n')
    assert.deepEqual(rows, [
      ["A", "Nombre\ncon salto", "1"],
      ["B", "x;y", "2"],
    ])
  })
})

// Datos de seguridad (docs/API-IA.md §5.1): todos los ejercicios y alimentos los tienen, con valores válidos.
// Se construyen fuera de línea con reglas y una pasada de IA; la tabla para revisión está en docs/catalogo/.
const JOINTS = ["rodilla", "espalda_baja", "hombro", "codo", "muneca", "cadera", "tobillo", "cuello"]
const PATTERNS = [
  "sentadilla",
  "bisagra",
  "zancada",
  "empuje_h",
  "empuje_v",
  "jalon_h",
  "jalon_v",
  "core_estabilidad",
  "core_rotacion",
  "gemelo",
  "aislamiento_brazo",
  "aislamiento_pierna",
  "cardio",
  "movilidad",
]
const ALLERGENS = ["lactosa", "gluten", "mariscos", "pescado", "mani", "frutos_secos", "huevo", "soya"]
const MEAL_TYPES = ["desayuno", "media_manana", "almuerzo", "media_tarde", "cena"]
type ExerciseSafetySeed = {
  pattern: string
  jointLoad: Record<string, number>
  impact: boolean
  timed: boolean
  stance: string
  freeWeight: boolean
}
type FoodSafetySeed = {
  allergens: string[]
  planner: boolean
  diet: string[]
  mealTypes: string[]
  defaultPortion: string
}
const exerciseSafety = load<Record<string, ExerciseSafetySeed>>("exercise-safety.json")
const foodSafety = load<Record<string, FoodSafetySeed>>("food-safety.json")

describe("exercise-safety.json", () => {
  it("cada ejercicio tiene patrón, carga por articulación, impacto, tiempo, postura y peso libre", () => {
    assert.deepEqual(Object.keys(exerciseSafety).sort(), exercises.map((e) => e.key).sort())
    for (const [key, s] of Object.entries(exerciseSafety)) {
      assert.ok(PATTERNS.includes(s.pattern), `${key}: patrón ${s.pattern}`)
      assert.deepEqual(Object.keys(s.jointLoad).sort(), [...JOINTS].sort(), key)
      for (const v of Object.values(s.jointLoad)) assert.ok([0, 1, 2, 3].includes(v), key)
      assert.ok(["de_pie", "sentado", "apoyado", "suelo"].includes(s.stance), key)
      for (const b of [s.impact, s.timed, s.freeWeight]) assert.equal(typeof b, "boolean", key)
    }
  })
})

describe("food-safety.json", () => {
  it("cada alimento tiene alérgenos, apto para planes, dieta, comidas y una porción que existe", () => {
    assert.deepEqual(Object.keys(foodSafety).sort(), foods.map((f) => f.key).sort())
    const byKey = new Map(foods.map((f) => [f.key, f]))
    for (const [key, s] of Object.entries(foodSafety)) {
      for (const a of s.allergens) assert.ok(ALLERGENS.includes(a), `${key}: ${a}`)
      for (const m of s.mealTypes) assert.ok(MEAL_TYPES.includes(m), `${key}: ${m}`)
      for (const d of s.diet) assert.ok(["vegetariana", "vegana"].includes(d), `${key}: ${d}`)
      if (s.diet.includes("vegana")) assert.ok(s.diet.includes("vegetariana"), key)
      assert.ok(s.mealTypes.length > 0, key)
      assert.ok(
        byKey.get(key)?.portions.some((p) => p.label === s.defaultPortion),
        `${key}: porción ${s.defaultPortion}`,
      )
    }
  })

  it("ningún grupo pasa de 200 alimentos aptos para planes (Jev admite 255 opciones)", () => {
    const perGroup = new Map<string, number>()
    for (const f of foods) if (foodSafety[f.key]?.planner) perGroup.set(f.group, (perGroup.get(f.group) ?? 0) + 1)
    for (const [group, n] of perGroup) assert.ok(n <= 200, `${group}: ${n}`)
  })

  it("lo obvio: los lácteos llevan lactosa, el pescado pescado y la carne no es vegetariana", () => {
    for (const f of foods) {
      const s = foodSafety[f.key] as FoodSafetySeed
      if (f.group === "pescados") assert.ok(s.allergens.includes("pescado") || s.allergens.includes("mariscos"), f.key)
      if (f.group === "carnes" || f.group === "pescados") assert.deepEqual(s.diet, [], f.key)
      if (f.group === "lacteos" && !/materna|sin lactosa/i.test(f.name))
        assert.ok(s.allergens.includes("lactosa"), f.key)
    }
  })
})
