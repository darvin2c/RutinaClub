import { hashPassword } from "better-auth/crypto"
import { and, eq, ilike, inArray, isNull, or } from "drizzle-orm"
import { uuidv7 } from "uuidv7"
import type { Db } from "../src/client"
import { addDays, DEFAULT_TZ, isoInZone, monthInZone, startOfDayInZone, todayInZone } from "../src/dates"
import {
  account,
  checkins,
  clientActiveMonth,
  clientAssignments,
  clientProfiles,
  clients,
  clientUseDays,
  dietMeals,
  diets,
  exercises,
  foodLogs,
  foods,
  memberships,
  messages,
  orgs,
  proProfiles,
  proposals,
  type Role,
  routineDays,
  routineExercises,
  routines,
  user,
  workoutSets,
  workouts,
} from "../src/schema"

export const DEMO_PASSWORD = "demo1234"

/** Números pseudoaleatorios repetibles (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type PersonSeed = { email: string; name: string; phone?: string }

const STAFF: Record<string, PersonSeed> = {
  owner: { email: "dueno@demo.pe", name: "Martín Salazar", phone: "+51987654321" },
  diego: { email: "diego@demo.pe", name: "Diego Ramos", phone: "+51912345678" },
  karla: { email: "karla@demo.pe", name: "Karla Mendoza", phone: "+51998877665" },
  nutri: { email: "nutri@demo.pe", name: "Valeria Torres", phone: "+51955443322" },
  // Independiente, solo en el catálogo (sin gym).
  rocio: { email: "rocio@demo.pe", name: "Rocío Paredes", phone: "+51944556677" },
}

type ClientPlan = {
  person: PersonSeed
  trainer: "diego" | "karla"
  nutri: boolean
  routine: "full" | "torso" | "ppl"
  diet: "deficit" | "mantenimiento" | "volumen"
  goal: string
  sex: "f" | "m"
  heightCm: number
  birthDate: string
  startWeight: number
  weeklyDelta: number
  /** Días desde el último entrenamiento (para "Necesitan atención"). */
  stopTrainingDaysAgo?: number
  stopLoggingDaysAgo?: number
  membershipEndsInDays?: number
  inactiveSinceDaysAgo?: number
  strength: number
}

const CLIENTS: ClientPlan[] = [
  {
    person: { email: "lucia@demo.pe", name: "Lucía Fernández", phone: "+51911222333" },
    trainer: "karla",
    nutri: true,
    routine: "torso",
    diet: "deficit",
    goal: "Bajar 5 kg y ganar fuerza",
    sex: "f",
    heightCm: 162,
    birthDate: "1995-04-12",
    startWeight: 68.4,
    weeklyDelta: -0.45,
    strength: 0.7,
  },
  {
    person: { email: "carlos@demo.pe", name: "Carlos Huamán" },
    trainer: "diego",
    nutri: true,
    routine: "ppl",
    diet: "volumen",
    goal: "Ganar masa muscular",
    sex: "m",
    heightCm: 175,
    birthDate: "1998-09-03",
    startWeight: 72.0,
    weeklyDelta: 0.3,
    strength: 1.1,
  },
  {
    person: { email: "ana@demo.pe", name: "Ana Paredes" },
    trainer: "karla",
    nutri: true,
    routine: "full",
    diet: "mantenimiento",
    goal: "Tonificar y tener más energía",
    sex: "f",
    heightCm: 158,
    birthDate: "1990-01-25",
    startWeight: 57.5,
    weeklyDelta: -0.1,
    strength: 0.6,
    stopLoggingDaysAgo: 6,
  },
  {
    person: { email: "jorge@demo.pe", name: "Jorge Vásquez" },
    trainer: "diego",
    nutri: true,
    routine: "torso",
    diet: "deficit",
    goal: "Bajar la panza",
    sex: "m",
    heightCm: 170,
    birthDate: "1985-07-19",
    startWeight: 91.2,
    weeklyDelta: -0.7,
    strength: 0.95,
    stopTrainingDaysAgo: 9,
  },
  {
    person: { email: "milagros@demo.pe", name: "Milagros Chávez" },
    trainer: "karla",
    nutri: false,
    routine: "full",
    diet: "deficit",
    goal: "Prepararme para mi matrimonio",
    sex: "f",
    heightCm: 165,
    birthDate: "1993-11-02",
    startWeight: 64.0,
    weeklyDelta: -0.35,
    strength: 0.65,
    membershipEndsInDays: 4,
  },
  {
    person: { email: "renzo@demo.pe", name: "Renzo Castillo" },
    trainer: "diego",
    nutri: true,
    routine: "ppl",
    diet: "volumen",
    goal: "Subir mi press de banca",
    sex: "m",
    heightCm: 180,
    birthDate: "2000-02-14",
    startWeight: 78.5,
    weeklyDelta: 0.2,
    strength: 1.25,
  },
  {
    person: { email: "sofia@demo.pe", name: "Sofía Rojas" },
    trainer: "karla",
    nutri: true,
    routine: "full",
    diet: "mantenimiento",
    goal: "Mejorar postura y resistencia",
    sex: "f",
    heightCm: 167,
    birthDate: "1997-06-30",
    startWeight: 60.2,
    weeklyDelta: 0,
    strength: 0.7,
  },
  {
    person: { email: "piero@demo.pe", name: "Piero Gutiérrez" },
    trainer: "diego",
    nutri: false,
    routine: "full",
    diet: "mantenimiento",
    goal: "Volver a entrenar",
    sex: "m",
    heightCm: 172,
    birthDate: "1988-03-08",
    startWeight: 84.0,
    weeklyDelta: -0.2,
    strength: 0.9,
    stopTrainingDaysAgo: 12,
    stopLoggingDaysAgo: 12,
    inactiveSinceDaysAgo: 10,
  },
]

// ── Plantillas ──────────────────────────────────────────────────────────────

type ExRef = {
  keys: string[]
  muscle: string
  name?: string
  sets: number
  reps: [number, number]
  rest: number
  base: number
}
const E = (
  keys: string[],
  muscle: string,
  sets: number,
  reps: [number, number],
  rest: number,
  base: number,
): ExRef => ({
  keys,
  muscle,
  sets,
  reps,
  rest,
  base,
})

const ROUTINES: Record<
  ClientPlan["routine"],
  { name: string; description: string; days: { name: string; ex: ExRef[] }[] }
> = {
  full: {
    name: "Cuerpo completo 3 días",
    description: "Para empezar o volver: tres días por semana, todo el cuerpo.",
    days: [
      {
        name: "Día A",
        ex: [
          E(["sentadilla-con-barra", "sentadilla-goblet"], "cuadriceps", 3, [10, 12], 90, 30),
          E(
            [
              "press-inclinado-con-mancuernas",
              "press-inclinado-mancuernas",
              "press-de-banca-plano-con-barra",
              "press-de-banca-plano",
            ],
            "pecho",
            3,
            [10, 12],
            90,
            10,
          ),
          E(["jalon-al-pecho"], "espalda", 3, [10, 12], 90, 35),
          E(["plancha"], "abdomen", 3, [30, 45], 60, 0),
        ],
      },
      {
        name: "Día B",
        ex: [
          E(["peso-muerto-rumano"], "isquiotibiales", 3, [10, 12], 90, 30),
          E(["press-de-hombros-con-mancuernas-sentado", "press-militar-mancuernas"], "hombros", 3, [10, 12], 90, 8),
          E(["remo-con-barra-inclinado", "remo-con-barra", "remo-con-mancuerna"], "espalda", 3, [10, 12], 90, 25),
          E(["crunch-polea-alta", "crunch-en-polea"], "abdomen", 3, [12, 15], 60, 15),
        ],
      },
      {
        name: "Día C",
        ex: [
          E(["prensa-de-piernas"], "cuadriceps", 3, [12, 15], 90, 80),
          E(
            ["cruce-de-poleas-alto", "aperturas-en-maquina-peck-deck", "aperturas-en-polea"],
            "pecho",
            3,
            [12, 15],
            60,
            8,
          ),
          E(["curl-martillo"], "biceps", 3, [10, 12], 60, 7),
          E(["extension-triceps-polea-cuerda", "extension-triceps-polea"], "triceps", 3, [10, 12], 60, 15),
        ],
      },
    ],
  },
  torso: {
    name: "Torso / Pierna 4 días",
    description: "Cuatro días alternando torso y pierna.",
    days: [
      {
        name: "Torso 1",
        ex: [
          E(["press-de-banca-plano-con-barra", "press-de-banca-plano"], "pecho", 4, [6, 8], 120, 40),
          E(["remo-con-barra-inclinado", "remo-con-barra"], "espalda", 4, [8, 10], 120, 40),
          E(["press-de-hombros-con-mancuernas-sentado", "press-militar-mancuernas"], "hombros", 3, [8, 10], 90, 12),
          E(["curl-biceps-barra", "curl-con-barra"], "biceps", 3, [10, 12], 60, 20),
        ],
      },
      {
        name: "Pierna 1",
        ex: [
          E(["sentadilla-con-barra"], "cuadriceps", 4, [6, 8], 150, 50),
          E(["peso-muerto-rumano"], "isquiotibiales", 3, [8, 10], 120, 45),
          E(["elevacion-de-talones-de-pie-en-maquina", "pantorrilla-de-pie"], "pantorrillas", 4, [12, 15], 60, 40),
        ],
      },
      {
        name: "Torso 2",
        ex: [
          E(["press-inclinado-con-mancuernas", "press-inclinado-mancuernas"], "pecho", 3, [8, 10], 90, 16),
          E(["jalon-al-pecho"], "espalda", 3, [8, 10], 90, 45),
          E(["elevaciones-laterales-con-mancuernas", "elevaciones-laterales"], "hombros", 3, [12, 15], 60, 6),
          E(["extension-triceps-polea-cuerda", "extension-triceps-polea"], "triceps", 3, [10, 12], 60, 20),
        ],
      },
      {
        name: "Pierna 2",
        ex: [
          E(["hip-thrust-con-barra", "hip-thrust"], "gluteos", 4, [8, 10], 120, 50),
          E(["prensa-de-piernas"], "cuadriceps", 3, [10, 12], 90, 100),
          E(["plancha"], "abdomen", 3, [40, 60], 60, 0),
        ],
      },
    ],
  },
  ppl: {
    name: "Empuje / Jalón / Pierna",
    description: "Hipertrofia en tres días: empuje, jalón y pierna.",
    days: [
      {
        name: "Empuje",
        ex: [
          E(["press-de-banca-plano-con-barra", "press-de-banca-plano"], "pecho", 4, [6, 10], 120, 50),
          E(["press-inclinado-con-mancuernas", "press-inclinado-mancuernas"], "pecho", 3, [8, 12], 90, 20),
          E(["press-de-hombros-con-mancuernas-sentado", "press-militar-mancuernas"], "hombros", 3, [8, 10], 90, 16),
          E(["extension-triceps-polea-cuerda", "extension-triceps-polea"], "triceps", 3, [10, 12], 60, 25),
        ],
      },
      {
        name: "Jalón",
        ex: [
          E(["dominadas", "jalon-al-pecho"], "espalda", 4, [6, 10], 120, 0),
          E(["remo-con-barra-inclinado", "remo-con-barra"], "espalda", 4, [8, 10], 120, 50),
          E(["curl-biceps-barra", "curl-con-barra"], "biceps", 3, [8, 12], 60, 25),
          E(["curl-martillo"], "biceps", 3, [10, 12], 60, 12),
        ],
      },
      {
        name: "Pierna",
        ex: [
          E(["sentadilla-con-barra"], "cuadriceps", 4, [6, 8], 150, 70),
          E(["peso-muerto-rumano"], "isquiotibiales", 3, [8, 10], 120, 60),
          E(["prensa-de-piernas"], "cuadriceps", 3, [10, 12], 90, 140),
          E(["elevacion-de-talones-de-pie-en-maquina", "pantorrilla-de-pie"], "pantorrillas", 4, [12, 15], 60, 60),
        ],
      },
    ],
  },
}

type MealSeed = { name: string; time: string; exchanges: Record<string, number>; exampleMenu: string }
const DIETS: Record<
  ClientPlan["diet"],
  { name: string; kcal: number; p: number; c: number; f: number; notes: string; meals: MealSeed[] }
> = {
  deficit: {
    name: "Déficit 1600 kcal",
    kcal: 1600,
    p: 110,
    c: 170,
    f: 50,
    notes: "Toma 2 litros de agua al día. Evita gaseosas y frituras.",
    meals: [
      {
        name: "Desayuno",
        time: "07:30",
        exchanges: { cereales: 1, lacteos: 1, huevos: 1, frutas: 1 },
        exampleMenu: "Avena con leche, 1 huevo sancochado y papaya.",
      },
      {
        name: "Almuerzo",
        time: "13:00",
        exchanges: { cereales: 2, carnes: 2, verduras: 2, grasas: 1 },
        exampleMenu: "Pechuga a la plancha, 1 taza de arroz y ensalada con palta.",
      },
      {
        name: "Media tarde",
        time: "16:30",
        exchanges: { frutas: 1, lacteos: 1 },
        exampleMenu: "Yogur natural y manzana.",
      },
      {
        name: "Cena",
        time: "20:00",
        exchanges: { cereales: 1, pescados: 1, verduras: 2 },
        exampleMenu: "Atún con brócoli y 1 papa sancochada.",
      },
    ],
  },
  mantenimiento: {
    name: "Mantenimiento 2000 kcal",
    kcal: 2000,
    p: 120,
    c: 230,
    f: 65,
    notes: "Reparte bien las comidas. Fruta en vez de dulces.",
    meals: [
      {
        name: "Desayuno",
        time: "07:30",
        exchanges: { cereales: 2, lacteos: 1, huevos: 1, frutas: 1 },
        exampleMenu: "Pan con huevo, leche y plátano.",
      },
      { name: "Media mañana", time: "10:30", exchanges: { frutas: 1 }, exampleMenu: "Una manzana." },
      {
        name: "Almuerzo",
        time: "13:00",
        exchanges: { cereales: 3, carnes: 2, verduras: 2, grasas: 1 },
        exampleMenu: "Lomo saltado con arroz y ensalada.",
      },
      {
        name: "Cena",
        time: "20:00",
        exchanges: { cereales: 2, carnes: 1, verduras: 1 },
        exampleMenu: "Tallarín saltado de pollo.",
      },
    ],
  },
  volumen: {
    name: "Volumen 2600 kcal",
    kcal: 2600,
    p: 150,
    c: 320,
    f: 80,
    notes: "No te saltes comidas. Agrega un batido después de entrenar.",
    meals: [
      {
        name: "Desayuno",
        time: "07:00",
        exchanges: { cereales: 3, lacteos: 1, huevos: 2, frutas: 1 },
        exampleMenu: "Avena con plátano, 2 huevos y pan.",
      },
      { name: "Media mañana", time: "10:30", exchanges: { cereales: 1, lacteos: 1 }, exampleMenu: "Yogur con avena." },
      {
        name: "Almuerzo",
        time: "13:00",
        exchanges: { cereales: 4, carnes: 3, verduras: 2, grasas: 1 },
        exampleMenu: "Arroz con pollo y ensalada con palta.",
      },
      { name: "Media tarde", time: "17:00", exchanges: { frutas: 1, lacteos: 1 }, exampleMenu: "Batido de plátano." },
      {
        name: "Cena",
        time: "20:30",
        exchanges: { cereales: 2, carnes: 2, verduras: 1 },
        exampleMenu: "Seco de res con frejoles.",
      },
    ],
  },
}

/** Comidas típicas por momento del día: claves preferidas y, si no existen, búsqueda por nombre. */
const MENU: Record<string, { key: string; alt: string; name: string; grams: number }[][]> = {
  Desayuno: [
    [
      { key: "avena-hojuela-cruda", alt: "avena-hojuela", name: "avena", grams: 40 },
      { key: "leche-evaporada-entera", alt: "leche-evaporada", name: "leche", grams: 120 },
      { key: "platano-de-seda", alt: "platano-de-seda", name: "plátano", grams: 120 },
    ],
    [
      { key: "pan-frances-fortificado-con-hierro", alt: "pan-frances", name: "pan", grams: 70 },
      { key: "huevo-de-gallina-entero-sancochado-en-agua", alt: "huevo-entero", name: "huevo", grams: 100 },
      { key: "papaya", alt: "papaya", name: "papaya", grams: 140 },
    ],
    [
      { key: "pan-frances-fortificado-con-hierro", alt: "pan-frances", name: "pan", grams: 35 },
      { key: "queso-fresco-de-vaca", alt: "queso-fresco", name: "queso", grams: 30 },
      { key: "yogurt-natural-de-leche-descremada", alt: "yogurt-natural", name: "yogur", grams: 200 },
    ],
  ],
  "Media mañana": [
    [{ key: "manzana-delicia-roja-con-cascara", alt: "manzana", name: "manzana", grams: 150 }],
    [{ key: "platano-de-seda", alt: "platano-de-seda", name: "plátano", grams: 120 }],
  ],
  Almuerzo: [
    [{ key: "lomo-saltado-con-arroz", alt: "lomo-saltado", name: "lomo saltado", grams: 350 }],
    [{ key: "arroz-con-pollo", alt: "arroz-con-pollo", name: "arroz con pollo", grams: 380 }],
    [{ key: "aji-de-gallina-con-arroz", alt: "aji-de-gallina", name: "ají de gallina", grams: 330 }],
    [
      { key: "pollo-pechuga-de-sin-piel-sancochada-sin-sal", alt: "pechuga-pollo-plancha", name: "pollo", grams: 120 },
      { key: "arroz-pilado-o-pulido-cocido", alt: "arroz-blanco-cocido", name: "arroz", grams: 160 },
      { key: "ensalada-de-lechuga", alt: "ensalada-de-lechuga-tomate", name: "ensalada", grams: 100 },
    ],
    [{ key: "seco-de-res-con-menestra-y-arroz", alt: "seco-de-res-con-frejoles", name: "seco", grams: 400 }],
    [{ key: "cebiche-de-pescado", alt: "ceviche-de-pescado", name: "ceviche", grams: 300 }],
  ],
  "Media tarde": [
    [{ key: "yogurt-natural-de-leche-descremada", alt: "yogurt-natural", name: "yogur", grams: 200 }],
    [{ key: "manzana-delicia-roja-con-cascara", alt: "manzana", name: "manzana", grams: 150 }],
  ],
  Cena: [
    [
      { key: "pescado-atun-enlatado-en-agua", alt: "atun-en-agua", name: "atún", grams: 120 },
      { key: "brocoli", alt: "brocoli-cocido", name: "brócoli", grams: 150 },
      { key: "papa-blanca", alt: "papa-blanca-sancochada", name: "papa", grams: 150 },
    ],
    [{ key: "tallarines-saltado", alt: "tallarin-saltado", name: "tallarín saltado", grams: 350 }],
    [
      { key: "pescado-bonito-fresco-musculo-claro", alt: "bonito-fresco", name: "bonito", grams: 120 },
      { key: "camote-amarillo-sin-cascara", alt: "camote-sancochado", name: "camote", grams: 150 },
    ],
    [{ key: "arroz-chaufa-de-pollo", alt: "arroz-chaufa", name: "chaufa", grams: 300 }],
  ],
}

const MESSAGES: ["client" | "staff", string][][] = [
  [
    ["staff", "Hola, ¿cómo te sentiste con la rutina esta semana?"],
    ["client", "Bien, pero la sentadilla me cuesta. ¿Le bajo peso?"],
    ["staff", "Sí, baja 5 kg y cuida la técnica. La próxima semana subimos."],
  ],
  [
    ["client", "¿Puedo cambiar el arroz por camote en el almuerzo?"],
    ["staff", "Claro, 1 taza de arroz equivale a 1 camote mediano."],
  ],
  [["staff", "¡Buen avance! Ya bajaste más de 1 kg este mes."]],
]

// ── Utilidades ──────────────────────────────────────────────────────────────

const round1 = (n: number) => Math.round(n * 10) / 10

async function createUser(db: Db, p: PersonSeed, passwordHash: string): Promise<string> {
  const id = uuidv7()
  await db.insert(user).values({ id, name: p.name, email: p.email, emailVerified: true, phone: p.phone ?? null })
  await db
    .insert(account)
    .values({ id: uuidv7(), accountId: id, providerId: "credential", userId: id, password: passwordHash })
  return id
}

async function findExercise(db: Db, ref: ExRef): Promise<string> {
  const byKey = await db
    .select({ id: exercises.id, key: exercises.key })
    .from(exercises)
    .where(and(isNull(exercises.orgId), inArray(exercises.key, ref.keys)))
  for (const k of ref.keys) {
    const hit = byKey.find((r) => r.key === k)
    if (hit) return hit.id
  }
  const [byMuscle] = await db
    .select({ id: exercises.id })
    .from(exercises)
    .where(and(isNull(exercises.orgId), eq(exercises.primaryMuscle, ref.muscle)))
    .limit(1)
  if (byMuscle) return byMuscle.id
  const [any] = await db.select({ id: exercises.id }).from(exercises).where(isNull(exercises.orgId)).limit(1)
  if (!any) throw new Error("No hay ejercicios sembrados: corre primero el seed del catálogo.")
  return any.id
}

type FoodRow = typeof foods.$inferSelect
async function findFood(db: Db, keys: string[], name: string): Promise<FoodRow> {
  const byKey = await db
    .select()
    .from(foods)
    .where(and(isNull(foods.orgId), inArray(foods.key, keys)))
  for (const k of keys) {
    const hit = byKey.find((f) => f.key === k)
    if (hit) return hit
  }
  const [byName] = await db
    .select()
    .from(foods)
    .where(and(isNull(foods.orgId), ilike(foods.name, `%${name}%`)))
    .limit(1)
  if (byName) return byName
  const [any] = await db.select().from(foods).where(isNull(foods.orgId)).limit(1)
  if (!any) throw new Error("No hay alimentos sembrados: corre primero el seed del catálogo.")
  return any
}

async function addMember(db: Db, orgId: string, userId: string, role: Role) {
  const disciplines =
    role === "trainer"
      ? ["training" as const]
      : role === "nutritionist"
        ? ["nutrition" as const]
        : role === "owner" || role === "admin"
          ? ["training" as const, "nutrition" as const]
          : []
  await db.insert(memberships).values({ orgId, userId, role, disciplines })
}

type RoutineBuilt = {
  id: string
  days: { id: string; name: string; ex: { id: string; exerciseId: string; ref: ExRef }[] }[]
}

async function insertRoutine(
  db: Db,
  orgId: string,
  createdBy: string,
  kind: ClientPlan["routine"],
  opts: { clientId?: string; startDate?: string; sourceId?: string },
): Promise<RoutineBuilt> {
  const tpl = ROUTINES[kind]
  const routineId = uuidv7()
  await db.insert(routines).values({
    id: routineId,
    orgId,
    name: tpl.name,
    description: tpl.description,
    isTemplate: !opts.clientId,
    clientId: opts.clientId ?? null,
    startDate: opts.startDate ?? null,
    sourceId: opts.sourceId ?? null,
    createdBy,
  })
  const days: RoutineBuilt["days"] = []
  for (const [di, day] of tpl.days.entries()) {
    const dayId = uuidv7()
    await db.insert(routineDays).values({ id: dayId, routineId, name: day.name, order: di })
    const ex: RoutineBuilt["days"][number]["ex"] = []
    for (const [ei, ref] of day.ex.entries()) {
      const exerciseId = await findExercise(db, ref)
      const id = uuidv7()
      await db.insert(routineExercises).values({
        id,
        dayId,
        exerciseId,
        order: ei,
        sets: ref.sets,
        repsMin: ref.reps[0],
        repsMax: ref.reps[1],
        restSeconds: ref.rest,
        targetWeightKg: ref.base > 0 ? ref.base : null,
        notes: ei === 0 ? "Calienta con 2 series ligeras antes." : null,
      })
      ex.push({ id, exerciseId, ref })
    }
    days.push({ id: dayId, name: day.name, ex })
  }
  return { id: routineId, days }
}

async function insertDiet(
  db: Db,
  orgId: string,
  createdBy: string,
  kind: ClientPlan["diet"],
  opts: { clientId?: string; startDate?: string; sourceId?: string },
) {
  const tpl = DIETS[kind]
  const id = uuidv7()
  await db.insert(diets).values({
    id,
    orgId,
    name: tpl.name,
    isTemplate: !opts.clientId,
    clientId: opts.clientId ?? null,
    startDate: opts.startDate ?? null,
    sourceId: opts.sourceId ?? null,
    kcalTarget: tpl.kcal,
    proteinG: tpl.p,
    carbsG: tpl.c,
    fatG: tpl.f,
    notes: tpl.notes,
    createdBy,
  })
  await db.insert(dietMeals).values(
    tpl.meals.map((m, i) => ({
      dietId: id,
      name: m.name,
      time: m.time,
      exchanges: m.exchanges,
      exampleMenu: m.exampleMenu,
      order: i,
    })),
  )
  return { id, kcal: tpl.kcal, meals: tpl.meals }
}

/** Días de la semana (0 = lunes) en que entrena según la cantidad de días de la rutina. */
const TRAINING_WEEKDAYS: Record<number, number[]> = { 3: [0, 2, 4], 4: [0, 1, 3, 4] }

async function seedWorkouts(
  db: Db,
  orgId: string,
  clientId: string,
  plan: ClientPlan,
  routine: RoutineBuilt,
  today: string,
  rand: () => number,
) {
  const weekdays = TRAINING_WEEKDAYS[routine.days.length] ?? [0, 2, 4]
  const start = addDays(today, -28)
  let dayIndex = 0
  let session = 0
  for (let offset = 0; offset <= 28; offset++) {
    const day = addDays(start, offset)
    const ago = 28 - offset
    if (plan.stopTrainingDaysAgo !== undefined && ago < plan.stopTrainingDaysAgo) continue
    const [y, m, d] = day.split("-").map(Number) as [number, number, number]
    const weekday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7
    if (!weekdays.includes(weekday)) continue
    if (rand() < 0.12) continue // se saltó un día
    if (ago === 0) continue // hoy aún no entrena
    const rDay = routine.days[dayIndex % routine.days.length]
    if (!rDay) continue
    dayIndex++
    session++
    const startedAt = new Date(startOfDayInZone(day, DEFAULT_TZ).getTime() + (18 + rand()) * 3600000)
    const finishedAt = new Date(startedAt.getTime() + (50 + rand() * 25) * 60000)
    const workoutId = uuidv7()
    await db.insert(workouts).values({
      id: workoutId,
      orgId,
      clientId,
      routineId: routine.id,
      routineDayId: rDay.id,
      dayName: rDay.name,
      startedAt,
      finishedAt,
    })
    const sets: (typeof workoutSets.$inferInsert)[] = []
    for (const [ei, ex] of rDay.ex.entries()) {
      const progress = 1 + session * 0.012
      const weight = ex.ref.base > 0 ? Math.round((ex.ref.base * plan.strength * progress) / 2.5) * 2.5 : null
      for (let s = 1; s <= ex.ref.sets; s++) {
        const reps = Math.round(ex.ref.reps[1] - rand() * (ex.ref.reps[1] - ex.ref.reps[0]) - (s > 2 ? 1 : 0))
        sets.push({
          workoutId,
          routineExerciseId: ex.id,
          exerciseId: ex.exerciseId,
          exerciseOrder: ei,
          setNumber: s,
          weightKg: weight,
          reps: Math.max(1, reps),
          done: true,
        })
      }
    }
    if (sets.length) await db.insert(workoutSets).values(sets)
  }
}

async function seedFoodLogs(
  db: Db,
  orgId: string,
  clientId: string,
  plan: ClientPlan,
  diet: { kcal: number; meals: MealSeed[] },
  today: string,
  rand: () => number,
) {
  const rows: (typeof foodLogs.$inferInsert)[] = []
  for (let ago = 28; ago >= 0; ago--) {
    if (plan.stopLoggingDaysAgo !== undefined && ago < plan.stopLoggingDaysAgo) continue
    if (ago > 0 && rand() < 0.08) continue
    const day = addDays(today, -ago)
    const meals = ago === 0 ? diet.meals.slice(0, 2) : diet.meals
    // Elige el menú del día y ajusta las cantidades para quedar cerca de la meta (algunos días se pasa o se queda corto).
    const picked: { food: FoodRow; grams: number; meal: MealSeed }[] = []
    for (const meal of meals) {
      const options = MENU[meal.name] ?? MENU.Almuerzo ?? []
      const pick = options[Math.floor(rand() * options.length)] ?? []
      for (const item of pick)
        picked.push({ food: await findFood(db, [item.key, item.alt], item.name), grams: item.grams, meal })
    }
    const kcal = picked.reduce((a, p) => a + (p.food.kcal * p.grams) / 100, 0)
    const share = ago === 0 ? 0.45 : 1
    const off = rand()
    const aim = diet.kcal * share * (off < 0.15 ? 0.78 : off > 0.88 ? 1.2 : 0.94 + rand() * 0.12)
    const scale = kcal > 0 ? Math.min(2, Math.max(0.4, aim / kcal)) : 1
    for (const p of picked) {
      const grams = Math.round(p.grams * scale)
      const f = grams / 100
      const createdAt = new Date(
        startOfDayInZone(day, DEFAULT_TZ).getTime() + Number(p.meal.time.slice(0, 2)) * 3600000,
      )
      rows.push({
        orgId,
        clientId,
        date: day,
        mealName: p.meal.name,
        foodId: p.food.id,
        foodName: p.food.name,
        grams,
        kcal: Math.round(p.food.kcal * f),
        proteinG: round1(p.food.proteinG * f),
        carbsG: round1(p.food.carbsG * f),
        fatG: round1(p.food.fatG * f),
        source: "manual",
        createdAt,
      })
    }
  }
  for (let i = 0; i < rows.length; i += 200) await db.insert(foodLogs).values(rows.slice(i, i + 200))
}

async function seedCheckins(
  db: Db,
  orgId: string,
  clientId: string,
  plan: ClientPlan,
  reviewerId: string,
  today: string,
  rand: () => number,
  leaveLastPending: boolean,
  shift = 0,
) {
  const waist0 = plan.sex === "f" ? 76 : 92
  for (let w = 0; w <= 4; w++) {
    const ago = (4 - w) * 7 + shift
    if (plan.stopTrainingDaysAgo !== undefined && ago < plan.stopTrainingDaysAgo) continue
    const day = addDays(today, -ago)
    const weight = round1(plan.startWeight + plan.weeklyDelta * w + (rand() - 0.5) * 0.4)
    const last = w === 4
    const pending = last && leaveLastPending
    const reviewedAt = pending ? null : new Date(startOfDayInZone(addDays(day, 1), DEFAULT_TZ).getTime() + 10 * 3600000)
    await db.insert(checkins).values({
      orgId,
      clientId,
      date: day,
      weightKg: weight,
      bodyFatPct: round1((plan.sex === "f" ? 29 : 22) + plan.weeklyDelta * w * 0.6),
      measurements: {
        waistCm: round1(waist0 + plan.weeklyDelta * w * 1.2),
        hipCm: round1((plan.sex === "f" ? 100 : 98) + plan.weeklyDelta * w * 0.8),
        armCm: round1((plan.sex === "f" ? 28 : 33) + (plan.weeklyDelta > 0 ? 0.2 * w : 0)),
      },
      note: w === 0 ? "Empiezo con todo." : rand() < 0.5 ? "Me sentí con más energía esta semana." : null,
      reviewComment: pending ? null : "Vas bien, sigue así. Cuida el descanso.",
      reviewedBy: pending ? null : reviewerId,
      reviewedAt,
    })
  }
}

// ── Historia para Reportes (§12.1) ──────────────────────────────────────────

/** Semanas hacia atrás con uso, entrenamientos más viejos y propuestas decididas: Reportes no sale vacío. */
const HISTORY_DAYS = 70

const PROPOSAL_TITLES: Record<"routine" | "diet", [string, string][]> = {
  routine: [
    ["Subir el peso de la sentadilla", "Completó todas las series dos semanas seguidas."],
    ["Una serie más de remo", "Terminó con margen las últimas sesiones."],
    ["Cambiar la prensa por sentadilla goblet", "La máquina estuvo ocupada tres veces."],
    ["Bajar el descanso a 75 segundos", "Las sesiones se le alargan."],
  ],
  diet: [
    ["Subir 100 kcal en el almuerzo", "Se queda corta de energía por la tarde."],
    ["Cambiar la cena por algo más rápido", "No registra la cena los días de semana."],
    ["Más proteína en el desayuno", "Llega con hambre al almuerzo."],
  ],
}

/**
 * Lo que Reportes cuenta y la semilla de siempre no trae: días de uso de la app (`client_use_days`) de las últimas
 * 10 semanas, entrenamientos de las semanas 5 a 10 (las 4 últimas ya las tiene `seedWorkouts`) y propuestas
 * decididas por el equipo, con horas entre la creación y la decisión. Usa su propio generador para no mover los
 * números del resto de la demo.
 */
async function seedReportsHistory(
  db: Db,
  orgId: string,
  clientId: string,
  plan: ClientPlan,
  routine: RoutineBuilt,
  dietId: string,
  deciders: { trainerId: string; nutriId: string | null },
  today: string,
  now: Date,
  rand: () => number,
) {
  // Más constancia en las semanas recientes: el cumplimiento sube.
  const weekdays = TRAINING_WEEKDAYS[routine.days.length] ?? [0, 2, 4]
  const sessions: (typeof workouts.$inferInsert)[] = []
  let dayIndex = 0
  for (let ago = HISTORY_DAYS; ago > 28; ago--) {
    const day = addDays(today, -ago)
    const [y, m, d] = day.split("-").map(Number) as [number, number, number]
    const weekday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7
    if (!weekdays.includes(weekday)) continue
    const skip = 0.5 - ((HISTORY_DAYS - ago) / (HISTORY_DAYS - 28)) * 0.25
    if (rand() < skip) continue
    const rDay = routine.days[dayIndex++ % routine.days.length]
    if (!rDay) continue
    const startedAt = new Date(startOfDayInZone(day, DEFAULT_TZ).getTime() + (7 + rand() * 12) * 3600000)
    sessions.push({
      orgId,
      clientId,
      routineId: routine.id,
      routineDayId: rDay.id,
      dayName: rDay.name,
      startedAt,
      finishedAt: new Date(startedAt.getTime() + (45 + rand() * 25) * 60000),
    })
  }
  if (sessions.length) await db.insert(workouts).values(sessions)

  // Días con la app abierta: los de entrenamiento y otros sueltos; nada después de dejar de usarla.
  const trained = new Set(
    (await db.select({ at: workouts.startedAt }).from(workouts).where(eq(workouts.clientId, clientId))).map((w) =>
      todayInZone(DEFAULT_TZ, w.at),
    ),
  )
  const lastUseAgo = plan.inactiveSinceDaysAgo ?? Math.max(0, (plan.stopTrainingDaysAgo ?? 0) - 4)
  const useDays: string[] = []
  for (let ago = HISTORY_DAYS; ago >= lastUseAgo; ago--) {
    const day = addDays(today, -ago)
    if (trained.has(day) || rand() < 0.45) useDays.push(day)
  }
  if (useDays.length)
    await db
      .insert(clientUseDays)
      .values(useDays.map((date) => ({ orgId, clientUserId: clientId, date })))
      .onConflictDoNothing()

  // El primer uso de cada mes que ya cuenta (la fila de `client_active_month` la deja el seed de siempre).
  const months = await db
    .select({ month: clientActiveMonth.month })
    .from(clientActiveMonth)
    .where(and(eq(clientActiveMonth.orgId, orgId), eq(clientActiveMonth.clientUserId, clientId)))
  for (const { month } of months) {
    const first = useDays.find((d) => d.startsWith(month))
    if (!first) continue
    await db
      .update(clientActiveMonth)
      .set({ firstUseAt: new Date(startOfDayInZone(first, DEFAULT_TZ).getTime() + 7.5 * 3600000), origin: "invited" })
      .where(
        and(
          eq(clientActiveMonth.orgId, orgId),
          eq(clientActiveMonth.clientUserId, clientId),
          eq(clientActiveMonth.month, month),
        ),
      )
  }

  // Propuestas decididas: cada 3 a 6 días, de la rutina (su entrenador) o de la dieta (su nutricionista).
  // Cuánto tarda cada uno en decidir, en minutos (mín., rango).
  const pace = (id: string) => (id === deciders.nutriId ? [180, 240] : plan.trainer === "karla" ? [25, 60] : [55, 90])
  const rows: (typeof proposals.$inferInsert)[] = []
  let n = 0
  for (let ago = HISTORY_DAYS - 2; ago >= 1; ago -= 3 + Math.floor(rand() * 4)) {
    if (plan.inactiveSinceDaysAgo !== undefined && ago < plan.inactiveSinceDaysAgo) break
    const diet = !!deciders.nutriId && rand() < 0.4
    const decidedBy = diet ? (deciders.nutriId as string) : deciders.trainerId
    const kind = diet ? "diet" : "routine"
    const options = PROPOSAL_TITLES[kind]
    const [title, reason] = options[Math.floor(rand() * options.length)] as [string, string]
    const createdAt = new Date(
      startOfDayInZone(addDays(today, -ago), DEFAULT_TZ).getTime() + (6 + rand() * 4) * 3600000,
    )
    const [min, spread] = pace(decidedBy) as [number, number]
    const decidedAt = new Date(createdAt.getTime() + (min + rand() * spread) * 60000)
    if (decidedAt > now) continue
    const roll = rand()
    const status = roll < 0.8 ? "approved" : roll < 0.93 ? "edited_approved" : "discarded"
    rows.push({
      orgId,
      clientId,
      kind: diet ? "diet_adjust" : "routine_adjust",
      source: "watcher",
      status,
      rule: "demo",
      target: `demo-${n}`,
      dedupeKey: `demo:${clientId}:${n++}`,
      title,
      reason,
      why: reason,
      writtenBy: "plantilla",
      planKind: kind,
      planId: diet ? dietId : routine.id,
      planVersion: 1,
      before: {},
      after: {},
      createdAt,
      expiresAt: new Date(createdAt.getTime() + 7 * 86400000),
      decidedBy,
      decidedAt,
      ...(status === "discarded" ? { discardReason: "no_aplica" as const } : {}),
    })
  }
  if (rows.length) await db.insert(proposals).values(rows)
}

// ── Seed de demostración ────────────────────────────────────────────────────

/** La demo borra personas y crea cuentas con contraseña conocida: nunca en producción. */
export function assertNotProduction(env: NodeJS.ProcessEnv = process.env) {
  if (env.NODE_ENV === "production")
    throw new Error(
      "La semilla demo no corre en producción (NODE_ENV=production): borraría personas y crearía cuentas demo.",
    )
}

export async function seedDemo(db: Db, options: { log?: (msg: string) => void; now?: Date } = {}) {
  assertNotProduction()
  const log = options.log ?? (() => {})
  const now = options.now ?? new Date()
  const today = todayInZone(DEFAULT_TZ, now)
  const rand = rng(20261208)
  const history = rng(20261211)

  // Limpia una demo anterior: organizaciones de los usuarios demo y luego los usuarios.
  const allEmails = [...Object.values(STAFF), ...CLIENTS.map((c) => c.person)].map((p) => p.email)
  const oldUsers = await db.select({ id: user.id }).from(user).where(inArray(user.email, allEmails))
  if (oldUsers.length) {
    const ids = oldUsers.map((u) => u.id)
    const owned = await db
      .select({ orgId: memberships.orgId })
      .from(memberships)
      .where(and(inArray(memberships.userId, ids), eq(memberships.role, "owner")))
    if (owned.length)
      await db.delete(orgs).where(
        inArray(
          orgs.id,
          owned.map((o) => o.orgId),
        ),
      )
    // Rutinas/dietas creadas por ellos en otras organizaciones bloquearían el borrado.
    await db.delete(routines).where(inArray(routines.createdBy, ids))
    await db.delete(diets).where(inArray(diets.createdBy, ids))
    await db.delete(user).where(inArray(user.id, ids))
    log(`Demo anterior borrada (${ids.length} usuarios).`)
  }

  const passwordHash = await hashPassword(DEMO_PASSWORD)
  const staff: Record<string, string> = {}
  for (const [k, p] of Object.entries(STAFF)) staff[k] = await createUser(db, p, passwordHash)
  const clientIds: string[] = []
  for (const c of CLIENTS) clientIds.push(await createUser(db, c.person, passwordHash))
  const ownerId = staff.owner as string
  const diegoId = staff.diego as string
  const karlaId = staff.karla as string
  const nutriId = staff.nutri as string

  // Gym Titan
  const gymId = uuidv7()
  await db.insert(orgs).values({ id: gymId, name: "Gym Titan", kind: "gym", appTheme: "light" })
  await addMember(db, gymId, ownerId, "owner")
  await addMember(db, gymId, diegoId, "trainer")
  await addMember(db, gymId, karlaId, "trainer")
  await addMember(db, gymId, nutriId, "nutritionist")

  const templates: Record<string, string> = {}
  for (const kind of Object.keys(ROUTINES) as ClientPlan["routine"][]) {
    templates[kind] = (await insertRoutine(db, gymId, kind === "torso" ? karlaId : diegoId, kind, {})).id
  }
  const dietTemplates: Record<string, string> = {}
  for (const kind of Object.keys(DIETS) as ClientPlan["diet"][]) {
    dietTemplates[kind] = (await insertDiet(db, gymId, nutriId, kind, {})).id
  }

  // Desde el inicio del historial (§12.1: el cumplimiento cuenta desde que existe la rutina).
  const startDate = addDays(today, -HISTORY_DAYS)
  const thisMonth = monthInZone(now)
  const prevMonth = monthInZone(startOfDayInZone(addDays(today, -32)))
  for (const [i, plan] of CLIENTS.entries()) {
    const clientId = clientIds[i] as string
    const trainerId = plan.trainer === "diego" ? diegoId : karlaId
    await addMember(db, gymId, clientId, "client")
    const inactive = plan.inactiveSinceDaysAgo !== undefined
    await db.insert(clients).values({
      orgId: gymId,
      userId: clientId,
      status: inactive ? "inactive" : "active",
      endsAt: inactive ? addDays(today, -(plan.inactiveSinceDaysAgo ?? 0)) : null,
      membershipEndsAt:
        plan.membershipEndsInDays !== undefined ? addDays(today, plan.membershipEndsInDays) : addDays(today, 20 + i),
      trainerId,
      nutritionistId: plan.nutri ? nutriId : null,
      goal: plan.goal,
      heightCm: plan.heightCm,
      birthDate: plan.birthDate,
      sex: plan.sex,
      notes: i === 3 ? "Molestia en la rodilla derecha: evitar saltos." : null,
      createdAt: new Date(startOfDayInZone(addDays(today, -40)).getTime()),
    })
    const routine = await insertRoutine(db, gymId, trainerId, plan.routine, {
      clientId,
      startDate,
      sourceId: templates[plan.routine],
    })
    const diet = await insertDiet(db, gymId, plan.nutri ? nutriId : trainerId, plan.diet, {
      clientId,
      startDate,
      sourceId: dietTemplates[plan.diet],
    })
    await seedWorkouts(db, gymId, clientId, plan, routine, today, rand)
    await seedFoodLogs(db, gymId, clientId, plan, diet, today, rand)
    await seedCheckins(db, gymId, clientId, plan, plan.nutri ? nutriId : trainerId, today, rand, i % 3 === 0, i % 6)
    const months = inactive ? [prevMonth, monthInZone(startOfDayInZone(addDays(today, -10)))] : [prevMonth, thisMonth]
    await db
      .insert(clientActiveMonth)
      .values([...new Set(months)].map((month) => ({ orgId: gymId, clientUserId: clientId, month })))
      .onConflictDoNothing()
    await seedReportsHistory(
      db,
      gymId,
      clientId,
      plan,
      routine,
      diet.id,
      { trainerId, nutriId: plan.nutri ? nutriId : null },
      today,
      now,
      history,
    )

    const thread = MESSAGES[i % MESSAGES.length] ?? []
    for (const [mi, [who, body]] of thread.entries()) {
      await db.insert(messages).values({
        orgId: gymId,
        clientId,
        authorId: who === "client" ? clientId : trainerId,
        body,
        createdAt: new Date(now.getTime() - (thread.length - mi) * 3600000 * (2 + i)),
      })
    }
  }
  log(`Gym Titan: ${CLIENTS.length} clientes, 3 rutinas y 3 dietas plantilla.`)

  // Coach Karla (organización propia de Karla, con Lucía también como cliente)
  const coachId = uuidv7()
  await db
    .insert(orgs)
    .values({ id: coachId, name: "Coach Karla", kind: "trainer", brandColor: "#db2777", appTheme: "dark" })
  await addMember(db, coachId, karlaId, "owner")
  const luciaIndex = CLIENTS.findIndex((c) => c.person.email === "lucia@demo.pe")
  const luciaId = clientIds[luciaIndex] as string
  await addMember(db, coachId, luciaId, "client")
  await db.insert(clients).values({
    orgId: coachId,
    userId: luciaId,
    status: "active",
    trainerId: karlaId,
    goal: "Correr 10 km en marzo",
    heightCm: 162,
    birthDate: "1995-04-12",
    sex: "f",
    membershipEndsAt: addDays(today, 15),
  })
  const coachRoutine = await insertRoutine(db, coachId, karlaId, "full", {
    clientId: luciaId,
    startDate: addDays(today, -14),
  })
  await db.update(routines).set({ name: "Fuerza para correr" }).where(eq(routines.id, coachRoutine.id))
  await db
    .insert(clientActiveMonth)
    .values({ orgId: coachId, clientUserId: luciaId, month: thisMonth })
    .onConflictDoNothing()
  await db.insert(messages).values({
    orgId: coachId,
    clientId: luciaId,
    authorId: karlaId,
    body: "Lucía, esta semana suma 2 trotes suaves de 30 minutos.",
    createdAt: new Date(now.getTime() - 5 * 3600000),
  })
  log("Coach Karla: Lucía como cliente.")

  // Ficha por persona (lo del cuerpo) y asignaciones vigentes, como dejaría la migración 0004.
  const seeded = await db
    .select()
    .from(clients)
    .where(inArray(clients.orgId, [gymId, coachId]))
  for (const c of seeded) {
    await db
      .insert(clientProfiles)
      .values({ userId: c.userId, goalDetail: c.goal, heightCm: c.heightCm, birthDate: c.birthDate, sex: c.sex })
      .onConflictDoNothing()
    for (const [staffId, discipline] of [
      [c.trainerId, "training"],
      [c.nutritionistId, "nutrition"],
    ] as const)
      if (staffId)
        await db
          .insert(clientAssignments)
          .values({ orgId: c.orgId, clientId: c.userId, staffId, discipline, from: c.createdAt })
  }
  // Rocío: entrenadora independiente con su propio espacio, para que el catálogo tenga a alguien fuera del gym.
  const rocioId = staff.rocio as string
  const rocioOrgId = uuidv7()
  await db
    .insert(orgs)
    .values({ id: rocioOrgId, name: "Rocío Paredes", kind: "trainer", brandColor: "#0891b2", district: "Miraflores" })
  await addMember(db, rocioOrgId, rocioId, "owner")

  // Catálogo (§9): el gym aparece; Diego, Karla y Rocío publicados, Valeria con su perfil oculto. `title` es el oficio
  // tal como quieren verse; `headline`, la promesa en sus palabras. La nota sale de las reseñas (la pasada diaria la
  // recalcula), así que aquí no se inventa ninguna.
  await db.update(orgs).set({ catalogEnabled: true, district: "Santiago de Surco" }).where(eq(orgs.id, gymId))
  const pro = (userId: string, displayName: string, color: string, disciplines: ("training" | "nutrition")[]) => ({
    userId,
    displayName,
    color,
    disciplines,
    modality: ["presencial", "online"] as ("presencial" | "online")[],
    districts: ["santiago_de_surco"],
    languages: ["es"],
  })
  await db
    .insert(proProfiles)
    .values([
      {
        ...pro(diegoId, "Diego Ramos", "#2563eb", ["training"]),
        visible: true,
        title: "Entrenador",
        headline: "Gana fuerza y músculo con un plan que sí puedes cumplir",
        bio: "Entreno a gente que trabaja todo el día: rutinas de 45 minutos, progresión semana a semana y técnica primero.",
        specialties: ["hipertrofia", "fuerza"],
        goals: ["ganar_musculo", "rendimiento"],
        hireOrgId: gymId,
      },
      {
        ...pro(karlaId, "Karla Mendoza", "#9333ea", ["training"]),
        visible: true,
        title: "Entrenadora",
        headline: "Vuelve a entrenar sin dolor de rodilla ni espalda",
        bio: "Acompaño a quienes dejaron de entrenar por una molestia: empezamos suave, cuidamos la zona y subimos cuando el cuerpo responde.",
        specialties: ["rodilla_espalda", "rehabilitacion", "perdida_de_grasa"],
        goals: ["rehabilitacion", "bajar_grasa"],
        hireOrgId: coachId,
      },
      {
        ...pro(nutriId, "Valeria Torres", "#059669", ["nutrition"]),
        visible: false,
        title: "Nutricionista",
        headline: "Come rico y llega a tu peso sin dietas de hambre",
        bio: "Planes con comida peruana de todos los días, ajustados a tu entrenamiento y a tu horario.",
        specialties: ["nutricion_deportiva"],
        goals: ["bajar_grasa", "ganar_musculo"],
        hireOrgId: gymId,
      },
      {
        ...pro(rocioId, "Rocío Paredes", "#0891b2", ["training"]),
        modality: ["online"],
        districts: ["miraflores"],
        visible: true,
        title: "Entrenadora",
        headline: "Fuerza y movilidad en casa, 30 minutos al día",
        bio: "Rutinas cortas con poco equipo para entrenar en casa sin perder constancia.",
        specialties: ["movilidad", "fuerza"],
        goals: ["bajar_grasa", "rendimiento"],
        hireOrgId: rocioOrgId,
      },
    ])
    .onConflictDoNothing()
  log(`Listo. Entra con dueno@demo.pe / ${DEMO_PASSWORD} (hoy ${today}, ${isoInZone(now)}).`)

  return { gymId, coachId, users: { ...staff, lucia: luciaId } }
}

/** Para pruebas: ids de usuarios demo por correo. */
export async function demoUserIds(db: Db) {
  const rows = await db
    .select({ id: user.id, email: user.email })
    .from(user)
    .where(or(...[...Object.values(STAFF), ...CLIENTS.map((c) => c.person)].map((p) => eq(user.email, p.email))))
  return Object.fromEntries(rows.map((r) => [r.email, r.id]))
}
