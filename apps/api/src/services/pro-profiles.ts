// Perfil público del profesional y búsqueda en el catálogo (docs/API-IA.md §9.1–9.2). Sin precio (D3).
import {
  type Discipline,
  isoInZone,
  memberships,
  orgs,
  proProfiles,
  proStats,
  type Role,
  reviews,
  user,
} from "@easygym/db"
import type { Joint, ProCard, ProProfile, ProStats, Review } from "@easygym/shared/api-ia-types"
import { catalogAverages, nearestKm, proScore, type ScoreInput } from "@easygym/shared/catalog-score"
import { districtKey } from "@easygym/shared/districts"
import { and, desc, eq, inArray } from "drizzle-orm"
import type { Deps } from "../deps"
import { forbidden, HttpError } from "../lib/http"

export type ProProfileRow = typeof proProfiles.$inferSelect
type ReviewRow = typeof reviews.$inferSelect
const STAFF: Role[] = ["owner", "admin", "trainer", "nutritionist"]

/** «Karla Ríos» → «KR». */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "")).toUpperCase() || "?"
}

/** «Lucía Fernández» → «Lucía F.» (cómo firma una reseña). */
export function reviewerName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length < 2) return parts[0] ?? "Cliente"
  return `${parts[0]} ${(parts.at(-1) as string)[0]?.toUpperCase()}.`
}

/** Qué disciplinas tiene alguien del equipo en un espacio (las de la membresía o, si no hay, las del rol). */
export function staffDisciplines(role: Role, disciplines: Discipline[]): Discipline[] {
  if (disciplines.length) return disciplines
  if (role === "trainer") return ["training"]
  if (role === "nutritionist") return ["nutrition"]
  return []
}

/** Los espacios donde trabaja (no el `personal`): para el perfil y para validar `hireOrgId`. */
export async function staffOrgsOf(deps: Deps, userId: string) {
  return deps.db
    .select({ org: orgs, role: memberships.role, disciplines: memberships.disciplines })
    .from(memberships)
    .innerJoin(orgs, eq(orgs.id, memberships.orgId))
    .where(and(eq(memberships.userId, userId), inArray(memberships.role, STAFF)))
}

type StaffOrg = Awaited<ReturnType<typeof staffOrgsOf>>[number]

/**
 * Si ese espacio puede recibir a quien contrata a esta persona (§9.4): uno `trainer` del que es owner, o un `gym`
 * que activó el catálogo y donde trabaja. Se revisa al guardar el perfil, al buscar y al aceptar.
 */
export function canHireInto(o: StaffOrg | undefined): boolean {
  if (!o) return false
  if (o.org.kind === "trainer") return o.role === "owner"
  if (o.org.kind === "gym") return o.org.catalogEnabled
  return false
}

export function statsOut(s: typeof proStats.$inferSelect | undefined, tz: string, now: Date): ProStats {
  return {
    rating: s?.rating ?? null,
    reviewsCount: s?.reviewsCount ?? 0,
    activeClients: s?.activeClients ?? 0,
    responseMedianMinutes: s?.responseMedianMinutes ?? null,
    compliancePct: s?.compliancePct ?? null,
    computedAt: isoInZone(s?.computedAt ?? now, tz),
  }
}

export async function profileOut(deps: Deps, row: ProProfileRow, tz: string): Promise<ProProfile> {
  const staffOrgs = await staffOrgsOf(deps, row.userId)
  const [s] = await deps.db.select().from(proStats).where(eq(proStats.userId, row.userId))
  const [u] = await deps.db.select({ image: user.image }).from(user).where(eq(user.id, row.userId))
  return {
    userId: row.userId,
    visible: row.visible,
    displayName: row.displayName,
    initials: initialsOf(row.displayName),
    color: row.color,
    image: u?.image ?? null,
    disciplines: row.disciplines,
    title: row.title ?? null,
    headline: row.headline,
    bio: row.bio,
    specialties: row.specialties,
    goals: row.goals as ProProfile["goals"],
    modality: row.modality,
    districts: row.districts,
    languages: row.languages,
    acceptsClients: row.acceptsClients,
    hireOrgId: row.hireOrgId ?? "",
    orgs: staffOrgs
      .filter((o) => o.org.kind !== "personal")
      .map((o) => ({ id: o.org.id, name: o.org.name, kind: o.org.kind })),
    stats: statsOut(s, tz, deps.now()),
  }
}

export type ProfileInput = {
  visible: boolean
  displayName: string
  color: string
  disciplines: Discipline[]
  title?: string | null
  headline: string
  bio: string
  specialties: string[]
  goals: string[]
  modality: ("presencial" | "online")[]
  districts: string[]
  languages: string[]
  acceptsClients: boolean
  hireOrgId: string
}

/** Crea o actualiza el perfil. Solo el equipo con disciplinas; `hireOrgId` tiene que poder recibir clientes. */
export async function saveProfile(deps: Deps, userId: string, input: ProfileInput): Promise<ProProfileRow> {
  const staffOrgs = await staffOrgsOf(deps, userId)
  const mine = new Set(staffOrgs.flatMap((o) => staffDisciplines(o.role, o.disciplines)))
  if (!mine.size) throw forbidden("El perfil público es para quien arma rutinas o dietas.")
  const wrong = input.disciplines.filter((d) => !mine.has(d))
  if (!input.disciplines.length || wrong.length)
    throw new HttpError("invalid", "Elige las disciplinas que haces en tu equipo.", { disciplines: [...mine] })
  const target = staffOrgs.find((o) => o.org.id === input.hireOrgId)
  if (!canHireInto(target))
    throw new HttpError(
      "invalid",
      "Ese espacio no puede recibir clientes del catálogo: usa tu espacio de entrenador o pide al gym que active el catálogo.",
    )
  const unknown = input.districts.filter((d) => !districtKey(d))
  if (unknown.length) throw new HttpError("invalid", "Hay distritos que no reconocemos.", { districts: unknown })
  const values = { ...input, districts: input.districts.map((d) => districtKey(d) as string), updatedAt: deps.now() }
  const [row] = await deps.db
    .insert(proProfiles)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: proProfiles.userId, set: values })
    .returning()
  return row as ProProfileRow
}

// ─── Búsqueda ──────────────────────────────────────────────────────────────────────────────────

export type SearchFilters = {
  q?: string
  goal?: string
  specialty?: string
  discipline?: Discipline
  modality?: "presencial" | "online"
  district?: string
  minRating?: number
  joint?: Joint
  near?: string
}

/** `joint` filtra por la especialidad que corresponde (rodilla → `rodilla_espalda` y `rehabilitacion`). */
const JOINT_SPECIALTIES: Record<Joint, string[]> = {
  rodilla: ["rodilla_espalda", "rehabilitacion"],
  espalda_baja: ["rodilla_espalda", "rehabilitacion"],
  hombro: ["hombro", "rehabilitacion"],
  codo: ["rehabilitacion"],
  muneca: ["rehabilitacion"],
  cadera: ["rehabilitacion"],
  tobillo: ["rehabilitacion"],
  cuello: ["rehabilitacion"],
}

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()

type Listed = { row: ProProfileRow; stats: typeof proStats.$inferSelect | undefined; image: string | null }

/** Los perfiles que pueden aparecer: visibles, aceptan clientes y su espacio de destino sigue siendo válido. */
export async function listedProfiles(deps: Deps): Promise<Listed[]> {
  const rows = await deps.db
    .select({ row: proProfiles, stats: proStats, image: user.image })
    .from(proProfiles)
    .leftJoin(proStats, eq(proStats.userId, proProfiles.userId))
    .innerJoin(user, eq(user.id, proProfiles.userId))
    .where(and(eq(proProfiles.visible, true), eq(proProfiles.acceptsClients, true)))
  const live = rows.filter((r) => r.row.hireOrgId)
  if (!live.length) return []
  const links = await deps.db
    .select({ org: orgs, role: memberships.role, disciplines: memberships.disciplines, userId: memberships.userId })
    .from(memberships)
    .innerJoin(orgs, eq(orgs.id, memberships.orgId))
    .where(
      inArray(
        memberships.orgId,
        live.map((r) => r.row.hireOrgId as string),
      ),
    )
  return live
    .filter((r) =>
      canHireInto(links.find((l) => l.userId === r.row.userId && l.org.id === r.row.hireOrgId) as StaffOrg | undefined),
    )
    .map((r) => ({ row: r.row, stats: r.stats ?? undefined, image: r.image ?? null }))
}

const scoreInput = (l: Listed): ScoreInput => ({
  rating: l.stats?.rating ?? null,
  reviewsCount: l.stats?.reviewsCount ?? 0,
  activeClients: l.stats?.activeClients ?? 0,
  compliancePct: l.stats?.compliancePct ?? null,
  responseMedianMinutes: l.stats?.responseMedianMinutes ?? null,
  modality: l.row.modality,
  districts: l.row.districts,
})

export async function searchProfessionals(
  deps: Deps,
  f: SearchFilters,
  tz: string,
  page: { offset: number; limit: number },
): Promise<{ items: ProCard[]; next: number | null }> {
  const all = await listedProfiles(deps)
  const avg = catalogAverages(all.map(scoreInput))
  const q = f.q ? fold(f.q) : null
  const district = f.district ? districtKey(f.district) : null
  const jointSpecs = f.joint ? JOINT_SPECIALTIES[f.joint] : null
  const matches = all.filter(({ row, stats }) => {
    if (q && !fold(`${row.displayName} ${row.headline} ${row.bio} ${row.specialties.join(" ")}`).includes(q))
      return false
    if (f.goal && !row.goals.includes(f.goal)) return false
    if (f.specialty && !row.specialties.includes(f.specialty)) return false
    if (f.discipline && !row.disciplines.includes(f.discipline)) return false
    if (f.modality && !row.modality.includes(f.modality)) return false
    if (district && !row.districts.includes(district)) return false
    if (f.minRating !== undefined && (stats?.rating ?? 0) < f.minRating) return false
    if (jointSpecs && !row.specialties.some((s) => jointSpecs.includes(s))) return false
    return true
  })
  const near = f.near ?? null
  const ranked = matches
    .map((l) => ({ l, score: proScore(scoreInput(l), avg, near) }))
    .sort((a, b) => b.score - a.score || a.l.row.userId.localeCompare(b.l.row.userId))
  const slice = ranked.slice(page.offset, page.offset + page.limit)
  const now = deps.now()
  return {
    items: slice.map(({ l }) => ({
      userId: l.row.userId,
      displayName: l.row.displayName,
      initials: initialsOf(l.row.displayName),
      color: l.row.color,
      image: l.image,
      disciplines: l.row.disciplines,
      title: l.row.title ?? null,
      headline: l.row.headline,
      specialties: l.row.specialties,
      modality: l.row.modality,
      districts: l.row.districts,
      stats: statsOut(l.stats, tz, now),
      distanceKm: (() => {
        const km = nearestKm(l.row, near)
        return km === null ? null : Math.round(km * 10) / 10
      })(),
    })),
    next: page.offset + page.limit < ranked.length ? page.offset + page.limit : null,
  }
}

// ─── Reseñas públicas ──────────────────────────────────────────────────────────────────────────

/** Una reseña para mostrar: nunca lleva el id del autor; solo su nombre de pila e inicial. */
export function reviewOut(r: ReviewRow, authorName: string, tz: string): Review {
  return {
    id: r.id,
    author: { displayName: reviewerName(authorName) },
    stars: r.stars as Review["stars"],
    tags: r.tags,
    comment: r.comment,
    reply: r.replyText && r.replyAt ? { text: r.replyText, at: isoInZone(r.replyAt, tz) } : null,
    status: r.status,
    createdAt: isoInZone(r.createdAt, tz),
    editedAt: r.editedAt ? isoInZone(r.editedAt, tz) : null,
  }
}

export async function publishedReviews(
  deps: Deps,
  professionalId: string,
  tz: string,
  page: { offset: number; limit: number },
): Promise<{ items: Review[]; next: number | null }> {
  const rows = await deps.db
    .select({ r: reviews, name: user.name })
    .from(reviews)
    .innerJoin(user, eq(user.id, reviews.authorId))
    .where(and(eq(reviews.professionalId, professionalId), eq(reviews.status, "published")))
    .orderBy(desc(reviews.createdAt), desc(reviews.id))
    .limit(page.limit + 1)
    .offset(page.offset)
  const more = rows.length > page.limit
  return {
    items: rows.slice(0, page.limit).map((x) => reviewOut(x.r, x.name, tz)),
    next: more ? page.offset + page.limit : null,
  }
}
