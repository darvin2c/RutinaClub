import { describe, expect, it } from "vitest"
import { accountErrorMessage, passwordSchema, profileSchema } from "@/routes/_app/cuenta"
import { deviceLabel } from "./device"

describe("Mi cuenta", () => {
  it("nombra el dispositivo de cada sesión", () => {
    expect(
      deviceLabel(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36",
      ),
    ).toBe("Chrome en Windows")
    expect(
      deviceLabel(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Safari/604.1",
      ),
    ).toBe("Safari en iPhone")
    expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/140.0 Safari/537.36 Edg/140.0")).toBe(
      "Edge en Windows",
    )
    expect(deviceLabel("Dart/3.9 (dart:io)")).toBe("App Rutina Club en Android")
    expect(deviceLabel(null)).toBe("Dispositivo desconocido")
  })

  it("valida la contraseña nueva y que se repita igual", () => {
    const ok = passwordSchema.safeParse({
      current: "demo1234",
      next: "nueva12345",
      repeat: "nueva12345",
      signOutOthers: true,
    })
    expect(ok.success).toBe(true)
    const short = passwordSchema.safeParse({ current: "demo1234", next: "corta", repeat: "corta", signOutOthers: true })
    expect(short.error?.issues[0]?.message).toBe("Usa al menos 8 caracteres.")
    const diff = passwordSchema.safeParse({
      current: "demo1234",
      next: "nueva12345",
      repeat: "nueva1234",
      signOutOthers: true,
    })
    expect(diff.error?.issues[0]?.message).toBe("No coincide con la contraseña nueva.")
    const same = passwordSchema.safeParse({
      current: "demo12345",
      next: "demo12345",
      repeat: "demo12345",
      signOutOthers: true,
    })
    expect(same.error?.issues[0]?.message).toBe("Usa una contraseña distinta a la actual.")
  })

  it("valida nombre y celular", () => {
    expect(profileSchema.safeParse({ name: "Ana", phone: "" }).success).toBe(true)
    expect(profileSchema.safeParse({ name: "Ana", phone: "+51 987 654 321" }).success).toBe(true)
    expect(profileSchema.safeParse({ name: "A", phone: "" }).success).toBe(false)
    expect(profileSchema.safeParse({ name: "Ana", phone: "llámame" }).success).toBe(false)
  })

  it("traduce los errores de la cuenta", () => {
    expect(accountErrorMessage({ status: 400, code: "INVALID_PASSWORD" })).toBe("La contraseña no es correcta.")
    expect(accountErrorMessage({ status: 429 })).toMatch(/Demasiados intentos/)
    expect(accountErrorMessage({ status: 0 })).toMatch(/Revisa tu conexión/)
    // Formato de la API: mensaje en español y el código de Better Auth en `reason`.
    expect(
      accountErrorMessage({
        status: 409,
        error: { code: "conflict", reason: "OWNS_ORGANIZATIONS", message: "Antes de eliminar tu cuenta…" },
      }),
    ).toBe("Antes de eliminar tu cuenta…")
    expect(accountErrorMessage({ status: 400, error: { code: "invalid", reason: "INVALID_PASSWORD" } })).toBe(
      "La contraseña no es correcta.",
    )
  })
})
