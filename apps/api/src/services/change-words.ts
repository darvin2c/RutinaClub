// Un cambio de plan contado en palabras simples, para la nota al cliente de un ajuste (D19).
import type { DietItem, DraftChange, RoutineRow, SectionChange } from "@easygym/shared/api-ia-types"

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

const WEEKDAY = ["", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]

/** «el Día A», «el día «Piernas»», «la cena», «el desayuno». */
function sectionName(kind: "routine" | "diet", name: string): string {
  if (kind === "routine") return /^d[ií]a\b/i.test(name) ? `el ${name}` : `el día «${name}»`
  const n = lower(name)
  return /^(media|cena|merienda|once)/.test(n) ? `la ${n}` : `el ${n}`
}

function sectionWords(kind: "routine" | "diet", c: SectionChange): string {
  if (c.op === "add") return `agregué ${sectionName(kind, c.after?.name ?? "")}`
  if (c.op === "remove") return `quité ${sectionName(kind, c.before?.name ?? "")}`
  const before = sectionName(kind, c.before?.name ?? "")
  const after = c.after ?? { name: "" }
  const parts: string[] = []
  const toThe = before.startsWith("el ") ? `al ${before.slice(3)}` : `a ${before}`
  if (c.fields.includes("name")) parts.push(`le cambié el nombre ${toThe}: ahora es «${after.name}»`)
  if (c.fields.includes("weekday") && after.weekday)
    parts.push(`pasé ${c.fields.includes("name") ? "ese día" : before} al ${WEEKDAY[after.weekday]}`)
  if (c.fields.includes("time") && after.time)
    parts.push(`pasé ${c.fields.includes("name") ? "esa comida" : before} a las ${after.time}`)
  return parts.join(" y ")
}

/**
 * «cambié la sentadilla por la prensa de piernas (Día A) y dejé el press de banca en 4 series (Día B)». Las filas de
 * un día o una comida que se agregó o se quitó entera no se cuentan una por una: basta con «quité el Día C».
 */
export function changeWords(kind: "routine" | "diet", all: DraftChange[], max = 3): string {
  const whole = new Set(all.flatMap((c) => ("section" in c && c.op !== "update" ? [dayOf(c.where)] : [])))
  // Primero lo grande (días o comidas agregados o quitados), luego lo renombrado o movido, luego las filas.
  const weight = (c: DraftChange) => ("section" in c ? (c.op === "update" ? 1 : 0) : 2)
  const changes = all.filter((c) => "section" in c || !whole.has(dayOf(c.where))).sort((a, b) => weight(a) - weight(b))
  const said = changes.slice(0, max).map((c) => {
    if ("section" in c) return sectionWords(kind, c)
    const where = dayOf(c.where)
    if (c.op === "replace") return `cambié ${nameOf(c.before)} por ${nameOf(c.after)} (${where})`
    if (c.op === "add") return `agregué ${nameOf(c.after)} (${where})`
    if (c.op === "remove") return `quité ${nameOf(c.before)} (${where})`
    if (c.op === "move") return `cambié de lugar ${nameOf(c.after)} (${where})`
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
export function adjustNoteBase(kind: "routine" | "diet", firstName: string, changes: DraftChange[]): string {
  const hi = firstName ? `Hola ${firstName}, ` : ""
  const plan = kind === "routine" ? "tu rutina" : "tu plan de alimentación"
  if (!changes.length) return `${hi}revisé ${plan} y la dejamos como está. Cualquier duda me escribes.`
  return `${hi}ajusté ${plan}: ${changeWords(kind, changes)}. Cualquier duda me escribes.`
}
