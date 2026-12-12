import sharp from "sharp"
import { beforeAll, describe, expect, it } from "vitest"
import { createTestEnv, imageForm, type TestEnv, testImage } from "./helpers"

/**
 * Subidas (preparación para producción): el formato se decide por los bytes, hay tope de píxeles y el tope
 * grande de multipart solo existe en las rutas que reciben fotos.
 */
let env: TestEnv
let as: { token: string; org: string }
beforeAll(async () => {
  env = await createTestEnv()
  const p = await env.signUp("subidas@test.pe")
  as = { token: p.token, org: (await env.createOrg(p.token, "Gym subidas")).id }
})

const logo = (data: Uint8Array, type?: string) =>
  env.request("POST", "/api/orgs/current/logo", { ...as, form: imageForm("file", data, {}, type) })

describe("subidas", () => {
  it("una foto normal sigue entrando (control)", async () => {
    expect((await logo(await testImage(1))).status).toBe(200)
    const jpeg = new Uint8Array(
      await sharp(await testImage(2))
        .jpeg()
        .toBuffer(),
    )
    expect((await logo(jpeg, "application/octet-stream")).status).toBe(200)
  })

  it("un SVG, un GIF o un TIFF no entran aunque digan ser una foto o vengan sin tipo", async () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>')
    const gif = new Uint8Array(
      await sharp(await testImage(3))
        .gif()
        .toBuffer(),
    )
    const tiff = new Uint8Array(
      await sharp(await testImage(4))
        .tiff()
        .toBuffer(),
    )
    for (const [data, type] of [
      [svg, "application/octet-stream"],
      [svg, "image/png"],
      [gif, "image/jpeg"],
      [tiff, "application/octet-stream"],
    ] as const) {
      const res = await logo(data, type)
      expect(res.status, type).toBe(400)
      expect(res.data.error.message).toBe("No pudimos leer la imagen. Usa una foto JPG, PNG, WebP o HEIC.")
    }
  })

  it("una bomba de descompresión (PNG chico de muchos píxeles) se rechaza sin decodificarla", async () => {
    // 8000 × 8000 = 64 MP de un solo color: pesa pocos KB y abierto ocuparía ~256 MB.
    const bomb = new Uint8Array(
      await sharp({ create: { width: 8000, height: 8000, channels: 3, background: "#fff" } })
        .png({ compressionLevel: 9 })
        .toBuffer(),
    )
    expect(bomb.length).toBeLessThan(1024 * 1024)
    const res = await logo(bomb)
    expect(res.status).toBe(400)
    expect(res.data.error.message).toMatch(/demasiado grande/)
  })

  it("declarar multipart en una ruta JSON no abre el tope de las fotos", async () => {
    const big = new FormData()
    big.append("name", "x".repeat(2 * 1024 * 1024))
    const res = await env.request("PATCH", "/api/me", { token: as.token, form: big })
    expect(res.status).toBe(413)
    expect(res.data.error.message).toBe("El envío es demasiado grande (máximo 1 MB).")
  })
})
