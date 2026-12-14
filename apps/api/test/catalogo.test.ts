// Catálogo de profesionales, contratar, traspaso, dejar y reseñas (docs/API-IA.md §9).
import {
  checkins,
  clientActiveMonth,
  clientAssignments,
  clients,
  exercises,
  files,
  foodLogs,
  foods,
  hireRequests,
  memberships,
  messages,
  monthInZone,
  notifications,
  proposals,
  proStats,
  reviews,
  routineDays,
  routineExercises,
  routines,
  user,
  workoutSets,
  workouts,
} from "@easygym/db"
import { and, eq, isNull } from "drizzle-orm"
import { beforeAll, describe, expect, it } from "vitest"
import { expireHireRequests } from "../src/services/hire"
import { moderate, runProStatsJob, withoutNames } from "../src/services/reviews"
import { createTestEnv, type TestEnv } from "./helpers"

const NO_PARQ = {
  heart: false,
  chestPain: false,
  dizziness: false,
  bloodPressure: false,
  joints: false,
  pregnancy: false,
}
const DAY = 86_400_000
function must<T>(x: T | null | undefined): T {
  if (x === null || x === undefined) throw new Error("falta el dato")
  return x
}

let env: TestEnv
type Person = { token: string; id: string }
let karla: Person
let karlaOrg: string
let martin: Person
let gym: string
let pedro: Person
let andrea: Person & { personal: string }
let beto: Person & { personal: string }

const profile = (hireOrgId: string, extra: Record<string, unknown> = {}) => ({
  visible: true,
  displayName: "Karla Mendoza",
  color: "#22aa55",
  disciplines: ["training"],
  headline: "Entrenadora · Coach Karla",
  bio: "Fuerza para principiantes y vuelta al gimnasio después de una lesión.",
  specialties: ["rodilla_espalda", "principiantes"],
  goals: ["bajar_grasa", "rehabilitacion"],
  modality: ["presencial", "online"],
  districts: ["Miraflores"],
  languages: ["español"],
  acceptsClients: true,
  hireOrgId,
  ...extra,
})

async function direct(email: string, name: string) {
  const p = await env.signUp(email, name)
  const res = await env.request("POST", "/api/onboarding/direct", {
    token: p.token,
    json: { profile: { goal: "bajar_grasa" }, parq: NO_PARQ },
  })
  expect(res.status).toBe(201)
  return { ...p, personal: res.data.org.id as string }
}

/** Historial en el espacio personal: un plan vigente con un día, un entrenamiento, un check-in con foto y una comida. */
async function seedHistory(orgId: string, userId: string) {
  const [ex] = await env.db.select().from(exercises).where(isNull(exercises.orgId)).limit(1)
  const [r] = await env.db
    .insert(routines)
    .values({ orgId, name: "Mi rutina de casa", clientId: userId, active: true, createdBy: userId, source: "ia" })
    .returning()
  const [d] = await env.db
    .insert(routineDays)
    .values({ routineId: must(r).id, name: "Día A", order: 0 })
    .returning()
  const [re] = await env.db
    .insert(routineExercises)
    .values({
      dayId: must(d).id,
      exerciseId: must(ex).id,
      order: 0,
      sets: 3,
      repsMin: 10,
      repsMax: 12,
      restSeconds: 60,
    })
    .returning()
  const started = new Date(Date.now() - 2 * DAY)
  const [w] = await env.db
    .insert(workouts)
    .values({
      orgId,
      clientId: userId,
      routineId: must(r).id,
      routineDayId: must(d).id,
      dayName: "Día A",
      startedAt: started,
      finishedAt: new Date(started.getTime() + 40 * 60_000),
    })
    .returning()
  await env.db
    .insert(workoutSets)
    .values({ workoutId: must(w).id, routineExerciseId: must(re).id, exerciseId: must(ex).id, setNumber: 1, reps: 10 })
  const key = `checkins/${orgId}/${userId}/foto-1.jpg`
  await env.storage.put(key, new Uint8Array([1, 2, 3]))
  await env.db
    .insert(files)
    .values({ key, orgId, clientId: userId, kind: "checkin_photo", contentType: "image/jpeg", size: 3 })
  await env.db.insert(checkins).values({ orgId, clientId: userId, date: "2026-12-01", weightKg: 70, photoKeys: [key] })
  const [food] = await env.db.select().from(foods).limit(1)
  await env.db.insert(foodLogs).values({
    orgId,
    clientId: userId,
    date: "2026-12-01",
    mealName: "Almuerzo",
    foodId: must(food).id,
    foodName: must(food).name,
    grams: 100,
    kcal: 200,
    proteinG: 10,
    carbsG: 20,
    fatG: 5,
  })
  return { routineId: must(r).id, photoKey: key }
}

const count = async (t: typeof workouts | typeof checkins | typeof foodLogs, orgId: string, userId: string) =>
  (
    await env.db
      .select()
      .from(t)
      .where(and(eq(t.orgId, orgId), eq(t.clientId, userId)))
  ).length

beforeAll(async () => {
  env = await createTestEnv()
  karla = await env.signUp("cat-karla@test.pe", "Karla Mendoza")
  const k = await env.request("POST", "/api/onboarding/professional", {
    token: karla.token,
    json: { spaceName: "Coach Karla", disciplines: ["training"], brandColor: "#22aa55" },
  })
  karlaOrg = k.data.org.id
  martin = await env.signUp("cat-martin@test.pe", "Martín Salazar")
  gym = (await env.createOrg(martin.token, "Gym Titan")).id
  pedro = await env.join(martin.token, gym, "cat-pedro@test.pe", "trainer")
  andrea = await direct("cat-andrea@test.pe", "Andrea Quispe")
  beto = await direct("cat-beto@test.pe", "Beto Rojas")
})

describe("perfil público", () => {
  it("solo el equipo con disciplinas; el espacio de destino tiene que poder recibir clientes", async () => {
    const asClient = await env.request("PUT", "/api/me/pro-profile", { token: andrea.token, json: profile(karlaOrg) })
    expect(asClient.status).toBe(403)
    const notMine = await env.request("PUT", "/api/me/pro-profile", { token: karla.token, json: profile(gym) })
    expect(notMine.status).toBe(400)
    const badDistrict = await env.request("PUT", "/api/me/pro-profile", {
      token: karla.token,
      json: profile(karlaOrg, { districts: ["Arequipa"] }),
    })
    expect(badDistrict.status).toBe(400)
    const ok = await env.request("PUT", "/api/me/pro-profile", { token: karla.token, json: profile(karlaOrg) })
    expect(ok.status).toBe(200)
    expect(ok.data).toMatchObject({ initials: "KM", districts: ["miraflores"], hireOrgId: karlaOrg })
    expect(ok.data.orgs).toEqual([expect.objectContaining({ id: karlaOrg, kind: "trainer" })])
    expect(ok.data.title).toBeNull()

    // Su oficio tal como quiere verse: máximo 40; sin el campo se conserva; vacío lo borra.
    const long = await env.request("PUT", "/api/me/pro-profile", {
      token: karla.token,
      json: profile(karlaOrg, { title: "x".repeat(41) }),
    })
    expect(long.status).toBe(400)
    const titled = await env.request("PUT", "/api/me/pro-profile", {
      token: karla.token,
      json: profile(karlaOrg, { title: "  Entrenadora  " }),
    })
    expect(titled.data.title).toBe("Entrenadora")
    const kept = await env.request("PUT", "/api/me/pro-profile", { token: karla.token, json: profile(karlaOrg) })
    expect(kept.data.title).toBe("Entrenadora")
    const cleared = await env.request("PUT", "/api/me/pro-profile", {
      token: karla.token,
      json: profile(karlaOrg, { title: "" }),
    })
    expect(cleared.data.title).toBeNull()
    await env.request("PUT", "/api/me/pro-profile", {
      token: karla.token,
      json: profile(karlaOrg, { title: "Entrenadora" }),
    })

    // Pedro trabaja en un gym: hasta que el gym active el catálogo, no puede recibir clientes allí.
    const pedroProfile = profile(gym, { displayName: "Pedro Ruiz", districts: ["Ancón"], specialties: ["hombro"] })
    expect((await env.request("PUT", "/api/me/pro-profile", { token: pedro.token, json: pedroProfile })).status).toBe(
      400,
    )
    await env.setOrg(gym, { catalogEnabled: true })
    expect((await env.request("PUT", "/api/me/pro-profile", { token: pedro.token, json: pedroProfile })).status).toBe(
      200,
    )
  })

  it("búsqueda: cercanía, articulación, sin precio; oculto o sin cupo no aparece", async () => {
    const all = await env.request("GET", "/api/catalog/professionals?near=San%20Isidro", { token: andrea.token })
    expect(all.status).toBe(200)
    expect(all.data.map((p: { displayName: string }) => p.displayName)).toEqual(["Karla Mendoza", "Pedro Ruiz"])
    expect(all.data[0].distanceKm).toBeGreaterThan(2)
    expect(all.data[0].distanceKm).toBeLessThan(3.5)
    expect(JSON.stringify(all.data)).not.toMatch(/price|precio/i)
    // La tarjeta trae disciplinas y foto: sin foto, null (la app pinta las iniciales sobre `color`).
    const karlaCard = all.data[0]
    expect(karlaCard).toMatchObject({ disciplines: ["training"], title: "Entrenadora", image: null, initials: "KM" })
    // Sin oficio escrito, null (la app lo deduce de las disciplinas).
    expect(all.data[1].title).toBeNull()
    await env.db.update(user).set({ image: "/api/files/avatars/karla.webp" }).where(eq(user.id, karlaCard.userId))
    const withPhoto = await env.request("GET", "/api/catalog/professionals?near=San%20Isidro", { token: andrea.token })
    expect(withPhoto.data[0].image).toBe("/api/files/avatars/karla.webp")
    const detail = await env.request("GET", `/api/catalog/professionals/${karlaCard.userId}`, { token: andrea.token })
    expect(detail.data).toMatchObject({
      image: "/api/files/avatars/karla.webp",
      disciplines: ["training"],
      title: "Entrenadora",
    })
    await env.db.update(user).set({ image: null }).where(eq(user.id, karlaCard.userId))
    const knee = await env.request("GET", "/api/catalog/professionals?joint=rodilla", { token: andrea.token })
    expect(knee.data.map((p: { userId: string }) => p.userId)).toEqual([karla.id])
    const page = await env.request("GET", "/api/catalog/professionals?limit=1", { token: andrea.token })
    expect(page.data).toHaveLength(1)
    expect(page.headers.get("x-next-cursor")).toBeTruthy()

    await env.request("PUT", "/api/me/pro-profile", {
      token: pedro.token,
      json: profile(gym, { displayName: "Pedro Ruiz", districts: ["Ancón"], acceptsClients: false }),
    })
    const after = await env.request("GET", "/api/catalog/professionals", { token: andrea.token })
    expect(after.data.map((p: { userId: string }) => p.userId)).toEqual([karla.id])
    // El gym apaga el catálogo: tampoco aparece aunque vuelva a aceptar.
    await env.request("PUT", "/api/me/pro-profile", {
      token: pedro.token,
      json: profile(gym, { displayName: "Pedro Ruiz", districts: ["Ancón"] }),
    })
    await env.setOrg(gym, { catalogEnabled: false })
    expect((await env.request("GET", "/api/catalog/professionals", { token: andrea.token })).data).toHaveLength(1)
    await env.setOrg(gym, { catalogEnabled: true })

    const one = await env.request("GET", `/api/catalog/professionals/${karla.id}`, { token: andrea.token })
    expect(one.data).toMatchObject({ displayName: "Karla Mendoza", reviews: [] })
  })
})

describe("filtros del catálogo", () => {
  it("objetivo, especialidad, disciplina, modalidad, distrito, puntuación y texto", async () => {
    await env.request("PUT", "/api/me/pro-profile", {
      token: pedro.token,
      json: profile(gym, {
        displayName: "Pedro Ruiz",
        headline: "Entrenador de fuerza",
        bio: "Hipertrofia en el gym.",
        districts: ["Ancón"],
        specialties: ["hombro"],
        goals: ["ganar_musculo"],
        modality: ["online"],
      }),
    })
    await env.db
      .insert(proStats)
      .values({ userId: karla.id, rating: 4.6, reviewsCount: 5 })
      .onConflictDoUpdate({ target: proStats.userId, set: { rating: 4.6, reviewsCount: 5 } })
    const ids = async (qs: string) =>
      (await env.request("GET", `/api/catalog/professionals?${qs}`, { token: andrea.token })).data
        .map((p: { userId: string }) => p.userId)
        .sort()
    expect(await ids("goal=ganar_musculo")).toEqual([pedro.id])
    expect(await ids("goal=rehabilitacion")).toEqual([karla.id])
    expect(await ids("specialty=hombro")).toEqual([pedro.id])
    expect(await ids("discipline=training")).toEqual([karla.id, pedro.id].sort())
    expect(await ids("discipline=nutrition")).toEqual([])
    expect(await ids("modality=presencial")).toEqual([karla.id])
    expect(await ids("district=Miraflores")).toEqual([karla.id])
    expect(await ids("district=ancon")).toEqual([pedro.id])
    expect(await ids("minRating=4.5")).toEqual([karla.id])
    expect(await ids("q=hipertrofia")).toEqual([pedro.id])
    expect(await ids("goal=ganar_musculo&modality=presencial")).toEqual([])
    expect((await env.request("GET", "/api/catalog/professionals?minRating=6", { token: andrea.token })).status).toBe(
      400,
    )

    // Como estaba, para lo que sigue.
    await env.request("PUT", "/api/me/pro-profile", {
      token: pedro.token,
      json: profile(gym, { displayName: "Pedro Ruiz", districts: ["Ancón"] }),
    })
    await env.db.delete(proStats).where(eq(proStats.userId, karla.id))
  })
})

describe("contratar y traspaso", () => {
  let reqId: string
  let history: Awaited<ReturnType<typeof seedHistory>>

  it("pedir: una pendiente por persona; lo ve solo a quien va (y el owner/admin de ese espacio)", async () => {
    history = await seedHistory(andrea.personal, andrea.id)
    const res = await env.request("POST", `/api/catalog/professionals/${karla.id}/requests`, {
      token: andrea.token,
      json: { message: "Quiero volver a entrenar sin que me duela la rodilla", searchedFor: { district: "Surco" } },
    })
    expect(res.status).toBe(201)
    reqId = res.data.id
    expect(res.data).toMatchObject({
      status: "pending",
      shareHistory: true,
      from: { name: "Andrea Quispe", initials: "AQ", district: "Surco" },
      to: { userId: karla.id },
      snapshot: { sessions: 1, plan: [expect.objectContaining({ kind: "routine", name: "Mi rutina de casa" })] },
    })
    const again = await env.request("POST", `/api/catalog/professionals/${pedro.id}/requests`, {
      token: andrea.token,
      json: { message: "hola" },
    })
    expect(again.status).toBe(409)
    expect(again.data.error.details.reason).toBe("PENDING_EXISTS")

    const box = await env.request("GET", "/api/hire-requests?status=pending", { token: karla.token, org: karlaOrg })
    expect(box.data.map((h: { id: string }) => h.id)).toEqual([reqId])
    const inbox = await env.request("GET", "/api/ai/inbox", { token: karla.token, org: karlaOrg })
    expect(inbox.data.hireRequests.map((h: { id: string }) => h.id)).toEqual([reqId])
    // Los avisos salen sin bloquear la respuesta: se espera a que terminen de escribirse.
    await env.deps.notifier.idle()
    const notice = await env.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, karla.id), eq(notifications.kind, "hire_request")))
    expect(notice).toHaveLength(1)
    // Pedro (otro espacio) no la ve ni la puede decidir.
    const other = await env.request("POST", `/api/hire-requests/${reqId}/accept`, { token: pedro.token, org: gym })
    expect(other.status).toBe(404)
    expect((await env.request("GET", "/api/hire-requests", { token: pedro.token, org: gym })).data).toEqual([])
    // Resumen de Luna (plantilla en simulado), sin nombres.
    expect(res.data.aiSummary).toMatch(/^Quiere bajar grasa\. Entrenó 1 vez en su app/)
    expect(res.data.aiSummary).not.toContain("Andrea")

    // Hilo corto mientras está pendiente.
    const ask = await env.request("POST", `/api/me/hire-requests/${reqId}/messages`, {
      token: andrea.token,
      json: { body: "¿Atiendes los sábados?" },
    })
    expect(ask.status).toBe(201)
    const answer = await env.request("POST", `/api/hire-requests/${reqId}/messages`, {
      token: karla.token,
      org: karlaOrg,
      json: { body: "Sí, en la mañana." },
    })
    expect(answer.status).toBe(201)
    const thread = await env.request("GET", `/api/hire-requests/${reqId}/messages`, {
      token: karla.token,
      org: karlaOrg,
    })
    expect(thread.data.map((m: { body: string; mine: boolean }) => [m.body, m.mine])).toEqual([
      ["¿Atiendes los sábados?", false],
      ["Sí, en la mañana.", true],
    ])
    const seen = await env.request("GET", `/api/me/hire-requests/${reqId}/messages`, { token: andrea.token })
    expect(seen.data[1]).toMatchObject({ body: "Sí, en la mañana.", mine: false, author: { name: "Karla Mendoza" } })
    expect((await env.request("GET", `/api/me/hire-requests/${reqId}/messages`, { token: beto.token })).status).toBe(
      404,
    )
    expect(
      (await env.request("GET", `/api/hire-requests/${reqId}/messages`, { token: pedro.token, org: gym })).status,
    ).toBe(404)
  })

  it("aceptar con historial: se mueve todo lo del cuadro y el plan llega como «revisa el plan que trae»", async () => {
    await env.db
      .insert(clientActiveMonth)
      .values({ orgId: andrea.personal, clientUserId: andrea.id, month: monthInZone(new Date(), "America/Lima") })
      .onConflictDoNothing()
    const res = await env.request("POST", `/api/hire-requests/${reqId}/accept`, { token: karla.token, org: karlaOrg })
    expect(res.status).toBe(200)
    expect(res.data.client.person.id).toBe(andrea.id)
    expect(res.data.client.status).toBe("active")
    const twice = await env.request("POST", `/api/hire-requests/${reqId}/accept`, { token: karla.token, org: karlaOrg })
    expect(twice.status).toBe(409)

    const [dest] = await env.db
      .select()
      .from(clients)
      .where(and(eq(clients.orgId, karlaOrg), eq(clients.userId, andrea.id)))
    expect(dest).toMatchObject({ origin: "catalog", trainerId: karla.id, nutritionistId: null, status: "active" })
    const [personal] = await env.db
      .select()
      .from(clients)
      .where(and(eq(clients.orgId, andrea.personal), eq(clients.userId, andrea.id)))
    expect(personal?.status).toBe("inactive")
    expect(personal?.pausedAt).toBeTruthy()
    expect(
      await env.db.select().from(clientActiveMonth).where(eq(clientActiveMonth.orgId, andrea.personal)),
    ).toHaveLength(0)
    expect(await count(workouts, karlaOrg, andrea.id)).toBe(1)
    expect(await count(checkins, karlaOrg, andrea.id)).toBe(1)
    expect(await count(foodLogs, karlaOrg, andrea.id)).toBe(1)
    expect(await count(workouts, andrea.personal, andrea.id)).toBe(0)
    const [file] = await env.db.select().from(files).where(eq(files.key, history.photoKey))
    expect(file?.orgId).toBe(karlaOrg)
    const photo = await env.request("GET", `/api/files/${history.photoKey}`, { token: karla.token })
    expect(photo.status).toBe(200)
    const [plan] = await env.db.select().from(routines).where(eq(routines.id, history.routineId))
    expect(plan).toMatchObject({ orgId: karlaOrg, active: true, version: 1 })
    const [assign] = await env.db
      .select()
      .from(clientAssignments)
      .where(and(eq(clientAssignments.orgId, karlaOrg), eq(clientAssignments.clientId, andrea.id)))
    expect(assign).toMatchObject({ staffId: karla.id, discipline: "training", to: null })

    const [p] = await env.db
      .select()
      .from(proposals)
      .where(and(eq(proposals.orgId, karlaOrg), eq(proposals.kind, "review_inherited_plan")))
    expect(p).toMatchObject({ status: "pending", planId: history.routineId, source: "catalog", changes: [] })
    // Los avisos salen sin bloquear la respuesta: se espera a que terminen de escribirse.
    await env.deps.notifier.idle()
    const decided = await env.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, andrea.id), eq(notifications.kind, "hire_decided")))
    expect(decided[0]?.title).toMatch(/aceptó entrenarte/)

    // Aprobarla solo marca el plan como revisado: sin versión nueva y sin aviso de «tu rutina tiene cambios».
    const closed = await env.request("POST", `/api/me/hire-requests/${reqId}/messages`, {
      token: andrea.token,
      json: { body: "gracias" },
    })
    expect(closed.status).toBe(409)
    expect(closed.data.error.details.reason).toBe("CLOSED")
    const ok = await env.request("POST", `/api/ai/proposals/${must(p).id}/approve`, {
      token: karla.token,
      org: karlaOrg,
      json: { idempotencyKey: "heredado-1" },
    })
    expect(ok.status).toBe(200)
    const [reviewed] = await env.db.select().from(routines).where(eq(routines.id, history.routineId))
    expect(reviewed).toMatchObject({ version: 1, approvedBy: karla.id })
    // Los avisos salen sin bloquear la respuesta: se espera a que terminen de escribirse.
    await env.deps.notifier.idle()
    const planNotices = await env.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, andrea.id), eq(notifications.kind, "routine_assigned")))
    expect(planNotices).toHaveLength(0)
  })

  it("aceptar sin historial: solo lo marcado con †", async () => {
    const h = await seedHistory(beto.personal, beto.id)
    const res = await env.request("POST", `/api/catalog/professionals/${karla.id}/requests`, {
      token: beto.token,
      json: { message: "", shareHistory: false },
    })
    expect(res.data.snapshot).toMatchObject({ sessions: 0, compliancePct: null, plan: [] })
    expect(res.data.snapshot.profile).toBeTruthy()
    const ok = await env.request("POST", `/api/hire-requests/${res.data.id}/accept`, {
      token: karla.token,
      org: karlaOrg,
    })
    expect(ok.status).toBe(200)
    expect(await count(workouts, karlaOrg, beto.id)).toBe(0)
    expect(await count(workouts, beto.personal, beto.id)).toBe(1)
    const [plan] = await env.db.select().from(routines).where(eq(routines.id, h.routineId))
    expect(plan?.orgId).toBe(beto.personal)
    const inherited = await env.db
      .select()
      .from(proposals)
      .where(and(eq(proposals.clientId, beto.id), eq(proposals.kind, "review_inherited_plan")))
    expect(inherited).toHaveLength(0)
    const [personal] = await env.db
      .select()
      .from(clients)
      .where(and(eq(clients.orgId, beto.personal), eq(clients.userId, beto.id)))
    expect(personal?.status).toBe("inactive")

    // Del lado de Karla: el cupo se cuenta desde su primer uso, como cliente del catálogo.
    const K = { token: karla.token, org: karlaOrg }
    const before = (await env.request("GET", "/api/billing/summary", K)).data
    expect((await env.request("GET", "/api/me/plan", { token: beto.token, org: karlaOrg })).status).toBe(200)
    const month = monthInZone(new Date(), "America/Lima")
    const counted = await env.db
      .select()
      .from(clientActiveMonth)
      .where(and(eq(clientActiveMonth.orgId, karlaOrg), eq(clientActiveMonth.clientUserId, beto.id)))
    expect(counted.map((c) => c.month)).toEqual([month])
    const after = (await env.request("GET", "/api/billing/summary", K)).data
    expect(after.billable).toBe(before.billable + 1)
    expect(after.breakdown.catalog).toBe(before.breakdown.catalog + 1)
    expect(after.fromCatalogThisMonth).toBe(before.fromCatalogThisMonth)
    // Volver a abrir la app el mismo mes no lo cuenta dos veces.
    await env.request("GET", "/api/me/plan", { token: beto.token, org: karlaOrg })
    expect((await env.request("GET", "/api/billing/summary", K)).data.billable).toBe(after.billable)
  })

  it("dejar y volver: la copia vuelve al personal (plan revalidado como directo) y al volver no se duplica", async () => {
    // Un ejercicio propio del espacio de Karla no existe en el personal: esa fila se quita al copiar el plan.
    const [own] = await env.db
      .insert(exercises)
      .values({
        orgId: karlaOrg,
        name: "Press en la máquina del estudio",
        primaryMuscle: "pecho",
        equipment: "maquina",
        level: "principiante",
        pattern: "empuje_horizontal",
      })
      .returning()
    const [day] = await env.db
      .select()
      .from(routineDays)
      .where(eq(routineDays.routineId, must(await planOf(karlaOrg, andrea.id)).id))
    await env.db.insert(routineExercises).values({
      dayId: must(day).id,
      exerciseId: must(own).id,
      order: 1,
      sets: 3,
      repsMin: 8,
      repsMax: 10,
      restSeconds: 90,
    })

    const left = await env.request("POST", "/api/me/leave", { token: andrea.token, json: { orgId: karlaOrg } })
    expect(left.status).toBe(200)
    expect(left.data).toMatchObject({ personalOrgId: andrea.personal, plans: [{ kind: "routine", cutRows: 1 }] })
    const [dest] = await env.db
      .select()
      .from(clients)
      .where(and(eq(clients.orgId, karlaOrg), eq(clients.userId, andrea.id)))
    expect(dest?.status).toBe("inactive")
    const open = await env.db
      .select()
      .from(clientAssignments)
      .where(and(eq(clientAssignments.clientId, andrea.id), isNull(clientAssignments.to)))
    expect(open).toHaveLength(0)
    // El espacio del profesional conserva sus registros; el personal recibe copias marcadas.
    expect(await count(workouts, karlaOrg, andrea.id)).toBe(1)
    const copies = await env.db
      .select()
      .from(workouts)
      .where(and(eq(workouts.orgId, andrea.personal), eq(workouts.clientId, andrea.id)))
    expect(copies).toHaveLength(1)
    expect(copies[0]?.copiedFromOrgId).toBe(karlaOrg)
    expect(
      await env.db
        .select()
        .from(workoutSets)
        .where(eq(workoutSets.workoutId, must(copies[0]).id)),
    ).toHaveLength(1)
    const [copyCheckin] = await env.db
      .select()
      .from(checkins)
      .where(and(eq(checkins.orgId, andrea.personal), eq(checkins.clientId, andrea.id)))
    const copyKey = copyCheckin?.photoKeys[0] as string
    expect(copyKey).toMatch(new RegExp(`^checkins/${andrea.personal}/`))
    expect(await env.storage.get(copyKey)).toBeTruthy()
    const mine = await planOf(andrea.personal, andrea.id)
    expect(mine).toBeTruthy()
    const rows = await env.db
      .select()
      .from(routineExercises)
      .innerJoin(routineDays, eq(routineDays.id, routineExercises.dayId))
      .where(eq(routineDays.routineId, must(mine).id))
    expect(rows.map((r) => r.routine_exercises.exerciseId)).not.toContain(must(own).id)
    expect(rows).toHaveLength(1)
    const [personal] = await env.db
      .select()
      .from(clients)
      .where(and(eq(clients.orgId, andrea.personal), eq(clients.userId, andrea.id)))
    expect(personal).toMatchObject({ status: "active", pausedAt: null })

    // Vuelve con Karla: la copia se borra (el original sigue allá) y nada se duplica.
    const res = await env.request("POST", `/api/catalog/professionals/${karla.id}/requests`, {
      token: andrea.token,
      json: { message: "Vuelvo" },
    })
    expect(res.status).toBe(201)
    const ok = await env.request("POST", `/api/hire-requests/${res.data.id}/accept`, {
      token: karla.token,
      org: karlaOrg,
    })
    expect(ok.status).toBe(200)
    expect(await count(workouts, karlaOrg, andrea.id)).toBe(1)
    expect(await count(checkins, karlaOrg, andrea.id)).toBe(1)
    expect(await count(foodLogs, karlaOrg, andrea.id)).toBe(1)
    expect(await count(workouts, andrea.personal, andrea.id)).toBe(0)
    expect(await env.storage.get(copyKey)).toBeNull()
    // El plan del personal llega como nuevo vigente; el anterior de Karla deja de estarlo.
    const active = await env.db
      .select()
      .from(routines)
      .where(and(eq(routines.orgId, karlaOrg), eq(routines.clientId, andrea.id), eq(routines.active, true)))
    expect(active.map((r) => r.id)).toEqual([must(mine).id])
  })

  it("cancelar y vencer", async () => {
    const solo = await direct("cat-carla@test.pe", "Carla Soto")
    const res = await env.request("POST", `/api/catalog/professionals/${karla.id}/requests`, {
      token: solo.token,
      json: { message: "hola" },
    })
    const cancel = await env.request("POST", `/api/me/hire-requests/${res.data.id}/cancel`, { token: solo.token })
    expect(cancel.data.status).toBe("canceled")
    const again = await env.request("POST", `/api/catalog/professionals/${karla.id}/requests`, {
      token: solo.token,
      json: { message: "hola otra vez" },
    })
    expect(again.status).toBe(201)
    await env.db
      .update(hireRequests)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(hireRequests.id, again.data.id))
    expect(await expireHireRequests(env.deps)).toBe(1)
    const mine = await env.request("GET", "/api/me/hire-requests", { token: solo.token })
    expect(mine.data.map((h: { status: string }) => h.status)).toEqual(["expired", "canceled"])
    const late = await env.request("POST", `/api/hire-requests/${again.data.id}/accept`, {
      token: karla.token,
      org: karlaOrg,
    })
    expect(late.status).toBe(409)
  })
})

describe("fin de la relación por otros caminos", () => {
  it("el profesional lo pasa a inactivo, o borra su espacio: vuelve al personal; sin referencias cruzadas", async () => {
    const dani = await env.signUp("cat-dani@test.pe", "Dani Torres")
    const d = await env.request("POST", "/api/onboarding/professional", {
      token: dani.token,
      json: { spaceName: "Coach Dani", disciplines: ["training"], brandColor: "#3355aa" },
    })
    const daniOrg = d.data.org.id as string
    await env.request("PUT", "/api/me/pro-profile", {
      token: dani.token,
      json: profile(daniOrg, { displayName: "Dani Torres", districts: ["Lince"] }),
    })
    const elena = await direct("cat-elena@test.pe", "Elena Paz")
    const fio = await direct("cat-fio@test.pe", "Fio Ramos")
    for (const p of [elena, fio]) {
      await seedHistory(p.personal, p.id)
      const r = await env.request("POST", `/api/catalog/professionals/${dani.id}/requests`, {
        token: p.token,
        json: { message: "hola" },
      })
      expect(
        (await env.request("POST", `/api/hire-requests/${r.data.id}/accept`, { token: dani.token, org: daniOrg }))
          .status,
      ).toBe(200)
    }
    // Un entrenamiento con un ejercicio propio del espacio de Dani: su serie no se copia al personal.
    const [own] = await env.db
      .insert(exercises)
      .values({
        orgId: daniOrg,
        name: "Remo del estudio",
        primaryMuscle: "espalda",
        equipment: "maquina",
        level: "principiante",
      })
      .returning()
    for (const p of [elena, fio]) {
      const [wk] = await env.db
        .select()
        .from(workouts)
        .where(and(eq(workouts.orgId, daniOrg), eq(workouts.clientId, p.id)))
      const [any] = await env.db
        .select()
        .from(workoutSets)
        .where(eq(workoutSets.workoutId, must(wk).id))
      await env.db.insert(workoutSets).values({
        workoutId: must(wk).id,
        routineExerciseId: `${must(any).routineExerciseId}-x`,
        exerciseId: must(own).id,
        setNumber: 1,
        reps: 8,
      })
    }

    // 1) Dani pasa a Elena a inactiva: Elena vuelve a su personal con la copia.
    const off = await env.request("PATCH", `/api/clients/${elena.id}`, {
      token: dani.token,
      org: daniOrg,
      json: { status: "inactive" },
    })
    expect(off.status).toBe(200)
    const [ep] = await env.db
      .select()
      .from(clients)
      .where(and(eq(clients.orgId, elena.personal), eq(clients.userId, elena.id)))
    expect(ep).toMatchObject({ status: "active", pausedAt: null })
    const [copy] = await env.db
      .select()
      .from(workouts)
      .where(and(eq(workouts.orgId, elena.personal), eq(workouts.clientId, elena.id)))
    const copiedSets = await env.db
      .select()
      .from(workoutSets)
      .where(eq(workoutSets.workoutId, must(copy).id))
    expect(copiedSets.map((x) => x.exerciseId)).not.toContain(must(own).id)
    expect(copiedSets).toHaveLength(1)
    // Ya volvió: dejar otra vez no tiene sentido.
    const again = await env.request("POST", "/api/me/leave", { token: elena.token, json: { orgId: daniOrg } })
    expect(again.status).toBe(409)

    // 2) Dani borra su espacio con Fio adentro: Fio vuelve a su personal y el borrado no choca con nada.
    const del = await env.request("DELETE", "/api/orgs/current", {
      token: dani.token,
      org: daniOrg,
      json: { confirmName: "Coach Dani" },
    })
    expect(del.status).toBeLessThan(300)
    const [fp] = await env.db
      .select()
      .from(clients)
      .where(and(eq(clients.orgId, fio.personal), eq(clients.userId, fio.id)))
    expect(fp).toMatchObject({ status: "active", pausedAt: null })
    expect(await count(workouts, fio.personal, fio.id)).toBe(1)
    expect(await count(workouts, elena.personal, elena.id)).toBe(1)
  })

  it("cliente de un gym que además contrata a otra persona: la baja en el gym no la devuelve al personal", async () => {
    const gaby = await direct("cat-gaby@test.pe", "Gaby Soto")
    // Además es cliente del gym (la invitaron antes).
    await env.db.insert(memberships).values({ orgId: gym, userId: gaby.id, role: "client" })
    await env.db.insert(clients).values({ orgId: gym, userId: gaby.id, status: "active", trainerId: pedro.id })
    const r = await env.request("POST", `/api/catalog/professionals/${karla.id}/requests`, {
      token: gaby.token,
      json: { message: "hola" },
    })
    expect(r.status).toBe(201)
    expect(
      (await env.request("POST", `/api/hire-requests/${r.data.id}/accept`, { token: karla.token, org: karlaOrg }))
        .status,
    ).toBe(200)
    const personalOf = async () =>
      must(
        (
          await env.db
            .select()
            .from(clients)
            .where(and(eq(clients.orgId, gaby.personal), eq(clients.userId, gaby.id)))
        )[0],
      )
    expect((await personalOf()).status).toBe("inactive")
    // El gym la da de baja: sigue con Karla y su personal sigue en pausa.
    const off = await env.request("PATCH", `/api/clients/${gaby.id}`, {
      token: martin.token,
      org: gym,
      json: { status: "inactive" },
    })
    expect(off.status).toBe(200)
    expect(await personalOf()).toMatchObject({ status: "inactive" })
    expect(await count(workouts, gaby.personal, gaby.id)).toBe(0)
    // Dejar el gym (ya inactiva) no hace nada; dejar a Karla sí la devuelve.
    expect((await env.request("POST", "/api/me/leave", { token: gaby.token, json: { orgId: gym } })).status).toBe(409)
    expect((await env.request("POST", "/api/me/leave", { token: gaby.token, json: { orgId: karlaOrg } })).status).toBe(
      200,
    )
    expect(await personalOf()).toMatchObject({ status: "active", pausedAt: null })
  })
})

async function planOf(orgId: string, clientId: string) {
  const [r] = await env.db
    .select()
    .from(routines)
    .where(and(eq(routines.orgId, orgId), eq(routines.clientId, clientId), eq(routines.active, true)))
  return r ?? null
}

describe("reseñas", () => {
  it("moderación: lo normal se publica; insultos y teléfonos se retienen; si Jev falla, también", async () => {
    expect(withoutNames("Ángela y ángela, no Angelita; Karla Mendoza", ["Ángela Ruiz", "Karla Mendoza"])).toBe(
      "[nombre] y [nombre], no Angelita; [nombre] [nombre]",
    )
    const meta = { orgId: null, userId: andrea.id }
    env.logs.length = 0
    const normal = await moderate(env.deps, meta, "Karla explica muy bien cada ejercicio y me motiva", ["Karla"])
    expect(normal, JSON.stringify(normal)).toMatchObject({
      status: "published",
      queued: false,
    })
    expect(await moderate(env.deps, meta, null, [])).toMatchObject({ status: "published" })
    expect(await moderate(env.deps, meta, "Es una estafadora y una inútil", [])).toMatchObject({ status: "held" })
    expect(await moderate(env.deps, meta, "Escríbele al 987 654 321", [])).toMatchObject({
      status: "held",
      queued: true,
      reason: "datos_personales",
    })
    const broken = {
      ...env.deps,
      decider: { provider: "jev" as const, ask: async () => Promise.reject(new Error("caído")) },
    }
    for (const honest of [
      "Excelente profesional, muy buena experiencia, me ayudó a ganar músculo",
      "Responde rápido, explica con paciencia y mejoró mi salud y mi postura",
      "Buen entrenador, aunque a veces tarda en contestar los mensajes",
    ])
      expect(await moderate(env.deps, meta, honest, []), honest).toMatchObject({ status: "published" })
    expect(await moderate(broken, meta, "Muy buena", [])).toMatchObject({
      status: "held",
      queued: true,
      reason: "error",
    })
  })

  it("puntuar tras 2 semanas, una vez al mes; sin id del autor en lo público; responder y reportar", async () => {
    const soon = await env.request("POST", `/api/catalog/professionals/${karla.id}/reviews`, {
      token: beto.token,
      json: { stars: 5, tags: ["explica_bien"] },
    })
    expect(soon.status).toBe(403)
    const before = await env.request("GET", "/api/me/reviewable", { token: beto.token })
    expect(before.data[0]).toMatchObject({
      professional: { userId: karla.id },
      weeksTogether: 0,
      existing: null,
      prompt: false,
    })
    expect(before.data[0].canWriteAt).toBeTruthy()

    await env.db
      .update(clientAssignments)
      .set({ from: new Date(Date.now() - 20 * DAY) })
      .where(eq(clientAssignments.clientId, beto.id))
    const ready = await env.request("GET", "/api/me/reviewable", { token: beto.token })
    expect(ready.data[0]).toMatchObject({ weeksTogether: 2, canWriteAt: null, prompt: true })

    const self = await env.request("POST", `/api/catalog/professionals/${karla.id}/reviews`, {
      token: karla.token,
      json: { stars: 5, tags: [] },
    })
    expect(self.status).toBe(403)
    const res = await env.request("POST", `/api/catalog/professionals/${karla.id}/reviews`, {
      token: beto.token,
      json: { stars: 4, tags: ["explica_bien", "me_motiva"], comment: "Me armó un plan que sí puedo cumplir" },
    })
    expect(res.status).toBe(200)
    expect(res.data).toMatchObject({ stars: 4, status: "published", author: { displayName: "Beto R." } })
    const [stats] = await env.db.select().from(proStats).where(eq(proStats.userId, karla.id))
    expect(stats).toMatchObject({ rating: 4, reviewsCount: 1 })
    // Los avisos salen sin bloquear la respuesta: se espera a que terminen de escribirse.
    await env.deps.notifier.idle()
    const notice = await env.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, karla.id), eq(notifications.kind, "review_received")))
    expect(notice).toHaveLength(1)
    const cooldown = await env.request("POST", `/api/catalog/professionals/${karla.id}/reviews`, {
      token: beto.token,
      json: { stars: 5, tags: [] },
    })
    expect(cooldown.status).toBe(409)
    expect(cooldown.data.error.details.reason).toBe("COOLDOWN")
    expect((await env.request("GET", "/api/me/reviewable", { token: beto.token })).data[0].prompt).toBe(false)

    const pub = await env.request("GET", `/api/catalog/professionals/${karla.id}/reviews`, { token: andrea.token })
    expect(pub.data).toHaveLength(1)
    expect(JSON.stringify(pub.data)).not.toContain(beto.id)

    expect(
      (await env.request("POST", `/api/reviews/${res.data.id}/reply`, { token: pedro.token, json: { text: "x" } }))
        .status,
    ).toBe(403)
    const reply = await env.request("POST", `/api/reviews/${res.data.id}/reply`, {
      token: karla.token,
      json: { text: "¡Gracias, Beto! Seguimos." },
    })
    expect(reply.data.reply.text).toBe("¡Gracias, Beto! Seguimos.")

    // Tres reportes la retienen y la mandan a la cola; el rating se recalcula.
    for (const [i, who] of ["r1", "r2", "r3"].entries()) {
      const p = await env.signUp(`cat-${who}@test.pe`, `Reporta ${i}`)
      const rep = await env.request("POST", `/api/reviews/${res.data.id}/report`, {
        token: p.token,
        json: { reason: "falsa" },
      })
      expect(rep.status).toBe(202)
    }
    const [held] = await env.db.select().from(reviews).where(eq(reviews.id, res.data.id))
    expect(held).toMatchObject({ status: "held", queued: true })
    const [after] = await env.db.select().from(proStats).where(eq(proStats.userId, karla.id))
    expect(after).toMatchObject({ rating: null, reviewsCount: 0 })

    // Revisión de la plataforma.
    expect((await env.request("GET", "/api/admin/reviews", { token: martin.token })).status).toBe(403)
    await env.db.update(user).set({ platformRole: "staff" }).where(eq(user.id, martin.id))
    // El panel sabe que es del equipo de Rutina Club: /api/me lo dice.
    expect((await env.request("GET", "/api/me", { token: martin.token })).data.user.platformRole).toBe("staff")
    expect((await env.request("GET", "/api/me", { token: karla.token })).data.user.platformRole).toBeNull()
    const queue = await env.request("GET", "/api/admin/reviews?status=held", { token: martin.token })
    expect(queue.data[0]).toMatchObject({
      id: res.data.id,
      reports: 3,
      queued: true,
      professional: { userId: karla.id },
    })
    const back = await env.request("POST", `/api/admin/reviews/${res.data.id}/decide`, {
      token: martin.token,
      json: { status: "published", note: "Los reportes no se sostienen" },
    })
    expect(back.data.status).toBe("published")
    const [restored] = await env.db.select().from(proStats).where(eq(proStats.userId, karla.id))
    expect(restored).toMatchObject({ rating: 4, reviewsCount: 1 })
    // Decidida, sus reportes quedan resueltos: uno más no la vuelve a retener.
    const late = await env.signUp("cat-r4@test.pe", "Reporta 4")
    await env.request("POST", `/api/reviews/${res.data.id}/report`, { token: late.token, json: { reason: "otra" } })
    const [still] = await env.db.select().from(reviews).where(eq(reviews.id, res.data.id))
    expect(still?.status).toBe("published")
  })

  it("números nocturnos: clientes activos asignados", async () => {
    expect(await runProStatsJob(env.deps, [karla.id])).toBe(1)
    const [s] = await env.db.select().from(proStats).where(eq(proStats.userId, karla.id))
    expect(s?.activeClients).toBe(2)
  })

  it("números nocturnos: mediana de respuesta a sus clientes y cumplimiento medio", async () => {
    const nina = await env.signUp("cat-nina@test.pe", "Nina Paredes")
    const o = await env.request("POST", "/api/onboarding/professional", {
      token: nina.token,
      json: { spaceName: "Coach Nina", disciplines: ["training"], brandColor: "#aa2255" },
    })
    const orgId = o.data.org.id as string
    const sol = await env.join(nina.token, orgId, "cat-sol@test.pe", "client")
    await env.db.update(clients).set({ trainerId: nina.id }).where(eq(clients.userId, sol.id))
    // Rutina de 2 días y 1 entrenamiento esta semana: 50 %.
    const [r] = await env.db
      .insert(routines)
      .values({ orgId, name: "Base", clientId: sol.id, active: true, createdBy: nina.id })
      .returning()
    const days = await env.db
      .insert(routineDays)
      .values([0, 1].map((n) => ({ routineId: must(r).id, name: `Día ${n}`, order: n })))
      .returning()
    const at = new Date(Date.now() - 2 * DAY)
    await env.db.insert(workouts).values({
      orgId,
      clientId: sol.id,
      routineId: must(r).id,
      routineDayId: must(days[0]).id,
      dayName: "Día 0",
      startedAt: at,
      finishedAt: new Date(at.getTime() + 40 * 60_000),
    })
    // Tres esperas: 30, 60 y 90 min (la mediana, 60). Un mensaje de Nina sin nada pendiente no cuenta, y dos
    // mensajes seguidos de Sol esperan desde el primero.
    const t0 = Date.now() - 10 * DAY
    const msg = (authorId: string, min: number) => ({
      orgId,
      clientId: sol.id,
      authorId,
      body: "…",
      createdAt: new Date(t0 + min * 60_000),
    })
    await env.db
      .insert(messages)
      .values([
        msg(nina.id, 0),
        msg(sol.id, 100),
        msg(sol.id, 110),
        msg(nina.id, 160),
        msg(sol.id, 1000),
        msg(nina.id, 1030),
        msg(sol.id, 2000),
        msg(nina.id, 2090),
      ])
    await runProStatsJob(env.deps, [nina.id])
    const [s] = await env.db.select().from(proStats).where(eq(proStats.userId, nina.id))
    expect(s).toMatchObject({ activeClients: 1, responseMedianMinutes: 60, compliancePct: 50 })
  })

  it("borrar la cuenta del cliente: sus reseñas y solicitudes se van y el rating se recalcula", async () => {
    const res = await env.request("POST", "/api/auth/delete-user", {
      token: beto.token,
      json: { password: "clave-segura-1" },
    })
    expect(res.status).toBe(200)
    expect(await env.db.select().from(reviews).where(eq(reviews.professionalId, karla.id))).toHaveLength(0)
    expect(await env.db.select().from(hireRequests).where(eq(hireRequests.toUserId, karla.id))).not.toContainEqual(
      expect.objectContaining({ shareHistory: false }),
    )
    const [s] = await env.db.select().from(proStats).where(eq(proStats.userId, karla.id))
    expect(s).toMatchObject({ rating: null, reviewsCount: 0 })
  })
})
