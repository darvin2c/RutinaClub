// Hallazgos del hilo con la IA real (Jev y OpenAI):
// - «Cambia X por Y» cuando Y no es un reemplazo equivalente (otro músculo u otro movimiento): se hace lo que se pidió
//   y se dice que no es equivalente; si no se sabe cuál pidió, se pregunta. Nunca se cambia por otra cosa en silencio
//   («cambia el curl por remo con mancuerna» → «curl alterno con mancuernas»).
// - El porqué decía «sesiones de 45 minutos» y los días duraban 35 y 37: habla de lo que duran.
// - El pedido decía «cuida su rodilla» y la IA igual preguntó por lesiones.
import { type Decider, SimulatedDecider } from "@easygym/shared/ai/decider"
import type { RoutineDraft } from "@easygym/shared/api-ia-types"
import { afterEach, beforeAll, describe, expect, it } from "vitest"
import { requestJoints } from "../src/services/ai-context"
import { type IaWorld, iaWorld } from "./setup-ia"

let w: IaWorld
const as = () => ({ token: w.trainer.token, org: w.orgId })
const simulated = new SimulatedDecider()

beforeAll(async () => {
  w = await iaWorld("cej")
})
afterEach(() => {
  w.env.deps.decider = simulated
})

async function ready(id: string) {
  await w.env.deps.aiRuns.idle()
  return (await w.env.request("GET", `/api/ai/threads/${id}`, as())).data
}

async function draft() {
  const res = await w.env.request("POST", "/api/ai/threads", {
    ...as(),
    json: { kind: "routine", clientId: w.client.id, request: "Rutina de 3 días en gym, sin lesiones" },
  })
  expect(res.status).toBe(201)
  let t = await ready(res.data.id)
  // Si pregunta algo de la ficha, se responde lo primero.
  for (let i = 0; i < 3 && !t.version; i++) {
    const q = t.messages
      .flatMap((m: { parts: { type: string }[] }) => m.parts)
      .find((p: { type: string; answered?: boolean }) => p.type === "question" && !p.answered)
    if (!q) break
    await w.env.request("POST", `/api/ai/threads/${t.id}/messages`, {
      ...as(),
      json: { body: q.chips[0].label, answer: { field: q.field, value: q.chips[0].value } },
    })
    t = await ready(t.id)
  }
  expect(t.version).not.toBeNull()
  return t
}

const rowsOf = (d: RoutineDraft) => d.days.flatMap((day) => day.rows.map((row) => ({ day, row })))

describe("cambiar un ejercicio por otro que no es equivalente", () => {
  it("lo pedido por nombre (otro músculo): se cambia y se dice que no es equivalente", async () => {
    const t = await draft()
    const content = t.version.content as RoutineDraft
    // Uno de otro día y de otro músculo: le sirve (ya está en su borrador) y no es equivalente.
    const all = rowsOf(content)
    let target: (typeof all)[number] | undefined
    let wanted = ""
    for (const x of all) {
      const other = all.find(
        (y) =>
          y.day.key !== x.day.key &&
          y.row.exercise.primaryMuscle !== x.row.exercise.primaryMuscle &&
          !x.day.rows.some((r) => r.exerciseId === y.row.exerciseId),
      )
      if (other) {
        target = x
        wanted = other.row.exercise.name
        break
      }
    }
    if (!target) throw new Error("sin un par de filas para probar")
    // La fila la fija la prueba (el léxico simulado duda cuando el pedido nombra dos ejercicios); lo que se mide es
    // el reemplazo.
    const rowId = target.row.rowId
    w.env.deps.decider = {
      provider: "simulado",
      async ask(req) {
        const res = await simulated.ask(req)
        if ("target" in req.questions) {
          const a = (res.answers as Record<string, { choice: string; probabilities: Record<string, number> }>).target
          if (a) Object.assign(a, { choice: rowId, probabilities: { [rowId]: 0.9 } })
        }
        return res
      },
    } as Decider
    const msg = await w.env.request("POST", `/api/ai/threads/${t.id}/messages`, {
      ...as(),
      json: { body: `Cambia ${target.row.exercise.name} del ${target.day.name} por ${wanted.toLowerCase()}` },
    })
    expect(msg.status).toBe(202)
    const after = await ready(t.id)
    const row = rowsOf(after.version.content as RoutineDraft).find((x) => x.row.rowId === target.row.rowId)?.row
    expect(row?.exercise.name).toBe(wanted)
    expect(row?.exercise.primaryMuscle).not.toBe(target.row.exercise.primaryMuscle)
    expect(after.version.changes).toEqual([expect.objectContaining({ rowId: target.row.rowId, op: "replace" })])
    const said = after.messages.at(-1).body as string
    expect(said).toMatch(/No es un reemplazo equivalente: trabaja \S+/)
  })

  it("si no está seguro de cuál pidió (otro grupo), pregunta con lo más probable (y un equivalente, si hay); no cambia nada", async () => {
    const t = await draft()
    const content = t.version.content as RoutineDraft
    const target = rowsOf(content)[0]
    if (!target) throw new Error("sin filas")
    // Un decisor que entiende que pide otra cosa («uno de espalda») pero duda entre varios.
    w.env.deps.decider = {
      provider: "simulado",
      async ask(req) {
        if (!("replacement" in req.questions)) {
          const res = await simulated.ask(req)
          const id = target?.row.rowId as string
          const a = (res.answers as Record<string, { choice: string; probabilities: Record<string, number> }>).target
          if (a) Object.assign(a, { choice: id, probabilities: { [id]: 0.9 } })
          return res
        }
        const q = req.questions.replacement as { options: Record<string, string> }
        // Los no equivalentes van al final de la lista.
        const back = Object.keys(q.options).slice(-3)
        const probabilities = Object.fromEntries(Object.keys(q.options).map((id) => [id, 0]))
        back.slice(0, 3).forEach((id, i) => {
          probabilities[id] = [0.3, 0.25, 0.2][i] as number
        })
        return {
          answers: { replacement: { type: "choice", choice: back[0] as string, probabilities } },
          usage: { inputTokens: 1 },
        } as Awaited<ReturnType<Decider["ask"]>>
      },
    } as Decider
    const before = t.version.number
    const sent = await w.env.request("POST", `/api/ai/threads/${t.id}/messages`, {
      ...as(),
      json: { body: `Cambia ${target.row.exercise.name} por un ejercicio de espalda` },
    })
    expect(sent.status).toBe(202)
    const after = await ready(t.id)
    expect(after.version.number).toBe(before)
    const last = after.messages.at(-1)
    expect(last.body).toMatch(new RegExp(`¿Por cuál cambio ${target.row.exercise.name}`))
    const chips = last.parts.find((p: { type: string }) => p.type === "suggest").chips as {
      label: string
      request: string
    }[]
    expect(chips.length).toBe(3)
    expect(chips.filter((c) => c.label.endsWith("(equivalente)")).length).toBeLessThanOrEqual(1)
    for (const c of chips) expect(c.request).toMatch(new RegExp(`^Cambia ${target.row.exercise.name} del .+ por `))
  })
})

describe("lo que el pedido ya dice de lesiones", () => {
  it("«cuida su rodilla»: no pregunta por lesiones, la cuida en este borrador y no la guarda en la ficha", async () => {
    const res = await w.env.request("POST", "/api/ai/threads", {
      ...as(),
      json: { kind: "routine", clientId: w.client.id, request: "Rutina de 3 días en gym, cuida su rodilla" },
    })
    const t = await ready(res.data.id)
    const questions = t.messages
      .flatMap((m: { parts: { type: string; field?: string }[] }) => m.parts)
      .filter((p: { type: string; field?: string }) => p.type === "question")
    expect(questions.map((q: { field: string }) => q.field)).not.toContain("injuries")
    expect(t.version).not.toBeNull()
    const facts = t.messages
      .flatMap((m: { parts: { type: string; items?: unknown[] }[] }) => m.parts)
      .find((p: { type: string }) => p.type === "facts")
    expect(facts.items).toContainEqual({ key: "injuries", label: "Cuidar rodilla", source: "pedido" })
    expect(t.messages.at(-1).body).toMatch(/rodilla/)
    // La ficha sigue sin respuesta: lo del pedido vale para este borrador.
    const profile = await w.env.request("GET", `/api/clients/${w.client.id}/profile`, {
      token: w.owner.token,
      org: w.orgId,
    })
    expect(profile.data.injuriesAnswered).toBe(false)
  })

  it("sin decir nada de lesiones, pregunta como siempre", async () => {
    const res = await w.env.request("POST", "/api/ai/threads", {
      ...as(),
      json: { kind: "routine", clientId: w.client.id, request: "Rutina de 3 días en gym" },
    })
    const t = await ready(res.data.id)
    expect(t.version).toBeNull()
    expect(t.messages.at(-1).body).toMatch(/lesión/)
  })

  it("la regla del pedido", () => {
    expect(requestJoints("Rutina de 3 días, cuida su rodilla")).toEqual(["rodilla"])
    expect(requestJoints("Le duelen las rodillas y la zona lumbar")).toEqual(["rodilla", "espalda_baja"])
    expect(requestJoints("Tiene una lesión de hombro")).toEqual(["hombro"])
    expect(requestJoints("Rutina de 3 días, sin lesiones")).toEqual([])
    // Nombrar una parte del cuerpo sin hablar de cuidarla no es una lesión.
    expect(requestJoints("Rutina de hombros y espalda")).toBeNull()
    expect(requestJoints("Rutina de 3 días")).toBeNull()
    expect(requestJoints(null)).toBeNull()
  })
})

describe("el porqué habla de lo que duran los días", () => {
  it("los minutos del texto son los de los días, no el tiempo que tiene", async () => {
    const t = await draft()
    const days = (t.version.content as RoutineDraft).days.map((d) => d.estMinutes)
    const lo = Math.min(...days)
    const hi = Math.max(...days)
    const why = t.version.why as string
    if (hi - lo <= 2) expect(why).toContain(`unos ${hi} min`)
    else expect(why).toContain(`${lo} a ${hi} min`)
    if (45 - hi >= 5) expect(why).toContain("(le caben 45)")
    else expect(why).not.toContain("le caben")
  })
})
