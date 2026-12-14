import { describe, expect, it } from "vitest"
import { JevDecider } from "../src/ai/decider"
import { aiFromEnv } from "../src/ai/index"

// Qué IA arranca según el entorno, y cómo le habla Jev a TypeSafe al decidir (docs/API-IA.md §1.1 y §18).

describe("aiFromEnv", () => {
  const keys = { TYPESAFE_API_KEY: "ts-prueba", OPENAI_API_KEY: "oa-prueba" }

  it("con las dos claves: Jev clasifica y decide, Luna redacta y escribe", () => {
    const logs: string[] = []
    const ai = aiFromEnv((m) => logs.push(m), { ...keys })
    expect(ai.classifier.provider).toBe("jev")
    expect(ai.decider.provider).toBe("jev")
    expect(ai.writer.provider).toBe("luna")
    expect(ai.author.provider).toBe("luna")
    expect(logs).toEqual([])
  })

  it("si falta cualquiera de las dos, todo va simulado: ninguna respalda a la otra", () => {
    for (const env of [{ TYPESAFE_API_KEY: "ts-prueba" }, { OPENAI_API_KEY: "oa-prueba" }, {}]) {
      const logs: string[] = []
      const ai = aiFromEnv((m) => logs.push(m), env)
      expect([ai.classifier, ai.decider, ai.writer, ai.author].map((x) => x.provider)).toEqual([
        "simulado",
        "simulado",
        "simulado",
        "simulado",
      ])
      expect(logs).toEqual(["IA en modo simulado (faltan TYPESAFE_API_KEY u OPENAI_API_KEY)."])
    }
  })

  it("AI_MODE=simulado manda aunque estén las claves (CI y e2e)", () => {
    const logs: string[] = []
    const ai = aiFromEnv((m) => logs.push(m), { ...keys, AI_MODE: "simulado" })
    expect(ai.decider.provider).toBe("simulado")
    expect(ai.author.provider).toBe("simulado")
    expect(logs).toEqual(["IA en modo simulado (AI_MODE=simulado)."])
  })
})

type Call = { url: string; init: RequestInit }

function fakeFetch(responses: (() => Response)[]) {
  const calls: Call[] = []
  const fn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} })
    const next = responses.shift()
    if (!next) throw new Error("más llamadas de las esperadas")
    return next()
  }) as typeof fetch
  return { fn, calls }
}

const json =
  (body: unknown, status = 200) =>
  () =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

const questions = {
  nivel: { type: "choice" as const, instructions: "¿Qué nivel?", options: { a: "Principiante", b: "Avanzado" } },
  riesgo: { type: "noul" as const, instructions: "¿Hay riesgo?" },
}
const req = { purpose: "chat_edit" as const, state: { dias: 3 }, questions }

describe("JevDecider", () => {
  it("manda el pedido a System One con el modelo fijo y traduce las respuestas", async () => {
    const { fn, calls } = fakeFetch([
      json({
        model: "jev-1.14.0",
        answers: {
          nivel: { type: "choice", choice: "b", confidence: 0.9, probabilities: { a: 0.1, b: 0.9 } },
          riesgo: { type: "noul", noul: 0.12 },
        },
        usage: { input_tokens: 321 },
      }),
    ])
    const out = await new JevDecider("ts-prueba", { fetch: fn }).ask(req)
    expect(out.answers.nivel).toEqual({ type: "choice", choice: "b", probabilities: { a: 0.1, b: 0.9 } })
    expect(out.answers.riesgo).toEqual({ type: "noul", noul: 0.12 })
    expect(out.usage.inputTokens).toBe(321)

    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toBe("https://api.typesafe.ai/v1/systemone")
    expect((calls[0]?.init.headers as Record<string, string>).Authorization).toBe("Bearer ts-prueba")
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      model: "jev-1.14.0",
      state: { dias: 3 },
      questions: {
        nivel: { type: "choice", instructions: "¿Qué nivel?", criteria: { a: "Principiante", b: "Avanzado" } },
        riesgo: { type: "noul", instructions: "¿Hay riesgo?" },
      },
    })
  })

  it("sin probabilidades, la elegida vale 1", async () => {
    const { fn } = fakeFetch([
      json({
        model: "jev-1.14.0",
        answers: { nivel: { type: "choice", choice: "a", confidence: 1 }, riesgo: { type: "noul", noul: 0 } },
        usage: { input_tokens: 5 },
      }),
    ])
    const out = await new JevDecider("k", { fetch: fn }).ask(req)
    expect(out.answers.nivel.probabilities).toEqual({ a: 1 })
  })

  it("una opción que no existe o una pregunta sin responder es un error, no una respuesta inventada", async () => {
    const bad = (answers: unknown) => fakeFetch([json({ model: "jev-1.14.0", answers, usage: { input_tokens: 1 } })])
    await expect(
      new JevDecider("k", {
        fetch: bad({ nivel: { type: "choice", choice: "z" }, riesgo: { type: "noul", noul: 0 } }).fn,
      }).ask(req),
    ).rejects.toThrow(/no existe en nivel/)
    await expect(
      new JevDecider("k", { fetch: bad({ nivel: { type: "choice", choice: "a" } }).fn }).ask(req),
    ).rejects.toThrow(/no respondió la pregunta riesgo/)
  })

  it("reintenta un 429 o un 5xx y se rinde a la tercera; un 4xx no se reintenta", async () => {
    const ok = json({
      model: "jev-1.14.0",
      answers: { nivel: { type: "choice", choice: "a" }, riesgo: { type: "noul", noul: 0 } },
      usage: { input_tokens: 1 },
    })
    const retried = fakeFetch([json({ e: 1 }, 503), ok])
    await expect(new JevDecider("k", { fetch: retried.fn }).ask(req)).resolves.toBeTruthy()
    expect(retried.calls).toHaveLength(2)

    const down = fakeFetch([json({}, 500), json({}, 429), json({}, 502)])
    await expect(new JevDecider("k", { fetch: down.fn }).ask(req)).rejects.toThrow(/TypeSafe respondió 502/)
    expect(down.calls).toHaveLength(3)

    const denied = fakeFetch([json({ error: "clave" }, 401)])
    await expect(new JevDecider("k", { fetch: denied.fn }).ask(req)).rejects.toThrow(/TypeSafe respondió 401/)
    expect(denied.calls).toHaveLength(1)
  }, 10_000)
})
