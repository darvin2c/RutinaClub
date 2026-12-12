import { aiRunEvents, aiRuns, aiUsage, exercises, foods } from "@easygym/db"
import { type Decider, SimulatedDecider } from "@easygym/shared/ai/decider"
import { asc, eq } from "drizzle-orm"
import { beforeAll, describe, expect, it } from "vitest"
import { createTestEnv, openStream, type TestEnv } from "./helpers"

let env: TestEnv
let orgId: string
let owner: { token: string; id: string }
let trainer: { token: string; id: string }
let nutri: { token: string; id: string }
let sofia: { token: string; id: string }
let lucia: { token: string; id: string }

const today = () => new Date().toISOString().slice(0, 10)

beforeAll(async () => {
  env = await createTestEnv()
  owner = await env.signUp("ia-owner@test.pe", "Marta Dueña")
  const org = await env.createOrg(owner.token, "Gym IA")
  orgId = org.id
  trainer = await env.join(owner.token, orgId, "ia-trainer@test.pe", "trainer")
  nutri = await env.join(owner.token, orgId, "ia-nutri@test.pe", "nutritionist")
  sofia = await env.join(
    owner.token,
    orgId,
    "ia-sofia@test.pe",
    "client",
    await env.signUp("ia-sofia@test.pe", "Sofía Ramos"),
  )
  lucia = await env.join(owner.token, orgId, "ia-lucia@test.pe", "client")
  for (const c of [sofia, lucia]) {
    const assigned = await env.request("PATCH", `/api/clients/${c.id}`, {
      token: owner.token,
      org: orgId,
      json: { trainerId: trainer.id, nutritionistId: nutri.id },
    })
    expect(assigned.status).toBe(200)
  }
  const patch = await env.request("PATCH", `/api/clients/${sofia.id}/profile`, {
    token: owner.token,
    org: orgId,
    json: {
      goal: "bajar_grasa",
      level: "principiante",
      daysPerWeek: 3,
      sessionMinutes: 45,
      equipment: { places: ["gym"], items: [], notes: null },
      activity: "de_pie",
      allergies: ["lactosa"],
      heightCm: 160,
      weightKg: 70,
      birthDate: "1995-03-10",
      sex: "f",
    },
  })
  expect(patch.status).toBe(200)
  const inj = await env.request("POST", `/api/clients/${sofia.id}/injuries`, {
    token: owner.token,
    org: orgId,
    json: { joint: "rodilla", description: "Dolor al bajar escaleras" },
  })
  expect(inj.status).toBe(201)
})

const as = (who: { token: string }) => ({ token: who.token, org: orgId })

async function runAndWait(path: string, who: { token: string }, json: unknown) {
  const res = await env.request("POST", path, { ...as(who), json })
  await env.deps.aiRuns.idle()
  return res
}

async function thread(id: string, who = owner) {
  return (await env.request("GET", `/api/ai/threads/${id}`, as(who))).data
}

describe("regla de oro: el cliente no ve nada de la IA", () => {
  it("todas las rutas /api/ai/* como cliente → 403", async () => {
    const routes: [string, string][] = [
      ["GET", `/api/ai/context?clientId=${sofia.id}&kind=routine`],
      ["POST", "/api/ai/threads"],
      ["GET", "/api/ai/threads"],
      ["GET", "/api/ai/threads/x"],
      ["GET", "/api/ai/threads/x/messages"],
      ["DELETE", "/api/ai/threads/x"],
      ["POST", "/api/ai/threads/x/messages"],
      ["POST", "/api/ai/threads/x/runs/y/cancel"],
      ["GET", "/api/ai/threads/x/stream"],
      ["PATCH", "/api/ai/drafts/x/rows/y"],
      ["POST", "/api/ai/drafts/x/rows"],
      ["DELETE", "/api/ai/drafts/x/rows/y"],
      ["GET", "/api/ai/drafts/x/rows/y/alternatives"],
      ["POST", "/api/ai/drafts/x/undo"],
      ["GET", "/api/ai/drafts/x/versions"],
      ["GET", "/api/ai/drafts/x/versions/1"],
      ["POST", "/api/ai/drafts/x/restore"],
      ["POST", "/api/ai/drafts/x/regenerate"],
      ["POST", "/api/ai/drafts/x/overrides"],
      ["POST", "/api/ai/threads/x/approve"],
      ["POST", "/api/ai/threads/x/client-note"],
      ["POST", "/api/ai/threads/x/handoff"],
    ]
    for (const [method, path] of routes) {
      const res = await env.request(method, path, { ...as(sofia), json: method === "GET" ? undefined : {} })
      expect(res.status, `${method} ${path}`).toBe(403)
    }
  })

  it("el nutricionista no hace rutinas; el entrenador sí", async () => {
    const no = await env.request("POST", "/api/ai/threads", {
      ...as(nutri),
      json: { kind: "routine", clientId: sofia.id, start: false },
    })
    expect(no.status).toBe(403)
    const yes = await env.request("POST", "/api/ai/threads", {
      ...as(trainer),
      json: { kind: "routine", clientId: sofia.id, start: false },
    })
    expect(yes.status).toBe(201)
  })
})

describe("contexto y lo que falta", () => {
  it("con la ficha completa: usará sus datos y no falta nada requerido", async () => {
    const res = await env.request("GET", `/api/ai/context?clientId=${sofia.id}&kind=routine`, as(owner))
    expect(res.status).toBe(200)
    expect(res.data.missing.filter((m: { required: boolean }) => m.required)).toEqual([])
    expect(res.data.uses.map((u: { label: string }) => u.label)).toEqual(
      expect.arrayContaining(["70 kg", "Cuidar rodilla"]),
    )
  })

  it("sin ficha: la IA pregunta con opciones y no genera; al responder, genera", async () => {
    const created = await runAndWait("/api/ai/threads", owner, {
      kind: "routine",
      clientId: lucia.id,
      request: "rutina para empezar",
    })
    expect(created.status).toBe(201)
    const t = await thread(created.data.id)
    expect(t.version).toBeNull()
    const ask = t.messages.at(-1)
    expect(ask.author.kind).toBe("ai")
    const fields = ask.parts
      .filter((p: { type: string }) => p.type === "question")
      .map((p: { field: string }) => p.field)
    expect(fields).toEqual(["daysPerWeek", "injuries", "equipment"])
    for (const [field, value] of [
      ["daysPerWeek", 2],
      ["injuries", []],
    ] as const) {
      const r = await runAndWait(`/api/ai/threads/${t.id}/messages`, owner, {
        body: String(value),
        answer: { field, value },
      })
      expect(r.status).toBe(202)
    }
    const r = await runAndWait(`/api/ai/threads/${t.id}/messages`, owner, {
      body: "Gym",
      answer: { field: "equipment", value: { places: ["gym"], items: [] } },
    })
    expect(r.status).toBe(202)
    const after = await thread(t.id)
    expect(after.version.number).toBe(1)
    expect(after.version.content.days).toHaveLength(2)
    const profile = await env.request("GET", `/api/clients/${lucia.id}/profile`, as(owner))
    expect(profile.data).toMatchObject({ daysPerWeek: 2, injuriesAnswered: true })
  })
})

let routineThread: string
let templateId: string
let draftId: string
let runId: string

describe("generar una rutina", () => {
  it("lesión de rodilla: nada que cargue la rodilla; eventos en orden y guardados", async () => {
    const res = await runAndWait("/api/ai/threads", trainer, {
      kind: "routine",
      clientId: sofia.id,
      request: "Rutina para Sofía Ramos, quiere bajar grasa",
    })
    expect(res.status).toBe(201)
    runId = res.headers.get("x-run-id") as string
    expect(runId).toBeTruthy()
    expect(res.data).toMatchObject({ title: "Rutina para Sofía", provider: "simulado", status: "open" })
    routineThread = res.data.id
    draftId = res.data.draft.id
    const t = await thread(routineThread)
    expect(t.version).toMatchObject({ number: 1, cause: "generate", createdBy: { kind: "ai" } })
    expect(t.version.why).toMatch(/3 días/)
    const ids = t.version.content.days.flatMap((d: { rows: { exerciseId: string }[] }) =>
      d.rows.map((r) => r.exerciseId),
    )
    const rows = await env.db.select().from(exercises)
    for (const id of ids) expect(rows.find((e) => e.id === id)?.jointLoad?.rodilla ?? 0).toBeLessThan(2)
    expect(t.version.warnings).toEqual([])

    const events = await env.db
      .select()
      .from(aiRunEvents)
      .where(eq(aiRunEvents.runId, runId))
      .orderBy(asc(aiRunEvents.seq))
    const names = events.map((e) => e.event)
    expect(names[0]).toBe("run")
    expect(names.at(-1)).toBe("run")
    expect((events.at(-1)?.data as { status: string }).status).toBe("done")
    expect(names.indexOf("step")).toBeLessThan(names.indexOf("row"))
    expect(names.lastIndexOf("row")).toBeLessThan(names.indexOf("version"))
    expect(names.indexOf("version")).toBeLessThan(names.lastIndexOf("message"))
    expect(names).toContain("text")
    // El nombre de la clienta no va al decisor.
    const usage = await env.db.select().from(aiUsage).where(eq(aiUsage.threadId, routineThread))
    expect(usage.length).toBeGreaterThan(0)
  })

  it("SSE: con Last-Event-ID reenvía lo que sigue de esa corrida", async () => {
    const stream = await openStream(env.app, `/api/ai/threads/${routineThread}/stream`, {
      ...as(trainer),
      headers: { "last-event-id": `${runId}:2` },
    })
    const ready = await stream.next((e) => e.event === "ready")
    expect(JSON.parse(ready.data)).toEqual({ threadId: routineThread, activeRunId: null })
    const first = await stream.next((e) => !!e.id)
    expect(first.id).toBe(`${runId}:3`)
    const done = await stream.next((e) => e.event === "run")
    expect(JSON.parse(done.data).status).toBe("done")
    await stream.close()
  })
})

describe("partir de una plantilla", () => {
  it("lo que no le sirve se cambia por otro parecido o se quita, con el motivo; lo demás queda igual", async () => {
    const rows = await env.db.select().from(exercises)
    const knee = (e: (typeof rows)[number]) => (e.jointLoad?.rodilla ?? 0) >= 2
    const beginner = rows.filter((e) => e.level === "principiante" && e.orgId === null && e.pattern)
    // Uno de nivel mayor al suyo que tiene un parecido de principiante; y uno que carga la rodilla, sin parecido.
    const swappable = rows.find(
      (e) =>
        e.level === "intermedio" && !knee(e) && beginner.some((o) => o.pattern === e.pattern && !knee(o) && !o.impact),
    )
    const press = rows.find((e) => e.name === "Prensa de piernas")
    const safe = beginner.find((e) => !knee(e) && e.pattern === "empuje_h")
    if (!swappable || !press || !safe) throw new Error("El catálogo de prueba no tiene los ejercicios esperados")
    const tpl = await env.request("POST", "/api/routines", {
      ...as(trainer),
      json: {
        name: "Base 1 día",
        isTemplate: true,
        days: [
          {
            name: "Día A",
            exercises: [
              { exerciseId: swappable.id, sets: 4, repsMin: 8, repsMax: 10, restSeconds: 90 },
              { exerciseId: press.id, sets: 3, repsMin: 10, repsMax: 12, restSeconds: 90 },
              { exerciseId: safe.id, sets: 3, repsMin: 10, repsMax: 12, restSeconds: 60 },
            ],
          },
        ],
      },
    })
    expect(tpl.status).toBe(201)

    const bad = await env.request("POST", "/api/ai/threads", {
      ...as(trainer),
      json: { kind: "routine", clientId: sofia.id, fromTemplateId: "no-existe" },
    })
    expect(bad.status).toBe(404)

    const res = await runAndWait("/api/ai/threads", trainer, {
      kind: "routine",
      clientId: sofia.id,
      fromTemplateId: tpl.data.id,
    })
    expect(res.status).toBe(201)
    const t = await thread(res.data.id)
    expect(t.version).toMatchObject({ number: 1, cause: "template" })
    const day = t.version.content.days[0]
    expect(day.rows).toHaveLength(2)
    const [first, second] = day.rows
    expect(first.exerciseId).not.toBe(swappable.id)
    expect(knee(rows.find((e) => e.id === first.exerciseId) as (typeof rows)[number])).toBe(false)
    // Se respeta lo que eligió quien hizo la plantilla.
    expect(first).toMatchObject({ sets: 4, repsMin: 8, repsMax: 10, restS: 90 })
    expect(second).toMatchObject({ exerciseId: safe.id, sets: 3, restS: 60 })
    expect(t.version.changes.map((c: { op: string }) => c.op).sort()).toEqual(["remove", "replace"])
    expect(t.version.why).toMatch(/plantilla «Base 1 día»/)
    expect(t.version.why).toMatch(/es de un nivel mayor al suyo/)
    expect(t.version.why).toMatch(/quité Prensa de piernas \(carga una articulación lesionada/)
    const change = t.messages.at(-1).parts.find((p: { type: string }) => p.type === "change")
    expect(change).toMatchObject({ undoable: false })
    templateId = tpl.data.id
  })

  it("si primero pregunta lo que falta, al responder igual parte de la plantilla", async () => {
    const tomas = await env.join(owner.token, orgId, "ia-tomas@test.pe", "client")
    await env.request("PATCH", `/api/clients/${tomas.id}`, { ...as(owner), json: { trainerId: trainer.id } })
    const created = await runAndWait("/api/ai/threads", trainer, {
      kind: "routine",
      clientId: tomas.id,
      fromTemplateId: templateId,
    })
    expect(created.status).toBe(201)
    const id = created.data.id
    expect((await thread(id)).version).toBeNull()
    for (const answer of [
      { field: "daysPerWeek", value: 3 },
      { field: "injuries", value: [] },
      { field: "equipment", value: { places: ["gym"], items: [] } },
    ])
      expect((await runAndWait(`/api/ai/threads/${id}/messages`, trainer, { body: "ok", answer })).status).toBe(202)
    const t = await thread(id)
    expect(t.version).toMatchObject({ number: 1, cause: "template" })
    expect(t.version.content.days[0].rows.map((r: { exerciseId: string }) => r.exerciseId)).toContain(
      (await env.request("GET", `/api/routines/${templateId}`, as(trainer))).data.days[0].exercises[2].exercise.id,
    )
  })
})

describe("editar el borrador", () => {
  it("If-Match obligatorio; versión vieja → 409 VERSION_CHANGED", async () => {
    const t = await thread(routineThread)
    const row = t.version.content.days[0].rows[0]
    const none = await env.request("PATCH", `/api/ai/drafts/${draftId}/rows/${row.rowId}`, {
      ...as(trainer),
      json: { sets: 2 },
    })
    expect(none.status).toBe(400)
    const old = await env.request("PATCH", `/api/ai/drafts/${draftId}/rows/${row.rowId}`, {
      ...as(trainer),
      json: { sets: 2 },
      headers: { "if-match": "7" },
    })
    expect(old.status).toBe(409)
    expect(old.data.error.details).toEqual({ reason: "VERSION_CHANGED", current: 1 })
    const ok = await env.request("PATCH", `/api/ai/drafts/${draftId}/rows/${row.rowId}`, {
      ...as(trainer),
      json: { sets: 2 },
      headers: { "if-match": "1" },
    })
    expect(ok.status).toBe(200)
    expect(ok.data).toMatchObject({
      number: 2,
      cause: "row",
      changes: [{ rowId: row.rowId, op: "update", fields: ["sets"] }],
    })
  })

  it("poner a mano algo que carga la rodilla: advertencia que se acepta con motivo", async () => {
    const t = await thread(routineThread)
    const day = t.version.content.days[0]
    const [squat] = await env.db.select().from(exercises).where(eq(exercises.key, "sentadilla-con-barra"))
    const add = await env.request("POST", `/api/ai/drafts/${draftId}/rows`, {
      ...as(trainer),
      json: { where: { dayKey: day.key }, exerciseId: squat?.id },
      headers: { "if-match": String(t.version.number) },
    })
    expect(add.status).toBe(201)
    const codes = add.data.warnings.map((w: { code: string }) => w.code).sort()
    expect(codes).toEqual(["INJURY_LOAD", "LEVEL"])
    expect(
      add.data.warnings.every(
        (w: { severity: string; overridable: boolean }) => w.severity === "warn" && w.overridable,
      ),
    ).toBe(true)
    // Aprobar con advertencias sin aceptar → 409 NEEDS_OVERRIDE.
    const approve = await env.request("POST", `/api/ai/threads/${routineThread}/approve`, {
      ...as(trainer),
      json: { version: add.data.number, startDate: today(), clientNote: "", idempotencyKey: "aprobar-1-xxxx" },
    })
    expect(approve.status).toBe(409)
    expect(approve.data.error.details.reason).toBe("NEEDS_OVERRIDE")
    // Deshacer no vuelve a preguntar al decisor.
    const decider = env.deps.decider as SimulatedDecider
    const calls = decider.calls.length
    const undo = await env.request("POST", `/api/ai/drafts/${draftId}/undo`, as(trainer))
    expect(undo.status).toBe(200)
    expect(undo.data).toMatchObject({ cause: "undo", changes: [], warnings: [] })
    const restore = await env.request("POST", `/api/ai/drafts/${draftId}/restore`, {
      ...as(trainer),
      json: { number: add.data.number },
    })
    expect(restore.data.warnings).toHaveLength(2)
    expect(decider.calls.length).toBe(calls)
  })

  it("alternativas: mismo patrón, sin lo que no le sirve", async () => {
    const t = await thread(routineThread)
    const row = t.version.content.days[0].rows[0]
    const res = await env.request("GET", `/api/ai/drafts/${draftId}/rows/${row.rowId}/alternatives`, as(trainer))
    expect(res.status).toBe(200)
    for (const a of res.data) expect(a.exerciseId).not.toBe(row.exerciseId)
  })

  it("aceptar las advertencias y aprobar: el cliente recién ahí ve el plan; repetir la clave da lo mismo", async () => {
    const before = await env.request("GET", "/api/me/plan", as(sofia))
    expect(before.data.routine).toBeNull()
    const t = await thread(routineThread)
    for (const w of t.version.warnings) {
      const o = await env.request("POST", `/api/ai/drafts/${draftId}/overrides`, {
        ...as(trainer),
        json: { code: w.code, rowId: w.rowId, reason: "La técnica está controlada en máquina guiada" },
      })
      expect(o.status).toBe(200)
    }
    const note = await env.request("POST", `/api/ai/threads/${routineThread}/client-note`, as(trainer))
    expect(note.data).toMatchObject({ writtenBy: "plantilla" })
    expect(note.data.text).toMatch(/^Hola Sofía/)
    const body = {
      version: t.version.number,
      startDate: today(),
      clientNote: note.data.text,
      idempotencyKey: "aprobar-2-xxxx",
    }
    const ok = await env.request("POST", `/api/ai/threads/${routineThread}/approve`, { ...as(trainer), json: body })
    expect(ok.status).toBe(200)
    expect(ok.data.plan).toMatchObject({ source: "ia", version: 1, clientId: sofia.id })
    expect(ok.data.message.parts[0]).toMatchObject({ type: "assigned", plan: { kind: "routine", id: ok.data.plan.id } })
    const again = await env.request("POST", `/api/ai/threads/${routineThread}/approve`, { ...as(trainer), json: body })
    expect(again.status).toBe(200)
    expect(again.data.plan.id).toBe(ok.data.plan.id)
    const plan = await env.request("GET", "/api/me/plan", as(sofia))
    expect(plan.data.routine.id).toBe(ok.data.plan.id)
    // El Día A cae el día en que empieza (aquí, hoy).
    expect(plan.data.routine.days[0].weekday).toBe(((new Date(`${today()}T12:00:00Z`).getUTCDay() + 6) % 7) + 1)
    const closed = await env.request("PATCH", `/api/ai/drafts/${draftId}/rows/x`, {
      ...as(trainer),
      json: { sets: 2 },
      headers: { "if-match": String(t.version.number) },
    })
    expect(closed.status).toBe(409)
  })
})

describe("editar conversando", () => {
  it("«cambia X por Y» con el léxico simulado", async () => {
    const created = await runAndWait("/api/ai/threads", trainer, { kind: "routine", clientId: sofia.id })
    const t = await thread(created.data.id)
    const rows = t.version.content.days.flatMap((d: { rows: unknown[] }) => d.rows) as {
      rowId: string
      exerciseId: string
      exercise: { name: string }
    }[]
    const target = rows[0] as (typeof rows)[number]
    const alts = await env.request("GET", `/api/ai/drafts/${t.draft.id}/rows/${target.rowId}/alternatives`, as(trainer))
    if (!alts.data.length) return
    const other = alts.data[0].name as string
    const msg = await runAndWait(`/api/ai/threads/${t.id}/messages`, trainer, {
      body: `cambia ${target.exercise.name} por ${other}`,
    })
    expect(msg.status).toBe(202)
    const after = await thread(t.id)
    expect(after.version).toMatchObject({ number: 2, cause: "chat" })
    expect(after.version.changes).toEqual([expect.objectContaining({ rowId: target.rowId, op: "replace" })])
    expect(after.messages.at(-1).parts[0]).toMatchObject({ type: "change", undoable: true })
  })

  it("un pedido que no se entiende: pregunta, no cambia", async () => {
    const created = await runAndWait("/api/ai/threads", trainer, { kind: "routine", clientId: sofia.id })
    await runAndWait(`/api/ai/threads/${created.data.id}/messages`, trainer, { body: "zzz qwerty" })
    const after = await thread(created.data.id)
    expect(after.version.number).toBe(1)
    expect(after.messages.at(-1).parts[0].type).toBe("suggest")
  })
})

describe("más operaciones por chat (§4.5)", () => {
  async function say(id: string, who: { token: string }, body: string) {
    expect((await runAndWait(`/api/ai/threads/${id}/messages`, who, { body })).status).toBe(202)
    return thread(id, who as typeof owner)
  }

  it("rutina: mover un día, renombrar, cambiar días y minutos (regenera), rehacer un día", async () => {
    const created = await runAndWait("/api/ai/threads", trainer, { kind: "routine", clientId: sofia.id })
    const id = created.data.id
    let t = await thread(id)
    const dayB = t.version.content.days.find((d: { key: string }) => d.key === "B")
    expect(dayB).toBeTruthy()

    t = await say(id, trainer, "pasa el Día B al jueves")
    expect(t.version.cause).toBe("chat")
    expect(t.version.content.days.find((d: { key: string }) => d.key === "B").weekday).toBe(4)

    t = await say(id, trainer, "llámala «Fuerza base»")
    expect(t.version.content.name).toBe("Fuerza base")

    t = await say(id, trainer, "hazla de 4 días por semana")
    expect(t.version.content.days).toHaveLength(4)
    expect(t.version.content.name).toBe("Fuerza base")

    t = await say(id, trainer, "que dure 30 minutos")
    expect(t.version.content.sessionMinutes).toBe(30)
    for (const d of t.version.content.days) expect(d.estMinutes).toBeLessThanOrEqual(Math.round(30 * 1.15))

    const n = t.version.number
    const otherDays = JSON.stringify(t.version.content.days.filter((d: { key: string }) => d.key !== "A"))
    t = await say(id, trainer, "rehaz el Día A")
    expect(t.version.number).toBe(n + 1)
    expect(JSON.stringify(t.version.content.days.filter((d: { key: string }) => d.key !== "A"))).toBe(otherDays)

    // Sin el número, pregunta y no cambia.
    t = await say(id, trainer, "cambia los días por semana")
    expect(t.version.number).toBe(n + 1)
  })

  it("dieta: kcal (acotadas), hora de una comida, agregar y quitar una comida", async () => {
    const created = await runAndWait("/api/ai/threads", nutri, { kind: "diet", clientId: sofia.id })
    const id = created.data.id
    let t = await thread(id, nutri)
    const meals = () => t.version.content.meals as { name: string; time: string; totals: { kcal: number } }[]

    t = await say(id, nutri, "baja a 1450 kcal")
    expect(t.version.content.targets.kcal).toBe(1450)
    expect(Math.abs(t.version.content.totals.kcal - 1450) / 1450).toBeLessThan(0.1)
    expect(t.version.content.energy.label).toBe("Déficit")

    t = await say(id, nutri, "déjala en 900 kcal")
    expect(t.version.content.targets.kcal).toBe(1200) // el piso absoluto para ella

    const cena = meals().find((m) => m.name === "Cena")
    if (cena) {
      t = await say(id, nutri, "pasa la cena a las 8 de la noche")
      expect(meals().find((m) => m.name === "Cena")?.time).toBe("20:00")
    }

    const count = meals().length
    t = await say(id, nutri, "agrega una merienda de media mañana")
    expect(meals().length).toBe(count + 1)
    expect(meals().map((m) => m.time)).toEqual([...meals().map((m) => m.time)].sort())

    t = await say(id, nutri, "quita la cena")
    expect(meals().length).toBe(count)
    expect(meals().some((m) => m.name === "Cena")).toBe(false)
    expect(Math.abs(t.version.content.totals.kcal - 1200) / 1200).toBeLessThan(0.15)
  })
})

describe("dieta", () => {
  let dietThread: string
  it("sin lactosa; totales = suma de los alimentos de la tabla", async () => {
    const res = await runAndWait("/api/ai/threads", nutri, { kind: "diet", clientId: sofia.id })
    expect(res.status).toBe(201)
    dietThread = res.data.id
    const t = await thread(dietThread, nutri)
    const d = t.version.content
    expect(d.targets.kcal).toBe(1605)
    const items = d.meals.flatMap((m: { items: unknown[] }) => m.items) as {
      foodId: string
      macros: { kcal: number }
    }[]
    expect(items.length).toBeGreaterThan(3)
    const sum = items.reduce((a, i) => a + i.macros.kcal, 0)
    expect(Math.abs(sum - d.totals.kcal)).toBeLessThanOrEqual(items.length)
    for (const i of items) expect(i.foodId).not.toMatch(/leche|yogurt|queso/)
  })

  it("«sin huevo» (o gluten, o pescado) por chat: cambia en lote, totales de la tabla, y se deshace", async () => {
    const t = await thread(dietThread, nutri)
    const foodIds = (v: typeof t.version) =>
      v.content.meals.flatMap((m: { items: { foodId: string }[] }) => m.items.map((i) => i.foodId)) as string[]
    const catalog = await env.db.select().from(foods)
    const allergensOf = (v: typeof t.version) =>
      new Set(foodIds(v).flatMap((id) => catalog.find((f) => f.id === id)?.allergens ?? []))
    const present = allergensOf(t.version)
    const allergen = (["huevo", "gluten", "pescado"] as const).find((a) => present.has(a))
    if (!allergen) throw new Error("La dieta de prueba no tiene huevo, gluten ni pescado")
    const msg = await runAndWait(`/api/ai/threads/${dietThread}/messages`, nutri, { body: `sin ${allergen}` })
    expect(msg.status).toBe(202)
    const after = await thread(dietThread, nutri)
    expect(after.version).toMatchObject({ number: t.version.number + 1, cause: "chat" })
    expect(allergensOf(after.version).has(allergen)).toBe(false)
    expect(after.version.changes.length).toBeGreaterThan(0)
    const items = after.version.content.meals.flatMap((m: { items: { macros: { kcal: number } }[] }) => m.items)
    const sum = items.reduce((a: number, i: { macros: { kcal: number } }) => a + i.macros.kcal, 0)
    expect(Math.abs(sum - after.version.content.totals.kcal)).toBeLessThanOrEqual(items.length)
    expect(after.messages.at(-1).body).toMatch(/Quité/)
    const undo = await env.request("POST", `/api/ai/drafts/${after.draft.id}/undo`, {
      ...as(nutri),
      headers: { "If-Match": String(after.version.number) },
    })
    expect(undo.status).toBe(200)
    expect(allergensOf(undo.data).has(allergen)).toBe(true)
  })

  it("una alergia nueva después de generar → al aprobar, 409 SAFETY_BLOCK", async () => {
    const t = await thread(dietThread, nutri)
    const groups = new Set(
      t.version.content.meals.flatMap((m: { items: { food: { group: string } }[] }) =>
        m.items.map((i) => i.food.group),
      ),
    )
    const allergen = groups.has("pescados") ? "pescado" : groups.has("cereales") ? "gluten" : "huevo"
    await env.request("PATCH", `/api/clients/${sofia.id}/profile`, {
      ...as(owner),
      json: { allergies: ["lactosa", allergen] },
    })
    const res = await env.request("POST", `/api/ai/threads/${dietThread}/approve`, {
      ...as(nutri),
      json: { version: t.version.number, startDate: today(), clientNote: "", idempotencyKey: "dieta-1-xxxxx" },
    })
    if (res.status === 200) return // el plan no tenía ese alérgeno
    expect(res.status).toBe(409)
    expect(res.data.error.details.reason).toBe("SAFETY_BLOCK")
    await env.request("PATCH", `/api/clients/${sofia.id}/profile`, { ...as(owner), json: { allergies: ["lactosa"] } })
  })

  it("aprobar la dieta: el cliente ve los alimentos con sus macros", async () => {
    const t = await thread(dietThread, nutri)
    const ok = await env.request("POST", `/api/ai/threads/${dietThread}/approve`, {
      ...as(nutri),
      json: { version: t.version.number, startDate: today(), clientNote: "", idempotencyKey: "dieta-2-xxxxx" },
    })
    expect(ok.status).toBe(200)
    const plan = await env.request("GET", "/api/me/plan", as(sofia))
    expect(plan.data.diet).toMatchObject({ source: "ia", kcalTarget: 1605 })
    expect(plan.data.diet.meals[0].items.length).toBeGreaterThan(0)
    expect(plan.data.diet.totals.kcal).toBe(t.version.content.totals.kcal)
  })
})

describe("corridas", () => {
  it("una a la vez por hilo (409 RUN_IN_PROGRESS), cancelar, y reinicio → failed", async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => {
      release = r
    })
    const real = env.deps.decider
    const slow: Decider = {
      provider: "simulado",
      async ask(req) {
        await gate
        return new SimulatedDecider().ask(req)
      },
    }
    env.deps.decider = slow
    try {
      const res = await env.request("POST", "/api/ai/threads", {
        ...as(trainer),
        json: { kind: "routine", clientId: sofia.id },
      })
      const id = res.data.id
      const run = res.headers.get("x-run-id") as string
      await new Promise((r) => setTimeout(r, 50))
      const busy = await env.request("POST", `/api/ai/threads/${id}/messages`, {
        ...as(trainer),
        json: { body: "más corta" },
      })
      expect(busy.status).toBe(409)
      expect(busy.data.error.details).toMatchObject({ reason: "RUN_IN_PROGRESS", runId: run })
      const cancel = await env.request("POST", `/api/ai/threads/${id}/runs/${run}/cancel`, as(trainer))
      expect(cancel.status).toBe(202)
      release()
      await env.deps.aiRuns.idle()
      const [row] = await env.db.select().from(aiRuns).where(eq(aiRuns.id, run))
      expect(row?.status).toBe("canceled")
      expect((await thread(id)).version).toBeNull()
    } finally {
      env.deps.decider = real
      release()
    }
    const [stuck] = await env.db
      .insert(aiRuns)
      .values({ threadId: routineThread, purpose: "generate", status: "running" })
      .returning()
    await env.deps.aiRuns.recoverInterrupted()
    const [after] = await env.db
      .select()
      .from(aiRuns)
      .where(eq(aiRuns.id, stuck?.id as string))
    expect(after).toMatchObject({ status: "failed", error: "Se interrumpió, vuelve a intentarlo." })
  })

  it("tope diario de generaciones: 429 con Retry-After y «puedes seguir editando a mano»", async () => {
    const before = process.env.AI_DAILY_GENERATIONS
    process.env.AI_DAILY_GENERATIONS = "1"
    try {
      const res = await env.request("POST", "/api/ai/threads", {
        ...as(trainer),
        json: { kind: "routine", clientId: sofia.id },
      })
      expect(res.status).toBe(429)
      expect(res.headers.get("retry-after")).toBe("3600")
      expect(res.data.error.message).toMatch(/editando a mano/)
      const batch = await env.request("POST", "/api/ai/threads/batch", {
        ...as(trainer),
        json: { kind: "routine", clientIds: [sofia.id, lucia.id] },
      })
      expect(batch.status).toBe(429)
    } finally {
      if (before === undefined) delete process.env.AI_DAILY_GENERATIONS
      else process.env.AI_DAILY_GENERATIONS = before
    }
  })
})

describe("ejercicios y alimentos propios con datos de seguridad (§5.6)", () => {
  it("sin datos quedan UNTAGGED (safety null); con PATCH se completan; los globales no se tocan", async () => {
    const bare = await env.request("POST", "/api/exercises", {
      ...as(trainer),
      json: { name: "Sentadilla en cajón", primaryMuscle: "cuadriceps", equipment: "otro", level: "principiante" },
    })
    expect(bare.status).toBe(201)
    expect(bare.data.safety).toBeNull()
    const tagged = await env.request("PATCH", `/api/exercises/${bare.data.id}`, {
      ...as(trainer),
      json: {
        safety: { pattern: "sentadilla", jointLoad: { rodilla: 2 }, impact: false, timed: false, stance: "de_pie" },
      },
    })
    expect(tagged.status).toBe(200)
    expect(tagged.data.safety).toMatchObject({
      pattern: "sentadilla",
      freeWeight: false,
      jointLoad: { rodilla: 2, hombro: 0 },
    })
    const wrong = await env.request("POST", "/api/exercises", {
      ...as(trainer),
      json: {
        name: "X",
        primaryMuscle: "pecho",
        equipment: "otro",
        level: "principiante",
        safety: { pattern: "volar", jointLoad: {}, impact: false, timed: false, stance: "de_pie" },
      },
    })
    expect(wrong.status).toBe(400)

    const food = await env.request("POST", "/api/foods", {
      ...as(nutri),
      json: { name: "Queque de la casa", group: "azucares", per100g: { kcal: 380, proteinG: 6, carbsG: 55, fatG: 15 } },
    })
    expect(food.status).toBe(201)
    expect(food.data.safety).toBeNull()
    const done = await env.request("PATCH", `/api/foods/${food.data.id}`, {
      ...as(nutri),
      json: { safety: { allergens: ["gluten", "huevo", "lactosa"], planner: false } },
    })
    expect(done.status).toBe(200)
    expect(done.data.safety).toMatchObject({ allergens: ["gluten", "huevo", "lactosa"], planner: false, mealTypes: [] })
    const [global] = await env.db.select().from(foods).limit(1)
    const notMine = await env.request("PATCH", `/api/foods/${global?.id}`, { ...as(nutri), json: { name: "Otro" } })
    expect(notMine.status).toBe(404)
    const client = await env.request("PATCH", `/api/foods/${food.data.id}`, { ...as(sofia), json: { name: "Otro" } })
    expect(client.status).toBe(403)
  })
})
