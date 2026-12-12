import {
  addDays,
  addMonths,
  clientActiveMonth,
  clients,
  clientUseDays,
  diets,
  diffDays,
  foodLogs,
  foods,
  monthInZone,
  proProfiles,
  proposals,
  reportSummaries,
  routineDays,
  routines,
  todayInZone,
  workouts,
} from "@easygym/db"
import { and, eq } from "drizzle-orm"
import { afterEach, beforeAll, describe, expect, it } from "vitest"
import { lastDay } from "../src/services/billing"
import { comparableRanges, rangeOf, shortRange } from "../src/services/reports"
import { forgetUse } from "../src/services/usage"
import { createTestEnv, type TestEnv } from "./helpers"

const NO_PARQ = {
  heart: false,
  chestPain: false,
  dizziness: false,
  bloodPressure: false,
  joints: false,
  pregnancy: false,
}
const TZ = "America/Lima"
const DAY = 86_400_000
let env: TestEnv
beforeAll(async () => {
  env = await createTestEnv()
})
afterEach(() => {
  env.deps.now = () => new Date()
})

async function gym(prefix: string) {
  const owner = await env.signUp(`${prefix}-dueno@test.pe`, "Dueña Ana")
  const org = await env.createOrg(owner.token, `Gym ${prefix}`)
  const trainer = await env.join(owner.token, org.id, `${prefix}-t@test.pe`, "trainer")
  const client = await env.join(trainer.token, org.id, `${prefix}-c@test.pe`, "client")
  return { owner, org, trainer, client, O: { token: owner.token, org: org.id } }
}
const usedIn = async (orgId: string) =>
  (await env.db.select().from(clientActiveMonth).where(eq(clientActiveMonth.orgId, orgId))).map((r) => r.clientUserId)

describe("uso que cuenta (§10.1)", () => {
  it("aceptar la invitación no cuenta; su primer pedido en el espacio sí, una vez; el equipo no", async () => {
    const { org, trainer, client, O } = await gym("uso")
    expect(await usedIn(org.id)).toEqual([])
    await env.request("GET", "/api/team", { token: trainer.token, org: org.id })
    expect(await usedIn(org.id)).toEqual([])

    await env.request("GET", "/api/me/plan", { token: client.token, org: org.id })
    await env.request("GET", "/api/me/plan", { token: client.token, org: org.id })
    const [row] = await env.db.select().from(clientActiveMonth).where(eq(clientActiveMonth.orgId, org.id))
    expect(row).toMatchObject({ clientUserId: client.id, origin: "invited" })
    expect(row?.firstUseAt).toBeInstanceOf(Date)
    const days = await env.db.select().from(clientUseDays).where(eq(clientUseDays.orgId, org.id))
    expect(days).toEqual([{ orgId: org.id, clientUserId: client.id, date: todayInZone(TZ) }])

    // Pausado no cuenta: al día siguiente su pedido no marca nada.
    await env.request("PATCH", `/api/clients/${client.id}`, { ...O, json: { status: "inactive" } })
    const tomorrow = new Date(Date.now() + DAY)
    env.deps.now = () => tomorrow
    await env.request("GET", "/api/me/plan", { token: client.token, org: org.id })
    expect(
      await env.db
        .select()
        .from(clientUseDays)
        .where(and(eq(clientUseDays.orgId, org.id), eq(clientUseDays.date, todayInZone(TZ, tomorrow)))),
    ).toEqual([])
    // Reactivado a media jornada, el uso de ese mismo día cuenta.
    await env.request("PATCH", `/api/clients/${client.id}`, { ...O, json: { status: "active" } })
    await env.request("GET", "/api/me/plan", { token: client.token, org: org.id })
    expect(
      await env.db
        .select()
        .from(clientUseDays)
        .where(and(eq(clientUseDays.orgId, org.id), eq(clientUseDays.date, todayInZone(TZ, tomorrow)))),
    ).toHaveLength(1)
  })

  it("la fila del conteo viejo (sin fecha) toma el primer uso real", async () => {
    const { org, client } = await gym("viejo")
    const month = monthInZone(new Date(), TZ)
    await env.db.insert(clientActiveMonth).values({ orgId: org.id, clientUserId: client.id, month })
    await env.request("GET", "/api/me/plan", { token: client.token, org: org.id })
    const [row] = await env.db.select().from(clientActiveMonth).where(eq(clientActiveMonth.orgId, org.id))
    expect(row?.firstUseAt).toBeInstanceOf(Date)
    expect(row?.origin).toBe("invited")
  })

  it("en su espacio personal cuenta desde que lo crea y con cualquier pedido; en pausa, no", async () => {
    const p = await env.signUp("uso-directo@test.pe", "Dora Directa")
    const res = await env.request("POST", "/api/onboarding/direct", {
      token: p.token,
      json: {
        profile: {
          goal: "bajar_grasa",
          level: "principiante",
          equipment: { places: ["casa"], items: [], notes: null },
          daysPerWeek: 3,
          sessionMinutes: 30,
          activity: "de_pie",
          allergies: [],
          heightCm: 165,
          weightKg: 62,
          sex: "f",
          birthDate: "1994-03-02",
          injuries: [],
        },
        parq: NO_PARQ,
      },
    })
    expect(res.status).toBe(201)
    const personal = res.data.org.id as string
    expect(await usedIn(personal)).toEqual([p.id])

    // Otro día, sin X-Org-Id, también cuenta.
    const next = new Date(Date.now() + DAY)
    env.deps.now = () => next
    forgetUse()
    await env.request("GET", "/api/me", { token: p.token })
    const days = await env.db.select().from(clientUseDays).where(eq(clientUseDays.orgId, personal))
    expect(days.map((d) => d.date)).toContain(todayInZone(TZ, next))

    // En pausa (contrató a alguien), su uso del personal ya no cuenta.
    await env.db.update(clients).set({ status: "inactive", pausedAt: next }).where(eq(clients.orgId, personal))
    const later = new Date(Date.now() + 2 * DAY)
    env.deps.now = () => later
    forgetUse()
    await env.request("GET", "/api/me", { token: p.token })
    const after = await env.db.select().from(clientUseDays).where(eq(clientUseDays.orgId, personal))
    expect(after.map((d) => d.date)).not.toContain(todayInZone(TZ, later))
  })

  it("un directo que acepta la invitación de un profesional: su personal se pausa y ese mes lo paga solo el profesional", async () => {
    const p = await env.signUp("uso-invitada@test.pe", "Inés Invitada")
    const res = await env.request("POST", "/api/onboarding/direct", {
      token: p.token,
      json: {
        profile: {
          goal: "ganar_musculo",
          level: "principiante",
          equipment: { places: ["gym"], items: [], notes: null },
          daysPerWeek: 3,
          sessionMinutes: 45,
          activity: "de_pie",
          allergies: [],
          heightCm: 160,
          weightKg: 58,
          sex: "f",
          birthDate: "1996-05-10",
          injuries: [],
        },
        parq: NO_PARQ,
      },
    })
    const personal = res.data.org.id as string
    expect(await usedIn(personal)).toEqual([p.id])

    const pro = await env.signUp("uso-profe@test.pe", "Profe Ruiz")
    const space = await env.createOrg(pro.token, "Ruiz Coaching", "trainer")
    await env.join(pro.token, space.id, p.email, "client", p)
    forgetUse()
    await env.request("GET", "/api/me/plan", { token: p.token, org: space.id })
    await env.request("GET", "/api/me", { token: p.token })

    // Cuenta en el espacio del profesional y ya no en su personal (ni este mes ni con nuevos pedidos).
    expect(await usedIn(space.id)).toEqual([p.id])
    expect(await usedIn(personal)).toEqual([])
    const [row] = await env.db
      .select()
      .from(clients)
      .where(and(eq(clients.orgId, personal), eq(clients.userId, p.id)))
    expect(row?.status).toBe("inactive")
    // Su entrenador IA queda en pausa mientras entrena con su profesional.
    const coach = await env.request("POST", "/api/me/coach/plan", { token: p.token, org: personal })
    expect(coach.data.error.details).toMatchObject({ reason: "PAUSED" })
  })
})

describe("GET /api/billing/summary y /users (§10.2)", () => {
  it("cuenta por uso, reparte sin repetir, separa invitaciones y marca el corte", async () => {
    const { owner, org, trainer, client, O } = await gym("cobro")
    const month = monthInZone(new Date(), TZ)
    // Un segundo cliente que usó y luego quedó en pausa; uno del catálogo; uno que nunca abrió la app.
    const paused = await env.join(owner.token, org.id, "cobro-p@test.pe", "client")
    const fromCat = await env.join(owner.token, org.id, "cobro-cat@test.pe", "client")
    await env.join(owner.token, org.id, "cobro-nunca@test.pe", "client")
    await env.db
      .update(clients)
      .set({ origin: "catalog" })
      .where(and(eq(clients.orgId, org.id), eq(clients.userId, fromCat.id)))
    for (const who of [client, paused, fromCat])
      await env.request("GET", "/api/me/plan", { token: who.token, org: org.id })
    await env.request("PATCH", `/api/clients/${paused.id}`, { ...O, json: { status: "inactive" } })
    await env.request("POST", "/api/invitations", { ...O, json: { email: "cobro-pend@test.pe", role: "client" } })
    // El corte fue hace dos meses: los anteriores se contaron por estado.
    await env.setOrg(org.id, { usageSince: new Date(`${addMonths(month, -2)}-15T12:00:00Z`) })
    await env.db
      .insert(clientActiveMonth)
      .values({ orgId: org.id, clientUserId: client.id, month: addMonths(month, -3) })

    const s = await env.request("GET", "/api/billing/summary", O)
    expect(s.status).toBe(200)
    expect(s.data).toMatchObject({
      month,
      closesOn: lastDay(month),
      activeToday: 3,
      joinedThisMonth: 4,
      fromCatalogThisMonth: 1,
      billable: 3,
      breakdown: { activeAndUsed: 1, pausedAfterUse: 1, catalog: 1 },
      pendingInvitations: 1,
    })
    expect(s.data.history).toHaveLength(6)
    expect(s.data.history.at(-1)).toEqual({ month, billable: 3, definition: "uso" })
    expect(s.data.history.find((h: { month: string }) => h.month === addMonths(month, -2)).definition).toBe("uso")
    expect(s.data.history.find((h: { month: string }) => h.month === addMonths(month, -3))).toEqual({
      month: addMonths(month, -3),
      billable: 1,
      definition: "estado",
    })
    expect(JSON.stringify(s.data)).not.toMatch(/S\/|amount|price|monto/i)

    const page1 = await env.request("GET", "/api/billing/users?limit=2", O)
    expect(page1.data).toHaveLength(2)
    const cursor = page1.headers.get("x-next-cursor")
    expect(cursor).toBeTruthy()
    const page2 = await env.request("GET", `/api/billing/users?limit=2&cursor=${cursor}`, O)
    const all = [...page1.data, ...page2.data]
    expect(all.map((u: { client: { id: string } }) => u.client.id).sort()).toEqual(
      [client.id, paused.id, fromCat.id].sort(),
    )
    expect(all.find((u: { client: { id: string } }) => u.client.id === paused.id)).toMatchObject({
      origin: "invited",
      status: "inactive",
    })
    expect(all.find((u: { client: { id: string } }) => u.client.id === fromCat.id).origin).toBe("catalog")
    expect(page2.headers.get("x-next-cursor")).toBeNull()

    expect((await env.request("GET", "/api/billing/summary", { token: trainer.token, org: org.id })).status).toBe(403)
    expect((await env.request("GET", `/api/billing/summary?month=${addMonths(month, 1)}`, O)).status).toBe(400)
    // El reporte viejo sigue, con aviso de retiro.
    const old = await env.request("GET", "/api/billing/usage?months=1", O)
    expect(old.headers.get("deprecation")).toBe("true")
    expect(old.data).toEqual([{ month, activeClients: 3 }])
  })
})

describe("Reportes (§12.1)", () => {
  it("usuarios, cumplimiento, propuestas, tiempos, semanas, profesionales y resumen", async () => {
    const { owner, org, trainer, client, O } = await gym("rep")
    const other = await env.join(owner.token, org.id, "rep-c2@test.pe", "client")
    await env.request("PATCH", `/api/clients/${client.id}`, { ...O, json: { trainerId: trainer.id } })
    await env.request("PATCH", `/api/clients/${other.id}`, { ...O, json: { trainerId: trainer.id } })
    // El mes pasado entero.
    const prevMonth = addMonths(monthInZone(new Date(), TZ), -1)
    const { range, previous } = rangeOf("month", `${prevMonth}-15`)
    expect(range).toEqual({ from: `${prevMonth}-01`, to: lastDay(prevMonth) })

    // Rutina de 3 días para Rep; 6 entrenamientos terminados el mes pasado.
    const [rt] = await env.db
      .insert(routines)
      .values({ orgId: org.id, name: "Base", clientId: client.id, createdBy: owner.id, startDate: range.from })
      .returning()
    const dayRows = await env.db
      .insert(routineDays)
      .values([1, 2, 3].map((n) => ({ routineId: rt?.id as string, name: `Día ${n}`, order: n })))
      .returning()
    for (let i = 0; i < 6; i++) {
      const at = new Date(`${addDays(range.from, i * 3)}T15:00:00Z`)
      await env.db.insert(workouts).values({
        orgId: org.id,
        clientId: client.id,
        routineDayId: dayRows[0]?.id as string,
        dayName: "Día 1",
        startedAt: at,
        finishedAt: new Date(at.getTime() + 3_600_000),
      })
    }
    const days = diffDays(range.from, range.to) + 1
    const pct = Math.min(100, Math.round((6 / ((3 * days) / 7)) * 100))

    await env.db.insert(clientUseDays).values([
      { orgId: org.id, clientUserId: client.id, date: addDays(range.from, 2) },
      { orgId: org.id, clientUserId: other.id, date: addDays(range.from, 4) },
      { orgId: org.id, clientUserId: client.id, date: addDays(range.from, 5) },
      { orgId: org.id, clientUserId: client.id, date: addDays(previous.from, 1) },
    ])

    // Propuestas decididas el mes pasado: el entrenador aprueba 2 (en 6 h y 10 h), edita 1 y descarta 1.
    const base = {
      orgId: org.id,
      clientId: client.id,
      kind: "routine_adjust" as const,
      source: "watcher" as const,
      rule: "easy_completion",
      title: "Subir peso",
      reason: "Lo completa fácil",
      planKind: "routine" as const,
      planId: rt?.id as string,
      planVersion: 1,
      before: {},
      after: {},
      expiresAt: new Date(Date.now() + 30 * DAY),
    }
    const decidedRow = (n: number, status: "approved" | "edited_approved" | "discarded", hoursToDecide: number) => {
      const created = new Date(`${addDays(range.from, 10 + n)}T13:00:00Z`)
      return {
        ...base,
        target: `t${n}`,
        dedupeKey: `rep-${n}`,
        status,
        decidedBy: trainer.id,
        createdAt: created,
        decidedAt: new Date(created.getTime() + hoursToDecide * 3_600_000),
      }
    }
    await env.db
      .insert(proposals)
      .values([
        decidedRow(1, "approved", 6),
        decidedRow(2, "approved", 10),
        decidedRow(3, "edited_approved", 2),
        decidedRow(4, "discarded", 1),
      ])

    const r = await env.request("GET", `/api/reports/overview?period=month&from=${prevMonth}-15`, O)
    expect(r.status).toBe(200)
    expect(r.data).toMatchObject({
      range,
      previous,
      activeUsers: { value: 2, delta: 1 },
      // El período anterior no tenía rutina: no hay contra qué comparar (antes salía «+N puntos»).
      compliance: { value: pct, deltaPoints: null },
      proposals: { reviewed: 4, approved: 2, edited: 1, discarded: 1, autoApplied: 0 },
      // Mediana de 6 h, 10 h y 2 h (solo aprobadas, con o sin cambios).
      timeToApprove: { medianMinutes: 360 },
      catalog: { newClients: 0 },
    })
    expect(r.data.weeklyCompliance).toHaveLength(8)
    expect(r.data.summary.writtenBy).toBe("plantilla")
    expect(r.data.through).toBe(range.to)
    expect(r.data.summary.bullets).toContain(
      `2 personas usaron la app este mes (+1 frente al ${shortRange(previous)}).`,
    )
    expect(r.data.summary.bullets).toContain("rep-t tarda 6 h en aprobar sus propuestas.")
    // Sin contar dos veces a quien tiene entrenador y nutricionista; con nombres y su profesional.
    expect(r.data.summary.bullets).toContain("2 clientes llevan 7 días o más sin entrenar: rep-c2 y rep-c.")
    const idle = r.data.summary.highlights.find((h: { kind: string }) => h.kind === "idle_clients")
    expect(idle.clients.map((c: { client: { id: string } }) => c.client.id)).toEqual([other.id, client.id])
    expect(idle.clients[0].professional).toMatchObject({ id: trainer.id })
    expect(idle.clients[0].lastWorkoutAt).toBeNull()
    expect(r.data.summary.highlights.find((h: { kind: string }) => h.kind === "slow_approval")).toMatchObject({
      professional: { id: trainer.id },
      medianMinutes: 360,
    })
    // Cada semana trae las sesiones hechas sobre las planeadas.
    for (const w of r.data.weeklyCompliance) {
      expect(typeof w.done).toBe("number")
      expect(typeof w.planned).toBe("number")
    }
    const [saved] = await env.db.select().from(reportSummaries).where(eq(reportSummaries.orgId, org.id))
    expect(saved?.from).toBe(range.from)

    // El oficio del perfil público, si lo escribió, reemplaza al rol en Reportes y Equipo.
    await env.db.insert(proProfiles).values({
      userId: trainer.id,
      displayName: "Rep T",
      color: "#2563eb",
      disciplines: ["training"],
      title: "Entrenadora",
      hireOrgId: org.id,
    })
    const pros = await env.request("GET", `/api/reports/professionals?period=month&from=${prevMonth}-15`, O)
    const t = pros.data.find((p: { person: { id: string } }) => p.person.id === trainer.id)
    expect(t).toMatchObject({
      role: "trainer",
      title: "Entrenadora",
      clients: 2,
      compliance: pct,
      proposals: { approved: 2, edited: 1, discarded: 1 },
      timeToApproveMedianMinutes: 360,
      inactive7d: 2,
    })
    expect(pros.data.find((p: { person: { id: string } }) => p.person.id === owner.id)).toMatchObject({
      role: "owner",
      title: null,
      clients: 0,
      compliance: null,
    })
    const team = await env.request("GET", "/api/team", O)
    expect(team.data.find((m: { person: { id: string } }) => m.person.id === trainer.id).title).toBe("Entrenadora")
    expect(team.data.find((m: { person: { id: string } }) => m.person.id === owner.id).title).toBeNull()

    expect((await env.request("GET", "/api/reports/overview", { token: trainer.token, org: org.id })).status).toBe(403)
    const solo = await env.signUp("rep-solo@test.pe", "Pro Solo")
    const own = await env.createOrg(solo.token, "Pro Solo", "trainer")
    expect((await env.request("GET", "/api/reports/overview", { token: solo.token, org: own.id })).status).toBe(403)
    // En un espacio de profesional sí ve sus usuarios (su owner).
    expect((await env.request("GET", "/api/billing/summary", { token: solo.token, org: own.id })).status).toBe(200)
  })

  it("cumplimiento de la dieta (por cliente y de su nutricionista) y retención del período anterior", async () => {
    const { owner, org, trainer, client, O } = await gym("dret")
    const nutri = await env.join(owner.token, org.id, "dret-n@test.pe", "nutritionist")
    const c2 = await env.join(owner.token, org.id, "dret-c2@test.pe", "client")
    const c3 = await env.join(owner.token, org.id, "dret-c3@test.pe", "client")
    await env.request("PATCH", `/api/clients/${client.id}`, { ...O, json: { nutritionistId: nutri.id } })
    const prevMonth = addMonths(monthInZone(new Date(), TZ), -1)
    const { range, previous } = rangeOf("month", `${prevMonth}-15`)
    const days = diffDays(range.from, range.to) + 1

    // Dieta desde el día 1; comidas en 10 días distintos (dos en el primero: cuenta una vez).
    await env.db.insert(diets).values({
      orgId: org.id,
      name: "Base",
      clientId: client.id,
      startDate: range.from,
      kcalTarget: 2000,
      proteinG: 120,
      carbsG: 220,
      fatG: 60,
      createdBy: nutri.id,
    })
    const [food] = await env.db.select().from(foods).limit(1)
    const log = (date: string) => ({
      orgId: org.id,
      clientId: client.id,
      date,
      mealName: "Almuerzo",
      foodId: food?.id as string,
      foodName: "Arroz",
      grams: 100,
      kcal: 130,
      proteinG: 3,
      carbsG: 28,
      fatG: 0,
    })
    await env.db
      .insert(foodLogs)
      .values([log(range.from), ...Array.from({ length: 10 }, (_, i) => log(addDays(range.from, i * 2)))])
    const pct = Math.round((10 / days) * 100)

    // Retención: los tres usaron la app el mes anterior al reportado; en el reportado, solo uno.
    await env.db
      .insert(clientUseDays)
      .values([
        ...[client, c2, c3].map((c) => ({ orgId: org.id, clientUserId: c.id, date: addDays(previous.from, 3) })),
        { orgId: org.id, clientUserId: client.id, date: addDays(range.from, 3) },
      ])

    const r = await env.request("GET", `/api/reports/overview?period=month&from=${prevMonth}-15`, O)
    expect(r.data).toMatchObject({
      dietCompliance: { value: pct, deltaPoints: null },
      retention: { value: 33, kept: 1, of: 3 },
    })
    expect(r.data.summary.bullets).toContain(`Cumplimiento de la dieta: ${pct} %.`)
    expect(r.data.summary.bullets).toContain("1 de 3 personas del período anterior siguen usando la app (33 %).")

    const pros = await env.request("GET", `/api/reports/professionals?period=month&from=${prevMonth}-15`, O)
    const of = (id: string) => pros.data.find((p: { person: { id: string } }) => p.person.id === id)
    expect(of(nutri.id)).toMatchObject({ clients: 1, dietCompliance: pct, compliance: null })
    // El entrenador no responde por la dieta de su cliente.
    expect(of(trainer.id)).toMatchObject({ dietCompliance: null })

    // Sin nadie el período anterior, la retención no tiene base.
    const empty = await env.request("GET", `/api/reports/overview?period=month&from=${previous.from}`, O)
    expect(empty.data.retention).toEqual({ value: null, kept: 0, of: 0 })
  })

  it("compara con el mismo tramo del período anterior mientras el período sigue en curso", () => {
    // Diciembre al día 11 contra el 1–11 de noviembre; una semana al miércoles contra lunes–miércoles.
    expect(comparableRanges("month", "2026-12-11", "2026-12-11")).toEqual({
      range: { from: "2026-12-01", to: "2026-12-31" },
      through: "2026-12-11",
      current: { from: "2026-12-01", to: "2026-12-11" },
      previous: { from: "2026-11-01", to: "2026-11-11" },
    })
    expect(comparableRanges("week", "2026-12-16", "2026-12-16").previous).toEqual({
      from: "2026-12-07",
      to: "2026-12-09",
    })
    // Marzo al 31 contra todo febrero (no hay 31 de febrero).
    expect(comparableRanges("month", "2026-03-31", "2026-03-31").previous).toEqual({
      from: "2026-02-01",
      to: "2026-02-28",
    })
    // Un período cerrado, contra el anterior entero.
    expect(comparableRanges("month", "2026-11-15", "2026-12-11").previous).toEqual({
      from: "2026-10-01",
      to: "2026-10-31",
    })
    expect(shortRange({ from: "2026-11-01", to: "2026-11-11" })).toBe("1–11 nov")
    expect(shortRange({ from: "2026-10-28", to: "2026-11-03" })).toBe("28 oct–3 nov")
  })

  it("rangos de semana, mes y trimestre", () => {
    expect(rangeOf("week", "2026-12-16")).toEqual({
      range: { from: "2026-12-14", to: "2026-12-20" },
      previous: { from: "2026-12-07", to: "2026-12-13" },
    })
    expect(rangeOf("quarter", "2026-11-03")).toEqual({
      range: { from: "2026-10-01", to: "2026-12-31" },
      previous: { from: "2026-07-01", to: "2026-09-30" },
    })
    expect(rangeOf("month", "2026-03-31").previous).toEqual({ from: "2026-02-01", to: "2026-02-28" })
  })
})

describe("GET /api/team (§12.2)", () => {
  it("trae el perfil del catálogo y la última actividad", async () => {
    const { trainer, O } = await gym("eq")
    const team = await env.request("GET", "/api/team", O)
    const t = team.data.find((m: { person: { id: string } }) => m.person.id === trainer.id)
    expect(t.catalog).toBeNull()
    expect(typeof t.lastActiveAt).toBe("string")
  })
})
