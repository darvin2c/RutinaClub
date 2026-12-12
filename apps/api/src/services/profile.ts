import {
  ALLERGENS,
  type Allergen,
  checkins,
  clientInjuries,
  clientProfileChanges,
  clientProfiles,
  type Db,
  isoInZone,
  JOINTS,
  type ParqAnswersData,
  parqResponses,
  riskSignals,
  user,
} from "@easygym/db"
import type {
  Clearance,
  ClientProfile,
  Injury,
  ParqFlag,
  ProfileChange,
  ProfileStep,
  RiskSignal,
} from "@easygym/shared/api-ia-types"
import type { Equipment, PersonRef } from "@easygym/shared/api-types"
import { and, desc, eq, inArray, isNotNull, isNull, or } from "drizzle-orm"
import { z } from "zod"
import { invalid } from "../lib/http"

type ProfileRow = typeof clientProfiles.$inferSelect
type InjuryRow = typeof clientInjuries.$inferSelect
type RiskRow = typeof riskSignals.$inferSelect
type Tz = string
export type ProfileSource = "cliente" | "profesional" | "ia_detectada" | "sistema"

const EQUIPMENT: Equipment[] = [
  "barra",
  "mancuernas",
  "maquina",
  "polea",
  "peso_corporal",
  "kettlebell",
  "banda",
  "banco",
  "otro",
]

// ── Validación de lo editable ──────────────────────────────────────────────

const shortList = z.array(z.string().trim().min(1).max(60)).max(20)
export const profilePatchSchema = z
  .object({
    goal: z.enum(["bajar_grasa", "ganar_musculo", "energia", "rendimiento", "rehabilitacion", "mantener"]).nullable(),
    goalDetail: z.string().trim().max(200).nullable(),
    targetWeightKg: z.number().min(25).max(300).nullable(),
    targetDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable(),
    level: z.enum(["principiante", "intermedio", "avanzado"]).nullable(),
    experience: z.string().trim().max(200).nullable(),
    equipment: z
      .object({
        places: z.array(z.enum(["gym", "casa", "aire_libre"])).max(3),
        items: z.array(z.enum(EQUIPMENT as [Equipment, ...Equipment[]])).max(9),
        notes: z.string().trim().max(200).nullable(),
      })
      .nullable(),
    daysPerWeek: z.number().int().min(1).max(7).nullable(),
    preferredWeekdays: z.array(z.number().int().min(1).max(7)).max(7),
    sessionMinutes: z
      .union([z.literal(20), z.literal(30), z.literal(40), z.literal(45), z.literal(60), z.literal(75), z.literal(90)])
      .nullable(),
    timeOfDay: z.enum(["temprano", "mediodia", "tarde", "noche"]).nullable(),
    activity: z.enum(["sedentaria", "de_pie", "activa", "muy_activa"]).nullable(),
    trainingLikes: shortList,
    trainingDislikes: shortList,
    foodStyle: z.array(z.enum(["casa", "taper", "poco_tiempo", "vegetariana", "vegana"])).max(5),
    allergies: z.array(z.enum(ALLERGENS)).max(8).nullable(),
    intolerances: z.array(z.enum(ALLERGENS)).max(8),
    foodDislikes: shortList,
    /** «Sin lesiones» (o ya registradas): la IA no vuelve a preguntar. */
    injuriesAnswered: z.boolean(),
    heightCm: z.number().min(100).max(250).nullable(),
    weightKg: z.number().min(25).max(300).nullable(),
    birthDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable(),
    sex: z.enum(["f", "m", "x"]).nullable(),
  })
  .partial()
  .strict()
export type ProfilePatchInput = z.infer<typeof profilePatchSchema>

export const injuryInputSchema = z.object({
  joint: z.enum([...JOINTS, "otra"]),
  side: z.enum(["izquierda", "derecha", "ambas"]).nullable().optional(),
  description: z.string().trim().min(1).max(300),
  since: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
})

export const parqSchema = z
  .object({
    heart: z.boolean(),
    chestPain: z.boolean(),
    dizziness: z.boolean(),
    bloodPressure: z.boolean(),
    joints: z.boolean(),
    pregnancy: z.boolean(),
  })
  .strict()

// ── Lectura ────────────────────────────────────────────────────────────────

const REQUIRED_FOR_COMPLETE = [
  (p: ProfileRow) => p.goal != null,
  (p: ProfileRow) => p.level != null,
  (p: ProfileRow) => p.injuriesAnswered,
  (p: ProfileRow) => p.equipment != null && p.equipment.places.length > 0,
  (p: ProfileRow) => p.daysPerWeek != null,
  (p: ProfileRow) => p.sessionMinutes != null,
  (p: ProfileRow) => p.allergies != null,
  (p: ProfileRow) => p.foodStyle.length > 0 || p.foodDislikes.length > 0,
  (p: ProfileRow) => p.heightCm != null,
  (p: ProfileRow) => p.weightKg != null,
  (p: ProfileRow) => p.birthDate != null,
  (p: ProfileRow) => p.sex != null,
]

export function completenessOf(p: ProfileRow | null | undefined): number {
  if (!p) return 0
  const done = REQUIRED_FOR_COMPLETE.filter((f) => f(p)).length
  return Math.round((done / REQUIRED_FOR_COMPLETE.length) * 100)
}

export function clearanceOf(row: typeof parqResponses.$inferSelect | null | undefined, tz: Tz): Clearance | null {
  if (!row) return null
  // Siempre en el orden de las preguntas (jsonb no guarda el orden de las claves).
  const flags = PARQ_QUESTIONS.map((q) => q.key).filter((k) => row.answers[k])
  return { status: row.status, flags, attestedAt: row.attestedAt ? isoInZone(row.attestedAt, tz) : null }
}

export async function latestParq(db: Db, userId: string) {
  const [row] = await db
    .select()
    .from(parqResponses)
    .where(eq(parqResponses.userId, userId))
    .orderBy(desc(parqResponses.createdAt))
    .limit(1)
  return row ?? null
}

async function namesOf(db: Db, ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((x): x is string => !!x))]
  if (!unique.length) return new Map()
  const rows = await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, unique))
  return new Map(rows.map((r) => [r.id, r.name]))
}

const ref = (names: Map<string, string>, id: string | null): PersonRef | null =>
  id ? { id, name: names.get(id) ?? "" } : null

export function injuryOut(row: InjuryRow, names: Map<string, string>, tz: Tz): Injury {
  return {
    id: row.id,
    joint: row.joint,
    side: row.side,
    description: row.description,
    since: row.since,
    status: row.status,
    source: row.source,
    confirmedBy: ref(names, row.confirmedBy),
    createdAt: isoInZone(row.createdAt, tz),
  }
}

export function riskOut(row: RiskRow, names: Map<string, string>, tz: Tz): RiskSignal {
  return {
    id: row.id,
    kind: row.kind,
    joint: row.joint,
    detail: row.detail,
    source: { type: row.sourceType === "request" ? "coach" : row.sourceType, refId: row.sourceRefId, quote: row.quote },
    openedAt: isoInZone(row.openedAt, tz),
    closedAt: row.closedAt ? isoInZone(row.closedAt, tz) : null,
    closedBy: ref(names, row.closedBy),
  }
}

/** La ficha completa de una persona (crea la fila vacía si no existe). */
export async function getProfile(db: Db, userId: string, tz: Tz): Promise<ClientProfile> {
  const [found] = await db.select().from(clientProfiles).where(eq(clientProfiles.userId, userId))
  const p = found ?? (await ensureProfile(db, userId))
  const injuries = await db
    .select()
    .from(clientInjuries)
    .where(eq(clientInjuries.userId, userId))
    .orderBy(desc(clientInjuries.createdAt))
  const risks = await db
    .select()
    .from(riskSignals)
    .where(and(eq(riskSignals.userId, userId), isNull(riskSignals.closedAt)))
    .orderBy(desc(riskSignals.openedAt))
  const [lastCheckin] = await db
    .select({ date: checkins.date, weightKg: checkins.weightKg, measurements: checkins.measurements })
    .from(checkins)
    .where(and(eq(checkins.clientId, userId), or(isNotNull(checkins.weightKg), isNotNull(checkins.measurements))))
    .orderBy(desc(checkins.date), desc(checkins.createdAt))
    .limit(1)
  const names = await namesOf(db, [...injuries.map((i) => i.confirmedBy), ...risks.map((r) => r.closedBy)])
  const parq = await latestParq(db, userId)
  const measurements = lastCheckin
    ? {
        date: lastCheckin.date,
        weightKg: lastCheckin.weightKg ?? p.weightKg,
        waistCm: (lastCheckin.measurements as Record<string, number>).waistCm ?? null,
      }
    : p.weightKg != null
      ? { date: (p.updatedAt.toISOString() as string).slice(0, 10), weightKg: p.weightKg, waistCm: null }
      : null
  return {
    userId,
    goal: p.goal,
    goalDetail: p.goalDetail,
    targetWeightKg: p.targetWeightKg,
    targetDate: p.targetDate,
    level: p.level,
    experience: p.experience,
    injuries: injuries.map((i) => injuryOut(i, names, tz)),
    injuriesAnswered: p.injuriesAnswered,
    equipment: {
      places: p.equipment?.places ?? [],
      items: (p.equipment?.items ?? []) as Equipment[],
      notes: p.equipment?.notes ?? null,
    },
    daysPerWeek: p.daysPerWeek,
    preferredWeekdays: p.preferredWeekdays,
    sessionMinutes: p.sessionMinutes as ClientProfile["sessionMinutes"],
    timeOfDay: p.timeOfDay,
    activity: p.activity,
    trainingLikes: p.trainingLikes,
    trainingDislikes: p.trainingDislikes,
    foodStyle: p.foodStyle as ClientProfile["foodStyle"],
    allergies: (p.allergies ?? []) as Allergen[],
    intolerances: p.intolerances,
    foodDislikes: p.foodDislikes,
    heightCm: p.heightCm,
    weightKg: p.weightKg,
    birthDate: p.birthDate,
    sex: p.sex,
    measurements,
    parq: clearanceOf(parq, tz),
    riskSignals: risks.map((r) => riskOut(r, names, tz)),
    completeness: completenessOf(p),
    updatedAt: isoInZone(p.updatedAt, tz),
  }
}

export async function ensureProfile(db: Db, userId: string): Promise<ProfileRow> {
  await db.insert(clientProfiles).values({ userId }).onConflictDoNothing()
  const [row] = await db.select().from(clientProfiles).where(eq(clientProfiles.userId, userId))
  return row as ProfileRow
}

// ── Escritura con historial ────────────────────────────────────────────────

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** Aplica un cambio a la ficha y deja cada campo cambiado en el historial. */
export async function patchProfile(
  db: Db,
  userId: string,
  patch: ProfilePatchInput,
  by: { userId: string | null; source: ProfileSource },
): Promise<void> {
  if (patch.birthDate) {
    const age = (Date.now() - Date.parse(patch.birthDate)) / (365.25 * 86400000)
    if (age < 13 || age > 100) throw invalid("Revisa la fecha de nacimiento.", { birthDate: "fuera de rango" })
  }
  const current = await ensureProfile(db, userId)
  const changed: { field: string; before: unknown; after: unknown }[] = []
  const set: Partial<typeof clientProfiles.$inferInsert> = {}
  for (const [field, value] of Object.entries(patch)) {
    if (value === undefined) continue
    const before = (current as Record<string, unknown>)[field]
    if (same(before, value)) continue
    ;(set as Record<string, unknown>)[field] = value
    changed.push({ field, before, after: value })
  }
  if (!changed.length) return
  await db.transaction(async (tx) => {
    await tx.update(clientProfiles).set(set).where(eq(clientProfiles.userId, userId))
    await tx.insert(clientProfileChanges).values(
      changed.map((c) => ({
        userId,
        field: c.field,
        before: c.before ?? null,
        after: c.after ?? null,
        byUserId: by.userId,
        source: by.source,
      })),
    )
  })
}

export async function addInjury(
  db: Db,
  userId: string,
  input: z.infer<typeof injuryInputSchema>,
  by: { userId: string | null; source: "cliente" | "profesional" | "ia_detectada" },
): Promise<InjuryRow> {
  await ensureProfile(db, userId)
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(clientInjuries)
      .values({
        userId,
        joint: input.joint,
        side: input.side ?? null,
        description: input.description,
        since: input.since ?? null,
        source: by.source,
        // Lo que dice el profesional ya está confirmado; lo detectado por la IA espera su visto bueno.
        confirmedBy: by.source === "profesional" ? by.userId : null,
      })
      .returning()
    await tx.update(clientProfiles).set({ injuriesAnswered: true }).where(eq(clientProfiles.userId, userId))
    await tx.insert(clientProfileChanges).values({
      userId,
      field: "injuries",
      before: null,
      after: { joint: input.joint, side: input.side ?? null, description: input.description },
      byUserId: by.userId,
      source: by.source,
    })
    return row as InjuryRow
  })
}

export async function updateInjury(
  db: Db,
  userId: string,
  injuryId: string,
  patch: { status?: "activa" | "resuelta"; confirm?: boolean; description?: string },
  by: { userId: string; source: "cliente" | "profesional" },
): Promise<InjuryRow | null> {
  const [row] = await db
    .select()
    .from(clientInjuries)
    .where(and(eq(clientInjuries.id, injuryId), eq(clientInjuries.userId, userId)))
  if (!row) return null
  const set: Partial<typeof clientInjuries.$inferInsert> = {}
  if (patch.status && patch.status !== row.status) set.status = patch.status
  if (patch.description && patch.description !== row.description) set.description = patch.description
  if (patch.confirm && by.source === "profesional" && !row.confirmedBy) set.confirmedBy = by.userId
  if (!Object.keys(set).length) return row
  return db.transaction(async (tx) => {
    const [out] = await tx.update(clientInjuries).set(set).where(eq(clientInjuries.id, row.id)).returning()
    await tx.insert(clientProfileChanges).values({
      userId,
      field: "injuries",
      before: { id: row.id, status: row.status, description: row.description },
      after: { id: row.id, status: out?.status, description: out?.description, confirmed: !!out?.confirmedBy },
      byUserId: by.userId,
      source: by.source,
    })
    return out as InjuryRow
  })
}

export async function profileHistory(db: Db, userId: string, tz: Tz, field?: string): Promise<ProfileChange[]> {
  const rows = await db
    .select()
    .from(clientProfileChanges)
    .where(and(eq(clientProfileChanges.userId, userId), field ? eq(clientProfileChanges.field, field) : undefined))
    .orderBy(desc(clientProfileChanges.createdAt))
    .limit(200)
  const names = await namesOf(
    db,
    rows.map((r) => r.byUserId),
  )
  return rows.map((r) => ({
    field: r.field,
    before: r.before,
    after: r.after,
    by: ref(names, r.byUserId),
    at: isoInZone(r.createdAt, tz),
  }))
}

// ── PAR-Q ──────────────────────────────────────────────────────────────────

/** Al volver a responder: la fila vigente y las marcas que son nuevas (esas bloquean y avisan al equipo). */
export type ParqSaved = { row: typeof parqResponses.$inferSelect; added: ParqFlag[] }

/**
 * Guarda el filtro de salud (§2.4). Al repetirlo («Actualizar mi salud»), solo un «sí» nuevo vuelve a pedir el
 * visto bueno; con las mismas respuestas no cambia nada, y si solo se quitan marcas se conserva lo que había (o
 * queda `clear` si no queda ninguna).
 */
export async function saveParq(db: Db, userId: string, answers: ParqAnswersData): Promise<ParqSaved> {
  const prev = await latestParq(db, userId)
  const keys = PARQ_QUESTIONS.map((q) => q.key)
  const yes = keys.filter((k) => answers[k])
  const before = prev ? keys.filter((k) => prev.answers[k]) : []
  const added = yes.filter((k) => !before.includes(k))
  const removed = before.filter((k) => !yes.includes(k))
  if (prev && !added.length && !removed.length) return { row: prev, added: [] }
  const status = !yes.length ? "clear" : added.length || !prev ? "needs_clearance" : prev.status
  const [row] = await db
    .insert(parqResponses)
    .values({
      userId,
      answers,
      status,
      attestedAt: status === "self_attested" ? (prev?.attestedAt ?? null) : null,
    })
    .returning()
  // Cada «sí» es una señal de riesgo permanente mientras no se responda otra cosa: se cierran las que se quitaron
  // y se abren las nuevas; las que siguen igual no se tocan (no son un aviso nuevo).
  const label = (k: ParqFlag) => PARQ_QUESTIONS.find((q) => q.key === k)?.label ?? k
  if (removed.length)
    await db
      .update(riskSignals)
      .set({ closedAt: new Date() })
      .where(
        and(
          eq(riskSignals.userId, userId),
          eq(riskSignals.sourceType, "parq"),
          isNull(riskSignals.closedAt),
          inArray(riskSignals.detail, removed.map(label)),
        ),
      )
  if (added.length)
    await db.insert(riskSignals).values(
      added.map((flag) => ({
        userId,
        kind: flag === "pregnancy" ? ("embarazo" as const) : ("parq" as const),
        detail: label(flag),
        sourceType: "parq" as const,
        sourceRefId: row?.id ?? null,
      })),
    )
  return { row: row as typeof parqResponses.$inferSelect, added }
}

/** Cada marca en pocas palabras, para el aviso al equipo. */
export const PARQ_SHORT: Record<ParqFlag, string> = {
  heart: "un problema del corazón",
  chestPain: "dolor en el pecho al moverse",
  dizziness: "mareos o desmayos",
  bloodPressure: "presión alta",
  joints: "un problema de huesos o articulaciones",
  pregnancy: "embarazo o parto reciente",
}

export async function attestClearance(db: Db, userId: string) {
  const row = await latestParq(db, userId)
  if (!row) throw invalid("Primero responde el filtro de salud.")
  if (row.status === "clear") return row
  const [out] = await db
    .update(parqResponses)
    .set({ status: "self_attested", attestedAt: new Date() })
    .where(eq(parqResponses.id, row.id))
    .returning()
  return out as typeof parqResponses.$inferSelect
}

// ── Preguntas guiadas (§3.3) ───────────────────────────────────────────────

export const PARQ_QUESTIONS: { key: ParqFlag; label: string }[] = [
  { key: "heart", label: "¿Un médico te dijo que tienes un problema del corazón?" },
  { key: "chestPain", label: "¿Sientes dolor en el pecho al hacer actividad física?" },
  { key: "dizziness", label: "¿Te has mareado o desmayado en el último año?" },
  { key: "bloodPressure", label: "¿Tienes presión alta o tomas medicinas para ella?" },
  { key: "joints", label: "¿Tienes un problema de huesos o articulaciones que empeore al moverte?" },
  { key: "pregnancy", label: "¿Estás embarazada o diste a luz hace menos de 6 meses?" },
]

const GOAL_OPTIONS = [
  { value: "bajar_grasa", label: "Bajar grasa", hint: "Con fuerza para no perder músculo" },
  { value: "ganar_musculo", label: "Ganar músculo" },
  { value: "energia", label: "Sentirme con más energía" },
  { value: "rendimiento", label: "Rendir en un deporte", hint: "Una carrera, un viaje, un partido" },
]
const LEVEL_OPTIONS = [
  { value: "principiante", label: "Empiezo de cero", hint: "O hace más de un año que no entreno" },
  { value: "intermedio", label: "Entreno a veces", hint: "A ratos, sin un plan fijo" },
  { value: "avanzado", label: "Entreno hace años", hint: "Más de un año con un plan, conozco la técnica" },
]
const INJURY_OPTIONS = [
  { value: "ninguna", label: "Ninguna" },
  { value: "rodilla", label: "Rodilla" },
  { value: "espalda_baja", label: "Espalda baja" },
  { value: "hombro", label: "Hombro" },
  { value: "tobillo", label: "Tobillo" },
  { value: "muneca", label: "Muñeca" },
  { value: "otra", label: "Otra" },
]
const PLACE_OPTIONS = [
  { value: "gym", label: "En un gym" },
  { value: "casa", label: "En casa" },
  { value: "aire_libre", label: "Al aire libre" },
]
const EQUIPMENT_OPTIONS = [
  { value: "mancuernas", label: "Mancuernas" },
  { value: "banda", label: "Banda elástica" },
  { value: "kettlebell", label: "Kettlebell" },
  { value: "barra", label: "Barra" },
  { value: "banco", label: "Banco" },
  { value: "peso_corporal", label: "Solo mi cuerpo" },
]
const DAYS_OPTIONS = ["2", "3", "4", "5"].map((d) => ({ value: d, label: d }))
const MINUTES_OPTIONS = ["20", "30", "40", "45", "60", "75", "90"].map((m) => ({ value: m, label: `${m} min` }))
const ALLERGY_OPTIONS = [
  { value: "ninguna", label: "Ninguna" },
  { value: "lactosa", label: "Lactosa" },
  { value: "gluten", label: "Gluten" },
  { value: "mariscos", label: "Mariscos" },
  { value: "mani", label: "Maní" },
  { value: "huevo", label: "Huevo" },
  { value: "soya", label: "Soya" },
  { value: "frutos_secos", label: "Frutos secos" },
  { value: "pescado", label: "Pescado" },
]
const FOOD_STYLE_OPTIONS = [
  { value: "casa", label: "Comida de casa" },
  { value: "vegetariana", label: "Vegetariana" },
  { value: "taper", label: "Almuerzo de táper" },
  { value: "poco_tiempo", label: "Poco tiempo para cocinar" },
]
const SEX_OPTIONS = [
  { value: "f", label: "Mujer" },
  { value: "m", label: "Hombre" },
  { value: "x", label: "Prefiero no decirlo" },
]

type StepDef = Omit<ProfileStep, "index" | "total">

const STEP_GOAL: StepDef = {
  key: "objetivo",
  title: "¿Qué quieres lograr?",
  hint: "Con esto arma tu primer plan. Lo cambias cuando quieras.",
  fields: [{ key: "goal", kind: "single", label: "Objetivo", options: GOAL_OPTIONS, optional: false }],
}
const STEP_LEVEL: StepDef = {
  key: "nivel",
  title: "¿Cuánto has entrenado?",
  hint: "Así la IA elige ejercicios y cargas desde el primer día.",
  fields: [{ key: "level", kind: "single", label: "Nivel", options: LEVEL_OPTIONS, optional: false }],
}
const STEP_INJURIES: StepDef = {
  key: "lesiones",
  title: "¿Te duele algo o tuviste alguna lesión?",
  hint: "La IA evita lo que te pueda hacer daño.",
  fields: [
    { key: "injuries", kind: "multi", label: "Lesiones o molestias", options: INJURY_OPTIONS, optional: false },
    {
      key: "injuriesNote",
      kind: "text",
      label: "¿Algo más que deba saber?",
      optional: true,
      placeholder: "Por ejemplo: me operé el menisco en 2022",
    },
  ],
}
const PLACE_FIELDS: ProfileStep["fields"] = [
  { key: "places", kind: "multi", label: "Dónde entrenas", options: PLACE_OPTIONS, optional: false },
  { key: "equipmentItems", kind: "multi", label: "Qué tienes", options: EQUIPMENT_OPTIONS, optional: true },
  {
    key: "equipmentNotes",
    kind: "text",
    label: "Detalle",
    optional: true,
    placeholder: "Mancuernas de 4 kg y una banda elástica",
  },
]
const TIME_FIELDS: ProfileStep["fields"] = [
  { key: "daysPerWeek", kind: "single", label: "Días por semana", options: DAYS_OPTIONS, optional: false },
  { key: "sessionMinutes", kind: "single", label: "Tiempo por sesión", options: MINUTES_OPTIONS, optional: false },
]
const FOOD_FIELDS: ProfileStep["fields"] = [
  { key: "foodStyle", kind: "multi", label: "Prefieres", options: FOOD_STYLE_OPTIONS, optional: true },
  { key: "foodDislikes", kind: "chips_text", label: "No me gusta", optional: true, placeholder: "hígado, olluco" },
]
const ALLERGY_FIELD: ProfileStep["fields"][number] = {
  key: "allergies",
  kind: "multi",
  label: "Alergias o intolerancias",
  options: ALLERGY_OPTIONS,
  optional: false,
}
const BODY_FIELDS: ProfileStep["fields"] = [
  { key: "heightCm", kind: "number", label: "Talla (cm)", optional: true },
  { key: "weightKg", kind: "number", label: "Peso (kg)", optional: true },
  { key: "birthDate", kind: "text", label: "Fecha de nacimiento", optional: true, placeholder: "AAAA-MM-DD" },
  { key: "sex", kind: "single", label: "Sexo", options: SEX_OPTIONS, optional: true },
]

const INVITED: StepDef[] = [
  STEP_GOAL,
  STEP_LEVEL,
  STEP_INJURIES,
  { key: "equipo", title: "¿Dónde entrenas?", hint: null, fields: PLACE_FIELDS },
  { key: "dias", title: "¿Cuántos días y cuánto tiempo?", hint: null, fields: TIME_FIELDS },
  {
    key: "comidas",
    title: "¿Cómo comes?",
    hint: "Con tus datos se calculan tus calorías.",
    fields: [...FOOD_FIELDS, ...BODY_FIELDS],
  },
  { key: "alergias", title: "¿Alguna alergia o intolerancia?", hint: null, fields: [ALLERGY_FIELD] },
]

const DIRECT: StepDef[] = [
  STEP_GOAL,
  STEP_LEVEL,
  STEP_INJURIES,
  { key: "equipo", title: "¿Dónde y cuánto entrenas?", hint: null, fields: [...PLACE_FIELDS, ...TIME_FIELDS] },
  {
    key: "comidas",
    title: "¿Cómo comes?",
    hint: "Con tus datos se calculan tus calorías.",
    fields: [ALLERGY_FIELD, ...FOOD_FIELDS, ...BODY_FIELDS],
  },
  {
    key: "salud",
    title: "Antes de empezar, tu salud",
    hint: "Si respondes «Sí» a alguna, te pediremos el visto bueno de un médico o un profesional antes de entrenar solo con la IA.",
    fields: PARQ_QUESTIONS.map((q) => ({
      key: `parq.${q.key}`,
      kind: "single" as const,
      label: q.label,
      options: [
        { value: "si", label: "Sí" },
        { value: "no", label: "No" },
      ],
      optional: false,
    })),
  },
]

export function profileSteps(context: "invited" | "direct"): ProfileStep[] {
  const steps = context === "direct" ? DIRECT : INVITED
  return steps.map((s, i) => ({ ...s, index: i + 1, total: steps.length }))
}

const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : v == null || v === "" ? [] : [String(v)])
const num = (v: unknown) => (v == null || v === "" ? undefined : Number(v))

/**
 * Traduce las respuestas de un paso a cambios de la ficha. Devuelve también las lesiones nuevas y el PAR-Q
 * (si el paso lo trae). Lo que no se respondió no se toca.
 */
export function answersToChanges(
  stepKey: string,
  answers: Record<string, unknown>,
): { patch: ProfilePatchInput; injuries: z.infer<typeof injuryInputSchema>[]; parq: ParqAnswersData | null } {
  const raw: Record<string, unknown> = {}
  const injuries: z.infer<typeof injuryInputSchema>[] = []
  let parq: ParqAnswersData | null = null
  const a = answers
  if ("goal" in a) raw.goal = a.goal || null
  if ("level" in a) raw.level = a.level || null
  if ("injuries" in a) {
    const joints = list(a.injuries).filter((j) => j !== "ninguna")
    raw.injuriesAnswered = true
    const note = typeof a.injuriesNote === "string" ? a.injuriesNote.trim() : ""
    for (const joint of joints)
      injuries.push({
        joint: joint as (typeof JOINTS)[number] | "otra",
        description:
          note || `Molestia en ${INJURY_OPTIONS.find((o) => o.value === joint)?.label.toLowerCase() ?? joint}`,
      })
  }
  if ("places" in a || "equipmentItems" in a || "equipmentNotes" in a) {
    const places = list(a.places)
    const items = list(a.equipmentItems)
    raw.equipment = {
      places,
      // En un gym hay de todo.
      items: places.includes("gym") ? EQUIPMENT : items,
      notes: typeof a.equipmentNotes === "string" && a.equipmentNotes.trim() ? a.equipmentNotes.trim() : null,
    }
  }
  if ("daysPerWeek" in a) raw.daysPerWeek = num(a.daysPerWeek) ?? null
  if ("sessionMinutes" in a) raw.sessionMinutes = num(a.sessionMinutes) ?? null
  if ("foodStyle" in a) raw.foodStyle = list(a.foodStyle)
  if ("foodDislikes" in a)
    raw.foodDislikes = list(a.foodDislikes)
      .flatMap((x) => x.split(","))
      .map((x) => x.trim())
      .filter(Boolean)
  if ("allergies" in a) raw.allergies = list(a.allergies).filter((x) => x !== "ninguna")
  for (const k of ["heightCm", "weightKg"] as const) if (k in a) raw[k] = num(a[k]) ?? null
  if ("birthDate" in a) raw.birthDate = a.birthDate || null
  if ("sex" in a) raw.sex = a.sex || null
  const parqKeys = PARQ_QUESTIONS.map((q) => q.key)
  if (parqKeys.some((k) => `parq.${k}` in a)) {
    const missing = parqKeys.filter((k) => !(`parq.${k}` in a))
    if (missing.length) throw invalid("Responde todas las preguntas de salud.", { missing })
    parq = Object.fromEntries(
      parqKeys.map((k) => [k, a[`parq.${k}`] === "si" || a[`parq.${k}`] === true]),
    ) as ParqAnswersData
  }
  const parsed = profilePatchSchema.safeParse(raw)
  if (!parsed.success)
    throw invalid(
      "Revisa las respuestas.",
      Object.fromEntries(parsed.error.issues.map((i) => [i.path.join("."), i.message])),
    )
  for (const inj of injuries) {
    const ok = injuryInputSchema.safeParse(inj)
    if (!ok.success) throw invalid("Revisa las lesiones.")
  }
  if (!profileSteps("direct").some((s) => s.key === stepKey) && !profileSteps("invited").some((s) => s.key === stepKey))
    throw invalid("Ese paso no existe.")
  return { patch: parsed.data, injuries, parq }
}

/** Agrega lesiones nuevas (no repite una activa de la misma articulación). */
export async function addInjuriesFromAnswers(
  db: Db,
  userId: string,
  injuries: z.infer<typeof injuryInputSchema>[],
  by: { userId: string | null; source: "cliente" | "profesional" },
) {
  if (!injuries.length) return
  const active = await db
    .select({ joint: clientInjuries.joint })
    .from(clientInjuries)
    .where(and(eq(clientInjuries.userId, userId), eq(clientInjuries.status, "activa")))
  const have = new Set(active.map((x) => x.joint))
  for (const inj of injuries) if (!have.has(inj.joint)) await addInjury(db, userId, inj, by)
}
