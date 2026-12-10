import { describe, expect, it } from "vitest"
import { orgDeletedMail, RUTINA_CLUB_BRAND, resetPasswordMail } from "../src/mail/templates"

describe("marca de los correos", () => {
  it("sin organización, sale como Rutina Club y sin el pie 'con Rutina Club'", () => {
    const m = resetPasswordMail({
      to: "a@b.pe",
      name: "Ana",
      brand: RUTINA_CLUB_BRAND,
      link: "https://app.rutinaclub.com/x",
    })
    expect(m.html).toContain("Rutina Club</p>")
    expect(m.html).not.toContain("· con Rutina Club")
    expect(`${m.subject} ${m.text} ${m.html}`).not.toMatch(/easygym/i)
  })

  it("con la marca de un gym, el pie dice 'con Rutina Club'", () => {
    const m = resetPasswordMail({
      to: "a@b.pe",
      name: "Ana",
      brand: { name: "Gym Titan", color: "#16a34a", logoUrl: null },
      link: "https://app.rutinaclub.com/x",
    })
    expect(m.html).toContain("Gym Titan · con Rutina Club")
  })

  it("el aviso de organización eliminada usa Rutina Club", () => {
    const m = orgDeletedMail({ to: "a@b.pe", name: "Ana", orgName: "Gym bo", link: "https://app.rutinaclub.com" })
    expect(m.subject).toBe("Gym bo ya no está en Rutina Club")
    expect(m.html).toContain("Abrir Rutina Club")
    expect(`${m.text} ${m.html}`).not.toMatch(/easygym/i)
  })
})
