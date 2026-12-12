import { randomUUID } from "node:crypto"
import { beforeAll, describe, expect, it } from "vitest"
import { imageForm, testImage } from "./helpers"
import { approvedPlan, type IaWorld, iaWorld, type Who } from "./setup-ia"

/**
 * Aislamiento en TODAS las rutas (preparación para producción). Se recorre la tabla de rutas de la app, no una
 * lista escrita a mano: una ruta nueva sin caso ni excepción hace fallar la prueba.
 *
 * La propiedad, para cualquier ruta y cuerpo: para quien ataca, un id de otra organización es indistinguible de
 * un id que no existe (mismo código, nunca 2xx, nada de sus datos). Así no hay acceso ni oráculo de existencia,
 * y si una ruta valida el cuerpo antes que el permiso, responde igual en los dos casos. Las lecturas llevan el
 * control: el dueño del dato sí la obtiene (2xx), para probar que los ids son reales.
 */

let v: IaWorld // la víctima: «Gym vic», con datos de todo tipo
let a: { org: string; owner: Who; trainer: Who; client: Who } // quien ataca, en su propio espacio
const B: Record<string, string> = {}
const SECRET = /vic-|Gym vic/

/** Rutas públicas o de otro alcance a propósito, con el motivo. */
const EXEMPT: Record<string, string> = {
  "GET /api/health": "sin datos",
  "GET /api/public/invitations/:id": "la invitación se abre con su enlace (el id es el secreto)",
  "GET /api/public/invitations/:id/foto": "la foto de quien invita, con el mismo enlace",
  "GET /api/public/invitations/by-code/:code": "el código es el secreto",
  "POST /api/invitations/by-code/:code/accept": "el código es el secreto",
  "POST /api/invitations/:id/accept":
    "el id es el enlace de la invitación (UUIDv7, 74 bits al azar) y GET /api/public/invitations/:id ya muestra su correo",
  "GET /api/public/logos/:key{.+}": "los logos de los espacios son públicos",
  "GET /api/avatars/:userId/:file": "las fotos de perfil se sirven a quien comparte espacio o catálogo (aparte)",
  "GET /api/catalog/professionals/:userId": "el catálogo de profesionales es público",
  "GET /api/catalog/professionals/:userId/reviews": "las reseñas publicadas son públicas",
  "POST /api/catalog/professionals/:userId/requests": "contratar es entre personas de distintos espacios",
  "POST /api/catalog/professionals/:userId/reviews": "reseñar a quien te atendió (lo valida el servicio)",
  "DELETE /api/devices/:token": "borra el dispositivo de la propia cuenta por su token",
  "GET /api/public/exercise-3d/:key/:file": "las animaciones del catálogo global son públicas",
}

/** El dato de la víctima que va en cada parámetro de la ruta. */
function idsFor(path: string): Record<string, string> | null {
  const p: Record<string, string> = {}
  const set = (k: string, val: string | undefined) => {
    p[k] = val ?? randomUUID()
  }
  for (const m of path.matchAll(/:([a-zA-Z]+)(\{[^}]+\})?/g)) {
    const name = m[1] as string
    const before = path.slice(0, m.index)
    if (name === "draftId") set(name, B.draft)
    else if (name === "rowId") set(name, B.row)
    else if (name === "dayKey") set(name, B.day)
    // La comida de un borrador de rutina no existe; lo que cuenta es que el borrador es de otro espacio.
    else if (name === "mealRowId") set(name, B.row)
    else if (name === "number") p[name] = "1"
    else if (name === "runId") set(name, B.run)
    // La edición a mano del directo: un hilo de IA de otro espacio.
    else if (name === "threadId") set(name, B.thread)
    else if (name === "userId" && before.endsWith("/team/")) set(name, v.trainer.id)
    else if (name === "userId" || name === "clientId") set(name, v.client.id)
    else if (name === "key") set(name, B.file)
    else if (name === "id") {
      const kind = before.match(
        /\/(ai\/threads|ai\/proposals|ai\/drafts|checkins|diets|routines|exercises|foods|food-logs|food-photos|workouts|invitations|injuries|risk-signals|change-requests|hire-requests|reviews|admin\/reviews)\/$/,
      )?.[1]
      const map: Record<string, string | undefined> = {
        "ai/threads": B.thread,
        "ai/proposals": B.proposal,
        checkins: B.checkin,
        diets: B.diet,
        routines: B.routine,
        exercises: B.exercise,
        foods: B.food,
        "food-logs": B.foodLog,
        "food-photos": B.photo,
        workouts: B.workout,
        invitations: B.invitation,
        injuries: B.injury,
        "change-requests": B.changeRequest,
      }
      if (!kind) return null
      set(name, map[kind])
    } else return null
  }
  return p
}

const fill = (path: string, ids: Record<string, string>) =>
  path.replace(
    /:([a-zA-Z]+)(\{[^}]+\})?/g,
    (_, k: string) => (k === "key" ? ids[k] : encodeURIComponent(ids[k] as string)) as string,
  )

/** Un cuerpo que la ruta podría aceptar: el mismo para el id ajeno y para el que no existe. */
const BODY = {
  comment: "Bien",
  note: "Nota",
  body: "Hola",
  text: "Hola",
  status: "resuelta",
  description: "x",
  version: 1,
  startDate: "2026-12-10",
  clientNote: "",
  idempotencyKey: "aislamiento-1234",
  reason: "otro",
  fields: ["goal"],
  sets: [],
  name: "x",
  clientId: "",
}

beforeAll(async () => {
  v = await iaWorld("vic")
  const env = v.env
  const as = (w: Who, org = v.orgId) => ({ token: w.token, org })
  // Planes aprobados, un hilo abierto con su borrador.
  const routine = await approvedPlan(v, "routine")
  const diet = await approvedPlan(v, "diet")
  B.routine = routine.id
  B.diet = diet.id
  const t = await env.request("POST", "/api/ai/threads", {
    ...as(v.trainer),
    json: { kind: "adjust_routine", clientId: v.client.id, request: "Más pierna" },
  })
  expect(t.status).toBe(201)
  await env.deps.aiRuns.idle()
  B.thread = t.data.id
  const thread = (await env.request("GET", `/api/ai/threads/${B.thread}`, as(v.trainer))).data
  B.draft = thread.draft?.id ?? thread.version?.draftId
  B.row = JSON.stringify(thread).match(/"rowId":"([^"]+)"/)?.[1] as string
  B.day = thread.version?.content?.days?.[0]?.key
  B.run = JSON.stringify(thread).match(/"runId":"([^"]+)"/)?.[1] as string
  // Lo que registra la clienta: un check-in, un entrenamiento, una foto del plato y un pedido de cambio.
  const form = new FormData()
  form.set("data", JSON.stringify({ date: "2026-12-10", weightKg: 67, note: "Bien" }))
  B.checkin = (await env.request("POST", "/api/checkins", { ...as(v.client), form })).data.id
  const dayId = JSON.stringify(routine).match(/"days":\[\{"id":"([^"]+)"/)?.[1]
  B.workout = (await env.request("POST", "/api/workouts", { ...as(v.client), json: { routineDayId: dayId } })).data?.id
  await env.setOrg(v.orgId, { dailyPhotoLimit: 6 })
  const photo = await env.request("POST", "/api/food-photos", {
    ...as(v.client),
    form: imageForm("image", await testImage(2), { mealName: "Almuerzo" }),
  })
  B.photo = photo.data?.id
  B.file = photo.data?.imageUrl ? new URL(photo.data.imageUrl).pathname.replace(/^\/api\/files\//, "") : ""
  const foods = await env.request("GET", "/api/foods?q=arroz", as(v.client))
  B.foodLog = (
    await env.request("POST", "/api/food-logs", {
      ...as(v.client),
      json: { date: "2026-12-10", mealName: "Almuerzo", foodId: foods.data?.[0]?.id, grams: 100 },
    })
  ).data?.id
  B.changeRequest = (
    await env.request("POST", "/api/me/change-requests", {
      ...as(v.client),
      json: { kind: "equipment", text: "Hoy solo mancuernas" },
    })
  ).data?.id
  await env.request("POST", `/api/threads/${v.client.id}/messages`, { ...as(v.client), json: { body: "Hola equipo" } })
  // Del equipo: un ejercicio y un alimento propios, una lesión anotada y una invitación pendiente.
  B.exercise = (
    await env.request("POST", "/api/exercises", {
      ...as(v.owner),
      json: { name: "Ejercicio vic-secreto", primaryMuscle: "pecho", equipment: "otro", level: "principiante" },
    })
  ).data?.id
  B.food = (
    await env.request("POST", "/api/foods", {
      ...as(v.owner),
      json: { name: "Plato vic-secreto", group: "otros", per100g: { kcal: 100, proteinG: 5, carbsG: 10, fatG: 2 } },
    })
  ).data?.id
  const injured = await env.request("POST", `/api/clients/${v.client.id}/injuries`, {
    ...as(v.trainer),
    json: { joint: "rodilla", description: "Molestia al bajar" },
  })
  B.injury = JSON.stringify(injured.data).match(/"injuries":\[\{"id":"([^"]+)"/)?.[1] as string
  B.invitation = (
    await env.request("POST", "/api/invitations", {
      ...as(v.owner),
      json: { email: "vic-nueva@test.pe", role: "client" },
    })
  ).data?.invitation?.id
  B.proposal = undefined as unknown as string

  // Quien ataca: su propio gym, con dueño, entrenador y cliente.
  const owner = await env.signUp("atk-owner@test.pe", "Ana Atacante")
  const org = (await env.createOrg(owner.token, "Gym Atacante")).id
  a = {
    org,
    owner,
    trainer: await env.join(owner.token, org, "atk-trainer@test.pe", "trainer"),
    client: await env.join(owner.token, org, "atk-client@test.pe", "client"),
  }
}, 120_000)

function routeTable() {
  const seen = new Set<string>()
  const out: { method: string; path: string }[] = []
  for (const r of v.env.app.routes) {
    if (r.method === "ALL" || r.method === "HEAD" || !r.path.startsWith("/api/")) continue
    const k = `${r.method} ${r.path}`
    if (seen.has(k)) continue
    seen.add(k)
    out.push({ method: r.method, path: r.path })
  }
  return out
}

describe("aislamiento en todas las rutas", () => {
  it("los datos de la víctima existen (si no, la prueba no prueba nada)", () => {
    for (const k of [
      "routine",
      "diet",
      "thread",
      "draft",
      "row",
      "checkin",
      "workout",
      "photo",
      "file",
      "foodLog",
      "changeRequest",
      "exercise",
      "food",
      "injury",
      "invitation",
    ])
      expect(B[k], k).toBeTruthy()
  })

  it("cada ruta con un id tiene su caso o una excepción con motivo", () => {
    const missing = routeTable()
      .filter((r) => r.path.includes(":"))
      .filter((r) => !EXEMPT[`${r.method} ${r.path}`] && !idsFor(r.path))
      .map((r) => `${r.method} ${r.path}`)
    expect(missing).toEqual([])
  })

  it("un id de otro espacio es igual a uno que no existe: nunca 2xx, mismo código, nada de sus datos", async () => {
    const env = v.env
    const problems: string[] = []
    const routes = routeTable().filter((r) => r.path.includes(":") && !EXEMPT[`${r.method} ${r.path}`])
    // Lo que borra va al final, para no quitarle datos a las demás.
    routes.sort((x, y) => (x.method === "DELETE" ? 1 : 0) - (y.method === "DELETE" ? 1 : 0))
    for (const r of routes) {
      const ids = idsFor(r.path) as Record<string, string>
      const fake = Object.fromEntries(
        Object.keys(ids).map((k) => [k, k === "number" ? "1" : k === "key" ? `x/${randomUUID()}.jpg` : randomUUID()]),
      )
      const json = r.method === "GET" || r.method === "DELETE" ? undefined : BODY
      for (const [who, w] of [
        ["dueño", a.owner],
        ["entrenador", a.trainer],
        ["cliente", a.client],
      ] as const) {
        const foreign = await env.request(r.method, fill(r.path, ids), { token: w.token, org: a.org, json })
        const missing = await env.request(r.method, fill(r.path, fake), { token: w.token, org: a.org, json })
        const label = `${r.method} ${r.path} (${who} de otro espacio)`
        // Lo propio por un id cualquiera (su historial de un ejercicio, vacío) responde igual con uno que no existe.
        const same = foreign.status === missing.status && JSON.stringify(foreign.data) === JSON.stringify(missing.data)
        if (foreign.status < 300 && !same) problems.push(`${label}: ${foreign.status}`)
        else if (foreign.status !== missing.status)
          problems.push(`${label}: ${foreign.status} con el id ajeno y ${missing.status} con uno que no existe`)
        if (SECRET.test(JSON.stringify(foreign.data ?? ""))) problems.push(`${label}: devuelve datos de la víctima`)
      }
      // Con el espacio de la víctima en la cabecera: tampoco.
      const header = await env.request(r.method, fill(r.path, ids), { token: a.owner.token, org: v.orgId, json })
      if (header.status < 300 && !r.path.startsWith("/api/me/"))
        problems.push(`${r.method} ${r.path} (con X-Org-Id ajeno): ${header.status}`)
      if (SECRET.test(JSON.stringify(header.data ?? "")))
        problems.push(`${r.method} ${r.path} (con X-Org-Id ajeno): devuelve datos`)
    }
    expect(problems).toEqual([])
  }, 300_000)

  it("las lecturas: el equipo de la víctima sí las obtiene (los ids son reales)", async () => {
    const env = v.env
    const failures: string[] = []
    for (const r of routeTable().filter(
      (r) => r.method === "GET" && r.path.includes(":") && !EXEMPT[`${r.method} ${r.path}`],
    )) {
      if (r.path.endsWith("/stream")) continue // SSE: abierta, no termina (aparte)
      const ids = idsFor(r.path) as Record<string, string>
      const mine = r.path.startsWith("/api/me/") || /workouts|food|checkins\/:id$/.test(r.path) ? v.client : v.owner
      let res = await env.request("GET", fill(r.path, ids), { token: mine.token, org: v.orgId })
      if (res.status >= 300) res = await env.request("GET", fill(r.path, ids), { token: v.trainer.token, org: v.orgId })
      if (res.status >= 300) res = await env.request("GET", fill(r.path, ids), { token: v.client.token, org: v.orgId })
      if (res.status >= 300) failures.push(`${r.path}: ${res.status}`)
    }
    // Las de ids que la víctima no tiene (reseñas, contrataciones) quedan como 404 en las dos.
    expect(failures.filter((f) => !/hire-requests|reviews|proposals|versions\/:number|alternatives/.test(f))).toEqual(
      [],
    )
  }, 120_000)

  it("los ids dentro del cuerpo o de la consulta: el cliente de otro espacio no existe", async () => {
    const env = v.env
    const as = { token: a.owner.token, org: a.org }
    const fake = randomUUID()
    const cases: [string, string, unknown?][] = [
      ["GET", `/api/progress?clientId=%s`],
      ["GET", `/api/workouts?clientId=%s`],
      ["GET", `/api/checkins?clientId=%s`],
      ["GET", `/api/food-logs?clientId=%s&date=2026-12-10`],
      ["GET", `/api/ai/threads?clientId=%s`],
      ["GET", `/api/ai/context?clientId=%s&kind=routine`],
      ["POST", "/api/ai/threads", { kind: "routine", clientId: "%s", request: "Fuerza" }],
      ["POST", "/api/ai/threads/batch", { kind: "routine", clientIds: ["%s"] }],
      ["POST", `/api/routines/${B.routine}/assign`, { clientId: "%s", startDate: "2026-12-10" }],
      ["POST", `/api/diets/${B.diet}/assign`, { clientId: "%s", startDate: "2026-12-10" }],
      ["POST", "/api/workouts", { routineDayId: "%s" }],
      ["POST", "/api/food-logs", { date: "2026-12-10", mealName: "Almuerzo", foodId: "%s", grams: 100 }],
      ["POST", "/api/ai/threads", { kind: "routine", clientId: null, fromTemplateId: "%s" }],
    ]
    const ids: Record<string, string> = {
      "/api/workouts": "", // routineDayId: el de la rutina de la víctima
    }
    const routineDay = JSON.stringify(
      (await env.request("GET", `/api/routines/${B.routine}`, { token: v.owner.token, org: v.orgId })).data,
    ).match(/"days":\[\{"id":"([^"]+)"/)?.[1] as string
    ids["/api/workouts"] = routineDay
    const problems: string[] = []
    for (const [method, path, body] of cases) {
      const victim =
        path === "/api/workouts"
          ? routineDay
          : path === "/api/food-logs"
            ? (B.food as string)
            : body && JSON.stringify(body).includes("fromTemplateId")
              ? (B.routine as string)
              : v.client.id
      const sub = (s: string) => s.replaceAll("%s", victim)
      const subFake = (s: string) => s.replaceAll("%s", fake)
      const reqs = [a.owner, a.client]
      for (const w of reqs) {
        const opts = { token: w.token, org: a.org }
        const one = await env.request(method, sub(path), {
          ...opts,
          json: body ? JSON.parse(sub(JSON.stringify(body))) : undefined,
        })
        const two = await env.request(method, subFake(path), {
          ...opts,
          json: body ? JSON.parse(subFake(JSON.stringify(body))) : undefined,
        })
        const label = `${method} ${path} ${body ? JSON.stringify(body) : ""} (${w === a.owner ? "dueño" : "cliente"})`
        // Una lista filtrada puede responder 200 vacía, igual que con un id que no existe.
        const same = one.status === two.status && JSON.stringify(one.data) === JSON.stringify(two.data)
        if (one.status < 300 && !same) problems.push(`${label}: ${one.status}`)
        else if (one.status !== two.status)
          problems.push(`${label}: ${one.status} con el ajeno, ${two.status} con uno que no existe`)
        if (SECRET.test(JSON.stringify(one.data ?? ""))) problems.push(`${label}: devuelve datos`)
      }
      void as
    }
    expect(problems).toEqual([])
  }, 120_000)
})
