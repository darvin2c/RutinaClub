import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import type { Demo3d } from "@/lib/api-types"
import { ExerciseDemo, ExerciseDemoButton } from "./exercise-demo"

const demo: Demo3d = {
  durationS: 4,
  muscles: ["cuadriceps", "gluteos"],
  angles: [
    {
      name: "front",
      videoUrl: "/api/public/exercise-3d/sentadilla/front.mp4",
      verticalVideoUrl: null,
      maskUrl: null,
      posterUrl: "/api/public/exercise-3d/sentadilla/poster-front.png",
    },
    {
      name: "side",
      videoUrl: "/api/public/exercise-3d/sentadilla/side.mp4",
      verticalVideoUrl: null,
      maskUrl: null,
      posterUrl: "/api/public/exercise-3d/sentadilla/poster-side.png",
    },
  ],
}

describe("demostración en video", () => {
  it("muestra el video de frente con su póster, cambia a lado y se pausa", async () => {
    const user = userEvent.setup()
    render(<ExerciseDemo demo={demo} name="Sentadilla" />)
    const video = screen.getByLabelText("Sentadilla: demostración frente") as HTMLVideoElement
    expect(video.getAttribute("src")).toMatch(/front\.mp4$/)
    expect(video.getAttribute("poster")).toMatch(/poster-front\.png$/)
    expect(video.muted).toBe(true)
    expect(screen.getByText("Trabaja: Cuádriceps, Glúteos")).toBeInTheDocument()

    await user.click(screen.getByRole("radio", { name: "Lado" }))
    expect(screen.getByLabelText("Sentadilla: demostración lado").getAttribute("src")).toMatch(/side\.mp4$/)

    await user.click(screen.getByRole("button", { name: "Pausar" }))
    expect(screen.getByRole("button", { name: "Reproducir" })).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Cámara lenta" }))
    expect(screen.getByRole("button", { name: "Cámara lenta" })).toHaveAttribute("aria-pressed", "true")
  })

  it("sin demostración no muestra nada", () => {
    const { container } = render(<ExerciseDemoButton demo={null} name="Plancha" />)
    expect(container).toBeEmptyDOMElement()
  })
})
