import { describe, expect, it } from "vitest"
import { pickPhotos } from "@/components/message-thread"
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
