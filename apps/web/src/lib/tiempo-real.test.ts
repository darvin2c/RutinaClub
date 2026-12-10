import { describe, expect, it } from "vitest"
import { dayLabel, pickPhotos, threadRows } from "@/components/message-thread"
import type { AppNotification } from "./api-types"
import { relativeTime } from "./format"
import { notificationTarget } from "./notifications"

const file = (name: string, type: string, size: number) => {
  const f = new File(["x"], name, { type })
  Object.defineProperty(f, "size", { value: size })
  return f
}

describe("fotos en mensajes", () => {
  it("acepta hasta 3 fotos de 10 MB y explica por qué no las demás", () => {
    const ok = file("a.jpg", "image/jpeg", 1000)
    expect(pickPhotos([], [ok]).photos).toHaveLength(1)
    expect(pickPhotos([], [file("a.pdf", "application/pdf", 10)]).error).toBe("Solo se pueden adjuntar fotos.")
    expect(pickPhotos([], [file("grande.jpg", "image/jpeg", 11 * 1024 * 1024)]).error).toBe(
      "grande.jpg pesa más de 10 MB.",
    )
    const r = pickPhotos([ok, ok, ok], [ok])
    expect(r.photos).toHaveLength(3)
    expect(r.error).toBe("Hasta 3 fotos por mensaje.")
  })
})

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

  it("cada aviso abre su pantalla", () => {
    expect(notificationTarget(n("message", { clientId: "c1" }))).toEqual({ to: "/mensajes", search: { cliente: "c1" } })
    expect(notificationTarget(n("checkin_submitted", { clientId: "c1" }))).toEqual({
      to: "/clientes/c1",
      search: { tab: "checkins" },
    })
    expect(notificationTarget(n("membership_expiring", { clientId: "c1" }))).toEqual({ to: "/clientes/c1" })
    expect(notificationTarget(n("workout_reminder", {}))).toBeNull()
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

describe("hilo de mensajes", () => {
  const now = new Date("2026-12-08T15:00:00").getTime()
  const msg = (id: string, at: string, author: string, role: "client" | "trainer" = "client") => ({
    id,
    author: { id: author, name: author, role, image: null },
    body: id,
    photoUrls: [],
    readBy: [],
    createdAt: new Date(at).toISOString(),
  })

  it("separa por día y agrupa mensajes seguidos del mismo autor", () => {
    const rows = threadRows(
      [
        msg("a", "2026-12-01T09:00:00", "lucia"),
        msg("b", "2026-12-07T20:00:00", "lucia"),
        msg("c", "2026-12-07T20:02:00", "lucia"),
        msg("d", "2026-12-07T20:03:00", "karla", "trainer"),
        msg("e", "2026-12-08T08:00:00", "karla", "trainer"),
        msg("f", "2026-12-08T08:30:00", "karla", "trainer"),
      ],
      now,
    )
    expect(rows.filter((r) => r.kind === "day").map((r) => (r.kind === "day" ? r.label : ""))).toEqual([
      "Martes, 1 de diciembre",
      "Ayer",
      "Hoy",
    ])
    const flags = Object.fromEntries(
      rows.flatMap((r) => (r.kind === "msg" ? [[r.m.id, `${r.first ? "F" : "-"}${r.last ? "L" : "-"}`]] : [])),
    )
    expect(flags).toEqual({ a: "FL", b: "F-", c: "-L", d: "FL", e: "FL", f: "FL" })
  })

  it("pone el año a los días de otro año", () => {
    expect(dayLabel("2025-12-31T10:00:00", now)).toMatch(/2025/)
  })
})
