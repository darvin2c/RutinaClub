// Tipos locales iguales a docs/API.md (v1). Cuando exista `@easygym/shared/api-types` (tarea 01), se reemplazan por esos.

export type Role = "owner" | "admin" | "trainer" | "nutritionist" | "client"
export type OrgKind = "gym" | "trainer"
export type BrandTokens = {
  primary: string
  fill: string
  fillForeground: string
  fillHover: string
  soft: string
  softForeground: string
}
export type Brand = {
  color: string
  appTheme: "light" | "dark"
  logoUrl: string | null
  palette: BrandTokens
  paletteDark: BrandTokens
}
export type Org = {
  id: string
  name: string
  kind: OrgKind
  timezone: string
  staffSeesAllClients: boolean
  dailyPhotoLimit: number
  brand: Brand
}
export type Person = { id: string; name: string; email: string; phone: string | null; image: string | null }
export type ClientStatus = "active" | "inactive"

export type Membership = { org: Org; role: Role; clientStatus: ClientStatus | null }
export type Me = { user: Person; memberships: Membership[] }

export type OrgPatch = {
  name?: string
  timezone?: string
  staffSeesAllClients?: boolean
  dailyPhotoLimit?: number
  brandColor?: string
  appTheme?: "light" | "dark"
}

export type PublicInvitation = {
  id: string
  email: string
  role: Role
  status: "pending" | "accepted" | "expired" | "canceled"
  expiresAt: string
  org: { name: string; kind: OrgKind; brand: Brand }
}

export type Invitation = {
  id: string
  email: string
  role: Role
  status: string
  expiresAt: string
  invitedBy: { id: string; name: string }
}

export type TeamMember = { person: Person; role: Role; clientsCount: number }

export type StaffRef = { id: string; name: string; phone: string | null }
export type ClientRow = {
  person: Person
  status: ClientStatus
  endsAt: string | null
  membershipEndsAt: string | null
  trainer: StaffRef | null
  nutritionist: StaffRef | null
  routine: { id: string; name: string } | null
  diet: { id: string; name: string } | null
  compliance: { workout: number | null; diet: number | null }
  lastWorkoutAt: string | null
  lastFoodLogAt: string | null
}
export type Sex = "f" | "m" | "x"
export type ClientDetail = ClientRow & {
  goal: string | null
  heightCm: number | null
  birthDate: string | null
  sex: Sex | null
  notes: string | null
  latestCheckin: Checkin | null
}
export type ClientPatch = {
  status?: ClientStatus
  endsAt?: string | null
  membershipEndsAt?: string | null
  trainerId?: string | null
  nutritionistId?: string | null
  goal?: string | null
  heightCm?: number | null
  birthDate?: string | null
  sex?: Sex | null
  notes?: string | null
}
export type ClientFilter = "all" | "active" | "expiring" | "inactive"

export type AttentionKind = "no_workout" | "no_food_log" | "membership_expiring" | "checkin_pending"
export type Dashboard = {
  activeClientsThisMonth: number
  activeClientsPrevMonth: number
  pendingCheckins: number
  checkinsToday: number
  workoutCompliance: number | null
  dietCompliance: number | null
  attention: { client: { id: string; name: string }; kind: AttentionKind; detail: string; staffName: string | null }[]
  team: { trainers: number; nutritionists: number; pendingInvitations: number }
}
export type UsageMonth = { month: string; activeClients: number }

export const MUSCLES = [
  "pecho",
  "espalda",
  "hombros",
  "biceps",
  "triceps",
  "antebrazos",
  "abdomen",
  "gluteos",
  "cuadriceps",
  "isquiotibiales",
  "pantorrillas",
  "aductores",
  "cuerpo_completo",
  "cardio",
] as const
export const EQUIPMENT = [
  "barra",
  "mancuernas",
  "maquina",
  "polea",
  "peso_corporal",
  "kettlebell",
  "banda",
  "banco",
  "otro",
] as const
export const LEVELS = ["principiante", "intermedio", "avanzado"] as const
export type Muscle = (typeof MUSCLES)[number]
export type Equipment = (typeof EQUIPMENT)[number]
export type Level = (typeof LEVELS)[number]

export type Exercise = {
  id: string
  orgId: string | null
  name: string
  primaryMuscle: string
  secondaryMuscles: string[]
  equipment: string
  level: Level
  instructions: string[]
  tips: string[]
  mediaUrl: string | null
  source: string
  license: string
}
export type ExerciseInput = Omit<Exercise, "id" | "orgId" | "source" | "license">
export type ExerciseHistory = {
  record: { weightKg: number; reps: number; date: string } | null
  sessions: { date: string; sets: { weightKg: number; reps: number }[] }[]
}

export type RoutineExerciseInput = {
  exerciseId: string
  sets: number
  repsMin: number
  repsMax: number
  restSeconds: number
  targetWeightKg?: number | null
  notes?: string | null
}
export type RoutineInput = {
  name: string
  description?: string
  isTemplate: boolean
  days: { name: string; exercises: RoutineExerciseInput[] }[]
}
export type Routine = {
  id: string
  name: string
  description: string | null
  isTemplate: boolean
  clientId: string | null
  startDate: string | null
  createdBy: { id: string; name: string }
  days: {
    id: string
    name: string
    order: number
    exercises: {
      id: string
      order: number
      exercise: Exercise
      sets: number
      repsMin: number
      repsMax: number
      restSeconds: number
      targetWeightKg: number | null
      notes: string | null
    }[]
  }[]
}

export type Workout = {
  id: string
  clientId: string
  routineDayId: string
  dayName: string
  startedAt: string
  finishedAt: string | null
  sets: {
    id: string
    routineExerciseId: string
    exerciseId: string
    setNumber: number
    weightKg: number | null
    reps: number | null
    done: boolean
    previous: { weightKg: number | null; reps: number | null } | null
  }[]
}

export type ExchangeGroup = { key: string; name: string }
export type Food = {
  id: string
  orgId: string | null
  name: string
  group: string
  isDish: boolean
  per100g: { kcal: number; proteinG: number; carbsG: number; fatG: number; fiberG: number | null }
  portions: { label: string; grams: number }[]
  source: string
}
export type FoodInput = Pick<Food, "name" | "group" | "isDish" | "per100g" | "portions">
export type DietMealInput = { name: string; time: string; exchanges: Record<string, number>; exampleMenu?: string }
export type DietInput = {
  name: string
  isTemplate: boolean
  kcalTarget: number
  proteinG: number
  carbsG: number
  fatG: number
  notes?: string
  meals: DietMealInput[]
}
export type Diet = Omit<DietInput, "meals"> & {
  id: string
  clientId: string | null
  startDate: string | null
  meals: (DietMealInput & { id: string; order: number })[]
}

export type Macros = { kcal: number; proteinG: number; carbsG: number; fatG: number }
export type FoodLog = {
  id: string
  date: string
  mealName: string
  food: { id: string; name: string }
  grams: number
  macros: Macros
  source: "manual" | "photo"
  photoUrl: string | null
  createdAt: string
}
export type FoodLogDay = { date: string; entries: FoodLog[]; totals: Macros; targets: Macros | null }

export type Checkin = {
  id: string
  clientId: string
  date: string
  weightKg: number | null
  bodyFatPct: number | null
  measurements: Record<string, number>
  photoUrls: string[]
  note: string | null
  review: { comment: string; by: { id: string; name: string }; at: string } | null
}
export type Progress = {
  weight: { date: string; kg: number }[]
  measurements: ({ date: string } & Record<string, number | string>)[]
  records: { exercise: { id: string; name: string }; weightKg: number; reps: number; date: string }[]
  photos: { date: string; url: string; checkinId: string }[]
}

export type Message = { id: string; author: { id: string; name: string; role: Role }; body: string; createdAt: string }
export type Thread = { client: { id: string; name: string }; lastMessage: Message | null; unread: number }

export type ApiErrorBody = {
  error: { code: string; message: string; details?: unknown }
}
