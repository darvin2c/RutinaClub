/** Luna (OpenAI `gpt-6-luna`) redacta el mensaje breve al cliente con el resultado ya confirmado. */

export type WriterInput = {
  clientName: string
  foodName: string
  grams: number
  mealName: string
  kcal: number
  totals: { kcal: number; proteinG: number; carbsG: number; fatG: number }
  targets: { kcal: number; proteinG: number; carbsG: number; fatG: number } | null
}

export interface Writer {
  readonly provider: "luna" | "simulado"
  write(input: WriterInput): Promise<string>
}

/** El mensaje por plantilla (modo simulado y respaldo si Luna falla). */
export function templateMessage(input: WriterInput): string {
  const first = input.clientName.split(" ")[0] || input.clientName
  const base = `Listo, ${first}: registramos ${input.foodName} (${Math.round(input.grams)} g, ${Math.round(input.kcal)} kcal) en ${input.mealName.toLowerCase()}.`
  if (!input.targets) return `${base} Hoy llevas ${Math.round(input.totals.kcal)} kcal.`
  const left = Math.round(input.targets.kcal - input.totals.kcal)
  const progress = `Hoy llevas ${Math.round(input.totals.kcal)} de ${Math.round(input.targets.kcal)} kcal`
  if (left >= 0) return `${base} ${progress}: te quedan ${left} kcal.`
  return `${base} ${progress}: te pasaste por ${-left} kcal, compénsalo con una cena ligera.`
}
