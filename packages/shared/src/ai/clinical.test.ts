import { describe, expect, it } from "vitest"
import type { Goal, Level } from "../api-ia-types"
import {
  ACTIVITY_MAX,
  ACTIVITY_MIN,
  activityFactor,
  bmrMifflin,
  DEFICIT_MAX_PCT,
  energyPlan,
  estimateDayMinutes,
  GOAL_GROUP,
  KCAL_FLOOR,
  macroTargets,
  PRESCRIPTION,
  painOutcome,
  prescriptionFor,
  proteinReferenceKg,
  SAFETY_SEVERITY,
} from "./clinical"

const andrea = { weightKg: 70, heightCm: 160, age: 31, sex: "f" as const }

describe("energía", () => {
  it("Mifflin-St Jeor: mujer, hombre y el promedio con x", () => {
    expect(bmrMifflin(andrea)).toBe(1384)
    expect(bmrMifflin({ ...andrea, sex: "m" })).toBe(1550)
    expect(bmrMifflin({ ...andrea, sex: "x" })).toBe((1384 + 1550) / 2)
  })

  it("el factor de actividad queda entre 1.2 y 1.725", () => {
    expect(activityFactor(null, 0)).toBe(ACTIVITY_MIN)
    expect(activityFactor("sedentaria", 3)).toBeCloseTo(1.35)
    expect(activityFactor("muy_activa", 6)).toBe(ACTIVITY_MAX)
  })

  it("bajar grasa: déficit del 20 % con IMC ≥ 25, del 15 % si no, y nunca más de 500 kcal", () => {
    const p = energyPlan(andrea, "bajar_grasa", "de_pie", 3, "profesional")
    expect(p.tdee).toBe(Math.round(1384 * 1.45))
    expect(p.kcal).toBe(Math.round(1384 * 1.45 * 0.8))
    expect(p.label).toBe("Déficit")
    const slim = energyPlan({ ...andrea, weightKg: 55 }, "bajar_grasa", "de_pie", 3, "profesional")
    expect(slim.adjustmentPct).toBeCloseTo(-15, 0)
    const big = energyPlan(
      { weightKg: 120, heightCm: 185, age: 30, sex: "m" },
      "bajar_grasa",
      "muy_activa",
      5,
      "profesional",
    )
    expect(big.tdee - big.kcal).toBeLessThanOrEqual(500)
  })

  it("ganar músculo +10 %; mantener sin ajuste", () => {
    expect(energyPlan(andrea, "ganar_musculo", "activa", 4, "profesional").adjustmentPct).toBeCloseTo(10, 0)
    const keep = energyPlan(andrea, "mantener", "activa", 4, "profesional")
    expect(keep.kcal).toBe(keep.tdee)
    expect(keep.label).toBe("Mantenimiento")
  })

  it("se acota: nunca bajo el piso y, en el directo, nunca bajo el BMR", () => {
    const small = { weightKg: 45, heightCm: 150, age: 60, sex: "f" as const }
    const pro = energyPlan(small, "bajar_grasa", "sedentaria", 0, "profesional")
    expect(pro.kcal).toBe(KCAL_FLOOR.f)
    expect(pro.clampedBy).toBe("KCAL_FLOOR")
    const direct = energyPlan({ ...andrea, weightKg: 95 }, "bajar_grasa", "sedentaria", 0, "directo")
    expect(direct.kcal).toBeGreaterThanOrEqual(direct.bmr)
  })

  it("una generación del directo nunca supera su déficit máximo, sea quien sea", () => {
    for (const sex of ["f", "m", "x"] as const)
      for (const weightKg of [45, 60, 80, 110, 150])
        for (const heightCm of [150, 165, 180, 195])
          for (const age of [18, 35, 60, 80])
            for (const activity of ["sedentaria", "de_pie", "activa", "muy_activa"] as const)
              for (const days of [0, 3, 6]) {
                const p = energyPlan({ weightKg, heightCm, age, sex }, "bajar_grasa", activity, days, "directo")
                expect(p.kcal).toBeGreaterThanOrEqual(KCAL_FLOOR[sex])
                // El piso puede quedar sobre el gasto en cuerpos chicos: ahí no hay déficit, hay piso.
                if (p.clampedBy !== "KCAL_FLOOR") {
                  expect(p.kcal).toBeGreaterThanOrEqual(p.bmr)
                  expect((p.tdee - p.kcal) / p.tdee).toBeLessThanOrEqual(DEFICIT_MAX_PCT.directo + 0.001)
                }
              }
  })
})

describe("macros", () => {
  it("proteína 1.8 g/kg para bajar o ganar; 1.4 g/kg si no; con IMC ≥ 30, sobre el peso a IMC 25", () => {
    expect(macroTargets(1600, andrea, "bajar_grasa").proteinG).toBe(126)
    expect(macroTargets(1600, andrea, "energia").proteinG).toBe(98)
    expect(proteinReferenceKg(100, 170)).toBeCloseTo(72.25)
  })

  it("grasa ≥ 25 % y ≥ 0.6 g/kg; las kcal de los macros cierran con la meta", () => {
    const m = macroTargets(1800, andrea, "bajar_grasa")
    expect(m.fatG * 9).toBeGreaterThanOrEqual(1800 * 0.25 - 9)
    expect(m.fatG).toBeGreaterThanOrEqual(0.6 * 70 - 1)
    expect(Math.abs(m.proteinG * 4 + m.fatG * 9 + m.carbsG * 4 - 1800)).toBeLessThan(10)
  })
})

describe("rutina", () => {
  it("cada objetivo y nivel tiene prescripción con rangos válidos", () => {
    for (const goal of Object.keys(GOAL_GROUP) as Goal[])
      for (const level of ["principiante", "intermedio", "avanzado"] as Level[]) {
        const p = prescriptionFor(goal, level)
        expect(p.setsMin).toBeLessThanOrEqual(p.setsMax)
        expect(p.repsMin).toBeLessThanOrEqual(p.repsMax)
        expect(p.restS).toBeGreaterThan(0)
      }
    expect(PRESCRIPTION.fuerza.intermedio).toEqual({ setsMin: 4, setsMax: 4, repsMin: 5, repsMax: 8, restS: 120 })
    expect(prescriptionFor(null, null)).toEqual(PRESCRIPTION.grasa_energia.principiante)
  })

  it("duración del día: series × (trabajo + descanso) + 5 min", () => {
    // 5 ejercicios de 3 × 12 con 60 s: 5 × 3 × (36 + 60) s = 24 min, más 5.
    const rows = Array.from({ length: 5 }, () => ({ sets: 3, repsMax: 12, restS: 60 }))
    expect(estimateDayMinutes(rows)).toBe(29)
    expect(estimateDayMinutes([{ sets: 3, durationS: 30, restS: 45 }])).toBe(9)
  })
})

describe("seguridad y vigilante", () => {
  it("el alérgeno y lo que no es del catálogo bloquean siempre; el directo nunca pasa una advertencia", () => {
    expect(SAFETY_SEVERITY.ALLERGEN.profesional).toEqual({ severity: "block", overridable: false })
    expect(SAFETY_SEVERITY.NOT_IN_CATALOG.profesional.severity).toBe("block")
    for (const rule of Object.values(SAFETY_SEVERITY)) expect(rule.directo.overridable).toBe(false)
    expect(SAFETY_SEVERITY.INJURY_LOAD.profesional).toEqual({ severity: "warn", overridable: true })
  })

  it("umbrales de dolor", () => {
    expect(painOutcome(0.7)).toBe("open")
    expect(painOutcome(0.5)).toBe("mention")
    expect(painOutcome(0.39)).toBe("none")
  })
})
