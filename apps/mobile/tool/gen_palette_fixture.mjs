// Genera test/fixtures/brand_palette_cases.json con la versión TS de brandPalette
// (packages/shared/src/brand-color.ts) para comparar con el puerto a Dart.
// Uso (desde apps/mobile): node tool/gen_palette_fixture.mjs
import { writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { brandPalette } from "../../../packages/shared/src/brand-color.ts"

const here = dirname(fileURLToPath(import.meta.url))
const fixed = [
  "#ff5a1f", "#ff6a33", "#ea580c", "#2563eb", "#1f6feb", "#e4572e", "#0e9f6e", "#7c3aed", "#f5b700", "#00a3b4", "#d6246e",
  "#000000", "#ffffff", "#fefefe", "#f0f0f0", "#808080", "#ff0000", "#00ff00", "#0000ff",
  "#ffff00", "#00ffff", "#ff00ff", "#fdf3df", "#b42323", "#0891b2", "#181818", "#111111",
  "#a3e635", "#fb923c", "#facc15", "#38bdf8", "#c084fc", "#14b8a6", "#7a4a00", "#e3f5ea",
]
// Aleatorios con semilla fija (LCG) para cubrir más tonos sin depender de Math.random.
let seed = 20261208
const rand = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return seed
}
const random = Array.from({ length: 200 }, () => `#${(rand() % 0x1000000).toString(16).padStart(6, "0")}`)
const cases = [...fixed, ...random].map((hex) => ({ hex, palette: brandPalette(hex) }))
const out = join(here, "..", "test", "fixtures", "brand_palette_cases.json")
writeFileSync(out, `${JSON.stringify(cases, null, 1)}\n`)
console.log(`${cases.length} casos en ${out}`)
