import { sql } from "drizzle-orm"
import {
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core"
import { uuidv7 } from "uuidv7"

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => uuidv7())
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date())

// ── Better Auth ────────────────────────────────────────────────────────────

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  phone: text("phone"),
  /** Cuenta eliminada: los datos personales se borran y el historial queda anónimo. */
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_idx").on(t.userId)],
)

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("account_user_idx").on(t.userId)],
)

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

// ── Organizaciones y personas ─────────────────────────────────────────────

export const orgs = pgTable("orgs", {
  id: id(),
  name: text("name").notNull(),
  kind: text("kind", { enum: ["gym", "trainer"] }).notNull(),
  timezone: text("timezone").notNull().default("America/Lima"),
  staffSeesAllClients: boolean("staff_sees_all_clients").notNull().default(false),
  dailyPhotoLimit: integer("daily_photo_limit").notNull().default(6),
  brandColor: text("brand_color").notNull().default("#2563eb"),
  appTheme: text("app_theme", { enum: ["light", "dark"] })
    .notNull()
    .default("light"),
  logoKey: text("logo_key"),
  createdAt: createdAt(),
})

export const ROLES = ["owner", "admin", "trainer", "nutritionist", "client"] as const
export type Role = (typeof ROLES)[number]

export const memberships = pgTable(
  "memberships",
  {
    id: id(),
    orgId: text("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role", { enum: ROLES }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("memberships_org_user_uq").on(t.orgId, t.userId), index("memberships_user_idx").on(t.userId)],
)

/** Datos del cliente dentro de una organización (uno por membresía `client`). */
export const clients = pgTable(
  "clients",
  {
    orgId: text("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["active", "inactive"] })
      .notNull()
      .default("active"),
    endsAt: date("ends_at"),
    membershipEndsAt: date("membership_ends_at"),
    trainerId: text("trainer_id").references(() => user.id, { onDelete: "set null" }),
    nutritionistId: text("nutritionist_id").references(() => user.id, { onDelete: "set null" }),
    goal: text("goal"),
    heightCm: doublePrecision("height_cm"),
    birthDate: date("birth_date"),
    sex: text("sex", { enum: ["f", "m", "x"] }),
    notes: text("notes"),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.userId] }),
    index("clients_trainer_idx").on(t.orgId, t.trainerId),
    index("clients_nutritionist_idx").on(t.orgId, t.nutritionistId),
    index("clients_user_idx").on(t.userId),
  ],
)

export const invitations = pgTable(
  "invitations",
  {
    id: id(),
    orgId: text("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role", { enum: ROLES }).notNull(),
    status: text("status", { enum: ["pending", "accepted", "canceled"] })
      .notNull()
      .default("pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    invitedBy: text("invited_by")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("invitations_org_idx").on(t.orgId)],
)

/** Base del cobro: un cliente estuvo activo al menos un día de ese mes (`YYYY-MM`). */
export const clientActiveMonth = pgTable(
  "client_active_month",
  {
    orgId: text("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    clientUserId: text("client_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    month: text("month").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.clientUserId, t.month] })],
)

// ── Archivos ───────────────────────────────────────────────────────────────

export const files = pgTable("files", {
  key: text("key").primaryKey(),
  orgId: text("org_id")
    .notNull()
    .references(() => orgs.id, { onDelete: "cascade" }),
  /** Dueño de los datos (cliente) cuando el archivo es de un cliente; null si es de la organización. */
  clientId: text("client_id"),
  kind: text("kind", { enum: ["logo", "food_photo", "checkin_photo", "message_photo"] }).notNull(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  createdAt: createdAt(),
})

// ── Ejercicios y rutinas ──────────────────────────────────────────────────

/** Ángulos de cámara de las demostraciones 3D. */
export type Demo3dAngle = "front" | "side"
/** Lo que guarda la semilla: los videos se buscan por la clave del ejercicio y el ángulo. */
export type Demo3dSeed = { durationS: number; muscles: string[]; angles: Demo3dAngle[] }

export const exercises = pgTable(
  "exercises",
  {
    id: id(),
    orgId: text("org_id").references(() => orgs.id, { onDelete: "cascade" }),
    key: text("key"),
    name: text("name").notNull(),
    primaryMuscle: text("primary_muscle").notNull(),
    secondaryMuscles: jsonb("secondary_muscles").$type<string[]>().notNull().default([]),
    equipment: text("equipment").notNull(),
    level: text("level", { enum: ["principiante", "intermedio", "avanzado"] }).notNull(),
    instructions: jsonb("instructions").$type<string[]>().notNull().default([]),
    tips: jsonb("tips").$type<string[]>().notNull().default([]),
    mediaUrl: text("media_url"),
    /** Demostración 3D en video (archivos en `seed/data/3d/<key>/`), solo en la biblioteca global. */
    demo3d: jsonb("demo3d").$type<Demo3dSeed>(),
    source: text("source").notNull().default("Rutina Club"),
    license: text("license").notNull().default("propio"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("exercises_org_idx").on(t.orgId),
    uniqueIndex("exercises_global_key_uq").on(t.key).where(sql`${t.orgId} is null`),
  ],
)

export const routines = pgTable(
  "routines",
  {
    id: id(),
    orgId: text("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    isTemplate: boolean("is_template").notNull().default(false),
    clientId: text("client_id").references(() => user.id, { onDelete: "cascade" }),
    startDate: date("start_date"),
    /** Para copias de cliente: la vigente (una por cliente y organización). */
    active: boolean("active").notNull().default(true),
    sourceId: text("source_id"),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("routines_org_idx").on(t.orgId), index("routines_client_idx").on(t.orgId, t.clientId)],
)

export const routineDays = pgTable(
  "routine_days",
  {
    id: id(),
    routineId: text("routine_id")
      .notNull()
      .references(() => routines.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    order: integer("order").notNull(),
  },
  (t) => [index("routine_days_routine_idx").on(t.routineId)],
)

export const routineExercises = pgTable(
  "routine_exercises",
  {
    id: id(),
    dayId: text("day_id")
      .notNull()
      .references(() => routineDays.id, { onDelete: "cascade" }),
    exerciseId: text("exercise_id")
      .notNull()
      .references(() => exercises.id),
    order: integer("order").notNull(),
    sets: integer("sets").notNull(),
    repsMin: integer("reps_min").notNull(),
    repsMax: integer("reps_max").notNull(),
    restSeconds: integer("rest_seconds").notNull(),
    targetWeightKg: doublePrecision("target_weight_kg"),
    notes: text("notes"),
  },
  (t) => [index("routine_exercises_day_idx").on(t.dayId)],
)

/** Sesión de entrenamiento. Guarda copia del día y de los ejercicios para que el historial no dependa de la rutina. */
export const workouts = pgTable(
  "workouts",
  {
    id: id(),
    orgId: text("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    clientId: text("client_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    routineId: text("routine_id"),
    routineDayId: text("routine_day_id").notNull(),
    dayName: text("day_name").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("workouts_client_idx").on(t.orgId, t.clientId, t.startedAt)],
)

export const workoutSets = pgTable(
  "workout_sets",
  {
    id: id(),
    workoutId: text("workout_id")
      .notNull()
      .references(() => workouts.id, { onDelete: "cascade" }),
    routineExerciseId: text("routine_exercise_id").notNull(),
    exerciseId: text("exercise_id")
      .notNull()
      .references(() => exercises.id),
    exerciseOrder: integer("exercise_order").notNull().default(0),
    setNumber: integer("set_number").notNull(),
    weightKg: doublePrecision("weight_kg"),
    reps: integer("reps"),
    done: boolean("done").notNull().default(false),
  },
  (t) => [
    uniqueIndex("workout_sets_uq").on(t.workoutId, t.routineExerciseId, t.setNumber),
    index("workout_sets_exercise_idx").on(t.exerciseId),
  ],
)

// ── Alimentos y dietas ────────────────────────────────────────────────────

export type Portion = { label: string; grams: number }

export const exchangeGroups = pgTable("exchange_groups", {
  key: text("key").primaryKey(),
  name: text("name").notNull(),
  kcal: doublePrecision("kcal"),
  proteinG: doublePrecision("protein_g"),
  carbsG: doublePrecision("carbs_g"),
  fatG: doublePrecision("fat_g"),
  order: integer("order").notNull().default(0),
})

export const foods = pgTable(
  "foods",
  {
    id: id(),
    orgId: text("org_id").references(() => orgs.id, { onDelete: "cascade" }),
    key: text("key"),
    name: text("name").notNull(),
    group: text("group").notNull(),
    isDish: boolean("is_dish").notNull().default(false),
    kcal: doublePrecision("kcal").notNull(),
    proteinG: doublePrecision("protein_g").notNull(),
    carbsG: doublePrecision("carbs_g").notNull(),
    fatG: doublePrecision("fat_g").notNull(),
    fiberG: doublePrecision("fiber_g"),
    portions: jsonb("portions").$type<Portion[]>().notNull().default([]),
    source: text("source").notNull(),
    /** Posición en el catálogo del clasificador de fotos (null: no está). */
    catalogRank: integer("catalog_rank"),
    createdAt: createdAt(),
  },
  (t) => [
    index("foods_org_idx").on(t.orgId),
    uniqueIndex("foods_global_key_uq").on(t.key).where(sql`${t.orgId} is null`),
  ],
)

export const diets = pgTable(
  "diets",
  {
    id: id(),
    orgId: text("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    isTemplate: boolean("is_template").notNull().default(false),
    clientId: text("client_id").references(() => user.id, { onDelete: "cascade" }),
    startDate: date("start_date"),
    active: boolean("active").notNull().default(true),
    sourceId: text("source_id"),
    kcalTarget: doublePrecision("kcal_target").notNull(),
    proteinG: doublePrecision("protein_g").notNull(),
    carbsG: doublePrecision("carbs_g").notNull(),
    fatG: doublePrecision("fat_g").notNull(),
    notes: text("notes"),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("diets_org_idx").on(t.orgId), index("diets_client_idx").on(t.orgId, t.clientId)],
)

export const dietMeals = pgTable(
  "diet_meals",
  {
    id: id(),
    dietId: text("diet_id")
      .notNull()
      .references(() => diets.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    time: text("time").notNull(),
    exchanges: jsonb("exchanges").$type<Record<string, number>>().notNull().default({}),
    exampleMenu: text("example_menu"),
    order: integer("order").notNull(),
  },
  (t) => [index("diet_meals_diet_idx").on(t.dietId)],
)

export const foodLogs = pgTable(
  "food_logs",
  {
    id: id(),
    orgId: text("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    clientId: text("client_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    mealName: text("meal_name").notNull(),
    foodId: text("food_id")
      .notNull()
      .references(() => foods.id),
    foodName: text("food_name").notNull(),
    grams: doublePrecision("grams").notNull(),
    kcal: doublePrecision("kcal").notNull(),
    proteinG: doublePrecision("protein_g").notNull(),
    carbsG: doublePrecision("carbs_g").notNull(),
    fatG: doublePrecision("fat_g").notNull(),
    source: text("source", { enum: ["manual", "photo"] })
      .notNull()
      .default("manual"),
    photoKey: text("photo_key"),
    createdAt: createdAt(),
  },
  (t) => [index("food_logs_client_date_idx").on(t.orgId, t.clientId, t.date)],
)

export const foodPhotos = pgTable(
  "food_photos",
  {
    id: id(),
    orgId: text("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    clientId: text("client_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    imageKey: text("image_key").notNull(),
    mealName: text("meal_name"),
    provider: text("provider", { enum: ["jev", "simulado"] }).notNull(),
    result: jsonb("result").$type<Record<string, unknown>>().notNull(),
    foodLogId: text("food_log_id"),
    createdAt: createdAt(),
  },
  (t) => [index("food_photos_client_date_idx").on(t.orgId, t.clientId, t.date)],
)

// ── Seguimiento y mensajes ────────────────────────────────────────────────

export const checkins = pgTable(
  "checkins",
  {
    id: id(),
    orgId: text("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    clientId: text("client_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    weightKg: doublePrecision("weight_kg"),
    bodyFatPct: doublePrecision("body_fat_pct"),
    measurements: jsonb("measurements").$type<Record<string, number>>().notNull().default({}),
    photoKeys: jsonb("photo_keys").$type<string[]>().notNull().default([]),
    note: text("note"),
    reviewComment: text("review_comment"),
    reviewedBy: text("reviewed_by").references(() => user.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("checkins_client_idx").on(t.orgId, t.clientId, t.date)],
)

export const messages = pgTable(
  "messages",
  {
    id: id(),
    orgId: text("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    clientId: text("client_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    /** Fotos del mensaje (claves de `files`, tipo `message_photo`). */
    photoKeys: jsonb("photo_keys").$type<string[]>().notNull().default([]),
    createdAt: createdAt(),
  },
  (t) => [index("messages_thread_idx").on(t.orgId, t.clientId, t.createdAt)],
)

export const threadReads = pgTable(
  "thread_reads",
  {
    orgId: text("org_id")
      .notNull()
      .references(() => orgs.id, { onDelete: "cascade" }),
    clientId: text("client_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    lastReadAt: timestamp("last_read_at", { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.clientId, t.userId] })],
)

// ── Notificaciones ─────────────────────────────────────────────────────────

/** Dispositivos con token de FCM para push. Un token pertenece a una sola persona. */
export const devices = pgTable(
  "devices",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    platform: text("platform", { enum: ["android", "ios", "web"] }).notNull(),
    createdAt: createdAt(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("devices_user_idx").on(t.userId)],
)

export type NotificationPrefsData = {
  /** Push al teléfono; apagado: solo la bandeja. */
  push: boolean
  messages: boolean
  /** Check-in revisado (cliente) o nuevo check-in (equipo). */
  checkins: boolean
  /** Rutina o dieta asignada o cambiada. */
  plan: boolean
  membership: boolean
  workoutReminder: { enabled: boolean; time: string }
  mealReminder: { enabled: boolean; time: string }
  weeklyCheckin: { enabled: boolean; weekday: number; time: string }
}

/** Preferencias de notificación por persona (sin fila: las de fábrica). */
export const notificationPrefs = pgTable("notification_prefs", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  prefs: jsonb("prefs").$type<NotificationPrefsData>().notNull(),
  updatedAt: updatedAt(),
})

export const NOTIFICATION_KINDS = [
  "message",
  "checkin_reviewed",
  "checkin_submitted",
  "routine_assigned",
  "routine_changed",
  "diet_assigned",
  "diet_changed",
  "workout_reminder",
  "meal_reminder",
  "checkin_reminder",
  "membership_expiring",
] as const
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number]

/** Bandeja de notificaciones (panel y app). Lo mismo que se manda por push. */
export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    orgId: text("org_id").references(() => orgs.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: NOTIFICATION_KINDS }).notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    /** Para abrir la pantalla correspondiente: `{ clientId, routineId, checkinId, … }`. */
    data: jsonb("data").$type<Record<string, string>>().notNull().default({}),
    /** Evita repetir un recordatorio (p. ej. `workout:<org>:<user>:<día>`). */
    dedupeKey: text("dedupe_key").unique(),
    pushedAt: timestamp("pushed_at", { withTimezone: true }),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.createdAt)],
)
