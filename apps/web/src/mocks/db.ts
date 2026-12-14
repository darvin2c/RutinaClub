// Datos simulados de la API (solo desarrollo y pruebas, con VITE_MOCK=1 o en vitest).
// Imitan el contrato de docs/API.md y docs/API-IA.md (§10, §12) con un gym demo: dueno@demo.pe / demo1234.
import { brandPalette } from "@easygym/shared"
import type { AdminReview } from "@easygym/shared/api-ia-types"
import type { AppNotification, Brand, ClientStatus, Org, OrgKind, Person, Role, TeamMember } from "@/lib/api-types"

export type UserRow = Person & { password: string; emailVerified?: boolean; platformRole?: "staff" | null }
export type MemberRow = {
  orgId: string
  userId: string
  role: Role
  clientStatus: ClientStatus | null
  trainerId: string | null
  nutritionistId: string | null
  /** Solo clientes: hasta cuándo va su membresía y las notas del equipo. */
  membershipEndsAt?: string | null
  notes?: string | null
  /** Solo equipo: qué hace (si falta, lo de su rol). */
  disciplines?: ("training" | "nutrition")[]
}
export type OrgRow = Omit<Org, "brand"> & { brandColor: string; appTheme: "light" | "dark"; logoUrl: string | null }
export type InvitationRow = {
  id: string
  orgId: string
  email: string | null
  channel: "email" | "link"
  name: string | null
  phone: string | null
  role: Role
  status: "pending" | "accepted" | "expired" | "canceled"
  expiresAt: string
  invitedBy: string
}
export type NotificationRow = Omit<AppNotification, "person"> & { userId: string }
/** Lo que el equipo muestra de cada persona además de su membresía (§12.2). */
export type StaffExtra = { title?: string | null; catalog: TeamMember["catalog"]; lastActiveAt: string | null }
/** Quien usó la app en el mes (§10.2), en orden de primer uso. */
export type UsageRow = {
  orgId: string
  client: { id: string; name: string; image: string | null }
  firstUseAt: string
  origin: "invited" | "catalog"
  status: "active" | "inactive"
}

export type Db = {
  users: UserRow[]
  orgs: OrgRow[]
  members: MemberRow[]
  invitations: InvitationRow[]
  notifications: NotificationRow[]
  staff: Record<string, StaffExtra>
  usage: UsageRow[]
  /** Reseñas del catálogo, para la revisión de la plataforma. */
  reviews: AdminReview[]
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

/** Hoy + `offset` días, a la hora dada (hora local). */
export const at = (offset: number, hour = 9, minute = 0) => {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  d.setHours(hour, minute, 0, 0)
  return d.toISOString()
}

function person(idv: string, name: string, email: string, phone: string | null = null): UserRow {
  return { id: idv, name, email, phone, image: null, password: "demo1234" }
}

export const ORG = "org_titan"
export const ORG2 = "org_diego"

const FIRST = ["Camila", "Mateo", "Valentina", "Sebastián", "Daniela", "Joaquín", "Fernanda", "Gabriel", "Mariana"]
const LAST = ["Quispe", "Flores", "Sánchez", "Ramírez", "Torres", "Mendoza", "Vargas"]

export function createDb(): Db {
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
    { ...person("u_staff", "Equipo Rutina Club", "equipo@demo.pe"), platformRole: "staff" },
  ]
  const base = { kind: "gym" as OrgKind, timezone: "America/Lima", staffSeesAllClients: false }
  const orgs: OrgRow[] = [
    {
      ...base,
      id: ORG,
      name: "Gym Titan",
      dailyPhotoLimit: 6,
      brandColor: "#ff5a1f",
      appTheme: "light",
      logoUrl: null,
      district: null,
      catalogEnabled: true,
      autoApproveEquipmentSwaps: false,
    },
    {
      ...base,
      id: ORG2,
      name: "Diego Rojas Coach",
      kind: "trainer" as OrgKind,
      dailyPhotoLimit: 6,
      brandColor: "#ea580c",
      appTheme: "dark",
      logoUrl: null,
      district: null,
      catalogEnabled: false,
      autoApproveEquipmentSwaps: false,
    },
  ]
  const staff = (userId: string, role: Role, orgId = ORG): MemberRow => ({
    orgId,
    userId,
    role,
    clientStatus: null,
    trainerId: null,
    nutritionistId: null,
  })
  const daysFromToday = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
  const client = (userId: string, extra: Partial<MemberRow> = {}): MemberRow => ({
    orgId: ORG,
    userId,
    role: "client",
    clientStatus: "active",
    trainerId: null,
    nutritionistId: null,
    ...extra,
  })
  const members: MemberRow[] = [
    staff("u_owner", "owner"),
    staff("u_diego", "trainer"),
    staff("u_karla", "trainer"),
    staff("u_luis", "nutritionist"),
    staff("u_owner", "admin", ORG2),
    client("u_lucia", { trainerId: "u_diego", nutritionistId: "u_luis" }),
    client("u_marco", { trainerId: "u_diego" }),
    client("u_andrea", {
      trainerId: "u_karla",
      nutritionistId: "u_luis",
      membershipEndsAt: daysFromToday(20),
      notes: "Lesión antigua de rodilla: nada de saltos.",
    }),
    client("u_jose", { trainerId: "u_karla", membershipEndsAt: daysFromToday(-3) }),
    client("u_rosa", { trainerId: "u_diego", nutritionistId: "u_luis" }),
    client("u_valeria"),
    client("u_piero", { clientStatus: "inactive", trainerId: "u_karla" }),
  ]

  // Usaron la app este mes: los clientes de arriba y otros más, para que la lista tenga varias páginas.
  const usage: UsageRow[] = members
    .filter((m) => m.role === "client")
    .map((m, i) => {
      const u = users.find((x) => x.id === m.userId) as UserRow
      return {
        orgId: ORG,
        client: { id: u.id, name: u.name, image: u.image },
        firstUseAt: at(-Math.min(9, new Date().getDate() - 1), 7 + i),
        origin: i === 5 ? ("catalog" as const) : ("invited" as const),
        status: m.clientStatus === "inactive" ? ("inactive" as const) : ("active" as const),
      }
    })
  for (let i = 0; i < 56; i++) {
    usage.push({
      orgId: ORG,
      client: { id: `u_uso_${i}`, name: `${FIRST[i % FIRST.length]} ${LAST[i % LAST.length]}`, image: null },
      firstUseAt: at(-Math.min(i % 9, new Date().getDate() - 1), 8 + (i % 12), i % 60),
      origin: i % 14 === 3 ? "catalog" : "invited",
      status: i % 19 === 7 ? "inactive" : "active",
    })
  }
  usage.sort((a, b) => a.firstUseAt.localeCompare(b.firstUseAt) || a.client.id.localeCompare(b.client.id))

  const review = (
    rid: string,
    author: string,
    pro: [string, string],
    r: Partial<AdminReview> & Pick<AdminReview, "stars" | "status">,
  ): AdminReview => ({
    id: rid,
    author: { displayName: author },
    tags: [],
    comment: null,
    reply: null,
    createdAt: at(-2, 19, 30),
    editedAt: null,
    professional: { userId: pro[0], name: pro[1] },
    queued: false,
    reports: 0,
    moderation: null,
    ...r,
  })
  const reviews: AdminReview[] = [
    review("rev_1", "Lucía P.", ["u_karla", "Karla Mendoza"], {
      stars: 1,
      status: "held",
      queued: true,
      comment: "No contesta nunca y la rutina es copiada de internet, una estafa total.",
      moderation: { scores: { harassment: 0.62 }, reason: "Puede ser un ataque personal" },
      createdAt: at(0, 8, 15),
    }),
    review("rev_2", "Marco Q.", ["u_diego", "Diego Rojas"], {
      stars: 5,
      status: "held",
      queued: true,
      reports: 3,
      tags: ["responde_rapido", "me_motiva"],
      comment: "Diego me cambió la rutina cuando me lesioné la rodilla y me escribe cada semana.",
      createdAt: at(-1, 20, 40),
    }),
    review("rev_3", "Rosa C.", ["u_luis", "Luis Torres"], {
      stars: 4,
      status: "published",
      tags: ["explica_bien"],
      comment: "Me explicó la dieta paso a paso.",
      createdAt: at(-6, 12, 0),
    }),
    review("rev_4", "Piero V.", ["u_karla", "Karla Mendoza"], {
      stars: 1,
      status: "removed",
      comment: "Texto con insultos.",
      createdAt: at(-9, 22, 5),
    }),
  ]

  return {
    reviews,
    users,
    orgs,
    members,
    invitations: [
      {
        id: "inv_demo",
        orgId: ORG,
        email: "nuevo@demo.pe",
        channel: "email",
        name: null,
        phone: null,
        role: "client",
        status: "pending",
        expiresAt: at(7),
        invitedBy: "u_diego",
      },
      {
        id: "inv_rosa",
        orgId: ORG,
        email: null,
        channel: "link",
        name: "Rosa Alvarado",
        phone: "+51 977 000 111",
        role: "nutritionist",
        status: "pending",
        expiresAt: at(5),
        invitedBy: "u_owner",
      },
    ],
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
    staff: {
      u_owner: { catalog: null, lastActiveAt: at(0, 9, 10) },
      u_karla: { title: "Entrenadora", catalog: { visible: true, rating: 4.9 }, lastActiveAt: at(0, 10, 22) },
      u_diego: { catalog: { visible: true, rating: 4.6 }, lastActiveAt: at(-1, 19, 40) },
      u_luis: { catalog: { visible: false, rating: null }, lastActiveAt: at(-6, 8, 5) },
    },
    usage,
  }
}
