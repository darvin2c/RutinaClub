import type { ClientRow, OrgKind, Role } from "./api-types"

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Dueño",
  admin: "Administrador",
  trainer: "Entrenador",
  nutritionist: "Nutricionista",
  client: "Cliente",
}

export const ORG_KIND_LABEL: Record<OrgKind, string> = { gym: "Gym", trainer: "Entrenador", personal: "Por su cuenta" }

export const MUSCLE_LABEL: Record<string, string> = {
  pecho: "Pecho",
  espalda: "Espalda",
  hombros: "Hombros",
  biceps: "Bíceps",
  triceps: "Tríceps",
  antebrazos: "Antebrazos",
  abdomen: "Abdomen",
  gluteos: "Glúteos",
  cuadriceps: "Cuádriceps",
  isquiotibiales: "Isquiotibiales",
  pantorrillas: "Pantorrillas",
  aductores: "Aductores",
  cuerpo_completo: "Cuerpo completo",
  cardio: "Cardio",
}

export const EQUIPMENT_LABEL: Record<string, string> = {
  barra: "Barra",
  mancuernas: "Mancuernas",
  maquina: "Máquina",
  polea: "Polea",
  peso_corporal: "Peso corporal",
  kettlebell: "Kettlebell",
  banda: "Banda",
  banco: "Banco",
  otro: "Otro",
}

export const LEVEL_LABEL: Record<string, string> = {
  principiante: "Principiante",
  intermedio: "Intermedio",
  avanzado: "Avanzado",
}

export const MEASUREMENT_LABEL: Record<string, string> = {
  waistCm: "Cintura",
  hipCm: "Cadera",
  chestCm: "Pecho",
  armCm: "Brazo",
  thighCm: "Muslo",
}

export const label = (map: Record<string, string>, key: string) => map[key] ?? key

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

export function formatDayMonth(value: string): string {
  return parseDay(value).toLocaleDateString(LOCALE, { day: "numeric", month: "short" })
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—"
  return new Date(value).toLocaleString(LOCALE, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
}

export function formatTime(value: string): string {
  return new Date(value).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" })
}

export function formatLongToday(timezone?: string): string {
  const s = new Date().toLocaleDateString(LOCALE, {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: timezone,
  })
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** "2026-12" → "diciembre" (o "dic." corto). */
export function monthName(month: string, style: "long" | "short" = "long"): string {
  const [y, m] = month.split("-").map(Number) as [number, number]
  return new Date(y, m - 1, 1).toLocaleDateString(LOCALE, { month: style }).toLowerCase()
}

export function currentMonthName(): string {
  return new Date().toLocaleDateString(LOCALE, { month: "long" }).toLowerCase()
}

export function prevMonthName(): string {
  const d = new Date()
  d.setDate(1)
  d.setMonth(d.getMonth() - 1)
  return d.toLocaleDateString(LOCALE, { month: "long" }).toLowerCase()
}

export function relativeDays(value: string | null | undefined): string {
  if (!value) return "Nunca"
  const days = Math.floor((Date.now() - new Date(value).getTime()) / 86_400_000)
  if (days <= 0) return "Hoy"
  if (days === 1) return "Ayer"
  return `Hace ${days} días`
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

export function todayISO(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

export function formatNumber(n: number, digits = 0): string {
  return n.toLocaleString(LOCALE, { maximumFractionDigits: digits, minimumFractionDigits: 0 })
}

export type ClientState = "active" | "expiring" | "ending" | "inactive"

/** Estado visible del cliente: activo, por vencer (membresía ≤7 días), sale pronto (inactivo con fecha) o inactivo. */
export function clientState(
  c: Pick<ClientRow, "status" | "endsAt" | "membershipEndsAt">,
  now = Date.now(),
): ClientState {
  if (c.status === "inactive") {
    if (c.endsAt && parseDay(c.endsAt).getTime() + 86_400_000 > now) return "ending"
    return "inactive"
  }
  if (c.membershipEndsAt) {
    const diff = parseDay(c.membershipEndsAt).getTime() - now
    if (diff < 8 * 86_400_000) return "expiring"
  }
  return "active"
}

export const CLIENT_STATE_LABEL: Record<ClientState, string> = {
  active: "Activo",
  expiring: "Por vencer",
  ending: "Sale pronto",
  inactive: "Inactivo",
}
