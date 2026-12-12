// Lo que la auditoría (docs/AUDITORIA-PRODUCTO.md) encontró sin prueba: leer el pedido, el lote con éxito, el hilo de
// plantilla, el aviso al cliente al aprobar un hilo y la pasada diaria del vigilante.
import { aiCache, notifications, proposals, routines } from "@easygym/db"
import type { Decider } from "@easygym/shared/ai/decider"
import { and, eq, like } from "drizzle-orm"
import { beforeAll, describe, expect, it } from "vitest"
import { runWatcherTick } from "../src/jobs/watcher"
import { approvedPlan, type IaWorld, iaWorld } from "./setup-ia"

let w: IaWorld
let rosa: { token: string; id: string }
const today = () => new Date().toISOString().slice(0, 10)
const as = (who: { token: string }) => ({ token: who.token, org: w.orgId })

beforeAll(async () => {
  w = await iaWorld("cov")
  rosa = await w.env.join(
    w.owner.token,
    w.orgId,
    "cov-rosa@test.pe",
    "client",
    await w.env.signUp("cov-rosa@test.pe", "Rosa Huamán"),
  )
  await w.env.request("PATCH", `/api/clients/${rosa.id}`, { ...as(w.owner), json: { trainerId: w.trainer.id } })
  // Ficha lista para generar sin preguntar: objetivo, días, dónde entrena y «sin lesiones».
  for (const c of [w.client, rosa]) {
    const res = await w.env.request("PATCH", `/api/clients/${c.id}/profile`, {
      ...as(w.owner),
      json: {
        goal: "ganar_musculo",
        level: "principiante",
        daysPerWeek: 3,
        equipment: { places: ["gym"], items: [], notes: null },
        injuriesAnswered: true,
        allergies: [],
      },
    })
    expect(res.status).toBe(200)
  }
})

async function ready(threadId: string, who = w.trainer) {
  await w.env.deps.aiRuns.idle()
  return (await w.env.request("GET", `/api/ai/threads/${threadId}`, as(who))).data
}

describe("leer el pedido (POST /api/ai/requests/parse)", () => {
  it("encuentra al cliente por su nombre, saca los días y lo que dice; a Jev no le llega ningún nombre", async () => {
    const real = w.env.deps.decider
    const seen: unknown[] = []
    const spy: Decider = {
      provider: real.provider,
      ask: (req) => {
        seen.push(req.state)
        return real.ask(req)
      },
    }
    w.env.deps.decider = spy
    try {
      const res = await w.env.request("POST", "/api/ai/requests/parse", {
        ...as(w.trainer),
        json: { text: "Arma una rutina para Rosa Huaman, entrena 4 dias en casa y le molesta la rodilla" },
      })
      expect(res.status).toBe(200)
      expect(res.data.clients[0]).toMatchObject({ id: rosa.id, name: "Rosa Huamán", confidence: 1 })
      expect(res.data.template).toBe(false)
      expect(res.data.facts).toContainEqual(
        expect.objectContaining({ field: "daysPerWeek", value: 4, confidence: 1, saveToProfile: true }),
      )
      // Con un solo cliente claro, ya dice qué usará de su ficha.
      expect(res.data.willUse.length).toBeGreaterThan(0)
      expect(JSON.stringify(seen)).not.toMatch(/rosa|huam/i)
      expect(JSON.stringify(seen)).toMatch(/rodilla/)

      const tpl = await w.env.request("POST", "/api/ai/requests/parse", {
        ...as(w.trainer),
        json: { text: "Una plantilla de rutina de tres dias para principiantes" },
      })
      expect(tpl.data).toMatchObject({ clients: [], template: true, willUse: [] })
      expect(
        (await w.env.request("POST", "/api/ai/requests/parse", { ...as(w.trainer), json: { text: "  " } })).status,
      ).toBe(400)
    } finally {
      w.env.deps.decider = real
    }
  })
})

describe("varios clientes (POST /api/ai/threads/batch)", () => {
  it("un hilo por cliente, sin repetir; cada uno con su borrador", async () => {
    // El mismo pedido para todos nombra a otros clientes: a Jev no le llega ninguno.
    const real = w.env.deps.decider
    const seen: unknown[] = []
    w.env.deps.decider = {
      provider: real.provider,
      ask: (req) => {
        seen.push(req.state)
        return real.ask(req)
      },
    }
    // Una clienta cuyo nombre también es palabra común: en minúscula no es ella y se queda.
    await w.env.join(
      w.owner.token,
      w.orgId,
      "cov-dolores@test.pe",
      "client",
      await w.env.signUp("cov-dolores@test.pe", "Dolores Delgado"),
    )
    const res = await w.env.request("POST", "/api/ai/threads/batch", {
      ...as(w.trainer),
      json: {
        kind: "routine",
        clientIds: [w.client.id, rosa.id, rosa.id],
        request: "Fuerza básica para Rosa Huamán y los demás; dolores de espalda, quiere verse más delgado",
      },
    })
    expect(res.status).toBe(201)
    // Recién creados, en cola: la app muestra «La IA lo está armando», no «Sin terminar».
    expect(res.data.map((t: { working: boolean }) => t.working)).toEqual([true, true])
    expect(res.data.map((t: { client: { id: string } }) => t.client.id).sort()).toEqual([w.client.id, rosa.id].sort())
    for (const t of res.data) {
      const done = await ready(t.id)
      expect(done.version).not.toBeNull()
      expect(done.status).toBe("open")
    }
    w.env.deps.decider = real
    expect(seen.length).toBeGreaterThan(0)
    expect(JSON.stringify(seen)).not.toMatch(/rosa|huam/i)
    expect(JSON.stringify(seen)).toMatch(/dolores de espalda, quiere verse más delgado/)
    // Ya armados, la lista no los muestra «armándose».
    const listed = (await w.env.request("GET", `/api/ai/threads?clientId=${rosa.id}`, as(w.trainer))).data
    expect(listed.every((t: { working: boolean }) => t.working === false)).toBe(true)
    // Con un cliente que no atiende (para él no existe: 404), no se crea ninguno.
    const count = async () =>
      (await w.env.request("GET", `/api/ai/threads?clientId=${rosa.id}`, as(w.trainer))).data.length
    const before = await count()
    const outsider = await w.env.join(w.owner.token, w.orgId, "cov-otro@test.pe", "client")
    const denied = await w.env.request("POST", "/api/ai/threads/batch", {
      ...as(w.trainer),
      json: { kind: "routine", clientIds: [rosa.id, outsider.id] },
    })
    expect(denied.status).toBe(404)
    expect(await count()).toBe(before)
  })
})

describe("varios clientes: de quiénes no es el plan", () => {
  it("dice a quiénes no puede armarles (la dieta de quien tiene nutricionista) y no crea ninguno", async () => {
    const count = async () =>
      (await w.env.request("GET", `/api/ai/threads?clientId=${rosa.id}`, as(w.trainer))).data.length
    const before = await count()
    const res = await w.env.request("POST", "/api/ai/threads/batch", {
      ...as(w.trainer),
      json: { kind: "diet", clientIds: [w.client.id, rosa.id], request: "Bajar grasa" },
    })
    expect(res.status).toBe(403)
    expect(res.data.error.details.reason).toBe("NOT_YOURS")
    expect(res.data.error.details.clients).toEqual([{ id: w.client.id, name: expect.any(String) }])
    expect(await count()).toBe(before)
  })
})

describe("varios clientes: sin filtrar nombres", () => {
  it("un cliente (o alguien de otra org) no obtiene nombres de nadie mandando ids", async () => {
    const other = await w.env.signUp("cov-ajeno-dueno@test.pe", "Dueña Ajena")
    const otherOrg = await w.env.createOrg(other.token, "Gym Ajeno")
    const stranger = await w.env.join(
      other.token,
      otherOrg.id,
      "cov-ajeno@test.pe",
      "client",
      await w.env.signUp("cov-ajeno@test.pe", "Persona Secreta"),
    )
    // Un cliente del espacio: no es del equipo, 403 sin detalles.
    const asClient = await w.env.request("POST", "/api/ai/threads/batch", {
      ...as(w.client),
      json: { kind: "routine", clientIds: [rosa.id, stranger.id] },
    })
    expect(asClient.status).toBe(403)
    expect(JSON.stringify(asClient.data)).not.toMatch(/Rosa|Huam|Secreta/)
    // Del equipo, con un id de otra org: 404, sin su nombre.
    const asTrainer = await w.env.request("POST", "/api/ai/threads/batch", {
      ...as(w.trainer),
      json: { kind: "diet", clientIds: [w.client.id, stranger.id] },
    })
    expect(asTrainer.status).toBe(404)
    expect(JSON.stringify(asTrainer.data)).not.toMatch(/Secreta/)
  })
})

describe("plantilla (hilo sin cliente)", () => {
  it("genera, se guarda como plantilla y no avisa a nadie", async () => {
    const res = await w.env.request("POST", "/api/ai/threads", {
      ...as(w.trainer),
      json: { kind: "routine", clientId: null, request: "Rutina de 3 días para principiantes en gym" },
    })
    expect(res.status).toBe(201)
    expect(res.data.client).toBeNull()
    const t = await ready(res.data.id)
    expect(t.version).not.toBeNull()
    const before = await w.env.db.select().from(notifications)
    const ok = await w.env.request("POST", `/api/ai/threads/${t.id}/approve`, {
      ...as(w.trainer),
      json: { version: t.version.number, startDate: today(), idempotencyKey: `k-${t.id}` },
    })
    expect(ok.status).toBe(200)
    expect(ok.data.message.body).toBe("Guardado como plantilla.")
    const [plan] = await w.env.db.select().from(routines).where(eq(routines.id, ok.data.plan.id))
    expect(plan).toMatchObject({ isTemplate: true, clientId: null })
    await w.env.deps.notifier.idle()
    expect(await w.env.db.select().from(notifications)).toHaveLength(before.length)
    // La nota al cliente no aplica a una plantilla.
    expect((await w.env.request("POST", `/api/ai/threads/${t.id}/client-note`, as(w.trainer))).status).toBe(400)
  })
})

describe("aviso al cliente al aprobar un hilo", () => {
  it("rutina nueva: «Tienes una rutina nueva» con la nota; sin avisar si se pide", async () => {
    await approvedPlan(w, "routine")
    const mine = await w.env.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, w.client.id), eq(notifications.kind, "routine_assigned")))
    expect(mine).toHaveLength(1)
    expect(mine[0]).toMatchObject({ title: "Tienes una rutina nueva", orgId: w.orgId })

    const res = await w.env.request("POST", "/api/ai/threads", {
      ...as(w.nutri),
      json: {
        kind: "diet",
        clientId: w.client.id,
        facts: [{ field: "allergies", label: "Alergias", value: [], confidence: 1, saveToProfile: true }],
      },
    })
    const t = await ready(res.data.id, w.nutri)
    const ok = await w.env.request("POST", `/api/ai/threads/${t.id}/approve`, {
      ...as(w.nutri),
      json: {
        version: t.version.number,
        startDate: today(),
        clientNote: "Empieza el lunes.",
        notifyClient: false,
        idempotencyKey: `k-${t.id}`,
      },
    })
    expect(ok.status).toBe(200)
    await w.env.deps.notifier.idle()
    expect(
      await w.env.db
        .select()
        .from(notifications)
        .where(and(eq(notifications.userId, w.client.id), eq(notifications.kind, "diet_assigned"))),
    ).toHaveLength(0)
  })
})

describe("pasada del vigilante (runWatcherTick)", () => {
  it("vence lo vencido en cada pasada; mira cada espacio una vez al día desde las 03:00", async () => {
    const [plan] = await w.env.db.select().from(routines).where(eq(routines.clientId, w.client.id)).limit(1)
    const [old] = await w.env.db
      .insert(proposals)
      .values({
        orgId: w.orgId,
        clientId: w.client.id,
        kind: "routine_adjust",
        source: "watcher",
        rule: "easy_completion",
        title: "Subir peso",
        reason: "Lo completa fácil",
        planKind: "routine",
        planId: plan?.id as string,
        planVersion: 1,
        before: {},
        after: {},
        target: "t-cov",
        dedupeKey: "cov-old",
        expiresAt: new Date(Date.now() - 60_000),
      })
      .returning()
    const marks = async () =>
      w.env.db
        .select()
        .from(aiCache)
        .where(like(aiCache.key, `watcher:${w.orgId}:%`))
    // 02:30 en Lima (UTC-5): vence la propuesta, pero todavía no mira.
    await runWatcherTick(w.env.deps, new Date("2026-12-12T07:30:00Z"))
    expect(
      (
        await w.env.db
          .select()
          .from(proposals)
          .where(eq(proposals.id, old?.id as string))
      )[0]?.status,
    ).toBe("expired")
    expect(await marks()).toHaveLength(0)
    // 03:30: mira y deja la marca del día; otra pasada el mismo día no vuelve a mirar.
    await runWatcherTick(w.env.deps, new Date("2026-12-12T08:30:00Z"))
    expect((await marks()).map((m) => m.key)).toEqual([`watcher:${w.orgId}:2026-12-12`])
    expect(await runWatcherTick(w.env.deps, new Date("2026-12-12T15:00:00Z"))).toBe(0)
    expect(await marks()).toHaveLength(1)
    // Al día siguiente, otra vez.
    await runWatcherTick(w.env.deps, new Date("2026-12-13T08:30:00Z"))
    expect(await marks()).toHaveLength(2)
  })
})
