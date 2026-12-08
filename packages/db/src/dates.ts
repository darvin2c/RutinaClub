/** Fechas en la zona de la organización (por defecto America/Lima). Sin librerías. */

export const DEFAULT_TZ = "America/Lima"

function parts(date: Date, timeZone: string) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  })
  const out: Record<string, string> = {}
  for (const p of fmt.formatToParts(date)) out[p.type] = p.value
  return out as Record<"year" | "month" | "day" | "hour" | "minute" | "second", string>
}

/** `YYYY-MM-DD` del instante en la zona. */
export function dayInZone(date: Date, timeZone = DEFAULT_TZ): string {
  const p = parts(date, timeZone)
  return `${p.year}-${p.month}-${p.day}`
}

export function todayInZone(timeZone = DEFAULT_TZ, now = new Date()): string {
  return dayInZone(now, timeZone)
}

/** `YYYY-MM` del instante en la zona. */
export function monthInZone(date: Date, timeZone = DEFAULT_TZ): string {
  return dayInZone(date, timeZone).slice(0, 7)
}

/** Minutos de diferencia de la zona respecto a UTC en ese instante (Lima: -300). */
export function zoneOffsetMinutes(date: Date, timeZone = DEFAULT_TZ): number {
  const p = parts(date, timeZone)
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second)
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000)
}

/** ISO 8601 con la zona y milisegundos: `2026-12-08T13:24:00.123-05:00` (sirve tal cual para `?after=`). */
export function isoInZone(date: Date, timeZone = DEFAULT_TZ): string {
  const p = parts(date, timeZone)
  const off = zoneOffsetMinutes(date, timeZone)
  const sign = off < 0 ? "-" : "+"
  const abs = Math.abs(off)
  const hh = String(Math.floor(abs / 60)).padStart(2, "0")
  const mm = String(abs % 60).padStart(2, "0")
  const ms = String(Math.max(0, date.getTime() % 1000)).padStart(3, "0")
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}.${ms}${sign}${hh}:${mm}`
}

/** El instante en que empieza el día `YYYY-MM-DD` en la zona. */
export function startOfDayInZone(day: string, timeZone = DEFAULT_TZ): Date {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number]
  const guess = new Date(Date.UTC(y, m - 1, d, 12))
  const off = zoneOffsetMinutes(guess, timeZone)
  return new Date(Date.UTC(y, m - 1, d) - off * 60000)
}

/** Suma días a un `YYYY-MM-DD` (calendario, sin zona). */
export function addDays(day: string, days: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number]
  const date = new Date(Date.UTC(y, m - 1, d + days))
  return date.toISOString().slice(0, 10)
}

/** Días entre dos `YYYY-MM-DD` (b - a). */
export function diffDays(a: string, b: string): number {
  const toUtc = (s: string) => {
    const [y, m, d] = s.split("-").map(Number) as [number, number, number]
    return Date.UTC(y, m - 1, d)
  }
  return Math.round((toUtc(b) - toUtc(a)) / 86400000)
}

/** Suma meses a un `YYYY-MM`. */
export function addMonths(month: string, months: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number]
  const date = new Date(Date.UTC(y, m - 1 + months, 1))
  return date.toISOString().slice(0, 7)
}

/** Lunes de la semana del día dado. */
export function mondayOf(day: string): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number]
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay() // 0 domingo
  return addDays(day, -((dow + 6) % 7))
}

/** La zona IANA tal como la acepta Intl, o null si no existe. */
export function normalizeTimezone(value: string): string | null {
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: value.trim() }).resolvedOptions().timeZone
  } catch {
    return null
  }
}
