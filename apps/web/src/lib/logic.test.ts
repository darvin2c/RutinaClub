import { brandPalette, contrastRatio, ON_FILL_CONTRAST } from "@easygym/shared"
import { describe, expect, it } from "vitest"
import type { Routine } from "./api-types"
import { brandWarning, DEFAULT_BRAND_COLOR, SUGGESTED_COLORS } from "./brand"
import {
  dietDraftSchema,
  dietExchangesMacros,
  dietToDraft,
  draftToDietInput,
  exchangesMacros,
  macrosKcal,
} from "./diet-draft"
import { foodFormToInput, parsePortions } from "./food-form"
import { clientState, initials, shortName } from "./format"
import { canSee, invitableRoles } from "./permissions"
import {
  draftToInput,
  emptyDay,
  exerciseDraft,
  move,
  repsText,
  restText,
  routineDraftSchema,
  routineToDraft,
} from "./routine-draft"

const ref = { id: "ex1", name: "Sentadilla", primaryMuscle: "cuadriceps", equipment: "barra" }

describe("rutinas", () => {
  it("valida nombre, días y ejercicios", () => {
    const empty = routineToDraft(null)
    const res = routineDraftSchema.safeParse(empty)
    expect(res.success).toBe(false)
    const messages = res.success ? [] : res.error.issues.map((i) => i.message)
    expect(messages).toContain("Ponle un nombre a la rutina.")
    expect(messages).toContain("Cada día necesita al menos un ejercicio.")
  })

  it("exige reps máx. ≥ reps mín.", () => {
    const d = {
      name: "R",
      description: "",
      days: [{ ...emptyDay(1), exercises: [{ ...exerciseDraft(ref), repsMin: 12, repsMax: 8 }] }],
    }
    const res = routineDraftSchema.safeParse(d)
    expect(res.success).toBe(false)
    expect(res.success ? "" : res.error.issues[0]?.message).toMatch(/Reps máx/)
  })

  it("convierte la rutina en borrador y de vuelta al contrato, en orden", () => {
    const routine = {
      id: "r1",
      name: "Fuerza",
      description: null,
      isTemplate: true,
      clientId: null,
      startDate: null,
      createdBy: { id: "u", name: "U" },
      days: [
        { id: "d2", name: "B", order: 1, exercises: [] },
        {
          id: "d1",
          name: "A",
          order: 0,
          exercises: [
            {
              id: "e1",
              order: 0,
              exercise: {
                ...ref,
                orgId: null,
                secondaryMuscles: [],
                level: "principiante",
                instructions: [],
                tips: [],
                mediaUrl: null,
                source: "",
                license: "",
                demo3d: null,
              },
              sets: 4,
              repsMin: 5,
              repsMax: 5,
              restSeconds: 120,
              targetWeightKg: 80,
              notes: "  ",
            },
          ],
        },
      ],
    } satisfies Routine
    const input = draftToInput(routineToDraft(routine), false)
    expect(input.days.map((d) => d.name)).toEqual(["A", "B"])
    expect(input.days[0]?.exercises[0]).toEqual({
      exerciseId: "ex1",
      sets: 4,
      repsMin: 5,
      repsMax: 5,
      restSeconds: 120,
      targetWeightKg: 80,
      notes: null,
    })
    expect(input.isTemplate).toBe(false)
  })

  it("reordena sin salirse", () => {
    expect(move([1, 2, 3], 0, 2)).toEqual([2, 3, 1])
    expect(move([1, 2, 3], 0, -1)).toEqual([1, 2, 3])
  })

  it("textos de reps y descanso", () => {
    expect(repsText(8, 12)).toBe("8–12")
    expect(repsText(5, 5)).toBe("5")
    expect(restText(90)).toBe("1 min 30 s")
    expect(restText(45)).toBe("45 s")
  })
})

describe("dietas", () => {
  it("suma kcal de los intercambios", () => {
    expect(exchangesMacros({ cereales: 2, frutas: 1, desconocido: 3 }).kcal).toBe(340)
    expect(dietExchangesMacros([{ exchanges: { carnes: 2 } }, { exchanges: { grasas: 1 } }]).kcal).toBe(195)
    expect(macrosKcal(100, 200, 50)).toBe(1650)
  })

  it("quita intercambios en cero al guardar y valida la hora", () => {
    const d = dietToDraft(null)
    d.name = "Plan"
    const meal = d.meals[0]
    if (meal) meal.exchanges = { cereales: 2, frutas: 0 }
    expect(draftToDietInput(d, true).meals[0]?.exchanges).toEqual({ cereales: 2 })
    if (meal) meal.time = "8:00"
    const res = dietDraftSchema.safeParse(d)
    expect(res.success).toBe(false)
    expect(res.success ? "" : res.error.issues[0]?.message).toBe("Escribe la hora como 08:00.")
  })
})

describe("alimentos", () => {
  it("lee porciones caseras", () => {
    expect(parsePortions("1 taza = 160\n1 plato = 350 g\n")).toEqual([
      { label: "1 taza", grams: 160 },
      { label: "1 plato", grams: 350 },
    ])
    expect(parsePortions("una taza")).toBeNull()
    expect(
      foodFormToInput({
        name: " Pan ",
        group: "cereales",
        isDish: false,
        kcal: 250,
        proteinG: 8,
        carbsG: 50,
        fatG: 2,
        fiberG: null,
        portions: "1 unidad = 30",
      }),
    ).toMatchObject({ name: "Pan", per100g: { kcal: 250 }, portions: [{ label: "1 unidad", grams: 30 }] })
  })
})

describe("estado del cliente", () => {
  const now = new Date(2026, 11, 8).getTime()
  it("activo, por vencer, sale pronto e inactivo", () => {
    expect(clientState({ status: "active", endsAt: null, membershipEndsAt: null }, now)).toBe("active")
    expect(clientState({ status: "active", endsAt: null, membershipEndsAt: "2026-12-12" }, now)).toBe("expiring")
    expect(clientState({ status: "active", endsAt: null, membershipEndsAt: "2027-01-30" }, now)).toBe("active")
    expect(clientState({ status: "inactive", endsAt: "2026-12-20", membershipEndsAt: null }, now)).toBe("ending")
    expect(clientState({ status: "inactive", endsAt: "2026-11-01", membershipEndsAt: null }, now)).toBe("inactive")
  })
  it("nombres", () => {
    expect(initials("Lucía Paredes")).toBe("LP")
    expect(shortName("Luis Torres")).toBe("Luis T.")
  })
})

describe("permisos", () => {
  it("menú por rol", () => {
    expect(canSee("owner", "marca")).toBe(true)
    expect(canSee("admin", "equipo")).toBe(true)
    expect(canSee("trainer", "marca")).toBe(false)
    expect(canSee("nutritionist", "dietas")).toBe(true)
    expect(canSee("client", "inicio")).toBe(false)
  })
  it("a quién invita cada rol", () => {
    expect(invitableRoles("admin")).not.toContain("owner")
    expect(invitableRoles("trainer")).toEqual(["client"])
    expect(invitableRoles("client")).toEqual([])
  })
})

describe("marca", () => {
  it("12 colores sugeridos y avisos", () => {
    expect(SUGGESTED_COLORS).toHaveLength(12)
    expect(brandWarning("#fefefe")).toMatch(/casi blanco/)
    expect(brandWarning("#e11d1d")).toMatch(/rojo/)
    expect(brandWarning("#2563eb")).toBeNull()
    expect(brandWarning(DEFAULT_BRAND_COLOR)).toBeNull()
  })
  it("de fábrica, el naranja de Rutina Club primero; el azul queda como opción", () => {
    expect(DEFAULT_BRAND_COLOR).toBe("#ff5a1f")
    expect(SUGGESTED_COLORS[0]).toEqual({ hex: "#ff5a1f", label: "Naranja Rutina Club, de fábrica" })
    expect(SUGGESTED_COLORS.map((c) => c.hex)).toContain("#2563eb")
    expect(new Set(SUGGESTED_COLORS.map((c) => c.hex)).size).toBe(12)
  })
  it("el naranja de fábrica queda exacto y con letra blanca, en claro y en oscuro (decisión del dueño)", () => {
    const p = brandPalette(DEFAULT_BRAND_COLOR)
    expect(p.light.fill).toBe("#ff5a1f")
    expect(p.light.fillForeground).toBe("#ffffff")
    expect(p.dark.fill).toBe("#ff5a1f")
    expect(p.dark.fillForeground).toBe("#ffffff")
    // 3,1:1: basta para la letra en negrita o seminegrita que va sobre los rellenos.
    expect(contrastRatio(p.light.fill, p.light.fillForeground)).toBeGreaterThanOrEqual(ON_FILL_CONTRAST)
    expect(contrastRatio(p.light.fill, p.light.fillForeground)).toBeLessThan(4.5)
    expect(p.lightened).toBe(false)
  })
  it("sobre un color fuerte la letra es blanca; grafito solo en los claros, donde el blanco no llega", () => {
    for (const hex of ["#ff5a1f", "#ea580c", "#db2777", "#15803d", "#2563eb", "#7c3aed"]) {
      expect(brandPalette(hex).light.fillForeground, hex).toBe("#ffffff")
      expect(brandPalette(hex).light.fill, hex).toBe(hex)
    }
    for (const hex of ["#ffc233", "#fde047", "#38bdf8", "#6ee7b7", "#fb923c", "#a78bfa", "#ff6a33"]) {
      expect(brandPalette(hex).light.fillForeground, hex).toBe("#1d2026")
      expect(brandPalette(hex).light.fill, hex).toBe(hex)
    }
  })
  it("cualquier color: el exacto si alguna letra llega a 3:1, blanca primero, y la letra siempre se lee", () => {
    // Una grilla de 4096 colores: cada canal de 0 a 255 en pasos de 17.
    const steps = Array.from({ length: 16 }, (_, i) => (i * 17).toString(16).padStart(2, "0"))
    for (const r of steps)
      for (const g of steps)
        for (const b of steps) {
          const hex = `#${r}${g}${b}`
          const p = brandPalette(hex)
          for (const [mode, t] of [
            ["claro", p.light],
            ["oscuro", p.dark],
          ] as const) {
            expect(contrastRatio(t.fill, t.fillForeground), `${hex} ${mode}`).toBeGreaterThanOrEqual(ON_FILL_CONTRAST)
          }
          const holdsWhite = contrastRatio(hex, "#ffffff") >= ON_FILL_CONTRAST
          const holdsInk = contrastRatio(hex, "#1d2026") >= ON_FILL_CONTRAST
          if (!p.nearWhite && (holdsWhite || holdsInk)) {
            expect(p.light.fill, hex).toBe(hex)
            expect(p.light.fillForeground, hex).toBe(holdsWhite ? "#ffffff" : "#1d2026")
          }
        }
  })
})
