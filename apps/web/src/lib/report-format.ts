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

/** «1–11 nov», «28 oct–3 nov» o «1 nov»: un tramo de días corto, como lo escribe la API en el resumen. */
export function spanLabel(span: { from: string; to: string }): string {
  if (span.from === span.to) return shortDay(span.from)
  const a = ymd(span.from)
  const b = ymd(span.to)
  if (a.y === b.y && a.m === b.m) return `${a.d}–${b.d} ${MONTHS_SHORT[b.m - 1]}`
  return `${shortDay(span.from)}–${shortDay(span.to)}`
}

/**
 * Contra qué comparan las tarjetas (`previous` de la API). Si es el período anterior entero (uno ya cerrado):
 * «vs. octubre», «vs. semana anterior», «vs. trimestre anterior». Si es el mismo tramo de uno en curso, los días:
 * «vs. 1–11 nov», «vs. 28 oct–3 nov».
 */
export function previousLabel(period: Period, previous: { from: string; to: string }): string {
  const whole = periodRange(period, previous.from)
  if (whole.from === previous.from && whole.to === previous.to) {
    if (period === "month") return `vs. ${monthLong(previous.from)}`
    return period === "week" ? "vs. semana anterior" : "vs. trimestre anterior"
  }
  return `vs. ${spanLabel(previous)}`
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

/**
 * La variación de una tarjeta: la cifra sin signo (la flecha dice hacia dónde), hacia dónde va y si es buena
 * noticia. Sin cambio: «igual», neutra.
 */
export type Delta = { text: string; direction: "up" | "down" | null; tone: "good" | "bad" | "neutral" }

const SAME: Delta = { text: "igual", direction: null, tone: "neutral" }

function delta(value: number, text: string, upIsGood: boolean): Delta {
  const up = value > 0
  return { text, direction: up ? "up" : "down", tone: up === upIsGood ? "good" : "bad" }
}

/** Usuarios activos: subir es bueno («7»). */
export function usersDelta(value: number): Delta {
  if (!value) return SAME
  return delta(value, String(Math.abs(value)), true)
}

/** Cumplimiento: «4 puntos», «1 punto». null: no hay con qué comparar. */
export function pointsDelta(points: number | null): Delta | null {
  if (points === null) return null
  const n = Math.abs(Math.round(points))
  if (!n) return SAME
  return delta(points, `${n} ${n === 1 ? "punto" : "puntos"}`, true)
}

/** Tiempo hasta aprobar: bajar es mejorar («25 min» hacia abajo, en verde). null: no hay con qué comparar. */
export function minutesDelta(minutes: number | null): Delta | null {
  if (minutes === null) return null
  if (!Math.round(minutes)) return SAME
  return delta(minutes, formatMinutes(minutes), false)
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

/** Días de calendario (en la zona del espacio) desde `value` hasta `now`. */
export function daysSince(value: string, now: Date = new Date(), timeZone?: string): number {
  const day = (z: Ymd) => Date.UTC(z.y, z.m - 1, z.d)
  return Math.round((day(zoned(now, timeZone)) - day(zoned(new Date(value), timeZone))) / 86_400_000)
}

/** «Último entrenamiento hace 9 días», «… ayer», «… hoy»; sin ninguno: «Sin entrenar aún». */
export function lastWorkout(value: string | null, now: Date = new Date(), timeZone?: string): string {
  if (!value) return "Sin entrenar aún"
  const n = daysSince(value, now, timeZone)
  if (n <= 0) return "Último entrenamiento hoy"
  if (n === 1) return "Último entrenamiento ayer"
  return `Último entrenamiento hace ${n} días`
}

/** «Semana del 7 dic · 12 de 16 sesiones · 74 %» (las planeadas llegan con decimales: se redondean). */
export function weekDetail(w: { weekStart: string; pct: number | null; done: number; planned: number }): string {
  const head = `Semana del ${shortDay(w.weekStart)}`
  const planned = Math.round(w.planned)
  if (w.pct === null || planned === 0) return `${head} · sin sesiones planeadas`
  return `${head} · ${w.done} de ${planned} ${planned === 1 ? "sesión" : "sesiones"} · ${formatPct(w.pct)}`
}

/** El promedio de las semanas con dato, redondeado; null si ninguna tiene. */
export function weeklyAverage(weeks: { pct: number | null }[]): number | null {
  const values = weeks.map((w) => w.pct).filter((p): p is number => p !== null)
  if (values.length === 0) return null
  return Math.round(values.reduce((a, b) => a + b, 0) / values.length)
}

/** «3 profesionales · 86 usuarios activos». */
export function teamSubtitle(professionals: number, activeUsers: number | null): string {
  const pros = `${professionals} ${professionals === 1 ? "profesional" : "profesionales"}`
  if (activeUsers === null) return pros
  return `${pros} · ${activeUsers} ${activeUsers === 1 ? "usuario activo" : "usuarios activos"}`
}
