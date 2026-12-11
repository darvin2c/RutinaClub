// API simulada según docs/API.md. Solo para desarrollo (VITE_MOCK=1) y pruebas.
import { DEFAULT_BRAND_COLOR, normalizeBrandColor } from "@easygym/shared"
import { HttpResponse, http } from "msw"
import type {
  ClientDetail,
  ClientRow,
  Dashboard,
  DietInput,
  Exercise,
  Food,
  Me,
  Role,
  Routine,
  RoutineInput,
  Thread,
} from "@/lib/api-types"
import { type Db, id, type MemberRow, type MessageRow, orgOut, type UserRow } from "./db"

export type MockSession = { userId: string | null }

const err = (status: number, code: string, message: string) =>
  HttpResponse.json({ error: { code, message } }, { status })
const today = () => new Date().toISOString().slice(0, 10)

export function createHandlers(db: Db, session: MockSession, base = "http://localhost:8787") {
  const u = (p: string) => `${base}${p}`
  const user = () => db.users.find((x) => x.id === session.userId) ?? null
  const personOf = (x: UserRow) => ({ id: x.id, name: x.name, email: x.email, phone: x.phone, image: x.image })
  const userById = (i: string | null) => (i ? (db.users.find((x) => x.id === i) ?? null) : null)
  const staffRef = (i: string | null) => {
    const x = userById(i)
    return x ? { id: x.id, name: x.name, phone: x.phone } : null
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
  /** Persona con su foto, como la manda la API en mensajes, hilos y avisos. */
  const faceOf = (uid: string) => {
    const x = userById(uid)
    return { id: uid, name: x?.name ?? "", image: x?.image ?? null }
  }
  const messageOut = ({ orgId: _o, clientId: _c, readBy, photoUrls, ...m }: MessageRow) => ({
    ...m,
    author: { ...m.author, image: userById(m.author.id)?.image ?? null },
    photoUrls: photoUrls ?? [],
    readBy: readBy.filter((uid) => uid !== m.author.id).map(faceOf),
  })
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

  function visibleClients(orgId: string, member: MemberRow, staffSeesAll: boolean) {
    return db.members.filter(
      (m) =>
        m.orgId === orgId &&
        m.role === "client" &&
        (manager(member) || staffSeesAll || m.trainerId === member.userId || m.nutritionistId === member.userId),
    )
  }

  function clientRow(m: MemberRow): ClientRow {
    const p = userById(m.userId) as UserRow
    const routine = db.routines.find((r) => r.clientId === m.userId && db.routineOrg[r.id] === m.orgId)
    const diet = db.diets.find((d) => d.clientId === m.userId && d.orgId === m.orgId)
    const lastW = db.workouts.filter((w) => w.clientId === m.userId && w.orgId === m.orgId).at(-1)
    const lastF = db.foodLogs.filter((f) => f.clientId === m.userId && f.orgId === m.orgId).at(-1)
    return {
      person: personOf(p),
      status: m.clientStatus ?? "active",
      endsAt: m.endsAt,
      membershipEndsAt: m.membershipEndsAt,
      trainer: staffRef(m.trainerId),
      nutritionist: staffRef(m.nutritionistId),
      routine: routine ? { id: routine.id, name: routine.name } : null,
      diet: diet ? { id: diet.id, name: diet.name } : null,
      compliance: {
        workout: routine ? (p.name.length * 7) % 100 : null,
        diet: diet ? (p.name.length * 5) % 100 : null,
      },
      lastWorkoutAt: lastW?.startedAt ?? null,
      lastFoodLogAt: lastF?.createdAt ?? null,
    }
  }

  function clientDetail(m: MemberRow): ClientDetail {
    const checkins = db.checkins.filter((c) => c.clientId === m.userId && c.orgId === m.orgId)
    const latest = [...checkins].sort((a, b) => b.date.localeCompare(a.date))[0]
    const { orgId: _o, ...latestOut } = latest ?? ({} as (typeof checkins)[number])
    return {
      ...clientRow(m),
      goal: m.goal,
      heightCm: m.heightCm,
      birthDate: m.birthDate,
      sex: m.sex,
      notes: m.notes,
      latestCheckin: latest ? latestOut : null,
    }
  }

  function canAccessClient(c: { org: Db["orgs"][number]; member: MemberRow }, clientId: string) {
    return visibleClients(c.org.id, c.member, c.org.staffSeesAllClients).find((m) => m.userId === clientId) ?? null
  }

  function buildRoutine(
    input: RoutineInput,
    existing: Routine | null,
    clientId: string | null,
    creator: UserRow,
  ): Routine {
    const rid = existing?.id ?? id("rt")
    return {
      id: rid,
      name: input.name,
      description: input.description ?? null,
      isTemplate: input.isTemplate,
      clientId: existing?.clientId ?? clientId,
      startDate: existing?.startDate ?? null,
      createdBy: existing?.createdBy ?? { id: creator.id, name: creator.name },
      days: input.days.map((d, i) => ({
        id: id("day"),
        name: d.name,
        order: i,
        exercises: d.exercises.map((e, j) => ({
          id: id("re"),
          order: j,
          exercise: db.exercises.find((x) => x.id === e.exerciseId) as Exercise,
          sets: e.sets,
          repsMin: e.repsMin,
          repsMax: e.repsMax,
          restSeconds: e.restSeconds,
          targetWeightKg: e.targetWeightKg ?? null,
          notes: e.notes ?? null,
        })),
      })),
    }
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
            code: "conflict",
            message: "Antes de eliminar tu cuenta, pasa la organización a otra persona o elimínala.",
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
    http.get(u("/api/me"), () => {
      const x = user()
      if (!x) return err(401, "unauthenticated", "Tu sesión terminó. Vuelve a entrar.")
      const me: Me = {
        user: { ...personOf(x), emailVerified: x.emailVerified ?? true },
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
    http.post(u("/api/orgs"), async ({ request }) => {
      const x = user()
      if (!x) return err(401, "unauthenticated", "Tu sesión terminó.")
      const body = (await request.json()) as { name: string; kind: "gym" | "trainer" }
      const o = {
        id: id("org"),
        name: body.name,
        kind: body.kind,
        timezone: "America/Lima",
        staffSeesAllClients: false,
        dailyPhotoLimit: 6,
        brandColor: DEFAULT_BRAND_COLOR,
        appTheme: "light" as const,
        logoUrl: null,
        district: null,
        catalogEnabled: false,
        autoApproveEquipmentSwaps: false,
      }
      db.orgs.push(o)
      db.members.push({
        orgId: o.id,
        userId: x.id,
        role: "owner",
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
      })
      db.usage[o.id] = []
      return HttpResponse.json(orgOut(o))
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
      for (const k of ["name", "timezone", "staffSeesAllClients", "dailyPhotoLimit", "appTheme"] as const)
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
      const inv = {
        id: id("inv"),
        orgId: c.org.id,
        email: body.email,
        role: body.role,
        status: "pending" as const,
        expiresAt: new Date(Date.now() + 7 * 864e5).toISOString(),
        invitedBy: c.me.id,
      }
      db.invitations.push(inv)
      return HttpResponse.json({
        invitation: { ...inv, invitedBy: { id: c.me.id, name: c.me.name } },
        link: `http://localhost:3000/invitacion/${inv.id}`,
      })
    }),
    http.get(u("/api/invitations"), ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      return HttpResponse.json(
        db.invitations
          .filter((i) => i.orgId === c.org.id && i.status === "pending")
          .map((i) => ({ ...i, invitedBy: { id: i.invitedBy, name: userById(i.invitedBy)?.name ?? "" } })),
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
      if (inv.email.toLowerCase() !== x.email) return err(403, "forbidden", "La invitación es para otro correo.")
      inv.status = "accepted"
      db.members.push({
        orgId: inv.orgId,
        userId: x.id,
        role: inv.role,
        clientStatus: inv.role === "client" ? "active" : null,
        endsAt: null,
        membershipEndsAt: null,
        trainerId: null,
        nutritionistId: null,
        goal: null,
        heightCm: null,
        birthDate: null,
        sex: null,
        notes: null,
      })
      return HttpResponse.json({
        org: orgOut(db.orgs.find((o) => o.id === inv.orgId) as Db["orgs"][number]),
        role: inv.role,
      })
    }),
    http.get(u("/api/team"), ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      return HttpResponse.json(
        db.members
          .filter((m) => m.orgId === c.org.id && m.role !== "client")
          .map((m) => ({
            person: personOf(userById(m.userId) as UserRow),
            role: m.role,
            clientsCount: db.members.filter(
              (x) => x.orgId === c.org.id && (x.trainerId === m.userId || x.nutritionistId === m.userId),
            ).length,
          })),
      )
    }),
    http.patch(u("/api/team/:userId"), async ({ request, params }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      if (!manager(c.member)) return err(403, "forbidden", "No tienes permiso para esto.")
      const m = db.members.find((x) => x.orgId === c.org.id && x.userId === params.userId && x.role !== "client")
      if (!m || m.role === "owner") return err(403, "forbidden", "No se puede cambiar al dueño.")
      m.role = ((await request.json()) as { role: Role }).role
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

    // ---------- Clientes ----------
    http.get(u("/api/clients"), ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const url = new URL(request.url)
      const status = url.searchParams.get("status") ?? "all"
      const q = (url.searchParams.get("q") ?? "").toLowerCase()
      const rows = visibleClients(c.org.id, c.member, c.org.staffSeesAllClients)
        .map(clientRow)
        .filter((r) => {
          if (q && !`${r.person.name} ${r.person.email}`.toLowerCase().includes(q)) return false
          const expiring =
            r.status === "active" &&
            !!r.membershipEndsAt &&
            new Date(r.membershipEndsAt).getTime() - Date.now() < 8 * 864e5
          if (status === "active") return r.status === "active"
          if (status === "inactive") return r.status === "inactive"
          if (status === "expiring") return expiring
          return true
        })
      return paged(request, rows)
    }),
    http.get(u("/api/clients/:userId"), ({ request, params }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const m = canAccessClient(c, String(params.userId))
      return m ? HttpResponse.json(clientDetail(m)) : err(404, "not_found", "No se encontró el cliente.")
    }),
    http.patch(u("/api/clients/:userId"), async ({ request, params }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const m = canAccessClient(c, String(params.userId))
      if (!m) return err(404, "not_found", "No se encontró el cliente.")
      const body = (await request.json()) as Record<string, unknown>
      const own = ["goal", "heightCm", "birthDate", "sex", "notes"]
      for (const [k, v] of Object.entries(body)) {
        if (!manager(c.member) && !own.includes(k))
          return err(403, "forbidden", "Solo el dueño o un administrador cambia esto.")
        if (k === "status") m.clientStatus = v as MemberRow["clientStatus"]
        else (m as Record<string, unknown>)[k] = v
      }
      return HttpResponse.json(clientDetail(m))
    }),

    // ---------- Panel ----------
    http.get(u("/api/dashboard"), ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const clients = visibleClients(c.org.id, c.member, c.org.staffSeesAllClients)
      const pending = db.checkins.filter(
        (k) => k.orgId === c.org.id && !k.review && clients.some((m) => m.userId === k.clientId),
      )
      const attention: Dashboard["attention"] = []
      for (const m of clients) {
        const row = clientRow(m)
        const staffName = row.trainer?.name ?? null
        if (m.clientStatus !== "active") continue
        if (!row.lastWorkoutAt && row.routine)
          attention.push({
            client: faceOf(m.userId),
            kind: "no_workout",
            detail: "No entrena hace 9 días",
            staffName,
          })
        if (m.membershipEndsAt && new Date(m.membershipEndsAt).getTime() - Date.now() < 8 * 864e5)
          attention.push({
            client: faceOf(m.userId),
            kind: "membership_expiring",
            detail: "Su membresía vence pronto",
            staffName,
          })
      }
      for (const k of pending) {
        attention.push({
          client: faceOf(k.clientId),
          kind: "checkin_pending",
          detail: "Envió su check-in",
          staffName: null,
        })
      }
      const out: Dashboard = {
        activeClientsThisMonth: clients.filter((m) => m.clientStatus === "active").length,
        activeClientsPrevMonth: 6,
        pendingCheckins: pending.length,
        checkinsToday: pending.filter((k) => k.date === today()).length,
        workoutCompliance: 74,
        dietCompliance: 61,
        attention,
        team: {
          trainers: db.members.filter((m) => m.orgId === c.org.id && m.role === "trainer").length,
          nutritionists: db.members.filter((m) => m.orgId === c.org.id && m.role === "nutritionist").length,
          pendingInvitations: db.invitations.filter((i) => i.orgId === c.org.id && i.status === "pending").length,
        },
      }
      return HttpResponse.json(out)
    }),
    http.get(u("/api/billing/usage"), ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      if (!manager(c.member)) return err(403, "forbidden", "No tienes permiso para esto.")
      return HttpResponse.json(db.usage[c.org.id] ?? [])
    }),

    // ---------- Ejercicios ----------
    http.get(u("/api/exercises"), ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const url = new URL(request.url)
      const q = (url.searchParams.get("q") ?? "").toLowerCase()
      const muscle = url.searchParams.get("muscle")
      const equipment = url.searchParams.get("equipment")
      return HttpResponse.json(
        db.exercises.filter(
          (e) =>
            (e.orgId === null || e.orgId === c.org.id) &&
            (!q || e.name.toLowerCase().includes(q)) &&
            (!muscle || e.primaryMuscle === muscle) &&
            (!equipment || e.equipment === equipment),
        ),
      )
    }),
    http.post(u("/api/exercises"), async ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const body = (await request.json()) as Omit<Exercise, "id">
      const e: Exercise = { ...body, id: id("ex"), orgId: c.org.id, source: c.org.name, license: "Propio" }
      db.exercises.push(e)
      return HttpResponse.json(e)
    }),
    http.patch(u("/api/exercises/:id"), async ({ request, params }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const e = db.exercises.find((x) => x.id === params.id && x.orgId === c.org.id)
      if (!e) return err(404, "not_found", "No se encontró el ejercicio.")
      Object.assign(e, await request.json())
      return HttpResponse.json(e)
    }),
    http.delete(u("/api/exercises/:id"), ({ request, params }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      db.exercises = db.exercises.filter((x) => !(x.id === params.id && x.orgId === c.org.id))
      return new HttpResponse(null, { status: 204 })
    }),

    // ---------- Rutinas ----------
    http.get(u("/api/routines"), ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const url = new URL(request.url)
      const clientId = url.searchParams.get("clientId")
      const mine = db.routines.filter((r) => db.routineOrg[r.id] === c.org.id)
      return HttpResponse.json(
        clientId ? mine.filter((r) => r.clientId === clientId) : mine.filter((r) => r.isTemplate),
      )
    }),
    http.get(u("/api/routines/:id"), ({ request, params }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const r = db.routines.find((x) => x.id === params.id && db.routineOrg[x.id] === c.org.id)
      return r ? HttpResponse.json(r) : err(404, "not_found", "No se encontró la rutina.")
    }),
    http.post(u("/api/routines"), async ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      if (c.member.role === "nutritionist") return err(403, "forbidden", "No tienes permiso para esto.")
      const r = buildRoutine((await request.json()) as RoutineInput, null, null, c.me)
      db.routines.push(r)
      db.routineOrg[r.id] = c.org.id
      return HttpResponse.json(r)
    }),
    http.put(u("/api/routines/:id"), async ({ request, params }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const i = db.routines.findIndex((x) => x.id === params.id && db.routineOrg[x.id] === c.org.id)
      if (i < 0) return err(404, "not_found", "No se encontró la rutina.")
      const r = buildRoutine((await request.json()) as RoutineInput, db.routines[i] as Routine, null, c.me)
      db.routines[i] = r
      return HttpResponse.json(r)
    }),
    http.delete(u("/api/routines/:id"), ({ request, params }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      db.routines = db.routines.filter((x) => x.id !== params.id)
      return new HttpResponse(null, { status: 204 })
    }),
    http.post(u("/api/routines/:id/assign"), async ({ request, params }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const t = db.routines.find((x) => x.id === params.id && db.routineOrg[x.id] === c.org.id)
      if (!t) return err(404, "not_found", "No se encontró la rutina.")
      const body = (await request.json()) as { clientId: string; startDate: string }
      if (!canAccessClient(c, body.clientId)) return err(404, "not_found", "No se encontró el cliente.")
      db.routines = db.routines.filter((x) => !(x.clientId === body.clientId && db.routineOrg[x.id] === c.org.id))
      const copy: Routine = {
        ...structuredClone(t),
        id: id("rt"),
        isTemplate: false,
        clientId: body.clientId,
        startDate: body.startDate,
      }
      db.routines.push(copy)
      db.routineOrg[copy.id] = c.org.id
      return HttpResponse.json(copy)
    }),

    // ---------- Alimentos y dietas ----------
    http.get(u("/api/exchange-groups"), () =>
      HttpResponse.json(
        ["cereales", "verduras", "frutas", "lacteos", "carnes", "grasas", "azucares", "leguminosas"].map((key) => ({
          key,
          name: { lacteos: "Lácteos", azucares: "Azúcares" }[key] ?? key.charAt(0).toUpperCase() + key.slice(1),
        })),
      ),
    ),
    http.get(u("/api/foods"), ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const url = new URL(request.url)
      const q = (url.searchParams.get("q") ?? "").toLowerCase()
      const group = url.searchParams.get("group")
      const dishes = url.searchParams.get("dishes") === "true"
      return HttpResponse.json(
        db.foods.filter(
          (f) =>
            (f.orgId === null || f.orgId === c.org.id) &&
            (!q || f.name.toLowerCase().includes(q)) &&
            (!group || f.group === group) &&
            (!dishes || f.isDish),
        ),
      )
    }),
    http.post(u("/api/foods"), async ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const f: Food = { ...((await request.json()) as Food), id: id("f"), orgId: c.org.id, source: c.org.name }
      db.foods.push(f)
      return HttpResponse.json(f)
    }),
    http.get(u("/api/diets"), ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const clientId = new URL(request.url).searchParams.get("clientId")
      const mine = db.diets.filter((d) => d.orgId === c.org.id)
      return HttpResponse.json(
        clientId ? mine.filter((d) => d.clientId === clientId) : mine.filter((d) => d.isTemplate),
      )
    }),
    http.get(u("/api/diets/:id"), ({ request, params }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const d = db.diets.find((x) => x.id === params.id && x.orgId === c.org.id)
      return d ? HttpResponse.json(d) : err(404, "not_found", "No se encontró la dieta.")
    }),
    http.post(u("/api/diets"), async ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const input = (await request.json()) as DietInput
      const d = {
        ...input,
        id: id("dt"),
        orgId: c.org.id,
        clientId: null,
        startDate: null,
        meals: input.meals.map((m, i) => ({ ...m, id: id("ml"), order: i })),
      }
      db.diets.push(d)
      return HttpResponse.json(d)
    }),
    http.put(u("/api/diets/:id"), async ({ request, params }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const d = db.diets.find((x) => x.id === params.id && x.orgId === c.org.id)
      if (!d) return err(404, "not_found", "No se encontró la dieta.")
      const input = (await request.json()) as DietInput
      Object.assign(d, {
        ...input,
        isTemplate: d.isTemplate,
        meals: input.meals.map((m, i) => ({ ...m, id: id("ml"), order: i })),
      })
      return HttpResponse.json(d)
    }),
    http.delete(u("/api/diets/:id"), ({ request, params }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      db.diets = db.diets.filter((x) => x.id !== params.id)
      return new HttpResponse(null, { status: 204 })
    }),
    http.post(u("/api/diets/:id/assign"), async ({ request, params }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const t = db.diets.find((x) => x.id === params.id && x.orgId === c.org.id)
      if (!t) return err(404, "not_found", "No se encontró la dieta.")
      const body = (await request.json()) as { clientId: string; startDate: string }
      db.diets = db.diets.filter((x) => !(x.clientId === body.clientId && x.orgId === c.org.id))
      const copy = {
        ...structuredClone(t),
        id: id("dt"),
        isTemplate: false,
        clientId: body.clientId,
        startDate: body.startDate,
      }
      db.diets.push(copy)
      return HttpResponse.json(copy)
    }),

    // ---------- Seguimiento ----------
    http.get(u("/api/workouts"), ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const clientId = new URL(request.url).searchParams.get("clientId")
      return HttpResponse.json(
        db.workouts.filter((w) => w.orgId === c.org.id && w.clientId === clientId).map(({ orgId: _o, ...w }) => w),
      )
    }),
    http.get(u("/api/food-logs"), ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const url = new URL(request.url)
      const clientId = url.searchParams.get("clientId")
      const date = url.searchParams.get("date")
      const entries = db.foodLogs.filter((f) => f.orgId === c.org.id && f.clientId === clientId && f.date === date)
      const totals = entries.reduce(
        (a, e) => ({
          kcal: a.kcal + e.macros.kcal,
          proteinG: a.proteinG + e.macros.proteinG,
          carbsG: a.carbsG + e.macros.carbsG,
          fatG: a.fatG + e.macros.fatG,
        }),
        { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 },
      )
      const diet = db.diets.find((d) => d.clientId === clientId && d.orgId === c.org.id)
      return HttpResponse.json({
        date,
        entries: entries.map(({ orgId: _o, clientId: _c, ...e }) => e),
        totals,
        targets: diet ? { kcal: diet.kcalTarget, proteinG: diet.proteinG, carbsG: diet.carbsG, fatG: diet.fatG } : null,
      })
    }),
    http.get(u("/api/checkins"), ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const clientId = new URL(request.url).searchParams.get("clientId")
      return HttpResponse.json(
        db.checkins.filter((k) => k.orgId === c.org.id && k.clientId === clientId).map(({ orgId: _o, ...k }) => k),
      )
    }),
    http.post(u("/api/checkins/:id/review"), async ({ request, params }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const k = db.checkins.find((x) => x.id === params.id && x.orgId === c.org.id)
      if (!k) return err(404, "not_found", "No se encontró el check-in.")
      const { comment } = (await request.json()) as { comment: string }
      k.review = { comment, by: { id: c.me.id, name: c.me.name }, at: new Date().toISOString() }
      const { orgId: _o, ...out } = k
      return HttpResponse.json(out)
    }),
    http.get(u("/api/progress"), ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const clientId = new URL(request.url).searchParams.get("clientId")
      const ks = db.checkins
        .filter((k) => k.orgId === c.org.id && k.clientId === clientId)
        .sort((a, b) => a.date.localeCompare(b.date))
      return HttpResponse.json({
        weight: ks.filter((k) => k.weightKg !== null).map((k) => ({ date: k.date, kg: k.weightKg })),
        measurements: ks.map((k) => ({ date: k.date, ...k.measurements })),
        records:
          clientId === "u_lucia"
            ? [
                {
                  exercise: { id: "ex_sentadilla", name: "Sentadilla con barra" },
                  weightKg: 60,
                  reps: 8,
                  date: ks[0]?.date ?? today(),
                },
              ]
            : [],
        photos: [],
      })
    }),

    // ---------- Mensajes ----------
    http.get(u("/api/threads"), ({ request }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const clients = visibleClients(c.org.id, c.member, c.org.staffSeesAllClients)
      const threads: Thread[] = clients
        .map((m) => {
          const msgs = db.messages.filter((x) => x.orgId === c.org.id && x.clientId === m.userId)
          const last = msgs.at(-1)
          return {
            client: faceOf(m.userId),
            lastMessage: last ? messageOut(last) : null,
            unread: msgs.filter((x) => !x.readBy.includes(c.me.id)).length,
          }
        })
        .filter((t) => t.lastMessage)
        .sort((a, b) => (b.lastMessage?.createdAt ?? "").localeCompare(a.lastMessage?.createdAt ?? ""))
      return HttpResponse.json(threads)
    }),
    http.get(u("/api/threads/:clientId/messages"), ({ request, params }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      const all = db.messages.filter((x) => x.orgId === c.org.id && x.clientId === params.clientId)
      // Páginas de la más reciente hacia atrás; el cursor es el índice donde termina la página.
      const url = new URL(request.url)
      const limit = Number(url.searchParams.get("limit") ?? 50)
      const end = url.searchParams.has("cursor") ? Number(url.searchParams.get("cursor")) : all.length
      const start = Math.max(0, end - limit)
      return HttpResponse.json(
        all.slice(start, end).map(messageOut),
        start > 0 ? { headers: { "X-Next-Cursor": String(start) } } : undefined,
      )
    }),
    http.post(u("/api/threads/:clientId/messages"), async ({ request, params }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      let body = ""
      const photoUrls: string[] = []
      if ((request.headers.get("Content-Type") ?? "").includes("multipart/form-data")) {
        const form = await request.formData()
        body = String(form.get("body") ?? "")
        for (const f of form.getAll("photos"))
          if (f instanceof Blob)
            photoUrls.push(typeof URL.createObjectURL === "function" ? URL.createObjectURL(f) : "/api/files/demo")
      } else body = ((await request.json()) as { body: string }).body
      if (!body.trim() && photoUrls.length === 0) return err(400, "invalid", "Escribe un mensaje o adjunta una foto.")
      const m: MessageRow = {
        id: id("ms"),
        orgId: c.org.id,
        clientId: String(params.clientId),
        author: { id: c.me.id, name: c.me.name, role: c.member.role },
        body,
        photoUrls,
        createdAt: new Date().toISOString(),
        readBy: [c.me.id],
      }
      db.messages.push(m)
      return HttpResponse.json(messageOut(m), { status: 201 })
    }),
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
    http.post(u("/api/threads/:clientId/read"), ({ request, params }) => {
      const c = ctx(request)
      if ("error" in c) return c.error
      for (const m of db.messages)
        if (m.orgId === c.org.id && m.clientId === params.clientId && !m.readBy.includes(c.me.id))
          m.readBy.push(c.me.id)
      return new HttpResponse(null, { status: 204 })
    }),
  ]
}
