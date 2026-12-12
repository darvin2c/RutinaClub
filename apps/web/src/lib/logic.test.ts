import { brandPalette, contrastRatio, ON_FILL_CONTRAST } from "@easygym/shared"
import { describe, expect, it } from "vitest"
import { brandWarning, DEFAULT_BRAND_COLOR, SUGGESTED_COLORS } from "./brand"
import { initials, shortName } from "./format"
import { canSee, canSeeBilling, invitableRoles } from "./permissions"

describe("nombres", () => {
  it("iniciales y nombre corto", () => {
    expect(initials("Lucía Paredes")).toBe("LP")
    expect(initials("Ana")).toBe("AN")
    expect(shortName("Luis Torres")).toBe("Luis T.")
  })
})

describe("permisos", () => {
  it("Reportes y Equipo: dueño o administrador de un gimnasio", () => {
    expect(canSee("owner", "gym", "reportes")).toBe(true)
    expect(canSee("admin", "gym", "equipo")).toBe(true)
    expect(canSee("trainer", "gym", "reportes")).toBe(false)
    expect(canSee("nutritionist", "gym", "equipo")).toBe(false)
    expect(canSee("owner", "trainer", "reportes")).toBe(false)
    expect(canSee("owner", "trainer", "equipo")).toBe(false)
    expect(canSee("client", "personal", "reportes")).toBe(false)
  })

  it("Marca y Ajustes: quien administra el espacio, gimnasio o profesional", () => {
    expect(canSee("owner", "gym", "marca")).toBe(true)
    expect(canSee("owner", "trainer", "ajustes")).toBe(true)
    expect(canSee("trainer", "gym", "marca")).toBe(false)
    expect(canSee("client", "personal", "ajustes")).toBe(false)
  })

  it("usuarios de la cuenta: dueño o administrador, también en un espacio de profesional", () => {
    expect(canSeeBilling("owner", "gym")).toBe(true)
    expect(canSeeBilling("owner", "trainer")).toBe(true)
    expect(canSeeBilling("trainer", "gym")).toBe(false)
    expect(canSeeBilling("client", "personal")).toBe(false)
  })

  it("desde el panel solo se invita al equipo", () => {
    expect(invitableRoles("owner")).toEqual(["trainer", "nutritionist", "admin", "owner"])
    expect(invitableRoles("admin")).not.toContain("owner")
    for (const r of ["owner", "admin"] as const) expect(invitableRoles(r)).not.toContain("client")
    expect(invitableRoles("trainer")).toEqual([])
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
