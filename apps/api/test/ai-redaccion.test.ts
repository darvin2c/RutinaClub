import { describe, expect, it } from "vitest"
import { templateText, validateAuthored } from "../src/ai/author"
import { missingQuestion } from "../src/services/ai-generate"
import { approvedPlan, type IaWorld, iaWorld } from "./setup-ia"

describe("redacción de los textos de la IA", () => {
  it("la pregunta por lo que falta es natural y concuerda", () => {
    expect(missingQuestion(["injuries"], "routine")).toBe("Antes de armar la rutina, ¿tiene alguna lesión o dolor?")
    expect(missingQuestion(["allergies"], "diet")).toBe(
      "Antes de armar la dieta, ¿tiene alguna alergia o intolerancia?",
    )
    expect(missingQuestion(["weightKg", "heightCm", "sex"], "diet")).toBe(
      "Antes de armar la dieta necesito saber cuánto pesa, cuánto mide y su sexo.",
    )
    expect(missingQuestion(["daysPerWeek", "injuries"], "routine")).toBe(
      "Antes de armar la rutina necesito saber cuántos días por semana puede entrenar y si tiene alguna lesión o dolor.",
    )
  })

  it("un cambio de rutina no habla de kcal ni de proteína; uno de dieta sí puede", () => {
    const rutina = { summary: "Cambié la sentadilla por prensa", changedRows: 1, plan: "rutina" }
    expect(
      validateAuthored("Cambié la sentadilla por prensa. No se indican cambios en kcal ni proteína.", rutina, 50),
    ).toBe("fuera de tema")
    expect(validateAuthored("Cambié la sentadilla por prensa en el día A.", rutina, 50)).toBeNull()
    expect(templateText("chat_edit", rutina)).toBe("Cambié la sentadilla por prensa.")
    const dieta = { summary: "Quité el huevo", changedRows: 1, plan: "dieta", kcalAfter: 1600, proteinAfter: 120 }
    expect(validateAuthored("Quité el huevo; queda en 1600 kcal y 120 g de proteína.", dieta, 50)).toBeNull()
  })
})

describe("nombre del día y etiquetas de equipo", () => {
  let w: IaWorld
  it("el día trae nombre («Día A») y enfoque por separado, en el borrador y en la rutina aprobada", async () => {
    w = await iaWorld("rd")
    const routine = await approvedPlan(w, "routine")
    for (const d of routine.days) {
      expect(d.name).toMatch(/^Día [A-F]$/)
      expect(d.focus).toBeTruthy()
      expect(d.focus).not.toContain("·")
    }
    const t = await w.env.request("POST", "/api/ai/threads", {
      token: w.trainer.token,
      org: w.orgId,
      json: { kind: "adjust_routine", clientId: w.client.id },
    })
    const detail = (
      await w.env.request("GET", `/api/ai/threads/${t.data.id}`, { token: w.trainer.token, org: w.orgId })
    ).data
    expect(detail.version.content.days[0]).toMatchObject({ name: "Día A", focus: routine.days[0].focus })
  })

  it("alternatives.detail es la etiqueta en español, con tildes", async () => {
    const t = await w.env.request("POST", "/api/ai/threads", {
      token: w.trainer.token,
      org: w.orgId,
      json: { kind: "adjust_routine", clientId: w.client.id },
    })
    const detail = (
      await w.env.request("GET", `/api/ai/threads/${t.data.id}`, { token: w.trainer.token, org: w.orgId })
    ).data
    const details = new Set<string>()
    for (const row of detail.version.content.days.flatMap((d: { rows: { rowId: string }[] }) => d.rows)) {
      const alts = await w.env.request(
        "GET",
        `/api/ai/drafts/${detail.version.draftId}/rows/${row.rowId}/alternatives`,
        {
          token: w.trainer.token,
          org: w.orgId,
        },
      )
      for (const a of alts.data) details.add(a.detail)
    }
    expect(details.size).toBeGreaterThan(0)
    for (const d of details)
      expect([
        "Barra",
        "Mancuernas",
        "Máquina",
        "Polea",
        "Peso corporal",
        "Pesa rusa",
        "Banda elástica",
        "Banco",
        "Otro equipo",
      ]).toContain(d)
  })
})

describe("el porqué de una propuesta (Luna)", () => {
  it("no se excusa por datos y, en un pedido, nombra el pedido", () => {
    const facts = { text: "x", request: "Hoy entreno en casa, solo mancuernas de 6 kg" }
    expect(validateAuthored("No hay datos numéricos que respalden el cambio.", facts, 60)).toBe(
      "habla de datos que faltan",
    )
    expect(validateAuthored("Se ajusta el día para cuidar la técnica.", facts, 60)).toBe("no nombra el pedido")
    expect(
      validateAuthored("Como entrena en casa con mancuernas, cambio la prensa por la sentadilla goblet.", facts, 60),
    ).toBeNull()
    expect(validateAuthored("Pidió entrenar con mancuernas: cambio la prensa.", facts, 60)).toBeNull()
  })
})
