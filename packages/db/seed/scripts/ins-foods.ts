// Lee data/ins/tpca2023-alimentos.csv (TPCA 2023, INS/CENAN): separador ";", encabezado de 2 filas
// (nombres y unidades), decimales con punto o coma, celdas que pueden venir vacías o con [ ] / ( ).

import { resolve } from "node:path"
import { readText, repoRoot, round1 } from "./lib.ts"
import type { FoodGroup, Per100g } from "./types.ts"

export type InsFood = { code: string; name: string; group: FoodGroup; per100g: Per100g }

/** Letra del código INS → grupo de intercambio. */
export const INS_LETTER_GROUP: Record<string, FoodGroup> = {
  A: "cereales", // Cereales y derivados
  B: "verduras", // Verduras, hortalizas y derivados
  C: "frutas", // Frutas y derivados
  D: "grasas", // Grasas, aceites y oleaginosas
  E: "pescados", // Pescados y mariscos
  F: "carnes", // Carnes y derivados
  G: "lacteos", // Leche y derivados
  H: "bebidas", // Bebidas alcohólicas y analcohólicas
  J: "huevos", // Huevos y derivados
  K: "azucares", // Productos azucarados
  L: "otros", // Misceláneos
  Q: "otros", // Alimentos infantiles
  T: "leguminosas", // Leguminosas y derivados
  U: "tuberculos", // Tubérculos, raíces y derivados
}

/** Ajustes puntuales donde la letra del INS no es el grupo de intercambio que usa un nutricionista. */
const GROUP_OVERRIDES: { test: RegExp; group: FoodGroup }[] = [
  { test: /^(aceituna|palta)/i, group: "grasas" },
  { test: /^(maní|mani)\b/i, group: "grasas" },
]

/** Parser CSV mínimo con comillas (los nombres de columna traen saltos de línea dentro de comillas). */
export function parseCsv(text: string, sep = ";"): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ""
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += c
    } else if (c === '"') quoted = true
    else if (c === sep) {
      row.push(field)
      field = ""
    } else if (c === "\n") {
      row.push(field.replace(/\r$/, ""))
      rows.push(row)
      row = []
      field = ""
    } else field += c
  }
  if (field || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ""))
}

/** "12,5" → 12.5 · "[3.1]" / "(3.1)" → 3.1 (valor estimado) · "", "-", "tr", "·" → null */
export function parseNum(raw: string | undefined): number | null {
  if (raw === undefined) return null
  const s = raw
    .trim()
    .replace(/^[[(]|[\])]$/g, "")
    .replace(",", ".")
  if (s === "" || !/^-?\d+(\.\d+)?$/.test(s)) return null
  return Number(s)
}

// Columnas (0-based) del CSV
const COL = { code: 0, name: 1, kcal: 2, protein: 5, fat: 6, carbsTotal: 7, carbsAvl: 8, fiber: 9 }

export function readInsFoods(csvPath = resolve(repoRoot, "data/ins/tpca2023-alimentos.csv")): InsFood[] {
  const rows = parseCsv(readText(csvPath).replace(/^﻿/, ""))
  const header = rows[0]?.[COL.name] ?? ""
  if (!/NOMBRE/i.test(header)) throw new Error(`Encabezado inesperado en ${csvPath}`)

  const foods: InsFood[] = []
  for (const r of rows.slice(2)) {
    const code = (r[COL.code] ?? "").trim()
    // Los asteriscos del nombre son llamadas a notas al pie de la tabla.
    const name = (r[COL.name] ?? "").replace(/\*+/g, "").replace(/\s+/g, " ").trim()
    const letter = code.charAt(0).toUpperCase()
    let group = INS_LETTER_GROUP[letter]
    if (!group || !name) continue
    for (const o of GROUP_OVERRIDES) if (o.test.test(name)) group = o.group

    const kcal = parseNum(r[COL.kcal])
    const proteinG = parseNum(r[COL.protein]) ?? 0
    const fatG = parseNum(r[COL.fat]) ?? 0
    const carbsTotal = parseNum(r[COL.carbsTotal]) ?? 0
    const carbsAvl = parseNum(r[COL.carbsAvl])
    const fiber = parseNum(r[COL.fiber])
    if (kcal === null) continue

    // En el CSV un 0 en disponibles con totales > 0 significa "sin dato": se usan los totales (menos la fibra si hay).
    const avlMissing = carbsAvl === null || (carbsAvl === 0 && carbsTotal > 0)
    const carbsG = avlMissing ? Math.max(0, carbsTotal - (fiber ?? 0)) : carbsAvl
    const fiberMissing = fiber === null || (fiber === 0 && avlMissing && carbsTotal > 0)

    foods.push({
      code: letter,
      name,
      group,
      per100g: {
        kcal: Math.round(kcal),
        proteinG: round1(proteinG),
        carbsG: round1(carbsG),
        fatG: round1(fatG),
        fiberG: fiberMissing ? null : round1(fiber),
      },
    })
  }
  return foods
}
