// Coherencia entre kcal y macros. Se usa al construir (para descartar filas raras) y en la prueba.
//
// Regla: |4·P + 4·C + 9·G − kcal| ≤ máx(15 % de kcal, 15 kcal).
// El margen absoluto de 15 kcal cubre verduras y bebidas de muy pocas kcal, donde el INS usa factores de
// Atwater específicos (p. ej. 2,4 kcal/g de carbohidrato en hortalizas) y un 15 % son 2–5 kcal.

import { atwater } from "./lib.ts"
import type { Per100g } from "./types.ts"

/**
 * Alimentos del INS que no cumplen la regla general pero se conservan porque se usan a diario.
 * La diferencia viene de los factores específicos del INS o del alcohol (7 kcal/g, que no está en los macros).
 */
export const KCAL_EXCEPTIONS: Record<string, string> = {
  "maiz-grano-fresco-choclo": "factores de Atwater específicos del INS para maíz fresco",
  "aji-amarillo-seco": "factores específicos para hortalizas",
  "aji-panca": "factores específicos para hortalizas",
  "aji-colorado-seco-sin-pepas": "factores específicos para hortalizas",
  "ajo-sin-cascara": "factores específicos para hortalizas",
  "ajos-variedad-barranquino": "factores específicos para hortalizas",
  "ajos-variedad-napuri": "factores específicos para hortalizas",
  "ajos-variedad-napuri-fresco-molido-en-agua-sin-sal": "factores específicos para hortalizas",
  "ajos-variedad-napuri-fresco-molido-en-agua-con-sal": "factores específicos para hortalizas",
  "yogurt-frutado-de-leche-semidescremada": "factores específicos para lácteos azucarados",
  "vino-blanco-grado-alcoholico-12-0": "alcohol",
  "vino-tinto-grado-alcoholico-10-2": "alcohol",
}

export function kcalGap(p: Per100g): number {
  return Math.abs(atwater(p) - p.kcal)
}

export function kcalCoherent(p: Per100g): boolean {
  return kcalGap(p) <= Math.max(p.kcal * 0.15, 15)
}
