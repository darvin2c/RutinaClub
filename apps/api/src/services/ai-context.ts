/**
 * La ficha como contexto de la IA (docs/API-IA.md §3.4): lo que usará, lo que falta, y los contextos de
 * generación del motor (`RoutineContext`, `DietContext`). A Jev no va ningún nombre ni id (§17.2).
 */
import { clientProfiles, exercises, foods, user, workoutSets, workouts } from "@easygym/db"
import type { Actor } from "@easygym/shared/ai/clinical"
import { bmi } from "@easygym/shared/ai/clinical"
import type { CatalogFood, DietContext } from "@easygym/shared/ai/diet"
import type { CatalogExercise, RoutineContext } from "@easygym/shared/ai/routine"
import type {
  Allergen,
  ClientProfile,
  ContextFact,
  ExerciseSafety,
  FoodSafety,
  Goal,
  Joint,
  Level,
  MissingField,
} from "@easygym/shared/api-ia-types"
import { and, asc, eq, gte, isNull, max, or, sql } from "drizzle-orm"
import type { Deps } from "../deps"
import type { OrgRow } from "../lib/context"
import { getProfile } from "./profile"

export type AiKind = "routine" | "diet"

export type Subject = {
  clientId: string
  fullName: string
  firstName: string
  profile: ClientProfile
  /** `allergies` null en la base: nunca se preguntó (distinto de «ninguna»). */
  allergiesAnswered: boolean
}

export async function loadSubject(deps: Deps, org: OrgRow, clientId: string): Promise<Subject> {
  const profile = await getProfile(deps.db, clientId, org.timezone)
  const [row] = await deps.db.select({ name: user.name }).from(user).where(eq(user.id, clientId))
  const [raw] = await deps.db
    .select({ allergies: clientProfiles.allergies })
    .from(clientProfiles)
    .where(eq(clientProfiles.userId, clientId))
  const fullName = row?.name ?? ""
  return {
    clientId,
    fullName,
    firstName: fullName.split(" ")[0] || fullName,
    profile,
    allergiesAnswered: raw?.allergies != null,
  }
}

// ─── Nombres fuera del texto que va a Jev ───────────────────────────────────────────────────────

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()

/** Quita del texto libre cada palabra de los nombres conocidos (de ≥ 3 letras), sin importar tildes ni mayúsculas. */
export function stripNames(text: string, names: string[]): string {
  const parts = new Set(names.flatMap((n) => fold(n).split(/\s+/)).filter((w) => w.length >= 3))
  return text
    .split(/(\s+|[.,;:!?¿¡()"«»])/)
    .map((w) => (parts.has(fold(w)) ? "" : w))
    .join("")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,;:!?])/g, "$1")
    .trim()
}

// ─── Catálogo ───────────────────────────────────────────────────────────────────────────────────

/** Ejercicios del catálogo global y del espacio, con sus datos de seguridad (null si faltan). */
export async function loadExerciseCatalog(deps: Deps, orgId: string): Promise<CatalogExercise[]> {
  const rows = await deps.db
    .select()
    .from(exercises)
    .where(or(isNull(exercises.orgId), eq(exercises.orgId, orgId)))
    .orderBy(asc(exercises.name))
  return rows.map((e) => ({
    id: e.id,
    name: e.name,
    primaryMuscle: e.primaryMuscle,
    equipment: e.equipment,
    level: e.level as Level,
    safety:
      // Un ejercicio archivado sigue en el mapa (los borradores que lo tienen no se rompen), pero la IA no lo elige.
      !e.archivedAt && e.pattern && e.jointLoad && e.impact != null && e.timed != null && e.stance
        ? ({
            pattern: e.pattern,
            jointLoad: e.jointLoad,
            impact: e.impact,
            timed: e.timed,
            stance: e.stance,
            freeWeight: e.freeWeight ?? false,
          } as ExerciseSafety)
        : null,
  }))
}

export async function loadFoodCatalog(deps: Deps, orgId: string): Promise<CatalogFood[]> {
  const rows = await deps.db
    .select()
    .from(foods)
    .where(or(isNull(foods.orgId), eq(foods.orgId, orgId)))
    .orderBy(asc(foods.name))
  return rows.map((f) => ({
    id: f.id,
    name: f.name,
    group: f.group,
    per100: { kcal: f.kcal, proteinG: f.proteinG, carbsG: f.carbsG, fatG: f.fatG },
    portions: f.portions,
    safety:
      f.allergens != null
        ? ({
            allergens: f.allergens,
            planner: f.planner ?? false,
            diet: f.diet ?? [],
            mealTypes: f.mealTypes ?? [],
            defaultPortion: f.defaultPortion,
          } as FoodSafety)
        : null,
  }))
}

// ─── Contextos del motor ────────────────────────────────────────────────────────────────────────

export function ageOf(birthDate: string | null, today: string): number | null {
  if (!birthDate) return null
  const [y, m, d] = birthDate.split("-").map(Number) as [number, number, number]
  const [ty, tm, td] = today.split("-").map(Number) as [number, number, number]
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0)
}

/** Articulaciones con lesión activa o con una señal de dolor abierta. */
export function injuredJoints(p: ClientProfile): Joint[] {
  const out = new Set<Joint>()
  for (const i of p.injuries) if (i.status === "activa" && i.joint !== "otra") out.add(i.joint)
  for (const r of p.riskSignals) if (r.kind === "dolor" && r.joint) out.add(r.joint)
  return [...out]
}

async function trainingHistory(deps: Deps, orgId: string, clientId: string, now: Date) {
  const [first] = await deps.db
    .select({ at: sql<Date | null>`min(${workouts.startedAt})` })
    .from(workouts)
    .where(and(eq(workouts.orgId, orgId), eq(workouts.clientId, clientId)))
  const since = new Date(now.getTime() - 56 * 86400000)
  const best = await deps.db
    .select({ exerciseId: workoutSets.exerciseId, kg: max(workoutSets.weightKg) })
    .from(workoutSets)
    .innerJoin(workouts, eq(workouts.id, workoutSets.workoutId))
    .where(and(eq(workouts.orgId, orgId), eq(workouts.clientId, clientId), gte(workouts.startedAt, since)))
    .groupBy(workoutSets.exerciseId)
  const firstAt = first?.at ? new Date(first.at) : null
  return {
    newToTraining: !firstAt || now.getTime() - firstAt.getTime() < 14 * 86400000,
    recentBestKg: Object.fromEntries(best.filter((b) => b.kg != null).map((b) => [b.exerciseId, b.kg as number])),
  }
}

export async function routineContextOf(
  deps: Deps,
  orgId: string,
  s: Subject,
  actor: Actor,
  request: string | null,
  now: Date,
): Promise<RoutineContext> {
  const p = s.profile
  const flags = new Set(p.parq?.flags ?? [])
  const history = await trainingHistory(deps, orgId, s.clientId, now)
  return {
    actor,
    goal: p.goal,
    level: p.level,
    daysPerWeek: p.daysPerWeek ?? 3,
    sessionMinutes: p.sessionMinutes ?? 45,
    equipment: { places: p.equipment.places.length ? p.equipment.places : ["gym"], items: p.equipment.items },
    injuredJoints: injuredJoints(p),
    parq: p.parq
      ? {
          heart: flags.has("heart"),
          chestPain: flags.has("chestPain"),
          dizziness: flags.has("dizziness"),
          joints: flags.has("joints"),
          bloodPressure: flags.has("bloodPressure"),
        }
      : null,
    pregnant: flags.has("pregnancy") || p.riskSignals.some((r) => r.kind === "embarazo"),
    bmi: p.weightKg && p.heightCm ? Math.round(bmi(p.weightKg, p.heightCm) * 10) / 10 : null,
    newToTraining: (p.level ?? "principiante") === "principiante" && history.newToTraining,
    likes: p.trainingLikes,
    dislikes: p.trainingDislikes,
    weekdays: p.preferredWeekdays,
    request: request ? stripNames(request, [s.fullName]) : null,
    recentBestKg: history.recentBestKg,
  }
}

/** null si faltan los datos del cuerpo (la IA pregunta antes de generar). */
export function dietContextOf(s: Subject, actor: Actor, request: string | null, today: string): DietContext | null {
  const p = s.profile
  const age = ageOf(p.birthDate, today)
  if (!p.weightKg || !p.heightCm || age == null || !p.sex) return null
  const diet = p.foodStyle.includes("vegana") ? "vegana" : p.foodStyle.includes("vegetariana") ? "vegetariana" : null
  return {
    actor,
    body: { weightKg: p.weightKg, heightCm: p.heightCm, age, sex: p.sex },
    goal: p.goal,
    activity: p.activity,
    trainingDays: p.daysPerWeek ?? 3,
    avoidAllergens: [...new Set([...p.allergies, ...p.intolerances])] as Allergen[],
    diet,
    dislikes: p.foodDislikes,
    request: request ? stripNames(request, [s.fullName]) : null,
  }
}

// ─── Usará de su ficha / Falta en la ficha ──────────────────────────────────────────────────────

const GOAL_LABEL: Record<Goal, string> = {
  bajar_grasa: "Bajar grasa",
  ganar_musculo: "Ganar músculo",
  energia: "Tener más energía",
  rendimiento: "Rendimiento",
  rehabilitacion: "Rehabilitación",
  mantener: "Mantenerse",
}
const JOINT_LABEL: Record<Joint, string> = {
  rodilla: "rodilla",
  espalda_baja: "espalda baja",
  hombro: "hombro",
  codo: "codo",
  muneca: "muñeca",
  cadera: "cadera",
  tobillo: "tobillo",
  cuello: "cuello",
}
const ALLERGEN_LABEL: Record<Allergen, string> = {
  lactosa: "lactosa",
  gluten: "gluten",
  mariscos: "mariscos",
  pescado: "pescado",
  mani: "maní",
  frutos_secos: "frutos secos",
  huevo: "huevo",
  soya: "soya",
}
const ACTIVITY_LABEL = {
  sedentaria: "Sedentaria",
  de_pie: "De pie todo el día",
  activa: "Activa",
  muy_activa: "Muy activa",
}

export function aiContext(s: Subject, kind: AiKind, today: string): { uses: ContextFact[]; missing: MissingField[] } {
  const p = s.profile
  const uses: ContextFact[] = []
  const missing: MissingField[] = []
  const age = ageOf(p.birthDate, today)
  const fact = (key: string, label: string) => uses.push({ key, label, source: "ficha" })
  if (age != null) fact("age", `${age} años`)
  if (p.weightKg) fact("weightKg", `${p.weightKg} kg`)
  if (p.goal) fact("goal", GOAL_LABEL[p.goal])
  const joints = injuredJoints(p)
  if (kind === "routine") {
    if (p.level) fact("level", p.level[0]?.toUpperCase() + p.level.slice(1))
    if (p.daysPerWeek) fact("daysPerWeek", `${p.daysPerWeek} días por semana`)
    if (p.sessionMinutes) fact("sessionMinutes", `${p.sessionMinutes} min por sesión`)
    if (p.equipment.places.length)
      fact(
        "equipment",
        p.equipment.places.includes("gym")
          ? "Entrena en gym"
          : `En casa: ${p.equipment.items.join(", ") || "peso corporal"}`,
      )
    if (joints.length) fact("injuries", `Cuidar ${joints.map((j) => JOINT_LABEL[j]).join(", ")}`)
    else if (p.injuriesAnswered) fact("injuries", "Sin lesiones")
    if (!p.daysPerWeek)
      missing.push({
        field: "daysPerWeek",
        label: "Días por semana",
        impact: "Sin esto no sé cuántos días armar.",
        required: true,
        chips: [2, 3, 4, 5].map((n) => ({ label: `${n} días`, value: n })),
        canAskClient: true,
      })
    if (!p.injuriesAnswered)
      missing.push({
        field: "injuries",
        label: "Lesiones o dolores",
        impact: "Sin esto, la IA evita lo que cargue rodillas y espalda.",
        required: true,
        chips: [
          { label: "Ninguna", value: [] },
          { label: "Rodilla", value: ["rodilla"] },
          { label: "Espalda baja", value: ["espalda_baja"] },
          { label: "Hombro", value: ["hombro"] },
        ],
        canAskClient: true,
      })
    if (!p.equipment.places.length)
      missing.push({
        field: "equipment",
        label: "Dónde entrena",
        impact: "Sin esto no sé qué equipo tiene.",
        required: true,
        chips: [
          { label: "Gym", value: { places: ["gym"], items: [] } },
          { label: "Casa con mancuernas", value: { places: ["casa"], items: ["mancuernas"] } },
          { label: "Casa sin equipo", value: { places: ["casa"], items: [] } },
        ],
        canAskClient: true,
      })
    if (!p.sessionMinutes)
      missing.push({
        field: "sessionMinutes",
        label: "Tiempo por sesión",
        impact: "Lo dejo en 45 min.",
        required: false,
        chips: [30, 45, 60].map((n) => ({ label: `${n} min`, value: n })),
        canAskClient: true,
      })
    if (!p.level)
      missing.push({
        field: "level",
        label: "Nivel",
        impact: "Lo tomo como principiante.",
        required: false,
        chips: ["principiante", "intermedio", "avanzado"].map((v) => ({ label: v, value: v })),
        canAskClient: true,
      })
  } else {
    if (p.heightCm) fact("heightCm", `${p.heightCm} cm`)
    if (p.activity) fact("activity", ACTIVITY_LABEL[p.activity])
    const avoid = [...new Set([...p.allergies, ...p.intolerances])]
    if (avoid.length) fact("allergies", `Sin ${avoid.map((a) => ALLERGEN_LABEL[a]).join(", ")}`)
    else if (s.allergiesAnswered) fact("allergies", "Sin alergias")
    if (p.foodStyle.length) fact("foodStyle", p.foodStyle.join(", "))
    const body: [keyof ClientProfile, string, string][] = [
      ["weightKg", "Peso", "Sin el peso no puedo calcular su gasto."],
      ["heightCm", "Talla", "Sin la talla no puedo calcular su gasto."],
      ["birthDate", "Fecha de nacimiento", "Sin la edad no puedo calcular su gasto."],
      ["sex", "Sexo", "Sin esto no puedo calcular su gasto."],
    ]
    for (const [field, label, impact] of body)
      if (p[field] == null)
        missing.push({
          field,
          label,
          impact,
          required: true,
          chips:
            field === "sex"
              ? [
                  { label: "Mujer", value: "f" },
                  { label: "Hombre", value: "m" },
                ]
              : [],
          canAskClient: true,
        })
    if (!s.allergiesAnswered)
      missing.push({
        field: "allergies",
        label: "Alergias o intolerancias",
        impact: "Sin esto no puedo descartar alimentos peligrosos.",
        required: true,
        chips: [
          { label: "Ninguna", value: [] },
          { label: "Lactosa", value: ["lactosa"] },
          { label: "Gluten", value: ["gluten"] },
          { label: "Mariscos", value: ["mariscos"] },
        ],
        canAskClient: true,
      })
    if (!p.activity)
      missing.push({
        field: "activity",
        label: "Actividad diaria",
        impact: "La tomo como sedentaria.",
        required: false,
        chips: Object.entries(ACTIVITY_LABEL).map(([value, label]) => ({ label, value })),
        canAskClient: true,
      })
  }
  return { uses, missing }
}
