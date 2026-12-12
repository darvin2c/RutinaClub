import { describe, expect, it } from "vitest"
import {
  addDays,
  formatDecimal,
  formatMinutes,
  formatPct,
  formatRange,
  lastUse,
  longDay,
  minutesDelta,
  monthLong,
  periodRange,
  pointsDelta,
  previousLabel,
  shortDay,
  summaryTitle,
  teamSubtitle,
  todayIn,
  usersDelta,
} from "./report-format"

const LIMA = "America/Lima"

describe("rango del período en español", () => {
  it("mes en curso: hasta hoy; mes cerrado: entero", () => {
    const dec = { from: "2026-12-01", to: "2026-12-31" }
    expect(formatRange(dec, "2026-12-10")).toBe("Del 1 al 10 de diciembre de 2026")
    expect(formatRange({ from: "2026-10-01", to: "2026-10-31" }, "2026-12-10")).toBe("Del 1 al 31 de octubre de 2026")
    expect(formatRange(dec, "2026-12-01")).toBe("El 1 de diciembre de 2026")
  })

  it("semana entre dos meses, entre dos años, y trimestre", () => {
    expect(formatRange({ from: "2026-11-30", to: "2026-12-06" })).toBe("Del 30 de noviembre al 6 de diciembre de 2026")
    expect(formatRange({ from: "2026-12-28", to: "2027-01-03" })).toBe(
      "Del 28 de diciembre de 2026 al 3 de enero de 2027",
    )
    expect(formatRange({ from: "2026-10-01", to: "2026-12-31" }, "2026-12-10")).toBe(
      "Del 1 de octubre al 10 de diciembre de 2026",
    )
  })

  it("contra qué se compara y título del resumen", () => {
    expect(previousLabel("month", "2026-11-01")).toBe("vs. noviembre")
    expect(previousLabel("week", "2026-11-30")).toBe("vs. semana anterior")
    expect(previousLabel("quarter", "2026-07-01")).toBe("vs. trimestre anterior")
    expect(summaryTitle("month")).toBe("Resumen del mes")
    expect(summaryTitle("week")).toBe("Resumen de la semana")
    expect(summaryTitle("quarter")).toBe("Resumen del trimestre")
  })

  it("días y meses", () => {
    expect(shortDay("2026-12-07")).toBe("7 dic")
    expect(shortDay("2026-10-19")).toBe("19 oct")
    expect(longDay("2026-12-08", "2026-12-10")).toBe("8 de diciembre")
    expect(longDay("2025-12-08", "2026-12-10")).toBe("8 de diciembre de 2025")
    expect(monthLong("2026-12")).toBe("diciembre")
    expect(addDays("2026-12-01", -1)).toBe("2026-11-30")
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01")
    // 00:30 del 11 en Lima = 05:30 UTC del 11; 23:30 del 10 en Lima = 04:30 UTC del 11.
    expect(todayIn(LIMA, new Date("2026-12-11T04:30:00Z"))).toBe("2026-12-10")
    expect(todayIn(LIMA, new Date("2026-12-11T05:30:00Z"))).toBe("2026-12-11")
  })
})

describe("números", () => {
  it("tiempo hasta aprobar: «48 min», «1 h 50», «5 h»", () => {
    expect(formatMinutes(48)).toBe("48 min")
    expect(formatMinutes(110)).toBe("1 h 50")
    expect(formatMinutes(95)).toBe("1 h 35")
    expect(formatMinutes(300)).toBe("5 h")
    expect(formatMinutes(310)).toBe("5 h 10")
    expect(formatMinutes(61)).toBe("1 h 01")
    expect(formatMinutes(59.6)).toBe("1 h")
  })

  it("porcentaje con espacio y decimal con coma", () => {
    expect(formatPct(74)).toBe("74 %")
    expect(formatPct(73.6)).toBe("74 %")
    expect(formatDecimal(4.9)).toBe("4,9")
    expect(formatDecimal(5)).toBe("5,0")
  })

  it("subtítulo de Equipo", () => {
    expect(teamSubtitle(3, 86)).toBe("3 profesionales · 86 usuarios activos")
    expect(teamSubtitle(1, 1)).toBe("1 profesional · 1 usuario activo")
    expect(teamSubtitle(0, null)).toBe("0 profesionales")
  })
})

describe("deltas: color según si mejora", () => {
  it("usuarios activos: subir es bueno", () => {
    expect(usersDelta(7, "month", "2026-11-01")).toEqual({ text: "+7 vs. noviembre", tone: "good" })
    expect(usersDelta(-3, "week", "2026-11-30")).toEqual({ text: "−3 vs. semana anterior", tone: "bad" })
    expect(usersDelta(0, "month", "2026-11-01")).toBeNull()
  })

  it("cumplimiento en puntos", () => {
    expect(pointsDelta(4)).toEqual({ text: "+4 puntos", tone: "good" })
    expect(pointsDelta(-1)).toEqual({ text: "−1 punto", tone: "bad" })
    expect(pointsDelta(0)).toBeNull()
    expect(pointsDelta(null)).toBeNull()
  })

  it("tiempo hasta aprobar: bajar es mejorar", () => {
    expect(minutesDelta(-25)).toEqual({ text: "−25 min", tone: "good" })
    expect(minutesDelta(70)).toEqual({ text: "+1 h 10", tone: "bad" })
    expect(minutesDelta(0)).toBeNull()
    expect(minutesDelta(null)).toBeNull()
  })
})

describe("último uso", () => {
  const now = new Date("2026-12-11T15:00:00-05:00")
  it("«Hoy, 9:10», «Ayer, 19:40» o la fecha, en la zona del espacio", () => {
    expect(lastUse("2026-12-11T09:10:00-05:00", now, LIMA)).toBe("Hoy, 9:10")
    expect(lastUse("2026-12-10T19:40:00-05:00", now, LIMA)).toBe("Ayer, 19:40")
    expect(lastUse("2026-12-03T08:00:00-05:00", now, LIMA)).toBe("3 dic")
    expect(lastUse("2025-12-03T08:00:00-05:00", now, LIMA)).toBe("3 dic 2025")
    expect(lastUse(null, now, LIMA)).toBe("—")
  })

  it("la medianoche cuenta en Lima, no en UTC", () => {
    // 23:50 del 10 en Lima ya es el 11 en UTC: sigue siendo «Ayer».
    expect(lastUse("2026-12-11T04:50:00Z", now, LIMA)).toBe("Ayer, 23:50")
    expect(lastUse("2026-12-11T05:05:00Z", now, LIMA)).toBe("Hoy, 0:05")
  })
})

describe("periodRange (misma regla que la API)", () => {
  it("semana lunes–domingo, mes y trimestre calendario, cruzando el año", () => {
    expect(periodRange("week", "2026-12-16")).toEqual({ from: "2026-12-14", to: "2026-12-20" })
    expect(periodRange("week", "2026-12-14")).toEqual({ from: "2026-12-14", to: "2026-12-20" })
    expect(periodRange("week", "2026-12-20")).toEqual({ from: "2026-12-14", to: "2026-12-20" })
    expect(periodRange("month", "2026-02-10")).toEqual({ from: "2026-02-01", to: "2026-02-28" })
    expect(periodRange("month", "2026-12-31")).toEqual({ from: "2026-12-01", to: "2026-12-31" })
    expect(periodRange("quarter", "2026-11-03")).toEqual({ from: "2026-10-01", to: "2026-12-31" })
    expect(periodRange("quarter", "2027-01-01")).toEqual({ from: "2027-01-01", to: "2027-03-31" })
  })
})
