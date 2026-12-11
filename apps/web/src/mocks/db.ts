// Datos simulados de la API (solo desarrollo y pruebas, con VITE_MOCK=1 o en vitest).
// Imitan el contrato de docs/API.md con un gym demo: dueno@demo.pe / demo1234.
import { brandPalette } from "@easygym/shared"
import type {
  AppNotification,
  Brand,
  Checkin,
  ClientStatus,
  Diet,
  Exercise,
  Food,
  FoodLog,
  Message,
  Org,
  OrgKind,
  Person,
  Role,
  Routine,
  Sex,
  Workout,
} from "@/lib/api-types"

export type UserRow = Person & { password: string; emailVerified?: boolean }
export type MemberRow = {
  orgId: string
  userId: string
  role: Role
  clientStatus: ClientStatus | null
  endsAt: string | null
  membershipEndsAt: string | null
  trainerId: string | null
  nutritionistId: string | null
  goal: string | null
  heightCm: number | null
  birthDate: string | null
  sex: Sex | null
  notes: string | null
}
export type OrgRow = Omit<Org, "brand"> & { brandColor: string; appTheme: "light" | "dark"; logoUrl: string | null }
export type InvitationRow = {
  id: string
  orgId: string
  email: string
  role: Role
  status: "pending" | "accepted" | "expired" | "canceled"
  expiresAt: string
  invitedBy: string
}
export type MessageRow = Omit<Message, "readBy" | "photoUrls" | "author"> & {
  author: Omit<Message["author"], "image">
  orgId: string
  clientId: string
  readBy: string[]
  photoUrls?: string[]
}
export type NotificationRow = Omit<AppNotification, "person"> & { userId: string }

export type Db = {
  users: UserRow[]
  orgs: OrgRow[]
  members: MemberRow[]
  invitations: InvitationRow[]
  exercises: Exercise[]
  routines: Routine[]
  diets: (Diet & { orgId: string })[]
  foods: Food[]
  workouts: (Workout & { orgId: string })[]
  foodLogs: (FoodLog & { orgId: string; clientId: string })[]
  checkins: (Checkin & { orgId: string })[]
  messages: MessageRow[]
  notifications: NotificationRow[]
  routineOrg: Record<string, string>
  usage: Record<string, { month: string; activeClients: number }[]>
}

let counter = 1000
export const id = (prefix = "id") => `${prefix}_${(counter++).toString(36)}`

export function brandOf(o: OrgRow): Brand {
  const p = brandPalette(o.brandColor)
  const pick = (t: typeof p.light) => ({
    primary: t.primary,
    fill: t.fill,
    fillForeground: t.fillForeground,
    fillHover: t.fillHover,
    soft: t.soft,
    softForeground: t.softForeground,
  })
  return {
    color: o.brandColor,
    appTheme: o.appTheme,
    logoUrl: o.logoUrl,
    palette: pick(p.light),
    paletteDark: pick(p.dark),
  }
}

export function orgOut(o: OrgRow): Org {
  const { brandColor: _c, appTheme: _t, logoUrl: _l, ...rest } = o
  return { ...rest, brand: brandOf(o) }
}

const day = (offset: number) => {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}
const at = (offset: number, hour = 9) => {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  d.setHours(hour, 0, 0, 0)
  return d.toISOString()
}

function person(idv: string, name: string, email: string, phone: string | null = null): UserRow {
  return { id: idv, name, email, phone, image: null, password: "demo1234" }
}

function ex(
  idv: string,
  name: string,
  primaryMuscle: string,
  equipment: string,
  level: Exercise["level"] = "principiante",
): Exercise {
  return {
    id: idv,
    orgId: null,
    demo3d: null,
    name,
    primaryMuscle,
    secondaryMuscles: [],
    equipment,
    level,
    instructions: ["Colócate en posición.", "Haz el movimiento controlado.", "Vuelve despacio."],
    tips: ["Respira al subir."],
    mediaUrl: null,
    source: "Rutina Club",
    license: "Propio",
  }
}

export function createDb(): Db {
  const ORG = "org_titan"
  const ORG2 = "org_diego"
  const users: UserRow[] = [
    person("u_owner", "Darvin C.", "dueno@demo.pe", "+51 999 111 222"),
    person("u_diego", "Diego Rojas", "diego@demo.pe", "+51 999 222 333"),
    person("u_karla", "Karla Mendoza", "karla@demo.pe"),
    person("u_luis", "Luis Torres", "luis@demo.pe"),
    person("u_lucia", "Lucía Paredes", "lucia@demo.pe", "+51 988 000 111"),
    person("u_marco", "Marco Quispe", "marco@demo.pe"),
    person("u_andrea", "Andrea Salas", "andrea@demo.pe"),
    person("u_jose", "José Huamán", "jose@demo.pe"),
    person("u_rosa", "Rosa Chávez", "rosa@demo.pe"),
    person("u_valeria", "Valeria Ríos", "valeria@demo.pe"),
    person("u_piero", "Piero Vargas", "piero@demo.pe"),
  ]
  const orgs: OrgRow[] = [
    {
      id: ORG,
      name: "Gym Titan",
      kind: "gym" as OrgKind,
      timezone: "America/Lima",
      staffSeesAllClients: false,
      dailyPhotoLimit: 6,
      brandColor: "#ff5a1f",
      appTheme: "light",
      logoUrl: null,
      district: null,
      catalogEnabled: false,
      autoApproveEquipmentSwaps: false,
    },
    {
      id: ORG2,
      name: "Diego Rojas Coach",
      kind: "trainer" as OrgKind,
      timezone: "America/Lima",
      staffSeesAllClients: false,
      dailyPhotoLimit: 6,
      brandColor: "#ea580c",
      appTheme: "dark",
      logoUrl: null,
      district: null,
      catalogEnabled: false,
      autoApproveEquipmentSwaps: false,
    },
  ]
  const base = {
    clientStatus: null,
    endsAt: null,
    membershipEndsAt: null,
    trainerId: null,
    nutritionistId: null,
    goal: null,
    heightCm: null,
    birthDate: null,
    sex: null,
    notes: null,
  }
  const staff = (userId: string, role: Role, orgId = ORG): MemberRow => ({ ...base, orgId, userId, role })
  const client = (userId: string, extra: Partial<MemberRow> = {}): MemberRow => ({
    ...base,
    orgId: ORG,
    userId,
    role: "client",
    clientStatus: "active",
    ...extra,
  })
  const members: MemberRow[] = [
    staff("u_owner", "owner"),
    staff("u_diego", "trainer"),
    staff("u_karla", "trainer"),
    staff("u_luis", "nutritionist"),
    staff("u_owner", "admin", ORG2),
    client("u_lucia", { trainerId: "u_diego", nutritionistId: "u_luis", goal: "Bajar 4 kg", heightCm: 162, sex: "f" }),
    client("u_marco", { trainerId: "u_diego", goal: "Ganar fuerza", sex: "m" }),
    client("u_andrea", { trainerId: "u_karla", nutritionistId: "u_luis", membershipEndsAt: day(3) }),
    client("u_jose", { trainerId: "u_karla" }),
    client("u_rosa", { trainerId: "u_diego", nutritionistId: "u_luis" }),
    client("u_valeria", { trainerId: null, membershipEndsAt: day(5) }),
    client("u_piero", { clientStatus: "inactive", endsAt: day(-20), trainerId: "u_karla" }),
  ]

  const exercises: Exercise[] = [
    ex("ex_sentadilla", "Sentadilla con barra", "cuadriceps", "barra", "intermedio"),
    ex("ex_prensa", "Prensa de piernas", "cuadriceps", "maquina"),
    ex("ex_rumano", "Peso muerto rumano", "isquiotibiales", "barra", "intermedio"),
    ex("ex_banca", "Press de banca", "pecho", "barra", "intermedio"),
    ex("ex_remo", "Remo con mancuerna", "espalda", "mancuernas"),
    ex("ex_jalon", "Jalón al pecho", "espalda", "polea"),
    ex("ex_militar", "Press militar con mancuernas", "hombros", "mancuernas"),
    ex("ex_curl", "Curl de bíceps", "biceps", "mancuernas"),
    ex("ex_fondos", "Fondos en banco", "triceps", "banco"),
    ex("ex_plancha", "Plancha", "abdomen", "peso_corporal"),
    ex("ex_hip", "Hip thrust", "gluteos", "barra"),
    ex("ex_gemelos", "Elevación de talones", "pantorrillas", "maquina"),
    {
      ...ex("ex_propio", "Circuito Titan", "cuerpo_completo", "otro"),
      orgId: ORG,
      source: "Gym Titan",
      license: "Propio",
    },
  ]
  const exById = (i: string) => exercises.find((e) => e.id === i) as Exercise

  const routine = (
    rid: string,
    name: string,
    clientId: string | null,
    days: { name: string; ex: [string, number, number, number, number | null][] }[],
  ): Routine => ({
    id: rid,
    name,
    description: clientId ? null : "Para avanzar con carga progresiva.",
    isTemplate: !clientId,
    clientId,
    startDate: clientId ? day(-21) : null,
    createdBy: { id: "u_diego", name: "Diego Rojas" },
    days: days.map((d, i) => ({
      id: `${rid}_d${i}`,
      name: d.name,
      order: i,
      exercises: d.ex.map(([eid, sets, min, max, w], j) => ({
        id: `${rid}_d${i}_e${j}`,
        order: j,
        exercise: exById(eid),
        sets,
        repsMin: min,
        repsMax: max,
        restSeconds: 90,
        targetWeightKg: w,
        notes: j === 0 ? "Cuida la técnica" : null,
      })),
    })),
  })
  const pierna = {
    name: "Pierna",
    ex: [
      ["ex_sentadilla", 4, 8, 10, 60],
      ["ex_prensa", 3, 10, 12, 120],
      ["ex_rumano", 3, 10, 12, 40],
    ] as [string, number, number, number, number | null][],
  }
  const torso = {
    name: "Torso",
    ex: [
      ["ex_banca", 4, 6, 8, 50],
      ["ex_remo", 3, 10, 12, 20],
      ["ex_militar", 3, 10, 12, 12],
    ] as [string, number, number, number, number | null][],
  }
  const routines: Routine[] = [
    routine("rt_hiper", "Hipertrofia 4 días", null, [
      pierna,
      torso,
      { ...pierna, name: "Pierna B" },
      { ...torso, name: "Torso B" },
    ]),
    routine("rt_fuerza", "Fuerza 3 días", null, [
      pierna,
      torso,
      { name: "Full body", ex: [["ex_sentadilla", 5, 5, 5, 70]] },
    ]),
    routine("rt_lucia", "Hipertrofia 4 días", "u_lucia", [pierna, torso]),
    routine("rt_marco", "Fuerza 3 días", "u_marco", [pierna, torso]),
  ]
  const routineOrg = Object.fromEntries(routines.map((r) => [r.id, ORG]))

  const diet = (did: string, name: string, clientId: string | null, kcal: number): Diet & { orgId: string } => ({
    id: did,
    orgId: ORG,
    name,
    isTemplate: !clientId,
    clientId,
    startDate: clientId ? day(-14) : null,
    kcalTarget: kcal,
    proteinG: 120,
    carbsG: 200,
    fatG: 60,
    notes: "Tomar 2 litros de agua al día.",
    meals: [
      {
        id: `${did}_m0`,
        order: 0,
        name: "Desayuno",
        time: "07:30",
        exchanges: { cereales: 2, lacteos: 1, frutas: 1 },
        exampleMenu: "Pan con palta y huevo, 1 taza de papaya",
      },
      {
        id: `${did}_m1`,
        order: 1,
        name: "Almuerzo",
        time: "13:30",
        exchanges: { cereales: 3, carnes: 3, verduras: 2, grasas: 1 },
        exampleMenu: "Pollo a la plancha con arroz y ensalada",
      },
      {
        id: `${did}_m2`,
        order: 2,
        name: "Cena",
        time: "20:00",
        exchanges: { carnes: 2, verduras: 2, grasas: 1 },
        exampleMenu: "Pescado con verduras salteadas",
      },
    ],
  })
  const diets = [
    diet("dt_deficit", "Déficit 1,900 kcal", null, 1900),
    diet("dt_lucia", "Déficit 1,900 kcal", "u_lucia", 1900),
  ]

  const food = (
    fid: string,
    name: string,
    group: string,
    kcal: number,
    p: number,
    c: number,
    f: number,
    isDish = false,
  ): Food => ({
    id: fid,
    orgId: null,
    name,
    group,
    isDish,
    per100g: { kcal, proteinG: p, carbsG: c, fatG: f, fiberG: null },
    portions: isDish ? [{ label: "1 plato", grams: 350 }] : [{ label: "1 taza", grams: 160 }],
    source: "INS/CENAN 2023",
  })
  const foods: Food[] = [
    food("f_arroz", "Arroz blanco cocido", "cereales", 128, 2.5, 28, 0.3),
    food("f_pollo", "Pechuga de pollo", "carnes", 120, 22, 0, 3),
    food("f_palta", "Palta", "grasas", 160, 2, 8.5, 15),
    food("f_papaya", "Papaya", "frutas", 39, 0.6, 10, 0.1),
    food("f_leche", "Leche evaporada", "lacteos", 133, 6.6, 10, 7.5),
    food("f_lomo", "Lomo saltado", "carnes", 155, 10, 12, 7, true),
    food("f_aji", "Ají de gallina", "carnes", 180, 11, 9, 11, true),
  ]

  const workouts: Db["workouts"] = [
    {
      id: "wk_1",
      orgId: ORG,
      clientId: "u_lucia",
      routineDayId: "rt_lucia_d0",
      dayName: "Pierna",
      startedAt: at(-2, 7),
      finishedAt: at(-2, 8),
      sets: [0, 1, 2].flatMap((e) =>
        [1, 2, 3].map((n) => ({
          id: `wk_1_${e}_${n}`,
          routineExerciseId: `rt_lucia_d0_e${e}`,
          exerciseId: ["ex_sentadilla", "ex_prensa", "ex_rumano"][e] as string,
          setNumber: n,
          weightKg: [55, 110, 35][e] as number,
          reps: 10,
          done: n < 3 || e === 0,
          previous: null,
        })),
      ),
    },
  ]
  const foodLogs: Db["foodLogs"] = [
    {
      id: "fl_1",
      orgId: ORG,
      clientId: "u_lucia",
      date: day(0),
      mealName: "Desayuno",
      food: { id: "f_papaya", name: "Papaya" },
      grams: 160,
      macros: { kcal: 62, proteinG: 1, carbsG: 16, fatG: 0.2 },
      source: "manual",
      photoUrl: null,
      createdAt: at(0, 8),
    },
    {
      id: "fl_2",
      orgId: ORG,
      clientId: "u_lucia",
      date: day(0),
      mealName: "Almuerzo",
      food: { id: "f_lomo", name: "Lomo saltado" },
      grams: 350,
      macros: { kcal: 543, proteinG: 35, carbsG: 42, fatG: 24.5 },
      source: "photo",
      photoUrl: null,
      createdAt: at(0, 13),
    },
  ]
  const checkins: Db["checkins"] = [
    {
      id: "ck_1",
      orgId: ORG,
      clientId: "u_marco",
      date: day(0),
      weightKg: 78.4,
      bodyFatPct: 18,
      measurements: { waistCm: 84, chestCm: 101 },
      photoUrls: [],
      note: "Me sentí con más energía esta semana.",
      review: null,
    },
    {
      id: "ck_2",
      orgId: ORG,
      clientId: "u_lucia",
      date: day(-7),
      weightKg: 64.2,
      bodyFatPct: null,
      measurements: { waistCm: 72 },
      photoUrls: [],
      note: null,
      review: { comment: "¡Bien! Sigue así.", by: { id: "u_diego", name: "Diego Rojas" }, at: at(-6) },
    },
    {
      id: "ck_3",
      orgId: ORG,
      clientId: "u_lucia",
      date: day(-14),
      weightKg: 65.1,
      bodyFatPct: null,
      measurements: { waistCm: 73.5 },
      photoUrls: [],
      note: null,
      review: { comment: "Buen inicio.", by: { id: "u_diego", name: "Diego Rojas" }, at: at(-13) },
    },
  ]
  const messages: MessageRow[] = [
    {
      id: "ms_1",
      orgId: ORG,
      clientId: "u_lucia",
      author: { id: "u_lucia", name: "Lucía Paredes", role: "client" },
      body: "Hola, ¿puedo cambiar la prensa por sentadilla búlgara?",
      createdAt: at(-1, 18),
      readBy: ["u_lucia"],
    },
    {
      id: "ms_2",
      orgId: ORG,
      clientId: "u_piero",
      author: { id: "u_piero", name: "Piero Vargas", role: "client" },
      body: "Esta semana no pude ir.",
      createdAt: at(-3, 10),
      readBy: ["u_piero", "u_owner"],
    },
  ]
  const now = new Date()
  const usage = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1)
    return {
      month: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
      activeClients: [3, 4, 4, 5, 6, 7][i] as number,
    }
  })
  return {
    users,
    orgs,
    members,
    invitations: [
      {
        id: "inv_demo",
        orgId: ORG,
        email: "nuevo@demo.pe",
        role: "client",
        status: "pending",
        expiresAt: at(7),
        invitedBy: "u_owner",
      },
    ],
    exercises,
    routines,
    diets,
    foods,
    workouts,
    foodLogs,
    checkins,
    messages,
    notifications: [
      {
        id: "nt_1",
        userId: "u_owner",
        kind: "message",
        title: "Mensaje de Lucía Paredes",
        body: "Hola, ¿puedo cambiar la prensa por sentadilla búlgara?",
        data: { clientId: "u_lucia" },
        org: { id: ORG, name: "Gym Titan" },
        createdAt: at(-1, 18),
        readAt: null,
      },
      {
        id: "nt_2",
        userId: "u_owner",
        kind: "membership_expiring",
        title: "Membresía por vencer",
        body: "La membresía de Piero Vargas vence en 5 días.",
        data: { clientId: "u_piero" },
        org: { id: ORG, name: "Gym Titan" },
        createdAt: at(-2, 9),
        readAt: at(-2, 10),
      },
    ],
    routineOrg,
    usage: { [ORG]: usage, [ORG2]: usage.map((u) => ({ ...u, activeClients: 0 })) },
  }
}
