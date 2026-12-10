// Genera data/foods.json y data/dish-catalog.json.
//   1. Alimentos del CSV de las TPCA 2023 (INS/CENAN).
//   2. Preparaciones del grupo S del INS (texto del PDF): entradas y segundos como platos (isDish: true),
//      refrescos y postres como alimentos.
//   3. Platos peruanos que el INS no trae, calculados por receta estándar (scripts/recipes/*.json) sumando
//      ingredientes ya presentes en foods.json.

import { readdirSync } from "node:fs"
import { resolve } from "node:path"
import { type InsDish, parseInsDishes } from "./ins-dishes.ts"
import { readInsFoods } from "./ins-foods.ts"
import { KCAL_EXCEPTIONS, kcalCoherent } from "./kcal-check.ts"
import { dataDir, readText, recipesDir, round1, slugify, uniqueKey, writeJson } from "./lib.ts"
import { dishPortions, portionsFor } from "./portions.ts"
import type { DishCatalogEntry, FoodGroup, FoodSeed, Per100g, Portion } from "./types.ts"

export const INS_SOURCE = "INS/CENAN TPCA 2023"
export const RECIPE_SOURCE = "Rutina Club (receta estándar, ingredientes INS)"

export type Recipe = {
  key: string
  name: string
  group: FoodGroup
  note?: string
  portion: Portion
  /** Peso final cocido; si falta, se usa la suma de ingredientes. */
  cookedWeightG?: number
  /** Por defecto true; false para bebidas y postres preparados. */
  isDish?: boolean
  ingredients: { food: string; grams: number }[]
}

/** Grupo de un plato por su ingrediente principal (orden de prioridad: pescado, carne, menestra, base). */
export function dishGroup(name: string, subgroup: InsDish["subgroup"]): FoodGroup {
  if (subgroup === "refrescos" || subgroup === "bebidas_desayuno") return "bebidas"
  if (subgroup === "postres") return "azucares"
  const n = name.toLowerCase()
  const rules: [RegExp, FoodGroup][] = [
    [
      /pescado|cebiche|jalea|marisco|camar[oó]n|choro|chorito|cangrejo|pota|trucha|at[uú]n|pejerrey|parihuela|tiradito|chilcano|langostino|ancoqui/,
      "pescados",
    ],
    [
      /pollo|gallina|pavita|pato|carne|\bres\b|cerdo|lomo|lomito|cordero|cabrito|seco|bisteck|churrasco|h[ií]gado|chuleta|adobo|anticucho|costill|milanesa|chicharr[oó]n|asado|estofado|cuy|ternera|mondongo|molleja|chanfainita|cau cau|lengua|cecina|charqui|menudencia|malaya|steak|aeropuerto|combinado/,
      "carnes",
    ],
    [/frejol|lenteja|pallar|garbanzo|menestra|arveja|habas|hummus/, "leguminosas"],
    [/huevo|huevito/, "huevos"],
    [
      /arroz|tallar|fideo|pasta|chaufa|lasagna|pizza|macarron|tamal|pan\b|want[aá]n|teque[nñ]o|trigo|quinua|s[eé]mola|mote|choclo|fetuccini|spaguetti|ravioles|chochoca|mor[oó]n|flauta/,
      "cereales",
    ],
    [/papa|yuca|causa|camote|olluco|olluquito|ocopa|tacacho/, "tuberculos"],
    [/ensalada|verdura|zapallo|caigua|solterito|br[oó]coli|rocoto|pimiento/, "verduras"],
    [/palta/, "grasas"],
  ]
  for (const [re, group] of rules) if (re.test(n)) return group
  return "otros"
}

function per100(p: Per100g): Per100g {
  return {
    kcal: Math.round(p.kcal),
    proteinG: round1(p.proteinG),
    carbsG: round1(p.carbsG),
    fatG: round1(p.fatG),
    fiberG: p.fiberG === null ? null : round1(p.fiberG),
  }
}

export function readRecipes(dir = recipesDir): Recipe[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readText(resolve(dir, f))) as Recipe)
}

/** Suma de ingredientes → composición por 100 g del plato. */
export function recipePer100g(recipe: Recipe, byKey: Map<string, FoodSeed>): Per100g {
  const total = { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0 }
  let grams = 0
  for (const ing of recipe.ingredients) {
    const food = byKey.get(ing.food)
    if (!food) throw new Error(`Receta ${recipe.key}: no existe el alimento "${ing.food}" en foods.json`)
    const f = ing.grams / 100
    total.kcal += food.per100g.kcal * f
    total.proteinG += food.per100g.proteinG * f
    total.carbsG += food.per100g.carbsG * f
    total.fatG += food.per100g.fatG * f
    total.fiberG += (food.per100g.fiberG ?? 0) * f
    grams += ing.grams
  }
  const weight = recipe.cookedWeightG ?? grams
  const k = 100 / weight
  return per100({
    kcal: total.kcal * k,
    proteinG: total.proteinG * k,
    carbsG: total.carbsG * k,
    fatG: total.fatG * k,
    fiberG: total.fiberG * k,
  })
}

export function buildFoods(): { foods: FoodSeed[]; dropped: string[] } {
  const used = new Set<string>()
  const foods: FoodSeed[] = []
  const dropped: string[] = []

  for (const f of readInsFoods()) {
    const base = slugify(f.name)
    if (!kcalCoherent(f.per100g) && !(base in KCAL_EXCEPTIONS)) {
      dropped.push(`${f.name} (kcal ${f.per100g.kcal} no cuadra con los macros)`)
      continue
    }
    foods.push({
      key: uniqueKey(base, used),
      name: f.name,
      group: f.group,
      isDish: false,
      per100g: f.per100g,
      portions: portionsFor(f.name, f.group),
      source: INS_SOURCE,
    })
  }

  const { dishes } = parseInsDishes()
  for (const d of dishes) {
    const per100g = per100({ kcal: d.kcal, proteinG: d.proteinG, carbsG: d.carbsG, fatG: d.fatG, fiberG: d.fiberG })
    if (!kcalCoherent(per100g)) {
      dropped.push(`${d.name} (preparación; kcal ${per100g.kcal} no cuadra con los macros)`)
      continue
    }
    const isDish = d.subgroup === "entradas" || d.subgroup === "segundos"
    foods.push({
      key: uniqueKey(slugify(d.name), used),
      name: d.name,
      group: dishGroup(d.name, d.subgroup),
      isDish,
      per100g,
      portions: dishPortions(d.name, d.subgroup),
      source: INS_SOURCE,
    })
  }

  const byKey = new Map(foods.map((f) => [f.key, f]))
  for (const r of readRecipes()) {
    if (used.has(r.key)) throw new Error(`La receta ${r.key} choca con una clave ya usada`)
    used.add(r.key)
    foods.push({
      key: r.key,
      name: r.name,
      group: r.group,
      isDish: r.isDish ?? true,
      per100g: recipePer100g(r, byKey),
      portions: [r.portion, { label: "100 g", grams: 100 }],
      source: RECIPE_SOURCE,
    })
  }

  return { foods, dropped }
}

// ── Catálogo para el clasificador de fotos (≤ 255 opciones) ──────────────────────────────────────

/** Alimentos sueltos que suelen verse en un plato. */
const PLATE_FOODS = [
  "arroz-pilado-o-pulido-cocido",
  "fideo-tallarin-sancochado-fortiticado-con-hierro",
  "quinua-cocida",
  "avena-hojuela-cocida",
  "maiz-grano-fresco-choclo",
  "maiz-cancha-tostada-de",
  "maiz-mote-de-sancochado",
  "pan-frances-fortificado-con-hierro",
  "pan-de-molde",
  "pan-de-molde-integral",
  "galleta-de-soda-salada",
  "papa-blanca",
  "papa-amarilla-sin-cascara",
  "camote-amarillo-sin-cascara",
  "yuca-blanca-sancochada",
  "frejol-canario-cocido",
  "pollo-pechuga-de-sin-piel-sancochada-sin-sal",
  "pollo-pechuga-de-sin-piel-frita-en-aceite-vegetal-sin-sal",
  "pollo-pierna-de-con-piel-frita-en-aceite-vegetal-sin-sal",
  "res-carne-molida-de-frita-en-aceite-vegetal-sin-sal",
  "res-cuadril-churrasco",
  "res-higado-de-frito-en-aceite-vegetal-sin-sal",
  "cerdo-chuleta-de-con-piel-frita-en-aceite-vegetal-sin-sal",
  "hot-dog-embutido-de-carne-de-pollo-cerdo-y-pavo-frito-en-aceite-vegetal",
  "pescado-jurel-pulpa-con-piel-frita-en-aceite-vegetal-sin-sal",
  "pescado-bonito-pulpa-asada",
  "pescado-trucha-fresca",
  "pescado-atun-fresco",
  "huevo-de-gallina-entero-sancochado-en-agua",
  "huevo-de-gallina-entero-frito-en-aceite-vegetal-sin-sal",
  "queso-fresco-de-vaca",
  "yogurt-de-leche-entera",
  "leche-fresca-de-vaca",
  "palta",
  "tomate",
  "lechuga-americana",
  "zanahoria",
  "cebolla-de-cabeza",
  "pepinillo-sin-cascara",
  "brocoli",
  "platano-maduro",
  "platano-bellaco-maduro-frito-en-aceite-vegetal",
  "manzana-delicia-roja-con-cascara",
  "papaya",
  "mandarina",
  "naranja",
  "pina",
  "sandia",
  "fresa",
  "uva-italia",
  "mani-tostado-sin-piel",
]

/** Platos que siempre deben estar en el catálogo (los más pedidos). */
const MUST_DISHES = [
  "lomo-saltado-con-arroz",
  "arroz-con-pollo",
  "cebiche-de-pescado",
  "cebiche-mixto",
  "causa-rellena",
  "causa",
  "papa-a-la-huancaina",
  "arroz-chaufa-de-pollo",
  "tallarines-saltado",
  "tallarines-saltados-con-pollo",
  "tallarines-verdes-con-pollo",
  "tallarines-rojos-con-pollo",
  "seco-de-res-con-menestra-y-arroz",
  "arroz-con-frejol-y-seco-de-res",
  "pollo-a-la-brasa-con-papas-fritas",
  "aji-de-pollo-con-arroz",
  "aji-de-gallina-con-arroz",
  "rocoto-relleno",
  "carapulcra-con-arroz",
  "cau-cau-con-arroz",
  "tacu-tacu-con-lomito",
  "arroz-con-mariscos",
  "jalea-mixta",
  "sudado-de-pescado-con-arroz",
  "escabeche-de-pollo-con-arroz",
  "papa-rellena",
  "tamal-de-pollo",
  "pachamanca-a-la-olla-con-arroz",
  "olluquito-de-res-con-arroz",
  "pollo-broaster",
  "chicharron-mixto",
  "bisteck-de-res-a-lo-pobre-con-arroz",
  "anticucho-con-papa-y-arroz",
  "caldo-de-gallina",
  "sopa-wantan",
  "chupe-de-camaron",
  "parihuela",
  "aguadito-de-pollo",
  "ensalada-de-verduras",
  "solterito",
]

export function buildDishCatalog(foods: FoodSeed[], max = 255): DishCatalogEntry[] {
  const byKey = new Map(foods.map((f) => [f.key, f]))
  const chosen = new Map<string, FoodSeed>()
  const take = (key: string) => {
    const f = byKey.get(key)
    if (!f) throw new Error(`dish-catalog: no existe "${key}" en foods.json`)
    chosen.set(key, f)
  }
  for (const k of MUST_DISHES) take(k)
  for (const f of foods) if (f.source === RECIPE_SOURCE) take(f.key)
  for (const k of PLATE_FOODS) take(k)

  // Completa con platos del INS: primero los más frecuentes (más muestras ≈ más vendidos) y de nombre corto,
  // que son los que mejor se distinguen en una foto.
  const { dishes } = parseInsDishes()
  const samples = new Map(dishes.map((d) => [slugify(d.name), d.samples]))
  const rest = foods
    .filter((f) => f.isDish && !chosen.has(f.key))
    .sort((a, b) => (samples.get(b.key) ?? 0) - (samples.get(a.key) ?? 0) || a.name.length - b.name.length)
  for (const f of rest) {
    if (chosen.size >= max) break
    chosen.set(f.key, f)
  }

  return [...chosen.values()].map((f) => ({ key: f.key, name: f.name, isDish: f.isDish, group: f.group }))
}

export function writeFoods(): { foods: number; dishes: number; recipes: number; catalog: number; dropped: string[] } {
  const { foods, dropped } = buildFoods()
  const catalog = buildDishCatalog(foods)
  writeJson(resolve(dataDir, "foods.json"), foods)
  writeJson(resolve(dataDir, "dish-catalog.json"), catalog)
  return {
    foods: foods.length,
    dishes: foods.filter((f) => f.isDish).length,
    recipes: foods.filter((f) => f.source === RECIPE_SOURCE).length,
    catalog: catalog.length,
    dropped,
  }
}
