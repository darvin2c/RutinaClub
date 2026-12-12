import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  invitationMail,
  orgDeletedMail,
  RC,
  RC_LOGO_PATH,
  RUTINA_CLUB_BRAND,
  resetPasswordMail,
  rutinaClubBrand,
} from "../src/mail/templates"

const tokens = JSON.parse(
  readFileSync(join(import.meta.dirname, "../../../packages/brand/tokens/tokens.json"), "utf8"),
) as { color: Record<string, string>; tema: { claro: Record<string, string> } }

describe("marca de los correos", () => {
  it("los colores de Rutina Club son los de packages/brand", () => {
    const claro = tokens.tema.claro
    expect(RC).toEqual({
      naranja: tokens.color.naranja,
      naranjaTexto: tokens.color.naranjaTexto,
      grafito: tokens.color.grafito,
      sobreNaranja: claro["sobre-primario"],
      fondo: claro.fondo,
      superficie: claro.superficie,
      borde: claro.borde,
      textoSuave: claro["texto-suave"],
    })
  })

  it("el logo del correo es el que sirve el panel", () => {
    const png = join(import.meta.dirname, "../../web/public", RC_LOGO_PATH)
    const brand = join(import.meta.dirname, "../../../packages/brand/png", RC_LOGO_PATH.split("/").pop() as string)
    expect(readFileSync(png).equals(readFileSync(brand))).toBe(true)
    expect(rutinaClubBrand("https://app.rutinaclub.com/").logoUrl).toBe(`https://app.rutinaclub.com${RC_LOGO_PATH}`)
  })

  it("sin organización, sale con la franja naranja, el logo y el botón con letra blanca en negrita", () => {
    const m = resetPasswordMail({
      to: "a@b.pe",
      name: "Ana",
      brand: rutinaClubBrand("https://app.rutinaclub.com"),
      link: "https://app.rutinaclub.com/x",
    })
    const html = m.html ?? ""
    expect(html).toContain(`background:${RC.naranja};padding:22px 28px`)
    expect(html).toContain(`src="https://app.rutinaclub.com${RC_LOGO_PATH}" alt="Rutina Club"`)
    // Letra blanca en negrita sobre el naranja (3,1:1), nunca grafito (decisión del dueño).
    expect(html).toMatch(new RegExp(`background:${RC.naranja};color:#fff[^"]*font-weight:700`, "i"))
    expect(html).not.toContain(`background:${RC.naranja};color:${RC.grafito}`)
    expect(html).toContain("Rutina Club · <a")
    expect(html).not.toContain("· con Rutina Club")
    expect(`${m.subject} ${m.text} ${html}`).not.toMatch(/easygym/i)
  })

  it("sin dirección del panel, la franja lleva el nombre en texto", () => {
    const m = resetPasswordMail({ to: "a@b.pe", name: "Ana", brand: RUTINA_CLUB_BRAND, link: "https://x.pe/r" })
    expect(m.html).not.toContain("<img")
    expect(m.html).toContain(`color:${RC.sobreNaranja}">Rutina Club</div>`)
  })

  it("con la marca de un gym, su color en el botón y el pie 'con Rutina Club'", () => {
    const m = invitationMail({
      to: "a@b.pe",
      brand: { name: "Gym Titan", color: "#16a34a", logoUrl: null },
      inviterName: "Martín",
      orgName: "Gym Titan",
      roleName: "cliente",
      link: "https://app.rutinaclub.com/invitacion/1",
      days: 7,
    })
    expect(m.html).toContain("Gym Titan · con Rutina Club")
    expect(m.html).not.toContain(`background:${RC.naranja}`)
  })

  it("el aviso de organización eliminada usa Rutina Club con su logo", () => {
    const m = orgDeletedMail({ to: "a@b.pe", name: "Ana", orgName: "Gym bo", link: "https://app.rutinaclub.com" })
    expect(m.subject).toBe("Gym bo ya no está en Rutina Club")
    expect(m.html).toContain("Abrir Rutina Club")
    expect(m.html).toContain(`https://app.rutinaclub.com${RC_LOGO_PATH}`)
    expect(`${m.text} ${m.html}`).not.toMatch(/easygym/i)
  })
})
