// API simulada según docs/API.md y docs/API-IA.md. Solo para desarrollo (VITE_MOCK=1) y pruebas.
import { DEFAULT_BRAND_COLOR, normalizeBrandColor } from "@easygym/shared"
import { DISTRICTS, districtKey } from "@easygym/shared/districts"
import { HttpResponse, http } from "msw"
import type {
  BillingSummary,
  BillingUser,
  ClientRow,
  Invitation,
  Me,
  ReportsOverview,
  ReportsProfessional,
  Role,
  TeamMember,
} from "@/lib/api-types"
import { addDays, type Period } from "@/lib/report-format"
import { type Db, type InvitationRow, id, type MemberRow, orgOut, type UserRow } from "./db"

export type MockSession = { userId: string | null }

const err = (status: number, code: string, message: string) =>
  HttpResponse.json({ error: { code, message } }, { status })

const pad = (n: number) => String(n).padStart(2, "0")
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const today = () => ymd(new Date())

/**
 * El período entero que contiene `day` (semana lunes–domingo, mes o trimestre calendario), hasta qué día cuenta
 * (`through`: hoy si sigue en curso) y el mismo tramo del anterior (§12: diciembre al 11 contra el 1–11 de noviembre).
 */
export function periodRange(period: Period, day: string, now = today()) {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number]
  let range: { from: string; to: string }
  let prevFrom: string
  if (period === "week") {
    const weekday = (new Date(y, m - 1, d).getDay() + 6) % 7
    const from = addDays(day, -weekday)
    range = { from, to: addDays(from, 6) }
    prevFrom = addDays(from, -7)
  } else {
    const months = period === "month" ? 1 : 3
    const startM = period === "month" ? m - 1 : Math.floor((m - 1) / 3) * 3
    const first = (yy: number, mm: number) => ymd(new Date(yy, mm, 1))
    const from = first(y, startM)
    range = { from, to: addDays(first(y, startM + months), -1) }
    prevFrom = first(y, startM - months)
  }
  const through = range.to < now ? range.to : now
  const prevEnd = addDays(range.from, -1)
  const days = Math.round((Date.parse(through) - Date.parse(range.from)) / 86_400_000)
  const sameSpan = addDays(prevFrom, days)
  const previous = { from: prevFrom, to: through === range.to || sameSpan > prevEnd ? prevEnd : sameSpan }
  return { range, through, previous }
}

/** Cifras del gym demo por período (las del prototipo en el mes). */
const PERIOD_SCALE: Record<Period, number> = { week: 0.25, month: 1, quarter: 2.8 }
const PRO_STATS: Record<
  string,
  {
    compliance: number | null
    approved: number
    edited: number
    discarded: number
    minutes: number | null
    inactive: number
    diet?: number
  }
> = {
  u_karla: { compliance: 81, approved: 50, edited: 6, discarded: 2, minutes: 48, inactive: 1 },
  u_diego: { compliance: 66, approved: 40, edited: 6, discarded: 3, minutes: 95, inactive: 6 },
  u_luis: { compliance: null, diet: 68, approved: 28, edited: 5, discarded: 2, minutes: 310, inactive: 2 },
}

export function createHandlers(db: Db, session: MockSession, base = "http://localhost:8787") {
  const u = (p: string) => `${base}${p}`
  const user = () => db.users.find((x) => x.id === session.userId) ?? null
  const personOf = (x: UserRow) => ({ id: x.id, name: x.name, email: x.email, phone: x.phone, image: x.image })
  const userById = (i: string | null) => (i ? (db.users.find((x) => x.id === i) ?? null) : null)
  const staffRef = (i: string | null) => {
    const x = userById(i)
    return x ? { id: x.id, name: x.name, phone: x.phone } : null
  }
  const clientRowOut = (m: MemberRow): ClientRow => ({
    person: personOf(userById(m.userId) as UserRow),
    status: m.clientStatus ?? "active",
    endsAt: null,
    membershipEndsAt: m.membershipEndsAt ?? null,
    trainer: staffRef(m.trainerId),
    nutritionist: staffRef(m.nutritionistId),
    routine: null,
    diet: null,
    compliance: { workout: null, diet: null },
    lastWorkoutAt: null,
    lastFoodLogAt: null,
  })
  /** Persona con su foto, como la manda la API en los avisos. */
  const faceOf = (uid: string) => {
    const x = userById(uid)
    return { id: uid, name: x?.name ?? "", image: x?.image ?? null }
  }

  /** Quién pide y en qué organización (cabecera X-Org-Id). */
  function ctx(request: Request) {
    const me = user()
    if (!me) return { error: err(401, "unauthenticated", "Tu sesión terminó. Vuelve a entrar.") }
    const orgId = request.headers.get("X-Org-Id")
    const member = db.members.find((m) => m.orgId === orgId && m.userId === me.id)
    if (!orgId || !member) return { error: err(403, "forbidden", "No eres parte de esta organización.") }
    const org = db.orgs.find((o) => o.id === orgId)
    if (!org) return { error: err(404, "not_found", "No se encontró la organización.") }
    return { me, member, org }
  }
  type Ctx = Exclude<ReturnType<typeof ctx>, { error: unknown }>

  /** Paginación como la API: `limit` y `cursor` (aquí, el índice), con `X-Next-Cursor` si hay más. */
  function paged<T>(request: Request, rows: T[]) {
    const url = new URL(request.url)
    const limit = Number(url.searchParams.get("limit") ?? rows.length) || rows.length
    const start = Number(url.searchParams.get("cursor") ?? 0)
    const end = start + limit
    const headers: Record<string, string> = { "X-Total-Count": String(rows.length) }
    if (end < rows.length) headers["X-Next-Cursor"] = String(end)
    return HttpResponse.json(rows.slice(start, end), { headers })
  }
  const manager = (m: MemberRow) => m.role === "owner" || m.role === "admin"
  const clientsOf = (orgId: string, staffId: string) =>
    db.members.filter(
      (x) =>
        x.orgId === orgId &&
        x.role === "client" &&
        x.clientStatus === "active" &&
        (x.trainerId === staffId || x.nutritionistId === staffId),
    ).length

  const invitationOut = (i: InvitationRow): Invitation => ({
    ...i,
    invitedBy: { id: i.invitedBy, name: userById(i.invitedBy)?.name ?? "" },
  })

  /** Reportes: solo gimnasios, dueño o administrador. */
  function reportsDenied(c: Ctx) {
    if (c.org.kind !== "gym") return err(403, "forbidden", "Los reportes son para gimnasios.")
    if (!manager(c.member)) return err(403, "forbidden", "Solo el dueño o un administrador ve los reportes.")
    return null
  }
  const periodOf = (request: Request): Period => {
    const p = new URL(request.url).searchParams.get("period")
    return p === "week" || p === "quarter" ? p : "month"
  }
  const fromOf = (request: Request) => new URL(request.url).searchParams.get("from") ?? today()

  const face = (userId: string) => {
    const x = userById(userId)
    return { id: userId, name: x?.name ?? userId, image: x?.image ?? null }
  }
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()

  function reportsOverview(orgId: string, period: Period, day: string): ReportsOverview {
    const { range, through, previous } = periodRange(period, day)
    const scale = PERIOD_SCALE[period]
    const past = range.to < today()
    const lastWeek = periodRange("week", range.to < today() ? range.to : today()).range.from
    const pcts = [62, 64, 61, 67, 70, 69, 72, 74]
    const reviewed = Math.round(142 * scale)
    const approved = Math.round(118 * scale)
    const edited = Math.round(17 * scale)
    const users = db.usage.filter((x) => x.orgId === orgId).length
    return {
      range,
      through,
      previous,
      activeUsers: { value: period === "week" ? users - 9 : users, delta: period === "week" ? -3 : 7 },
      compliance: { value: past ? 70 : 74, deltaPoints: period === "quarter" ? 0 : 4 },
      dietCompliance: { value: past ? 61 : 63, deltaPoints: period === "quarter" ? 0 : -2 },
      retention: {
        value: Math.round((Math.max(0, users - 2) / Math.max(1, users)) * 100),
        kept: Math.max(0, users - 2),
        of: Math.max(1, users),
      },
      proposals: { reviewed, approved, edited, discarded: reviewed - approved - edited, autoApplied: 12 },
      timeToApprove: { medianMinutes: 110, deltaMinutes: period === "week" ? 12 : -25 },
      weeklyCompliance: pcts.map((pct, i) => {
        const empty = period === "quarter" && i === 0
        const planned = 16 + (i % 3) * 1.5
        return {
          weekStart: addDays(lastWeek, (i - 7) * 7),
          pct: empty ? null : pct,
          done: empty ? 0 : Math.round((planned * pct) / 100),
          planned: empty ? 0 : planned,
        }
      }),
      summary:
        period === "week" && past
          ? null
          : {
              text: "El cumplimiento sube por cuarta semana. Lo que más ayudó: ajustes aprobados en el día.",
              writtenBy: "luna",
              bullets: [
                "9 clientes llevan más de 7 días sin entrenar; 6 son de Diego.",
                "Luis tarda 5 h en aprobar dietas, el triple que el equipo.",
                "3 clientes llegaron del catálogo este mes.",
              ],
              highlights: [
                {
                  kind: "slow_approval",
                  text: "Luis tarda 5 h 10 en aprobar, el triple que el equipo.",
                  professional: face("u_luis"),
                  medianMinutes: 310,
                },
                {
                  kind: "idle_clients",
                  text: "5 clientes llevan más de 7 días sin entrenar; 3 son de Diego.",
                  clients: [
                    { client: face("u_marco"), professional: face("u_diego"), lastWorkoutAt: daysAgo(12) },
                    { client: face("u_lucia"), professional: face("u_diego"), lastWorkoutAt: daysAgo(9) },
                    { client: face("u_rosa"), professional: face("u_diego"), lastWorkoutAt: null },
                    { client: face("u_jose"), professional: face("u_karla"), lastWorkoutAt: daysAgo(8) },
                    { client: face("u_valeria"), professional: null, lastWorkoutAt: daysAgo(15) },
                  ],
                },
                { kind: "catalog", text: "3 clientes llegaron del catálogo este mes.", count: 3 },
              ],
            },
      catalog: { newClients: 3 },
    }
  }

  /** Una organización nueva con la persona como dueña (el alta por camino). */
  function createOrg(userId: string, kind: "gym" | "trainer", name: string, district: string | null) {
    const o = {
      id: id("org"),
      name,
      kind,
      timezone: "America/Lima",
      staffSeesAllClients: false,
      dailyPhotoLimit: 6,
      brandColor: DEFAULT_BRAND_COLOR,
      appTheme: "light" as const,
      logoUrl: null,
      district,
      catalogEnabled: false,
      autoApproveEquipmentSwaps: false,
    }
    db.orgs.push(o)
    db.members.push({ orgId: o.id, userId, role: "owner", clientStatus: null, trainerId: null, nutritionistId: null })
    return o
  }

  function setSession(x: UserRow) {
    session.userId = x.id
    return HttpResponse.json(
      { token: `mock-${x.id}`, user: personOf(x) },
      { headers: { "set-auth-token": `mock-${x.id}` } },
    )
  }

  return [
    // ---------- Auth (Better Auth) ----------
    http.post(u("/api/auth/sign-in/email"), async ({ request }) => {
      const body = (await request.json()) as { email: string; password: string }
      const x = db.users.find((y) => y.email === body.email.toLowerCase())
      if (!x || x.password !== body.password)
        return HttpResponse.json(
          { code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid email or password" },
          { status: 401 },
        )
      return setSession(x)
    }),
    http.post(u("/api/auth/sign-up/email"), async ({ request }) => {
      const body = (await request.json()) as { email: string; password: string; name: string }
      const email = body.email.toLowerCase()
      if (db.users.some((y) => y.email === email))
        return HttpResponse.json({ code: "USER_ALREADY_EXISTS", message: "User already exists" }, { status: 422 })
      const x: UserRow = { id: id("u"), name: body.name, email, phone: null, image: null, password: body.password }
      db.users.push(x)
      return setSession(x)
    }),
    http.post(u("/api/auth/sign-out"), () => {
      session.userId = null
      return HttpResponse.json({ success: true })
    }),
    http.get(u("/api/auth/get-session"), () => {
      const x = user()
      return HttpResponse.json(
        x
          ? {
              user: { ...personOf(x), emailVerified: x.emailVerified ?? true },
              session: { id: "s", userId: x.id, token: `mock-${x.id}` },
            }
          : null,
      )
    }),
    http.post(u("/api/auth/send-verification-email"), () => HttpResponse.json({ status: true })),
    http.post(u("/api/auth/change-password"), async ({ request }) => {
      const x = user()
      if (!x) return HttpResponse.json({ code: "UNAUTHORIZED", message: "Unauthorized" }, { status: 401 })
      const body = (await request.json()) as { currentPassword: string; newPassword: string }
      if (body.currentPassword !== x.password)
        return HttpResponse.json({ code: "INVALID_PASSWORD", message: "Invalid password" }, { status: 400 })
      x.password = body.newPassword
      return HttpResponse.json({ token: null, user: personOf(x) })
    }),
    http.get(u("/api/auth/list-sessions"), () => {
      const x = user()
      if (!x) return HttpResponse.json({ code: "UNAUTHORIZED", message: "Unauthorized" }, { status: 401 })
      const now = new Date().toISOString()
      return HttpResponse.json([
        { id: "s", token: `mock-${x.id}`, userId: x.id, userAgent: navigator.userAgent, updatedAt: now },
      ])
    }),
    http.post(u("/api/auth/revoke-other-sessions"), () => HttpResponse.json({ status: true })),
    http.post(u("/api/auth/revoke-sessions"), () => {
      session.userId = null
      return HttpResponse.json({ status: true })
    }),
    http.post(u("/api/auth/delete-user"), async ({ request }) => {
      const x = user()
      if (!x) return HttpResponse.json({ code: "UNAUTHORIZED", message: "Unauthorized" }, { status: 401 })
      const body = (await request.json()) as { password?: string }
      if (body.password !== x.password)
        return HttpResponse.json({ code: "INVALID_PASSWORD", message: "Invalid password" }, { status: 400 })
      const owned = db.members.filter((m) => m.userId === x.id && m.role === "owner")
      if (owned.length)
        return HttpResponse.json(
          {
            error: {
              code: "conflict",
              reason: "OWNS_ORGANIZATIONS",
              message: "Antes de eliminar tu cuenta, pasa la organización a otra persona o elimínala.",
            },
          },
          { status: 409 },
        )
      db.members = db.members.filter((m) => m.userId !== x.id)
      db.users = db.users.filter((y) => y.id !== x.id)
      session.userId = null
      return HttpResponse.json({ success: true, message: "User deleted" })
    }),
    http.post(u("/api/auth/request-password-reset"), () => HttpResponse.json({ status: true })),
    http.post(u("/api/auth/reset-password"), () => HttpResponse.json({ status: true })),

    // ---------- Yo y organizaciones ----------
    http.patch(u("/api/me"), async ({ request }) => {
      const x = user()
      if (!x) return err(401, "unauthenticated", "Tu sesión terminó. Vuelve a entrar.")
      const body = (await request.json()) as { name?: string; phone?: string | null }
      if (body.name !== undefined) x.name = body.name
      if (body.phone !== undefined) x.phone = body.phone
      return HttpResponse.json(personOf(x))
    }),
    http.put(u("/api/me/photo"), async ({ request }) => {
      const x = user()
      if (!x) return err(401, "unauthenticated", "Tu sesión terminó. Vuelve a entrar.")
      const file = (await request.formData()).get("file")
      if (!(file instanceof Blob)) return err(400, "invalid", "Falta la imagen.")
      if (file.size > 10 * 1024 * 1024) return err(400, "invalid", "La foto pesa más de 10 MB.")
      x.image =
        typeof URL.createObjectURL === "function"
          ? URL.createObjectURL(file)
          : `http://localhost:8787/api/avatars/${x.id}/${id("f")}.jpg`
      return HttpResponse.json(personOf(x))
    }),
    http.delete(u("/api/me/photo"), () => {
      const x = user()
      if (!x) return err(401, "unauthenticated", "Tu sesión terminó. Vuelve a entrar.")
      x.image = null
      return HttpResponse.json(personOf(x))
    }),
    // Revisión de la plataforma (solo `platformRole = "staff"`).
    http.get(u("/api/admin/reviews"), ({ request }) => {
      const x = user()
      if (!x) return err(401, "unauthenticated", "Tu sesión terminó. Vuelve a entrar.")
      if (x.platformRole !== "staff") return err(403, "forbidden", "Esto es del equipo de Rutina Club.")
      const status = new URL(request.url).searchParams.get("status") ?? "held"
      const items = db.reviews
        .filter((r) => r.status === status)
        .sort((a, b) => Number(b.queued) - Number(a.queued) || b.createdAt.localeCompare(a.createdAt))
      return HttpResponse.json(items)
    }),
    http.post(u("/api/admin/reviews/:id/decide"), async ({ params, request }) => {
      const x = user()
      if (!x) return err(401, "unauthenticated", "Tu sesión terminó. Vuelve a entrar.")
      if (x.platformRole !== "staff") return err(403, "forbidden", "Esto es del equipo de Rutina Club.")
      const r = db.reviews.find((y) => y.id === params.id)
      if (!r) return err(404, "not_found", "La reseña ya no existe.")
      const input = (await request.json()) as { status: "published" | "removed"; note: string }
      if (!input.note?.trim()) return err(422, "validation_error", "Escribe por qué.")
      Object.assign(r, { status: input.status, queued: false, reports: 0 })
      const { professional: _p, queued: _q, reports: _r, moderation: _m, ...out } = r
      return HttpResponse.json(out)
    }),
    http.get(u("/api/me"), () => {
      const x = user()
      if (!x) return err(401, "unauthenticated", "Tu sesión terminó. Vuelve a entrar.")
      const me: Me = {
        user: { ...personOf(x), emailVerified: x.emailVerified ?? true, platformRole: x.platformRole ?? null },
        profileComplete: 0,
        clearance: null,
        pendingProfileQuestions: false,
        memberships: db.members
          .filter((m) => m.userId === x.id)
          .map((m) => ({
            org: orgOut(db.orgs.find((o) => o.id === m.orgId) as Db["orgs"][number]),
            role: m.role,
            clientStatus: m.clientStatus,
            disciplines: m.role === "client" ? [] : m.role === "nutritionist" ? ["nutrition"] : ["training"],
          })),
      }
      return HttpResponse.json(me)
    }),
    // Alta por camino (docs/API-IA.md §2.2): `POST /api/orgs` se retiró.
    http.post(u("/api/onboarding/gym"), async ({ request }) => {
      const x = user()
      if (!x) return err(401, "unauthenticated", "Tu sesión terminó.")
      const body = (await request.json()) as { name: string; district: string; brandColor?: string }
      if (!body.name?.trim() || !body.district?.trim()) return err(400, "invalid", "Revisa los datos.")
      const key = districtKey(body.district)
      return HttpResponse.json(
        { org: orgOut(createOrg(x.id, "gym", body.name.trim(), key ? DISTRICTS[key].name : body.district.trim())) },
        { status: 201 },
      )
    }),
    http.post(u("/api/onboarding/professional"), async ({ request }) => {
      const x = user()
      if (!x) return err(401, "unauthenticated", "Tu sesión terminó.")
      const body = (await request.json()) as { spaceName: string; disciplines: string[] }
      if (!body.spaceName?.trim() || !body.disciplines?.length) return err(400, "invalid", "Revisa los datos.")
      return HttpResponse.json(
        { org: orgOut(createOrg(x.id, "trainer", body.spaceName.trim(), null)) },
        { status: 201 },
      )
    }),
    http.get(u("/api/orgs/current"), ({ request }) => {
      const c = ctx(request)
      return "error" in c ? c.error : HttpResponse.json(orgOut(c.org))
    }),
    http.patch(u("/api/orgs/current"), async ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      if (!manager(c.member)) return err(403, "forbidden", "No tienes permiso para esto.")
      const body = (await request.json()) as Record<string, unknown>
      if (body.brandColor !== undefined) {
        const hex = normalizeBrandColor(String(body.brandColor))
        if (!hex) return err(400, "invalid", "El color no es válido.")
        c.org.brandColor = hex
      }
      for (const k of [
        "name",
        "timezone",
        "staffSeesAllClients",
        "dailyPhotoLimit",
        "appTheme",
        "district",
        "catalogEnabled",
        "autoApproveEquipmentSwaps",
      ] as const)
        if (body[k] !== undefined) (c.org as Record<string, unknown>)[k] = body[k]
      return HttpResponse.json(orgOut(c.org))
    }),
    http.post(u("/api/orgs/current/transfer"), async ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      if (c.member.role !== "owner") return err(403, "forbidden", "Solo el dueño puede pasar la organización.")
      const { userId } = (await request.json()) as { userId: string }
      const target = db.members.find((m) => m.orgId === c.org.id && m.userId === userId && m.role !== "client")
      if (!target) return err(404, "not_found", "Esa persona no está en el equipo.")
      target.role = "owner"
      c.member.role = "admin"
      return HttpResponse.json({ ok: true })
    }),
    http.delete(u("/api/orgs/current"), async ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      if (c.member.role !== "owner") return err(403, "forbidden", "Solo el dueño puede eliminar la organización.")
      const { confirmName } = (await request.json()) as { confirmName: string }
      if (confirmName !== c.org.name) return err(400, "invalid", "El nombre no coincide.")
      db.members = db.members.filter((m) => m.orgId !== c.org.id)
      db.orgs = db.orgs.filter((o) => o.id !== c.org.id)
      return new HttpResponse(null, { status: 204 })
    }),
    http.post(u("/api/orgs/current/logo"), async ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const form = await request.formData()
      const file = form.get("file")
      if (!(file instanceof Blob)) return err(400, "invalid", "Falta la imagen.")
      c.org.logoUrl = typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : "/api/public/logos/demo"
      return HttpResponse.json(orgOut(c.org))
    }),
    http.delete(u("/api/orgs/current/logo"), ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      c.org.logoUrl = null
      return HttpResponse.json(orgOut(c.org))
    }),

    // ---------- Invitaciones y equipo ----------
    http.get(u("/api/public/invitations/:id"), ({ params }) => {
      const inv = db.invitations.find((i) => i.id === params.id)
      if (!inv) return err(404, "not_found", "No encontramos esta invitación.")
      const o = db.orgs.find((x) => x.id === inv.orgId) as Db["orgs"][number]
      const out = orgOut(o)
      return HttpResponse.json({
        id: inv.id,
        email: inv.email,
        role: inv.role,
        status: inv.status,
        expiresAt: inv.expiresAt,
        org: { name: out.name, kind: out.kind, brand: out.brand },
      })
    }),
    http.post(u("/api/invitations"), async ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const body = (await request.json()) as { email: string; role: Role }
      if ((c.member.role === "trainer" || c.member.role === "nutritionist") && body.role !== "client")
        return err(403, "forbidden", "Solo puedes invitar clientes.")
      if (c.member.role === "admin" && body.role === "owner")
        return err(403, "forbidden", "No puedes invitar a otro dueño.")
      const inv: InvitationRow = {
        id: id("inv"),
        orgId: c.org.id,
        email: body.email,
        channel: "email",
        name: null,
        phone: null,
        role: body.role,
        status: "pending",
        expiresAt: new Date(Date.now() + 7 * 864e5).toISOString(),
        invitedBy: c.me.id,
      }
      db.invitations.push(inv)
      return HttpResponse.json({ invitation: invitationOut(inv), link: `http://localhost:3000/invitacion/${inv.id}` })
    }),
    http.post(u("/api/invitations/:id/resend"), ({ request, params }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const inv = db.invitations.find((i) => i.id === params.id && i.orgId === c.org.id && i.status === "pending")
      if (!inv) return err(404, "not_found", "No encontramos la invitación.")
      if (!manager(c.member) && inv.invitedBy !== c.me.id) return err(403, "forbidden", "No tienes permiso para esto.")
      inv.expiresAt = new Date(Date.now() + 7 * 864e5).toISOString()
      const link =
        inv.channel === "link" ? `http://localhost:3000/i/${id("code")}` : `http://localhost:3000/invitacion/${inv.id}`
      return HttpResponse.json({ invitation: invitationOut(inv), link })
    }),
    http.get(u("/api/invitations"), ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      return HttpResponse.json(
        db.invitations
          .filter((i) => i.orgId === c.org.id && i.status === "pending")
          .filter((i) => manager(c.member) || i.invitedBy === c.me.id)
          .map(invitationOut),
      )
    }),
    http.delete(u("/api/invitations/:id"), ({ request, params }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const inv = db.invitations.find((i) => i.id === params.id && i.orgId === c.org.id)
      if (inv) inv.status = "canceled"
      return new HttpResponse(null, { status: 204 })
    }),
    http.post(u("/api/invitations/:id/accept"), ({ params }) => {
      const x = user()
      if (!x) return err(401, "unauthenticated", "Entra para aceptar.")
      const inv = db.invitations.find((i) => i.id === params.id)
      if (inv?.status !== "pending") return err(404, "not_found", "La invitación ya no sirve.")
      if ((inv.email ?? "").toLowerCase() !== x.email)
        return err(403, "forbidden", "La invitación es para otro correo.")
      inv.status = "accepted"
      db.members.push({
        orgId: inv.orgId,
        userId: x.id,
        role: inv.role,
        clientStatus: inv.role === "client" ? "active" : null,
        trainerId: null,
        nutritionistId: null,
      })
      return HttpResponse.json({
        org: orgOut(db.orgs.find((o) => o.id === inv.orgId) as Db["orgs"][number]),
        role: inv.role,
      })
    }),
    http.get(u("/api/clients"), ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      if (c.member.role === "client") return err(403, "forbidden", "No tienes permiso para esto.")
      const url = new URL(request.url)
      const q = (url.searchParams.get("q") ?? "").toLowerCase()
      const missing = url.searchParams.get("missing")
      const staffId = url.searchParams.get("staffId")
      const rows = db.members
        .filter((m) => m.orgId === c.org.id && m.role === "client" && m.clientStatus === "active")
        .filter((m) => missing !== "trainer" || !m.trainerId)
        .filter((m) => missing !== "nutritionist" || !m.nutritionistId)
        .filter((m) => !staffId || m.trainerId === staffId || m.nutritionistId === staffId)
        .map(clientRowOut)
        .filter((r) => !q || r.person.name.toLowerCase().includes(q) || r.person.email.toLowerCase().includes(q))
        .sort((a, b) => a.person.name.localeCompare(b.person.name))
      return paged(request, rows)
    }),
    http.get(u("/api/clients/:userId"), ({ request, params }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const row = db.members.find((m) => m.orgId === c.org.id && m.userId === params.userId && m.role === "client")
      if (!row) return err(404, "not_found", "No encontramos a ese cliente.")
      return HttpResponse.json({
        ...clientRowOut(row),
        goal: null,
        heightCm: null,
        birthDate: null,
        sex: null,
        notes: row.notes ?? null,
        latestCheckin: null,
      })
    }),
    http.patch(u("/api/clients/:userId"), async ({ request, params }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      if (!manager(c.member)) return err(403, "forbidden", "Solo el dueño o un administrador cambia la asignación.")
      const row = db.members.find((m) => m.orgId === c.org.id && m.userId === params.userId && m.role === "client")
      if (!row) return err(404, "not_found", "No encontramos a ese cliente.")
      const body = (await request.json()) as {
        trainerId?: string | null
        nutritionistId?: string | null
        membershipEndsAt?: string | null
        notes?: string | null
      }
      if (body.membershipEndsAt !== undefined) row.membershipEndsAt = body.membershipEndsAt
      if (body.notes !== undefined) row.notes = body.notes
      const can = { trainerId: ["trainer", "owner", "admin"], nutritionistId: ["nutritionist", "owner", "admin"] }
      for (const k of ["trainerId", "nutritionistId"] as const) {
        const v = body[k]
        if (v === undefined) continue
        if (v !== null && !db.members.some((m) => m.orgId === c.org.id && m.userId === v && can[k].includes(m.role)))
          return err(400, "invalid", "Esa persona no puede atender a este cliente.")
        row[k] = v
      }
      return HttpResponse.json(clientRowOut(row))
    }),
    http.get(u("/api/team"), ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      if (c.member.role === "client") return err(403, "forbidden", "No tienes permiso para esto.")
      const rows: TeamMember[] = db.members
        .filter((m) => m.orgId === c.org.id && m.role !== "client")
        .map((m) => ({
          person: personOf(userById(m.userId) as UserRow),
          role: m.role,
          clientsCount: db.members.filter(
            (x) => x.orgId === c.org.id && (x.trainerId === m.userId || x.nutritionistId === m.userId),
          ).length,
          disciplines: m.disciplines ?? (m.role === "nutritionist" ? ["nutrition"] : ["training"]),
          title: db.staff[m.userId]?.title ?? null,
          catalog: db.staff[m.userId]?.catalog ?? null,
          lastActiveAt: db.staff[m.userId]?.lastActiveAt ?? null,
        }))
      return HttpResponse.json(rows)
    }),
    http.patch(u("/api/team/:userId"), async ({ request, params }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      if (!manager(c.member)) return err(403, "forbidden", "No tienes permiso para esto.")
      const m = db.members.find((x) => x.orgId === c.org.id && x.userId === params.userId && x.role !== "client")
      const patch = (await request.json()) as { role?: Role; disciplines?: ("training" | "nutrition")[] }
      if (patch.disciplines && m) {
        m.disciplines = [...new Set(patch.disciplines)]
        if (!patch.role) return HttpResponse.json({ ok: true })
      }
      if (!m || m.role === "owner") return err(403, "forbidden", "No se puede cambiar al dueño.")
      if (patch.role) m.role = patch.role
      return HttpResponse.json({ ok: true })
    }),
    http.delete(u("/api/team/:userId"), ({ request, params }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const m = db.members.find((x) => x.orgId === c.org.id && x.userId === params.userId && x.role !== "client")
      if (!m || m.role === "owner") return err(403, "forbidden", "No se puede quitar al dueño.")
      db.members = db.members.filter((x) => x !== m)
      for (const x of db.members) {
        if (x.orgId !== c.org.id) continue
        if (x.trainerId === m.userId) x.trainerId = null
        if (x.nutritionistId === m.userId) x.nutritionistId = null
      }
      return new HttpResponse(null, { status: 204 })
    }),

    // ---------- Usuarios de la cuenta (§10.2) ----------
    http.get(u("/api/billing/summary"), ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      if (c.org.kind === "personal") return err(403, "forbidden", "Tu cuenta personal se ve en Mi suscripción.")
      if (!manager(c.member))
        return err(403, "forbidden", "Solo el dueño o un administrador ve los usuarios de la cuenta.")
      const used = db.usage.filter((x) => x.orgId === c.org.id)
      const catalog = used.filter((x) => x.origin === "catalog").length
      const paused = used.filter((x) => x.origin !== "catalog" && x.status !== "active").length
      const month = new Date().toISOString().slice(0, 7)
      const out: BillingSummary = {
        month,
        closesOn: `${month}-28`,
        activeToday: Math.max(0, used.filter((x) => x.status === "active").length - 4),
        joinedThisMonth: 6,
        fromCatalogThisMonth: catalog,
        billable: used.length,
        breakdown: { activeAndUsed: used.length - catalog - paused, pausedAfterUse: paused, catalog },
        pendingInvitations: db.invitations.filter(
          (i) => i.orgId === c.org.id && i.role === "client" && i.status === "pending",
        ).length,
        history: [],
      }
      return HttpResponse.json(out)
    }),
    http.get(u("/api/billing/users"), ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      if (c.org.kind === "personal" || !manager(c.member))
        return err(403, "forbidden", "Solo el dueño o un administrador ve los usuarios de la cuenta.")
      const rows: BillingUser[] = db.usage
        .filter((x) => x.orgId === c.org.id)
        .map(({ orgId: _o, ...x }) => ({ ...x, pausedAt: x.status === "active" ? null : x.firstUseAt }))
      return paged(request, rows)
    }),

    // ---------- Reportes (§12.1) ----------
    http.get(u("/api/reports/overview"), ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const denied = reportsDenied(c)
      if (denied) return denied
      return HttpResponse.json(reportsOverview(c.org.id, periodOf(request), fromOf(request)))
    }),
    http.get(u("/api/reports/professionals"), ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const denied = reportsDenied(c)
      if (denied) return denied
      const scale = PERIOD_SCALE[periodOf(request)]
      const rows: ReportsProfessional[] = db.members
        .filter((m) => m.orgId === c.org.id && m.role !== "client")
        .map((m) => {
          const x = userById(m.userId) as UserRow
          const s = PRO_STATS[m.userId] ?? {
            compliance: null,
            approved: 0,
            edited: 0,
            discarded: 0,
            minutes: null,
            inactive: 0,
          }
          return {
            person: { id: x.id, name: x.name, image: x.image, email: x.email },
            role: m.role,
            title: db.staff[m.userId]?.title ?? null,
            clients: clientsOf(c.org.id, m.userId),
            compliance: s.compliance,
            dietCompliance: s.diet ?? null,
            proposals: {
              approved: Math.round(s.approved * scale),
              edited: Math.round(s.edited * scale),
              discarded: Math.round(s.discarded * scale),
            },
            timeToApproveMedianMinutes: s.minutes,
            inactive7d: s.inactive,
          }
        })
      return HttpResponse.json(rows)
    }),

    // ---------- Avisos ----------
    http.get(u("/api/notifications"), ({ request }) => {
      const x = user()
      if (!x) return err(401, "unauthenticated", "Tu sesión terminó. Vuelve a entrar.")
      const orgId = new URL(request.url).searchParams.get("orgId")
      const mine = db.notifications
        .filter((n) => n.userId === x.id && (!orgId || n.org?.id === orgId))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      return HttpResponse.json({
        items: mine.map(({ userId: _u, ...n }) => ({
          ...n,
          person: n.data.clientId && n.data.clientId !== x.id ? faceOf(n.data.clientId) : null,
        })),
        unreadCount: mine.filter((n) => !n.readAt).length,
        nextCursor: null,
      })
    }),
    http.post(u("/api/notifications/read"), async ({ request }) => {
      const x = user()
      if (!x) return err(401, "unauthenticated", "Tu sesión terminó. Vuelve a entrar.")
      const body = (await request.json()) as { ids?: string[]; orgId?: string }
      const now = new Date().toISOString()
      for (const n of db.notifications)
        if (
          n.userId === x.id &&
          !n.readAt &&
          (body.ids ? body.ids.includes(n.id) : !body.orgId || n.org?.id === body.orgId)
        )
          n.readAt = now
      return HttpResponse.json({
        unreadCount: db.notifications.filter((n) => n.userId === x.id && !n.readAt).length,
      })
    }),
  ]
}
