import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { SIMBOLO } from "./rutina-club-logo"

const root = join(import.meta.dirname, "../../../../..")
const brand = (p: string) => readFileSync(join(root, "packages/brand", p))
const pub = (p: string) => readFileSync(join(root, "apps/web/public", p))

describe("archivos de la marca en el panel", () => {
  it("favicon, íconos y manifiesto son copias de packages/brand/web", () => {
    for (const f of [
      "favicon.svg",
      "favicon.ico",
      "apple-touch-icon.png",
      "icon-192.png",
      "icon-512.png",
      "icon-maskable-512.png",
      "site.webmanifest",
    ]) {
      expect(pub(f).equals(brand(`web/${f}`)), f).toBe(true)
    }
  })

  it("el logo de los correos es copia de packages/brand/png", () => {
    for (const f of ["logo-horizontal-sobre-naranja-1200.png"]) {
      expect(pub(`marca/${f}`).equals(brand(`png/${f}`)), f).toBe(true)
    }
  })

  it("el símbolo del logo en código es el de la marca", () => {
    const svg = brand("svg/simbolo.svg").toString()
    expect(svg).toContain(`d="${SIMBOLO.r}"`)
    expect(svg).toContain(`d="${SIMBOLO.check}"`)
    expect(svg).toContain(`stroke-width="${SIMBOLO.trazo}"`)
  })
})
