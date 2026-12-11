// Un cambio de plan contado en palabras simples, para la nota al cliente de un ajuste (D19).
import type { DietItem, RoutineRow, RowChange } from "@easygym/shared/api-ia-types"

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
const dayOf = (where: string) => where.split(" · ")[0] ?? where
const nameOf = (r: RoutineRow | DietItem | null) => (r ? lower("exercise" in r ? r.exercise.name : r.food.name) : "")

function prescription(r: RoutineRow, fields: string[]): string {
  const parts: string[] = []
  if (fields.includes("sets")) parts.push(`${r.sets} series`)
  if (fields.includes("repsMin") || fields.includes("repsMax"))
    parts.push(r.repsMin === r.repsMax ? `${r.repsMin} repeticiones` : `${r.repsMin} a ${r.repsMax} repeticiones`)
  if (fields.includes("durationS") && r.durationS) parts.push(`${r.durationS} segundos`)
  if (fields.includes("restS")) parts.push(`${r.restS} s de descanso`)
  if (fields.includes("targetWeightKg") && r.targetWeightKg) parts.push(`${r.targetWeightKg} kg`)
  return parts.length ? parts.join(", ") : "con otra indicación"
}

/** «cambié la sentadilla por la prensa de piernas (Día A) y dejé el press de banca en 4 series (Día B)». */
export function changeWords(kind: "routine" | "diet", changes: RowChange[], max = 3): string {
  const said = changes.slice(0, max).map((c) => {
    const where = dayOf(c.where)
    if (c.op === "replace") return `cambié ${nameOf(c.before)} por ${nameOf(c.after)} (${where})`
    if (c.op === "add") return `agregué ${nameOf(c.after)} (${where})`
    if (c.op === "remove") return `quité ${nameOf(c.before)} (${where})`
    if (kind === "routine")
      return `dejé ${nameOf(c.after)} en ${prescription(c.after as RoutineRow, c.fields)} (${where})`
    const it = c.after as DietItem
    return `cambié la porción de ${nameOf(it)} a ${it.portion.count} ${lower(it.portion.label)} (${where})`
  })
  const rest = changes.length - said.length
  if (rest > 0) said.push(`${rest === 1 ? "un cambio más" : `${rest} cambios más`}`)
  return said.length <= 1 ? (said[0] ?? "") : `${said.slice(0, -1).join(", ")} y ${said.at(-1)}`
}

/** El texto base de la nota de un ajuste; Luna lo reescribe con `proposal_note`. */
export function adjustNoteBase(kind: "routine" | "diet", firstName: string, changes: RowChange[]): string {
  const hi = firstName ? `Hola ${firstName}, ` : ""
  const plan = kind === "routine" ? "tu rutina" : "tu plan de alimentación"
  if (!changes.length) return `${hi}revisé ${plan} y la dejamos como está. Cualquier duda me escribes.`
  return `${hi}ajusté ${plan}: ${changeWords(kind, changes)}. Cualquier duda me escribes.`
}
