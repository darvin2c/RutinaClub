import { screen, waitFor, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { ReviewQueueList } from "@/routes/revision-resenas"
import { renderWithOrg } from "@/test/render"
import { mock } from "@/test/setup"

const review = (id: string) => mock.ref.db.reviews.find((r) => r.id === id)

describe("Reseñas del catálogo (equipo de Rutina Club)", () => {
  it("las retenidas muestran por qué esperan: reportes y la revisión automática", async () => {
    await renderWithOrg(<ReviewQueueList status="held" />, { userId: "u_staff" })
    const cards = await screen.findAllByRole("article")
    expect(cards).toHaveLength(2)
    expect(within(cards[0] as HTMLElement).getByText(/Revisión automática: Puede ser un ataque personal/)).toBeVisible()
    expect(within(cards[1] as HTMLElement).getByText("3 reportes")).toBeVisible()
    expect(within(cards[1] as HTMLElement).getByRole("img", { name: "5 de 5 estrellas" })).toBeVisible()
    expect(within(cards[1] as HTMLElement).getByText("Me motiva")).toBeVisible()
  })

  it("publicar pide el porqué y la saca de la cola", async () => {
    const { user } = await renderWithOrg(<ReviewQueueList status="held" />, { userId: "u_staff" })
    const card = (await screen.findByText(/Diego me cambió la rutina/)).closest("article") as HTMLElement
    await user.click(within(card).getByRole("button", { name: "Publicar" }))
    const dialog = await screen.findByRole("dialog", { name: "Publicar la reseña de Marco Q." })
    await user.click(within(dialog).getByRole("button", { name: "Publicar" }))
    expect(within(dialog).getByText("Escribe por qué.")).toBeVisible()
    expect(review("rev_2")?.status).toBe("held")
    await user.type(within(dialog).getByLabelText("Por qué"), "Los reportes no se sostienen")
    await user.click(within(dialog).getByRole("button", { name: "Publicar" }))
    await waitFor(() => expect(review("rev_2")).toMatchObject({ status: "published", queued: false, reports: 0 }))
    await waitFor(() => expect(screen.queryByText(/Diego me cambió la rutina/)).not.toBeInTheDocument())
  })

  it("quitar una publicada", async () => {
    const { user } = await renderWithOrg(<ReviewQueueList status="published" />, { userId: "u_staff" })
    const card = (await screen.findByText("Me explicó la dieta paso a paso.")).closest("article") as HTMLElement
    expect(within(card).queryByRole("button", { name: "Publicar" })).not.toBeInTheDocument()
    await user.click(within(card).getByRole("button", { name: "Quitar" }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByText(/no cuenta en las estrellas de Luis Torres/)).toBeVisible()
    await user.type(within(dialog).getByLabelText("Por qué"), "Pidió que la quitemos")
    await user.click(within(dialog).getByRole("button", { name: "Quitar" }))
    await waitFor(() => expect(review("rev_3")?.status).toBe("removed"))
    expect(await screen.findByText("Aún no hay reseñas publicadas")).toBeVisible()
  })

  it("quien no es del equipo de Rutina Club no ve la cola", async () => {
    await renderWithOrg(<ReviewQueueList status="held" />)
    expect(await screen.findByText("Esto es del equipo de Rutina Club.")).toBeVisible()
    expect(screen.queryByRole("button", { name: "Reintentar" })).not.toBeInTheDocument()
  })
})
