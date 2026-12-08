// Tipos del contrato (docs/API.md): vienen de @easygym/shared. Aquí solo alias y listas que usa el panel.
import type {
  ApiError,
  BillingUsage,
  BrandTokensOut,
  ClientsQuery,
  Equipment,
  ExerciseLevel,
  MeResponse,
  Muscle,
  RoutineInput,
} from "@easygym/shared/api-types"

export type * from "@easygym/shared/api-types"

export type Me = Omit<MeResponse, "user"> & { user: MeResponse["user"] & { emailVerified?: boolean } }
export type BrandTokens = BrandTokensOut
export type ApiErrorBody = ApiError
export type ClientFilter = NonNullable<ClientsQuery["status"]>
export type UsageMonth = BillingUsage[number]
export type Sex = "f" | "m" | "x"
export type Level = ExerciseLevel
export type RoutineExerciseInput = RoutineInput["days"][number]["exercises"][number]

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
] as const satisfies readonly Muscle[]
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
] as const satisfies readonly Equipment[]
export const LEVELS = ["principiante", "intermedio", "avanzado"] as const satisfies readonly Level[]

// ── Contrato nuevo (docs/API.md de la tarea 06) ─────────────────────────────
// Aquí hasta que @easygym/shared los traiga; con los mismos nombres, así se borran sin tocar el resto.

export type PersonRefLite = { id: string; name: string }
export type Demo3dAngle = {
  name: "front" | "side"
  videoUrl: string
  verticalVideoUrl: string | null
  maskUrl: string | null
  posterUrl: string
}
/** Demostración con avatar 3D: videos en bucle por vista (frente, lado), con póster. */
export type Demo3d = { durationS: number; muscles: string[]; angles: Demo3dAngle[] }
export type ExerciseWithDemo = import("@easygym/shared/api-types").Exercise & { demo3d?: Demo3d | null }

export type ChatMessage = import("@easygym/shared/api-types").Message & {
  /** Puede venir vacío si el mensaje solo trae fotos. */
  photoUrls?: string[]
  /** Quienes (aparte del autor) ya lo leyeron. */
  readBy?: PersonRefLite[]
}
/** Evento `read` del stream: `person` leyó el hilo hasta `lastReadAt`. */
export type ThreadRead = { person: PersonRefLite; lastReadAt: string }

export type NotificationKind =
  | "message"
  | "checkin_reviewed"
  | "checkin_submitted"
  | "routine_assigned"
  | "routine_changed"
  | "diet_assigned"
  | "diet_changed"
  | "workout_reminder"
  | "meal_reminder"
  | "checkin_reminder"
  | "membership_expiring"
export type AppNotification = {
  id: string
  kind: NotificationKind
  title: string
  body: string
  /** Para abrir la pantalla: `clientId`, `checkinId`, `routineId`, `dietId`… */
  data: Record<string, string>
  org: { id: string; name: string } | null
  createdAt: string
  readAt: string | null
}
export type NotificationPage = { items: AppNotification[]; unreadCount: number; nextCursor: string | null }
