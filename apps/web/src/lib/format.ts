import type { OrgKind, Role } from "./api-types"

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Dueño",
  admin: "Administrador",
  trainer: "Entrenador",
  nutritionist: "Nutricionista",
  client: "Cliente",
}

export const ORG_KIND_LABEL: Record<OrgKind, string> = { gym: "Gym", trainer: "Profesional", personal: "Por su cuenta" }

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return "?"
  if (words.length === 1) return (words[0] ?? "").slice(0, 2).toUpperCase()
  return `${words[0]?.[0] ?? ""}${words[1]?.[0] ?? ""}`.toUpperCase()
}

/** "Luis Torres" → "Luis T." */
export function shortName(name: string): string {
  const [first, second] = name.trim().split(/\s+/)
  return second ? `${first} ${second[0]}.` : (first ?? "")
}

const LOCALE = "es-PE"

/** `YYYY-MM-DD` sin desfase de zona. */
function parseDay(value: string): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-").map(Number) as [number, number, number]
    return new Date(y, m - 1, d)
  }
  return new Date(value)
}

export function formatDate(value: string | null | undefined, opts: Intl.DateTimeFormatOptions = {}): string {
  if (!value) return "—"
  return parseDay(value).toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric", ...opts })
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—"
  return new Date(value).toLocaleString(LOCALE, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
}

/** "Ahora", "Hace 5 min", "Hace 2 h", "Ayer, 08:05 a. m." o la fecha corta. */
export function relativeTime(value: string, now = Date.now()): string {
  const t = new Date(value).getTime()
  const min = Math.floor((now - t) / 60_000)
  if (min < 1) return "Ahora"
  if (min < 60) return `Hace ${min} min`
  if (min < 12 * 60) return `Hace ${Math.floor(min / 60)} h`
  const d = new Date(t)
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((day(new Date(now)) - day(d)) / 86_400_000)
  const time = d.toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" })
  if (diff === 0) return `Hoy, ${time}`
  if (diff === 1) return `Ayer, ${time}`
  return d.toLocaleDateString(LOCALE, { day: "numeric", month: "short" })
}
