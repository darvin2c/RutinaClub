import { readFileSync } from "node:fs"
import { join } from "node:path"
import { orgs } from "@easygym/db"
import { brandPalette, DEFAULT_BRAND_COLOR, ON_COLOR_INK } from "@easygym/shared"
import { describe, expect, it } from "vitest"

const root = join(import.meta.dirname, "../../..")
const tokens = JSON.parse(readFileSync(join(root, "packages/brand/tokens/tokens.json"), "utf8")) as {
  color: Record<string, string>
  neutros: Record<string, string>
  tema?: Record<string, Record<string, string>>
}

describe("color de fábrica: el naranja de Rutina Club", () => {
  it("es el token de packages/brand, y la letra oscura (para los colores claros) es su grafito", () => {
    expect(DEFAULT_BRAND_COLOR).toBe(tokens.color.naranja?.toLowerCase())
    expect(ON_COLOR_INK.light).toBe(tokens.color.grafito?.toLowerCase())
    expect(ON_COLOR_INK.dark).toBe(tokens.neutros["950"]?.toLowerCase())
  })

  it("es el default de orgs.brand_color y lo pasa a naranja la migración solo desde el azul de fábrica", () => {
    expect(orgs.brandColor.default).toBe(DEFAULT_BRAND_COLOR)
    const sql = readFileSync(join(root, "packages/db/drizzle/0003_color_de_fabrica_naranja.sql"), "utf8")
    expect(sql).toContain(`SET DEFAULT '${DEFAULT_BRAND_COLOR}'`)
    expect(sql).toContain(`UPDATE "orgs" SET "brand_color" = '${DEFAULT_BRAND_COLOR}' WHERE "brand_color" = '#2563eb';`)
  })

  it("en la paleta va exacto con letra blanca (3,1:1, como sobre-primario de la marca)", () => {
    const p = brandPalette(DEFAULT_BRAND_COLOR)
    expect(p.light).toMatchObject({ fill: "#ff5a1f", fillForeground: "#ffffff" })
    expect(p.dark).toMatchObject({ fill: "#ff5a1f", fillForeground: "#ffffff" })
    expect(tokens.tema?.claro?.["sobre-primario"]?.toLowerCase()).toBe("#ffffff")
  })
})
