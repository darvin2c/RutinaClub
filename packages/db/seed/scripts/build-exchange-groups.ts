// Genera data/exchange-groups.json: valor nutricional de 1 porción de intercambio por grupo.
//
// Referencia: Sistema Mexicano de Alimentos Equivalentes (SMAE), 4.ª ed. — Pérez Lizaur A.B., Palacios
// González B., Castro Becerra A.L., Flores Galicia I. Fomento de Nutrición y Salud, 2014. Es la lista de
// intercambio de uso habitual en Latinoamérica, incluido el Perú, para planificar dietas por porciones.
// Equivalencias usadas:
//   cereales y tubérculos → "cereales sin grasa"            (70 kcal · 2 g P · 15 g C · 0 g G)
//   leguminosas            → "leguminosas"                   (120 kcal · 8 g P · 20 g C · 1 g G)
//   verduras               → "verduras"                      (25 kcal · 2 g P · 4 g C · 0 g G)
//   frutas                 → "frutas"                        (60 kcal · 0 g P · 15 g C · 0 g G)
//   lácteos                → "leche semidescremada"          (110 kcal · 9 g P · 12 g C · 4 g G)
//   carnes y huevos        → "AOA de moderado aporte de grasa" (75 kcal · 7 g P · 0 g C · 5 g G)
//   pescados               → "AOA de muy bajo aporte de grasa" (40 kcal · 7 g P · 0 g C · 1 g G)
//   grasas                 → "aceites y grasas sin proteína"  (45 kcal · 0 g P · 0 g C · 5 g G)
//   azúcares y bebidas     → "azúcares sin grasa"            (40 kcal · 0 g P · 10 g C · 0 g G)
// El grupo "otros" (condimentos, alimentos infantiles, misceláneos) no tiene intercambio: no se planifica por porciones.

import { resolve } from "node:path"
import { dataDir, writeJson } from "./lib.ts"
import type { ExchangeGroup } from "./types.ts"

export const EXCHANGE_GROUPS: ExchangeGroup[] = [
  { key: "cereales", name: "Cereales y derivados", kcal: 70, proteinG: 2, carbsG: 15, fatG: 0 },
  { key: "tuberculos", name: "Tubérculos y raíces", kcal: 70, proteinG: 2, carbsG: 15, fatG: 0 },
  { key: "leguminosas", name: "Menestras", kcal: 120, proteinG: 8, carbsG: 20, fatG: 1 },
  { key: "verduras", name: "Verduras", kcal: 25, proteinG: 2, carbsG: 4, fatG: 0 },
  { key: "frutas", name: "Frutas", kcal: 60, proteinG: 0, carbsG: 15, fatG: 0 },
  { key: "lacteos", name: "Lácteos", kcal: 110, proteinG: 9, carbsG: 12, fatG: 4 },
  { key: "carnes", name: "Carnes", kcal: 75, proteinG: 7, carbsG: 0, fatG: 5 },
  { key: "huevos", name: "Huevos", kcal: 75, proteinG: 7, carbsG: 0, fatG: 5 },
  { key: "pescados", name: "Pescados y mariscos", kcal: 40, proteinG: 7, carbsG: 0, fatG: 1 },
  { key: "grasas", name: "Grasas", kcal: 45, proteinG: 0, carbsG: 0, fatG: 5 },
  { key: "azucares", name: "Azúcares", kcal: 40, proteinG: 0, carbsG: 10, fatG: 0 },
  { key: "bebidas", name: "Bebidas azucaradas", kcal: 40, proteinG: 0, carbsG: 10, fatG: 0 },
]

export function writeExchangeGroups(): number {
  writeJson(resolve(dataDir, "exchange-groups.json"), EXCHANGE_GROUPS)
  return EXCHANGE_GROUPS.length
}
