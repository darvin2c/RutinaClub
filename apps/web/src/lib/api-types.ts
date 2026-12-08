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

export type Me = MeResponse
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

// Nombres del panel para tipos del contrato.
export type ChatMessage = import("@easygym/shared/api-types").Message
export type ExerciseWithDemo = import("@easygym/shared/api-types").Exercise
export type Demo3dAngle = import("@easygym/shared/api-types").Demo3dAngleOut
