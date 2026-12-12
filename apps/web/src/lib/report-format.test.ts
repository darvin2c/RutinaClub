import { describe, expect, it } from "vitest"
import {
  addDays,
  daysSince,
  formatDecimal,
  formatMinutes,
  formatPct,
  formatRange,
  lastUse,
  lastWorkout,
  longDay,
  minutesDelta,
  monthLong,
  periodRange,
  pointsDelta,
  previousLabel,
  shortDay,
  spanLabel,
  summaryTitle,
  teamSubtitle,
  todayIn,
  usersDelta,
  weekDetail,
  weeklyAverage,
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

  it("contra qué se compara: el mismo tramo si el período sigue, el anterior entero si cerró", () => {
    // Diciembre al 11 contra el 1–11 de noviembre (lo que manda la API en `previous`).
    expect(previousLabel("month", { from: "2026-11-01", to: "2026-11-11" })).toBe("vs. 1–11 nov")
    // La semana del lunes 7 de diciembre, al viernes 11: lunes a viernes de la anterior, cruzando el mes.
    expect(previousLabel("week", { from: "2026-11-30", to: "2026-12-04" })).toBe("vs. 30 nov–4 dic")
    expect(previousLabel("quarter", { from: "2026-07-01", to: "2026-09-10" })).toBe("vs. 1 jul–10 sep")
    // El primer día del período: un solo día.
    expect(previousLabel("month", { from: "2026-11-01", to: "2026-11-01" })).toBe("vs. 1 nov")
    // Períodos cerrados: el anterior entero.
    expect(previousLabel("month", { from: "2026-10-01", to: "2026-10-31" })).toBe("vs. octubre")
    expect(previousLabel("week", { from: "2026-11-23", to: "2026-11-29" })).toBe("vs. semana anterior")
    expect(previousLabel("week", { from: "2026-10-26", to: "2026-11-01" })).toBe("vs. semana anterior")
    expect(previousLabel("quarter", { from: "2026-07-01", to: "2026-09-30" })).toBe("vs. trimestre anterior")
    // Febrero entero también es «el mes anterior»; cruzando el año, cada día con su mes.
    expect(previousLabel("month", { from: "2026-02-01", to: "2026-02-28" })).toBe("vs. febrero")
    expect(spanLabel({ from: "2026-12-28", to: "2027-01-03" })).toBe("28 dic–3 ene")
    expect(spanLabel({ from: "2026-10-28", to: "2026-11-03" })).toBe("28 oct–3 nov")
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

describe("deltas: flecha, color según si mejora, «igual» sin cambio", () => {
  it("usuarios activos: subir es bueno", () => {
    expect(usersDelta(7)).toEqual({ text: "7", direction: "up", tone: "good" })
    expect(usersDelta(-3)).toEqual({ text: "3", direction: "down", tone: "bad" })
    expect(usersDelta(0)).toEqual({ text: "igual", direction: null, tone: "neutral" })
  })

  it("cumplimiento en puntos", () => {
    expect(pointsDelta(4)).toEqual({ text: "4 puntos", direction: "up", tone: "good" })
    expect(pointsDelta(-1)).toEqual({ text: "1 punto", direction: "down", tone: "bad" })
    expect(pointsDelta(0.3)).toEqual({ text: "igual", direction: null, tone: "neutral" })
    expect(pointsDelta(null)).toBeNull()
  })

  it("tiempo hasta aprobar: bajar es mejorar", () => {
    expect(minutesDelta(-25)).toEqual({ text: "25 min", direction: "down", tone: "good" })
    expect(minutesDelta(70)).toEqual({ text: "1 h 10", direction: "up", tone: "bad" })
    expect(minutesDelta(0)).toEqual({ text: "igual", direction: null, tone: "neutral" })
    expect(minutesDelta(null)).toBeNull()
  })
})

describe("gráfico semanal", () => {
  it("detalle de la barra: hechas de planeadas (redondeadas) y el porcentaje", () => {
    expect(weekDetail({ weekStart: "2026-12-07", pct: 74, done: 12, planned: 16.4 })).toBe(
      "Semana del 7 dic · 12 de 16 sesiones · 74 %",
    )
    expect(weekDetail({ weekStart: "2026-10-19", pct: null, done: 0, planned: 0 })).toBe(
      "Semana del 19 oct · sin sesiones planeadas",
    )
    expect(weekDetail({ weekStart: "2026-10-19", pct: 100, done: 1, planned: 0.8 })).toBe(
      "Semana del 19 oct · 1 de 1 sesión · 100 %",
    )
  })

  it("promedio de las semanas con dato", () => {
    expect(weeklyAverage([{ pct: 70 }, { pct: null }, { pct: 75 }])).toBe(73)
    expect(weeklyAverage([{ pct: null }])).toBeNull()
  })
})

describe("clientes sin entrenar", () => {
  const now = new Date("2026-12-11T15:00:00-05:00")
  it("días de calendario en la zona del espacio", () => {
    expect(daysSince("2026-12-01T18:38:00-05:00", now, LIMA)).toBe(10)
    // 23:30 del 10 en Lima es el 11 en UTC: igual es ayer.
    expect(daysSince("2026-12-11T04:30:00Z", now, LIMA)).toBe(1)
    expect(lastWorkout("2026-12-01T18:38:00-05:00", now, LIMA)).toBe("Último entrenamiento hace 10 días")
    expect(lastWorkout("2026-12-10T08:00:00-05:00", now, LIMA)).toBe("Último entrenamiento ayer")
    expect(lastWorkout(null, now, LIMA)).toBe("Sin entrenar aún")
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
