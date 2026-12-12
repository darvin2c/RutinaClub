// Editar el borrador a mano, sin escribirle a la IA (docs/API-IA.md §4.3): quitar, agregar, mover, días y comidas,
// buscar en el catálogo, y un plan ya asignado que se edita igual y le llega al cliente con aviso.
import { exercises, foods, notifications } from "@easygym/db"
import type { DietDraft, RoutineDraft } from "@easygym/shared/api-ia-types"
import { and, desc, eq } from "drizzle-orm"
import { beforeAll, describe, expect, it } from "vitest"
import { approvedPlan, type IaWorld, iaWorld } from "./setup-ia"

let w: IaWorld
const today = () => new Date().toISOString().slice(0, 10)
const trainer = () => ({ token: w.trainer.token, org: w.orgId })
const nutri = () => ({ token: w.nutri.token, org: w.orgId })

type Version = {
  number: number
  draftId: string
  cause: string
  changes: Record<string, unknown>[]
  warnings: { code: string; rowId: string | null }[]
  content: RoutineDraft & DietDraft
}

beforeAll(async () => {
  w = await iaWorld("ed")
})

/** Un hilo nuevo con su borrador generado (modo simulado). */
async function draftFor(kind: "routine" | "diet") {
  const who = kind === "routine" ? trainer() : nutri()
  const field = kind === "routine" ? "injuries" : "allergies"
  const res = await w.env.request("POST", "/api/ai/threads", {
    ...who,
    json: {
      kind,
      clientId: w.client.id,
      facts: [{ field, label: field, value: [], confidence: 1, saveToProfile: true }],
    },
  })
  expect(res.status).toBe(201)
  await w.env.deps.aiRuns.idle()
  const t = (await w.env.request("GET", `/api/ai/threads/${res.data.id}`, who)).data
  return { id: t.id as string, v: t.version as Version }
}

async function call(method: string, path: string, v: Version, json?: unknown, who = trainer()) {
  return w.env.request(method, `/api/ai/drafts/${v.draftId}${path}`, {
    ...who,
    json,
    headers: { "if-match": String(v.number) },
  })
}

describe("rutina: filas a mano", () => {
  it("quitar una fila crea una versión con `remove` y deshacer la devuelve igual", async () => {
    const { v } = await draftFor("routine")
    const day = v.content.days[0]
    const row = day?.rows[1]
    const res = await call("DELETE", `/rows/${row?.rowId}`, v)
    expect(res.status).toBe(200)
    expect(res.data).toMatchObject({ number: v.number + 1, cause: "row" })
    expect(res.data.changes).toEqual([expect.objectContaining({ rowId: row?.rowId, op: "remove" })])
    expect(res.data.content.days[0].rows.map((r: { rowId: string }) => r.rowId)).not.toContain(row?.rowId)
    const undo = await w.env.request("POST", `/api/ai/drafts/${v.draftId}/undo`, trainer())
    expect(undo.data.content.days[0].rows.map((r: { rowId: string }) => r.rowId)).toEqual(day?.rows.map((r) => r.rowId))
  })

  it("mover una fila dentro del día: solo la movida va como `move`; a otro día también", async () => {
    const { v } = await draftFor("routine")
    const [a, b, c] = v.content.days[0]?.rows ?? []
    const res = await call("POST", `/rows/${c?.rowId}/move`, v, { index: 0 })
    expect(res.status).toBe(200)
    expect(res.data.content.days[0].rows.slice(0, 3).map((r: { rowId: string }) => r.rowId)).toEqual([
      c?.rowId,
      a?.rowId,
      b?.rowId,
    ])
    expect(res.data.changes).toEqual([
      { rowId: c?.rowId, op: "move", where: expect.any(String), before: c, after: c, fields: ["order"] },
    ])
    const other = res.data.content.days[1]
    const moved = await call("POST", `/rows/${a?.rowId}/move`, res.data, { to: { dayKey: other.key }, index: 99 })
    expect(moved.status).toBe(200)
    expect(moved.data.content.days[1].rows.at(-1).rowId).toBe(a?.rowId)
    expect(moved.data.changes).toEqual([expect.objectContaining({ rowId: a?.rowId, op: "move" })])
    // Sin If-Match → 400; con uno viejo → 409.
    const stale = await call("POST", `/rows/${a?.rowId}/move`, v, { index: 0 })
    expect(stale.status).toBe(409)
    expect(stale.data.error.details.reason).toBe("VERSION_CHANGED")
  })

  it("peso objetivo y nota del ejercicio; null los borra", async () => {
    const { v } = await draftFor("routine")
    const row = v.content.days[0]?.rows[0]
    const set = await call("PATCH", `/rows/${row?.rowId}`, v, { targetWeightKg: 12.5, notes: "Baja lento, 3 segundos" })
    expect(set.status).toBe(200)
    expect(set.data.content.days[0].rows[0]).toMatchObject({ targetWeightKg: 12.5, notes: "Baja lento, 3 segundos" })
    expect(set.data.changes[0]).toMatchObject({ op: "update", fields: ["targetWeightKg", "notes"] })
    const clear = await call("PATCH", `/rows/${row?.rowId}`, set.data, { targetWeightKg: null, notes: null })
    expect(clear.data.content.days[0].rows[0]).toMatchObject({ targetWeightKg: null, notes: null })
  })

  it("cambiar por cualquiera del catálogo; lo que le carga la lesión queda como advertencia", async () => {
    const { v } = await draftFor("routine")
    // Le anotan una lesión de rodilla después de generar: la seguridad se recalcula con cada edición a mano.
    const inj = await w.env.request("POST", `/api/clients/${w.client.id}/injuries`, {
      token: w.owner.token,
      org: w.orgId,
      json: { joint: "rodilla", description: "Le duele al subir escaleras" },
    })
    expect(inj.status).toBe(201)
    const [squat] = await w.env.db.select().from(exercises).where(eq(exercises.key, "sentadilla-con-barra"))
    const row = v.content.days[0]?.rows[0]
    const res = await call("PATCH", `/rows/${row?.rowId}`, v, { exerciseId: squat?.id })
    expect(res.status).toBe(200)
    expect(res.data.changes[0]).toMatchObject({ rowId: row?.rowId, op: "replace" })
    expect(res.data.warnings).toContainEqual(expect.objectContaining({ code: "INJURY_LOAD", rowId: row?.rowId }))
    // En la búsqueda, la misma sentadilla sale con su motivo y después de lo que sí le sirve.
    const found = await w.env.request("GET", `/api/ai/drafts/${v.draftId}/catalog?q=sentadilla`, trainer())
    expect(found.status).toBe(200)
    const barbell = found.data.find((a: { exerciseId: string }) => a.exerciseId === squat?.id)
    expect(barbell.caution).toMatch(/^Carga la rodilla/)
    // Lo que le sirve va primero; lo que no, al final (todas las sentadillas cargan la rodilla en la semilla de prueba).
    const firstCaution = found.data.findIndex((a: { caution: string | null }) => a.caution)
    expect(found.data.slice(firstCaution).every((a: { caution: string | null }) => a.caution)).toBe(true)
    const safe = await w.env.request("GET", `/api/ai/drafts/${v.draftId}/catalog?q=press`, trainer())
    expect(safe.data[0].caution).toBeNull()
    for (const a of found.data) expect(a.name.toLowerCase()).toMatch(/sentadilla/)
    await w.env.request("PATCH", `/api/clients/${w.client.id}/injuries/${inj.data.id}`, {
      token: w.owner.token,
      org: w.orgId,
      json: { status: "resuelta" },
    })
  })

  it("buscar sin texto trae el catálogo; tildes y mayúsculas no importan", async () => {
    const { v } = await draftFor("routine")
    const all = await w.env.request("GET", `/api/ai/drafts/${v.draftId}/catalog?limit=60`, trainer())
    const catalog = await w.env.db.select().from(exercises)
    expect(all.data.length).toBe(Math.min(60, catalog.filter((e) => e.orgId === null || e.orgId === w.orgId).length))
    const a = await w.env.request("GET", `/api/ai/drafts/${v.draftId}/catalog?q=JALON`, trainer())
    expect(a.data.length).toBeGreaterThan(0)
    expect(a.data[0].name).toMatch(/^Jal[oó]n/)
    expect(a.data[0].detail).toMatch(/ · /)
  })
})

describe("rutina: días", () => {
  it("agregar un día (con el día de la semana que sigue), renombrarlo, pasarlo a otro día y quitarlo", async () => {
    const { v } = await draftFor("routine")
    const before = v.content.days
    const add = await call("POST", "/days", v, {})
    expect(add.status).toBe(201)
    const days = add.data.content.days as RoutineDraft["days"]
    expect(days).toHaveLength(before.length + 1)
    const fresh = days.find((d) => !before.some((b) => b.key === d.key))
    expect(fresh).toMatchObject({ rows: [], estMinutes: 0 })
    expect(fresh?.name).toMatch(/^Día [A-Z]$/)
    expect(add.data.content.daysPerWeek).toBe(before.length + 1)
    expect(add.data.changes).toEqual([expect.objectContaining({ section: fresh?.key, op: "add" })])

    const renamed = await call("PATCH", `/days/${fresh?.key}`, add.data, { name: "Piernas" })
    expect(renamed.data.changes).toEqual([
      expect.objectContaining({
        section: fresh?.key,
        op: "update",
        fields: ["name"],
        after: expect.objectContaining({ name: "Piernas" }),
      }),
    ])

    // Pasarlo al día de la semana del primero: se intercambian y quedan en orden.
    const first = before[0]
    const swapped = await call("PATCH", `/days/${fresh?.key}`, renamed.data, { weekday: first?.weekday })
    const now = swapped.data.content.days as RoutineDraft["days"]
    expect(now[0]?.key).toBe(fresh?.key)
    expect(now.find((d) => d.key === first?.key)?.weekday).toBe(fresh?.weekday)
    expect(now.map((d) => d.weekday)).toEqual([...now.map((d) => d.weekday)].sort((a, b) => (a ?? 8) - (b ?? 8)))
    expect(swapped.data.changes.map((c: { section: string }) => c.section).sort()).toEqual(
      [fresh?.key, first?.key].sort(),
    )

    // Agregarle un ejercicio y quitar el día entero: el día y sus filas se van.
    const [ex] = await w.env.db.select().from(exercises).where(eq(exercises.key, "plancha"))
    const withRow = await call("POST", "/rows", swapped.data, { where: { dayKey: fresh?.key }, exerciseId: ex?.id })
    expect(withRow.status).toBe(201)
    expect(withRow.data.content.days[0].estMinutes).toBeGreaterThan(0)
    const gone = await call("DELETE", `/days/${fresh?.key}`, withRow.data)
    expect(gone.status).toBe(200)
    expect(gone.data.content.days).toHaveLength(before.length)
    expect(gone.data.content.daysPerWeek).toBe(before.length)
    expect(gone.data.changes).toContainEqual(expect.objectContaining({ section: fresh?.key, op: "remove" }))
  })

  it("si algún día no tiene día fijo, ponerle uno a otro no cambia el orden que eligió el profesional", async () => {
    const { v } = await draftFor("routine")
    // Sin día fijo el primero: el resto conserva su lugar aunque tenga día.
    const free = await call("PATCH", `/days/${v.content.days[0]?.key}`, v, { weekday: null })
    expect(free.status).toBe(200)
    const order = (free.data.content.days as RoutineDraft["days"]).map((d) => d.key)
    const last = order.at(-1)
    const moved = await call("PATCH", `/days/${last}`, free.data, { weekday: 1 })
    expect(moved.status).toBe(200)
    expect((moved.data.content.days as RoutineDraft["days"]).map((d) => d.key)).toEqual(order)
    expect(moved.data.content.days.at(-1).weekday).toBe(1)
  })

  it("no se agrega en un día de la semana ocupado; no se quita el último día; una rutina no tiene comidas", async () => {
    const { v } = await draftFor("routine")
    const taken = await call("POST", "/days", v, { weekday: v.content.days[0]?.weekday })
    expect(taken.status).toBe(400)
    expect(taken.data.error.details.reason).toBe("WEEKDAY_TAKEN")
    let cur = v
    for (const d of v.content.days.slice(1)) cur = (await call("DELETE", `/days/${d.key}`, cur)).data
    const last = await call("DELETE", `/days/${cur.content.days[0]?.key}`, cur)
    expect(last.status).toBe(400)
    expect(last.data.error.details.reason).toBe("LAST_SECTION")
    expect((await call("POST", "/meals", cur, { name: "Cena", time: "20:00" })).status).toBe(400)
    const wrong = await call("PATCH", `/days/${cur.content.days[0]?.key}`, cur, { weekday: 9 })
    expect(wrong.status).toBe(400)
  })
})

describe("dieta a mano", () => {
  it("agregar un alimento buscado (aunque no tenga porción casera), cambiar su porción, moverlo y quitarlo", async () => {
    const { v } = await draftFor("diet")
    const meal = v.content.meals[0]
    // Uno que no está en la dieta, buscado por el comienzo de su nombre.
    const inDiet = new Set(v.content.meals.flatMap((m) => m.items.map((i) => i.foodId)))
    const pick = (await w.env.db.select().from(foods)).find((f) => !inDiet.has(f.id) && f.kcal > 0)
    const q = encodeURIComponent((pick?.name ?? "").split(/[ ,]/)[0] as string)
    const found = await w.env.request("GET", `/api/ai/drafts/${v.draftId}/catalog?q=${q}`, nutri())
    expect(found.status).toBe(200)
    expect(found.data[0]).toMatchObject({ foodId: expect.any(String), detail: expect.stringMatching(/kcal$/) })
    const food = found.data[0]
    const add = await call("POST", "/rows", v, { where: { mealRowId: meal?.rowId }, foodId: food.foodId }, nutri())
    expect(add.status).toBe(201)
    const item = add.data.content.meals[0].items.at(-1)
    expect(item.foodId).toBe(food.foodId)
    expect(add.data.content.totals.kcal).toBe(v.content.totals.kcal + item.macros.kcal)
    const twice = await call(
      "PATCH",
      `/rows/${item.rowId}`,
      add.data,
      { portion: { label: item.portion.label, count: 2 } },
      nutri(),
    )
    expect(twice.status).toBe(200)
    expect(twice.data.content.meals[0].items.at(-1).portion.count).toBe(2)
    const moved = await call("POST", `/rows/${item.rowId}/move`, twice.data, { index: 0 }, nutri())
    expect(moved.data.content.meals[0].items[0].rowId).toBe(item.rowId)
    const removed = await call("DELETE", `/rows/${item.rowId}`, moved.data, undefined, nutri())
    expect(removed.data.content.totals.kcal).toBe(v.content.totals.kcal)
  })

  it("un alimento sin porción casera se agrega en 100 g y se puede editar", async () => {
    const { v } = await draftFor("diet")
    const list = (await w.env.request("GET", `/api/ai/drafts/${v.draftId}/catalog?limit=60&q=aceite`, nutri())).data
    const plain = list.find((f: { detail: string }) => f.detail.startsWith("100 g")) ?? list[0]
    const meal = v.content.meals[0]
    const add = await call("POST", "/rows", v, { where: { mealRowId: meal?.rowId }, foodId: plain.foodId }, nutri())
    expect(add.status).toBe(201)
    const item = add.data.content.meals[0].items.at(-1)
    const half = await call(
      "PATCH",
      `/rows/${item.rowId}`,
      add.data,
      { portion: { label: item.portion.label, count: 0.5 } },
      nutri(),
    )
    expect(half.status).toBe(200)
  })

  it("comidas: agregar (queda en orden por hora), renombrar, cambiar la hora y quitar", async () => {
    const { v } = await draftFor("diet")
    const add = await call("POST", "/meals", v, { name: "Merienda", time: "16:00" }, nutri())
    expect(add.status).toBe(201)
    const meals = add.data.content.meals as DietDraft["meals"]
    const times = meals.map((m) => m.time)
    expect(times).toEqual([...times].sort())
    const snack = meals.find((m) => m.name === "Merienda")
    expect(snack).toMatchObject({ items: [], totals: { kcal: 0 } })
    expect(add.data.changes).toEqual([expect.objectContaining({ section: snack?.rowId, op: "add" })])
    const edited = await call(
      "PATCH",
      `/meals/${snack?.rowId}`,
      add.data,
      { name: "Refrigerio", time: "06:30" },
      nutri(),
    )
    expect(edited.data.content.meals[0]).toMatchObject({ rowId: snack?.rowId, name: "Refrigerio", time: "06:30" })
    expect(edited.data.changes[0]).toMatchObject({ op: "update", fields: ["name", "time"] })
    expect((await call("PATCH", `/meals/${snack?.rowId}`, edited.data, { time: "25:00" }, nutri())).status).toBe(400)
    const gone = await call("DELETE", `/meals/${snack?.rowId}`, edited.data, undefined, nutri())
    expect(gone.data.content.meals).toHaveLength(v.content.meals.length)
    expect((await call("POST", "/days", gone.data, {}, nutri())).status).toBe(400)
  })
})

describe("un plan ya asignado se edita igual (hilo de ajuste, sin chat)", () => {
  it("quitar un día, agregar otro con un ejercicio, mover y renombrar; al aprobar el cliente lo ve y recibe el aviso", async () => {
    const routine = await approvedPlan(w, "routine")
    const res = await w.env.request("POST", "/api/ai/threads", {
      ...trainer(),
      json: { kind: "adjust_routine", clientId: w.client.id },
    })
    expect(res.status).toBe(201)
    await w.env.deps.aiRuns.idle()
    const t = (await w.env.request("GET", `/api/ai/threads/${res.data.id}`, trainer())).data
    let v: Version = t.version
    expect(v.number).toBe(1)
    const [b, c] = [v.content.days[1], v.content.days[2]]
    v = (await call("DELETE", `/days/${c?.key}`, v)).data
    const added = await call("POST", "/days", v, { name: "Movilidad" })
    expect(added.status).toBe(201)
    v = added.data
    const fresh = v.content.days.find((d) => d.name === "Movilidad")
    const [ex] = await w.env.db.select().from(exercises).where(eq(exercises.key, "plancha"))
    v = (await call("POST", "/rows", v, { where: { dayKey: fresh?.key }, exerciseId: ex?.id })).data
    const lastOfB = b?.rows.at(-1)
    v = (await call("POST", `/rows/${lastOfB?.rowId}/move`, v, { index: 0 })).data
    v = (await call("PATCH", `/days/${b?.key}`, v, { name: "Día B · tren superior" })).data
    // La nota al cliente cuenta lo que se hizo a mano.
    const note = await w.env.request("POST", `/api/ai/threads/${t.id}/client-note`, trainer())
    expect(note.status).toBe(200)
    expect(note.data.text).toMatch(/quité el Día C/)
    const ok = await w.env.request("POST", `/api/ai/threads/${t.id}/approve`, {
      ...trainer(),
      json: { version: v.number, startDate: today(), clientNote: note.data.text, idempotencyKey: `edit-${t.id}` },
    })
    expect(ok.status).toBe(200)
    expect(ok.data.plan.id).toBe(routine.id)
    expect(ok.data.message.parts[0].plan).toMatchObject({ id: routine.id, version: routine.version + 1 })
    const mine = (await w.env.request("GET", "/api/me/plan", { token: w.client.token, org: w.orgId })).data.routine
    expect(mine.id).toBe(routine.id)
    expect(mine.days.map((d: { name: string }) => d.name)).toEqual(v.content.days.map((d) => d.name))
    const movil = mine.days.find((d: { name: string }) => d.name === "Movilidad")
    expect(movil.exercises.map((e: { exercise: { id: string } }) => e.exercise.id)).toEqual([ex?.id])
    const dayB = mine.days.find((d: { name: string }) => d.name === "Día B · tren superior")
    expect(dayB.exercises[0].exercise.id).toBe(lastOfB?.exerciseId)
    await w.env.deps.notifier.idle()
    const [sent] = await w.env.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, w.client.id), eq(notifications.kind, "routine_assigned")))
      .orderBy(desc(notifications.createdAt))
      .limit(1)
    expect(sent?.title).toBe("Tu rutina tiene cambios")
  })

  it("después de una edición nueva, la nota al cliente se vuelve a redactar", async () => {
    await approvedPlan(w, "routine")
    const res = await w.env.request("POST", "/api/ai/threads", {
      ...trainer(),
      json: { kind: "adjust_routine", clientId: w.client.id },
    })
    const t = (await w.env.request("GET", `/api/ai/threads/${res.data.id}`, trainer())).data
    let v: Version = t.version
    v = (await call("DELETE", `/rows/${v.content.days[0]?.rows[0]?.rowId}`, v)).data
    const first = await w.env.request("POST", `/api/ai/threads/${t.id}/client-note`, trainer())
    expect(first.data.text).not.toMatch(/Día B/)
    v = (await call("DELETE", `/days/${v.content.days[1]?.key}`, v)).data
    const second = await w.env.request("POST", `/api/ai/threads/${t.id}/client-note`, trainer())
    expect(second.data.text).toMatch(/quité el Día B/)
  })
})

describe("permisos", () => {
  it("el cliente no toca nada de esto", async () => {
    const as = { token: w.client.token, org: w.orgId }
    for (const [method, path] of [
      ["POST", "/api/ai/drafts/x/rows/y/move"],
      ["POST", "/api/ai/drafts/x/days"],
      ["PATCH", "/api/ai/drafts/x/days/A"],
      ["DELETE", "/api/ai/drafts/x/days/A"],
      ["POST", "/api/ai/drafts/x/meals"],
      ["PATCH", "/api/ai/drafts/x/meals/m"],
      ["DELETE", "/api/ai/drafts/x/meals/m"],
      ["GET", "/api/ai/drafts/x/catalog"],
    ] as const)
      expect((await w.env.request(method, path, { ...as, json: method === "GET" ? undefined : {} })).status).toBe(403)
  })
})

describe("plantillas (sin cliente)", () => {
  it("una plantilla de dieta se edita igual: buscar sin advertencias de cliente, agregar, comida nueva y quitarla", async () => {
    const res = await w.env.request("POST", "/api/ai/threads", {
      ...trainer(),
      json: { kind: "diet", clientId: null, request: "Plantilla de 2200 kcal" },
    })
    expect(res.status).toBe(201)
    await w.env.deps.aiRuns.idle()
    const v = (await w.env.request("GET", `/api/ai/threads/${res.data.id}`, trainer())).data.version as Version
    expect(v).not.toBeNull()

    // Sin cliente no hay alergias ni gustos: nada sale con motivo.
    const found = await w.env.request("GET", `/api/ai/drafts/${v.draftId}/catalog?q=leche`, trainer())
    expect(found.status).toBe(200)
    expect(found.data.length).toBeGreaterThan(0)
    expect(found.data.every((a: { caution: string | null }) => a.caution === null)).toBe(true)

    const meal = v.content.meals[0]
    const add = await call("POST", "/rows", v, { where: { mealRowId: meal?.rowId }, foodId: found.data[0].foodId })
    expect(add.status).toBe(201)
    const snack = await call("POST", "/meals", add.data, { name: "Merienda", time: "17:00" })
    expect(snack.status).toBe(201)
    const fresh = (snack.data.content as DietDraft).meals.find((m) => m.name === "Merienda")
    expect(fresh?.time).toBe("17:00")
    // Sin nombre no hay comida nueva.
    expect((await call("POST", "/meals", snack.data, { time: "18:00" })).status).toBe(400)
    const gone = await call("DELETE", `/meals/${fresh?.rowId}`, snack.data)
    expect(gone.status).toBe(200)
    expect((gone.data.content as DietDraft).meals.some((m) => m.name === "Merienda")).toBe(false)
  })
})
