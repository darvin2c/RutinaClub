// Regenera todos los JSON de packages/db/seed/data/.
// Uso (Node 24): node packages/db/seed/scripts/build.ts

import { writeExchangeGroups } from "./build-exchange-groups.ts"
import { writeExercises } from "./build-exercises.ts"
import { writeFoods } from "./build-foods.ts"

const exercises = writeExercises()
const exchangeGroups = writeExchangeGroups()
const foods = writeFoods()

console.log(`exercises.json        ${exercises} ejercicios`)
console.log(`exchange-groups.json  ${exchangeGroups} grupos`)
console.log(`foods.json            ${foods.foods} alimentos (${foods.dishes} platos, ${foods.recipes} por receta)`)
console.log(`dish-catalog.json     ${foods.catalog} opciones`)
if (foods.dropped.length) {
  console.log(`\nDescartados del INS por kcal incoherentes (${foods.dropped.length}):`)
  for (const d of foods.dropped) console.log(`  - ${d}`)
}
