import { describe, expect, it } from "vitest"
import { LunaAuthor, validateAuthored } from "../src/ai/author"

const facts = {
  tdee: 1950,
  kcal: 1605,
  proteinG: 126,
  label: "Déficit",
  meals: 4,
  totalKcal: 1598,
  avoided: ["lactosa"],
}

describe("texto de Luna validado (§1.4)", () => {
  it("solo números de los hechos, tope de palabras y sin términos médicos", () => {
    expect(
      validateAuthored("Gasto 1950 kcal; meta 1 605 kcal con 126 g de proteína en 4 comidas.", facts, 45),
    ).toBeNull()
    expect(validateAuthored("Meta de 1800 kcal.", facts, 45)).toMatch(/número inventado: 1800/)
    expect(validateAuthored("Tómate un ibuprofeno antes.", facts, 45)).toBe("término prohibido")
    expect(validateAuthored("uno dos tres cuatro", facts, 3)).toBe("largo")
    expect(validateAuthored("  ", facts, 45)).toBe("vacío")
  })

  /** Luna con el cliente de OpenAI reemplazado: lo que devuelve el modelo pasa (o no) por la validación. */
  function lunaSaying(text: string | Error) {
    const logs: string[] = []
    const luna = new LunaAuthor("sk-prueba", "modelo-prueba", (m) => logs.push(m))
    ;(luna as unknown as { client: { responses: { create: () => Promise<unknown> } } }).client = {
      responses: {
        create: async () => {
          if (text instanceof Error) throw text
          return { output_text: text, usage: { input_tokens: 120, output_tokens: 30 } }
        },
      },
    }
    return { luna, logs }
  }

  it("un número inventado → la plantilla, marcada `plantilla`, y queda en el log", async () => {
    const { luna, logs } = lunaSaying("Le puse 1800 kcal para que baje rápido.")
    const deltas: string[] = []
    const out = await luna.write({ purpose: "diet_generate", facts, maxWords: 80, onDelta: (d) => deltas.push(d) })
    expect(out.writtenBy).toBe("plantilla")
    expect(out.text).toMatch(/1605 kcal/)
    expect(out.usage).toEqual({ inputTokens: 120, outputTokens: 30 })
    expect(deltas.join("")).toBe(out.text)
    expect(logs[0]).toMatch(/número inventado/)
  })

  it("un texto bueno sale como `luna`; si Luna no responde, la plantilla", async () => {
    const ok = await lunaSaying("Meta de 1605 kcal con 126 g de proteína, sin lácteos.").luna.write({
      purpose: "diet_generate",
      facts,
      maxWords: 80,
    })
    expect(ok).toMatchObject({ writtenBy: "luna", text: "Meta de 1605 kcal con 126 g de proteína, sin lácteos." })
    const down = await lunaSaying(new Error("timeout")).luna.write({ purpose: "diet_generate", facts, maxWords: 80 })
    expect(down.writtenBy).toBe("plantilla")
  })
})
