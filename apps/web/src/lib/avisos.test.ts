import { describe, expect, it } from "vitest"
import type { AppNotification } from "./api-types"
import { relativeTime } from "./format"
import { opensInApp } from "./notifications"

describe("avisos", () => {
  const n = (kind: AppNotification["kind"], data: Record<string, string>): AppNotification => ({
    id: "n",
    kind,
    title: "t",
    body: "",
    data,
    org: null,
    person: null,
    createdAt: new Date().toISOString(),
    readAt: null,
  })

  it("lo de un cliente se atiende en la app (el panel ya no tiene esas pantallas)", () => {
    expect(opensInApp(n("message", { clientId: "c1" }))).toBe(true)
    expect(opensInApp(n("checkin_submitted", { clientId: "c1" }))).toBe(true)
    expect(opensInApp(n("workout_reminder", {}))).toBe(false)
  })

  it("dice hace cuánto llegó", () => {
    const now = new Date(2026, 11, 8, 15, 0).getTime()
    expect(relativeTime(new Date(now - 20_000).toISOString(), now)).toBe("Ahora")
    expect(relativeTime(new Date(now - 5 * 60_000).toISOString(), now)).toBe("Hace 5 min")
    expect(relativeTime(new Date(now - 3 * 3_600_000).toISOString(), now)).toBe("Hace 3 h")
    expect(relativeTime(new Date(2026, 11, 7, 8, 5).toISOString(), now)).toMatch(/^Ayer, /)
    expect(relativeTime(new Date(2026, 10, 20, 8, 5).toISOString(), now)).toMatch(/20 nov/)
  })
})
