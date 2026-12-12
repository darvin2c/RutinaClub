// Textos de Reportes y Equipo. Se arman a mano (sin Intl para meses y decimales): el ICU de cada máquina
// escribe distinto «dic.», «Diciembre» o «4.9», y aquí tiene que leerse igual en todas.

export type Period = "week" | "month" | "quarter"

export const PERIODS: { value: Period; label: string }[] = [
  { value: "week", label: "Semana" },
  { value: "month", label: "Mes" },
  { value: "quarter", label: "Trimestre" },
]

export const MONTHS = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
] as const
const MONTHS_SHORT = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"] as const

/** Signo menos tipográfico, como en el prototipo («−25 min»). */
const MINUS = "−"

type Ymd = { y: number; m: number; d: number }

function ymd(day: string): Ymd {
  const [y, m, d] = day.slice(0, 10).split("-").map(Number) as [number, number, number]
  return { y, m, d }
}

const pad = (n: number) => String(n).padStart(2, "0")

/** Suma días a `YYYY-MM-DD` (calendario, sin zona). */
export function addDays(day: string, n: number): string {
  const { y, m, d } = ymd(day)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`
}

/** Hoy (`YYYY-MM-DD`) en la zona del espacio. */
/** El período que contiene `day` (misma regla que la API, §12.1): semana lunes–domingo, mes o trimestre calendario. */
export function periodRange(period: Period, day: string): { from: string; to: string } {
  if (period === "week") {
    const [y, m, d] = day.split("-").map(Number) as [number, number, number]
    const weekday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7
    const from = addDays(day, -weekday)
    return { from, to: addDays(from, 6) }
  }
  const year = Number(day.slice(0, 4))
  const month = Number(day.slice(5, 7))
  const first = period === "month" ? month : Math.floor((month - 1) / 3) * 3 + 1
  const span = period === "month" ? 1 : 3
  const from = `${year}-${String(first).padStart(2, "0")}-01`
  const nextYear = first + span > 12 ? year + 1 : year
  const nextMonth = ((first + span - 1) % 12) + 1
  return { from, to: addDays(`${nextYear}-${String(nextMonth).padStart(2, "0")}-01`, -1) }
}

export function todayIn(timeZone: string, now: Date = new Date()): string {
  const p = zoned(now, timeZone)
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`
}

/** «diciembre» para `YYYY-MM` o `YYYY-MM-DD`. */
export function monthLong(value: string): string {
  return MONTHS[ymd(`${value.slice(0, 7)}-01`).m - 1] ?? ""
}

/** «7 dic»: la etiqueta de una semana del gráfico. */
export function shortDay(day: string): string {
  const { m, d } = ymd(day)
  return `${d} ${MONTHS_SHORT[m - 1]}`
}

/** «8 de diciembre», con el año solo si no es el de `today`. */
export function longDay(day: string, today?: string): string {
  const { y, m, d } = ymd(day)
  const year = today && ymd(today).y === y ? "" : ` de ${y}`
  return `${d} de ${MONTHS[m - 1]}${year}`
}

/**
 * «Del 1 al 10 de diciembre de 2026». En el período en curso el rango llega hasta hoy (la API manda el período
 * entero). Entre dos meses: «Del 30 de noviembre al 6 de diciembre de 2026»; entre dos años, cada fecha con el suyo.
 */
export function formatRange(range: { from: string; to: string }, today?: string): string {
  const to = today && today < range.to && today >= range.from ? today : range.to
  const a = ymd(range.from)
  const b = ymd(to)
  if (range.from === to) return `El ${b.d} de ${MONTHS[b.m - 1]} de ${b.y}`
  if (a.y !== b.y) return `Del ${a.d} de ${MONTHS[a.m - 1]} de ${a.y} al ${b.d} de ${MONTHS[b.m - 1]} de ${b.y}`
  if (a.m !== b.m) return `Del ${a.d} de ${MONTHS[a.m - 1]} al ${b.d} de ${MONTHS[b.m - 1]} de ${b.y}`
  return `Del ${a.d} al ${b.d} de ${MONTHS[b.m - 1]} de ${b.y}`
}

/** Contra qué se compara: «vs. noviembre», «vs. semana anterior», «vs. trimestre anterior». */
export function previousLabel(period: Period, previousFrom: string): string {
  if (period === "month") return `vs. ${monthLong(previousFrom)}`
  return period === "week" ? "vs. semana anterior" : "vs. trimestre anterior"
}

/** «Resumen del mes». */
export function summaryTitle(period: Period): string {
  return period === "week" ? "Resumen de la semana" : period === "month" ? "Resumen del mes" : "Resumen del trimestre"
}

/** «48 min», «1 h 50», «5 h». */
export function formatMinutes(minutes: number): string {
  const total = Math.round(Math.abs(minutes))
  if (total < 60) return `${total} min`
  const h = Math.floor(total / 60)
  const m = total % 60
  return m ? `${h} h ${pad(m)}` : `${h} h`
}

/** «74 %». */
export const formatPct = (value: number) => `${Math.round(value)} %`

/** «4,9». */
export const formatDecimal = (value: number, digits = 1) => value.toFixed(digits).replace(".", ",")

export type Delta = { text: string; tone: "good" | "bad" }

const signed = (n: number, text: string) => `${n > 0 ? "+" : MINUS}${text}`

/** Usuarios activos: subir es mejor. Sin cambio, nada. */
export function usersDelta(delta: number, period: Period, previousFrom: string): Delta | null {
  if (!delta) return null
  return {
    text: `${signed(delta, String(Math.abs(delta)))} ${previousLabel(period, previousFrom)}`,
    tone: delta > 0 ? "good" : "bad",
  }
}

/** Cumplimiento: «+4 puntos», «−1 punto». */
export function pointsDelta(points: number | null): Delta | null {
  if (!points) return null
  const n = Math.abs(Math.round(points))
  if (!n) return null
  return { text: signed(points, `${n} ${n === 1 ? "punto" : "puntos"}`), tone: points > 0 ? "good" : "bad" }
}

/** Tiempo hasta aprobar: bajar es mejorar («−25 min» en verde). */
export function minutesDelta(minutes: number | null): Delta | null {
  if (!minutes || !Math.round(minutes)) return null
  return { text: signed(minutes, formatMinutes(minutes)), tone: minutes < 0 ? "good" : "bad" }
}

type Zoned = Ymd & { h: number; min: number }

function zoned(date: Date, timeZone?: string): Zoned {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  }).formatToParts(date)
  const get = (t: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === t)?.value ?? 0)
  return { y: get("year"), m: get("month"), d: get("day"), h: get("hour") % 24, min: get("minute") }
}

/** Último uso: «Hoy, 9:10», «Ayer, 19:40», «3 dic» (o «3 dic 2025» de otro año); null → «—». */
export function lastUse(value: string | null, now: Date = new Date(), timeZone?: string): string {
  if (!value) return "—"
  const at = zoned(new Date(value), timeZone)
  const today = zoned(now, timeZone)
  const day = (z: Ymd) => Date.UTC(z.y, z.m - 1, z.d)
  const diff = Math.round((day(today) - day(at)) / 86_400_000)
  const time = `${at.h}:${pad(at.min)}`
  if (diff === 0) return `Hoy, ${time}`
  if (diff === 1) return `Ayer, ${time}`
  return `${at.d} ${MONTHS_SHORT[at.m - 1]}${at.y === today.y ? "" : ` ${at.y}`}`
}

/** «3 profesionales · 86 usuarios activos». */
export function teamSubtitle(professionals: number, activeUsers: number | null): string {
  const pros = `${professionals} ${professionals === 1 ? "profesional" : "profesionales"}`
  if (activeUsers === null) return pros
  return `${pros} · ${activeUsers} ${activeUsers === 1 ? "usuario activo" : "usuarios activos"}`
}
