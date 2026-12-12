import { describe, expect, it } from "vitest"
import { bayesRating, catalogAverages, nearness, proScore, scoreParts } from "./catalog-score"
import { districtKey, districtKm } from "./districts"

const base = {
  rating: null,
  reviewsCount: 0,
  activeClients: 0,
  compliancePct: null,
  responseMedianMinutes: null,
  modality: ["presencial" as const],
  districts: ["Miraflores"],
}
const avg = { C: 0.6, T: 0.5 }

describe("distritos", () => {
  it("vecinos cerca, lejanos lejos, alias", () => {
    expect(districtKm("Miraflores", "San Isidro")).toBeGreaterThan(2)
    expect(districtKm("Miraflores", "San Isidro")).toBeLessThan(3.5)
    expect(districtKm("Miraflores", "Barranco")).toBeLessThan(3.5)
    expect(districtKm("Miraflores", "Ancón")).toBeGreaterThan(40)
    expect(districtKey("Surco")).toBe("santiago_de_surco")
    expect(districtKey("Jesús María")).toBe("jesus_maria")
    expect(districtKey("Arequipa")).toBeNull()
  })
})

describe("puntaje del catálogo", () => {
  it("rating bayesiano: sin reseñas vale 4.0; 2 reseñas de 5 no ganan a 40 de 4.8", () => {
    expect(bayesRating(null, 0)).toBe(4)
    expect(bayesRating(5, 2)).toBeCloseTo((10 + 40) / 12, 6)
    expect(bayesRating(4.8, 40)).toBeGreaterThan(bayesRating(5, 2))
  })

  it("con menos de 3 clientes, C y T usan el promedio del catálogo", () => {
    const p = scoreParts({ ...base, activeClients: 2, compliancePct: 10, responseMedianMinutes: 1440 }, avg, null)
    expect(p.C).toBe(0.6)
    expect(p.T).toBe(0.5)
    const q = scoreParts({ ...base, activeClients: 5, compliancePct: 80, responseMedianMinutes: 360 }, avg, null)
    expect(q.C).toBeCloseTo(0.8)
    expect(q.T).toBeCloseTo(0.75)
  })

  it("cercanía: mismo distrito 1, a más de 15 km 0, solo online 0.5", () => {
    expect(nearness(base, "Miraflores")).toBe(1)
    expect(nearness(base, "Ancón")).toBe(0)
    const km = districtKm("Miraflores", "San Isidro") as number
    expect(nearness(base, "San Isidro")).toBeCloseTo(1 - km / 15, 6)
    expect(nearness({ ...base, modality: ["online"] }, "Ancón")).toBe(0.5)
    expect(nearness({ ...base, modality: ["presencial", "online"] }, "Ancón")).toBe(0.5)
  })

  it("el número exacto con un caso armado a mano", () => {
    const p = {
      ...base,
      rating: 4.5,
      reviewsCount: 10,
      activeClients: 4,
      compliancePct: 70,
      responseMedianMinutes: 720,
    }
    // R = ((45 + 40) / 20 − 1) / 4 = 0.8125; C = 0.7; T = 0.5; D = 1
    expect(proScore(p, avg, "Miraflores")).toBeCloseTo(0.4 * 0.8125 + 0.25 * 0.7 + 0.2 * 0.5 + 0.15 * 1, 9)
  })

  it("promedios del catálogo: solo con quienes tienen datos suficientes", () => {
    const a = catalogAverages([
      { ...base, activeClients: 5, compliancePct: 80, responseMedianMinutes: 0 },
      { ...base, activeClients: 1, compliancePct: 0, responseMedianMinutes: 1440 },
    ])
    expect(a).toEqual({ C: 0.8, T: 1 })
    expect(catalogAverages([])).toEqual({ C: 0.5, T: 0.5 })
  })
})
