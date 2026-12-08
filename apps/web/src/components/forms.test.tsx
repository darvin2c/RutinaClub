import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { CheckinsTab } from "@/components/client/checkins-tab"
import { SummaryTab } from "@/components/client/summary-tab"
import { InviteDialog } from "@/components/invite-dialog"
import { RoutineEditor } from "@/components/routine/routine-editor"
import { api } from "@/lib/api"
import type { ClientDetail } from "@/lib/api-types"
import { SignInForm } from "@/routes/entrar"
import { renderWithOrg } from "@/test/render"
import { mock } from "@/test/setup"

describe("Entrar", () => {
  function setup() {
    const onDone = vi.fn()
    const qc = new QueryClient()
    render(
      <QueryClientProvider client={qc}>
        <SignInForm onDone={onDone} />
      </QueryClientProvider>,
    )
    return { onDone, user: userEvent.setup() }
  }

  it("pide correo válido y contraseña", async () => {
    const { user, onDone } = setup()
    await user.click(screen.getByRole("button", { name: "Entrar" }))
    expect(await screen.findByText("Escribe un correo válido.")).toBeInTheDocument()
    expect(screen.getByText("Escribe tu contraseña.")).toBeInTheDocument()
    expect(onDone).not.toHaveBeenCalled()
  })

  it("avisa si la contraseña no es", async () => {
    mock.ref.session.userId = null
    const { user, onDone } = setup()
    await user.type(screen.getByLabelText("Correo"), "dueno@demo.pe")
    await user.type(screen.getByLabelText("Contraseña"), "mala")
    await user.click(screen.getByRole("button", { name: "Entrar" }))
    expect(await screen.findByText("Correo o contraseña incorrectos.")).toBeInTheDocument()
    expect(onDone).not.toHaveBeenCalled()
  })

  it("entra con el usuario demo", async () => {
    mock.ref.session.userId = null
    const { user, onDone } = setup()
    await user.type(screen.getByLabelText("Correo"), "dueno@demo.pe")
    await user.type(screen.getByLabelText("Contraseña"), "demo1234")
    await user.click(screen.getByRole("button", { name: "Entrar" }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(mock.ref.session.userId).toBe("u_owner")
  })
})

describe("Invitar", () => {
  it("invita un cliente y muestra el enlace", async () => {
    const { user } = await renderWithOrg(<InviteDialog open onOpenChange={() => {}} />)
    await user.type(screen.getByLabelText("Correo"), "Nueva@Correo.pe")
    await user.click(screen.getByRole("button", { name: "Enviar invitación" }))
    const link = (await screen.findByLabelText("Enlace de la invitación")) as HTMLInputElement
    expect(link.value).toMatch(/\/invitacion\/inv_/)
    const inv = mock.ref.db.invitations.at(-1)
    expect(inv).toMatchObject({ email: "nueva@correo.pe", role: "client" })
  })

  it("el entrenador solo invita clientes (sin elegir rol)", async () => {
    await renderWithOrg(<InviteDialog open onOpenChange={() => {}} />, { role: "trainer", userId: "u_diego" })
    expect(screen.queryByLabelText("Rol")).not.toBeInTheDocument()
  })
})

describe("Check-ins", () => {
  it("revisa un check-in con comentario", async () => {
    const { user } = await renderWithOrg(<CheckinsTab clientId="u_marco" />)
    const item = await screen.findByRole("listitem", { name: /Check-in del/ })
    expect(within(item).getByText("Por revisar")).toBeInTheDocument()
    await user.click(within(item).getByRole("button", { name: "Marcar revisado" }))
    expect(await within(item).findByText("Escribe un comentario para el cliente.")).toBeInTheDocument()
    await user.type(within(item).getByLabelText("Tu comentario"), "¡Bien, Marco!")
    await user.click(within(item).getByRole("button", { name: "Marcar revisado" }))
    expect(await screen.findByText("Revisado")).toBeInTheDocument()
    expect(mock.ref.db.checkins.find((c) => c.id === "ck_1")?.review?.comment).toBe("¡Bien, Marco!")
  })
})

describe("Ficha: resumen", () => {
  it("el dueño desactiva con fecha y asigna entrenador", async () => {
    const client = await (async () => {
      const { setActiveOrgId } = await import("@/lib/api")
      setActiveOrgId("org_titan")
      mock.ref.session.userId = "u_owner"
      return api<ClientDetail>("/api/clients/u_jose")
    })()
    const { user } = await renderWithOrg(<SummaryTab client={client} />)
    await user.selectOptions(screen.getByLabelText("Estado"), "inactive")
    await user.type(screen.getByLabelText("Activo hasta"), "2027-01-15")
    await waitFor(() => expect(screen.getByLabelText("Entrenador")).toHaveTextContent("Diego Rojas"))
    await user.selectOptions(screen.getByLabelText("Entrenador"), "u_diego")
    await user.click(screen.getByRole("button", { name: "Guardar" }))
    await waitFor(() => {
      const m = mock.ref.db.members.find((x) => x.userId === "u_jose")
      expect(m).toMatchObject({ clientStatus: "inactive", endsAt: "2027-01-15", trainerId: "u_diego" })
    })
  })

  it("el entrenador no ve membresía ni asignaciones", async () => {
    const client = mock.ref.db.members.find((x) => x.userId === "u_lucia")
    expect(client).toBeTruthy()
    const detail = {
      person: { id: "u_lucia", name: "Lucía", email: "l@x", phone: null, image: null },
      status: "active",
      endsAt: null,
      membershipEndsAt: null,
      trainer: null,
      nutritionist: null,
      routine: null,
      diet: null,
      compliance: { workout: null, diet: null },
      lastWorkoutAt: null,
      lastFoodLogAt: null,
      goal: null,
      heightCm: null,
      birthDate: null,
      sex: null,
      notes: null,
      latestCheckin: null,
    } satisfies ClientDetail
    await renderWithOrg(<SummaryTab client={detail} />, { role: "trainer", userId: "u_diego" })
    expect(screen.queryByLabelText("Estado")).not.toBeInTheDocument()
    expect(screen.getByLabelText("Objetivo")).toBeInTheDocument()
  })
})

describe("Editor de rutina", () => {
  it("no guarda sin nombre ni ejercicios y guarda una plantilla completa", async () => {
    const onSaved = vi.fn()
    const { user } = await renderWithOrg(<RoutineEditor routine={null} isTemplate onSaved={onSaved} />)
    await user.click(screen.getByRole("button", { name: "Guardar rutina" }))
    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent("Ponle un nombre a la rutina.")
    expect(alert).toHaveTextContent("Cada día necesita al menos un ejercicio.")

    await user.type(screen.getByLabelText("Nombre"), "Full body")
    await user.click(screen.getByRole("button", { name: "Agregar ejercicio" }))
    await user.click(await screen.findByRole("button", { name: /Plancha/ }))
    expect(screen.getByText("Plancha")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Guardar rutina" }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    const saved = mock.ref.db.routines.at(-1)
    expect(saved).toMatchObject({ name: "Full body", isTemplate: true })
    expect(saved?.days[0]?.exercises[0]).toMatchObject({ sets: 3, repsMin: 8, repsMax: 12, restSeconds: 90 })
  })
})

describe("Borradores", () => {
  it("el editor recupera lo escrito si se sale sin guardar, y se puede descartar", async () => {
    const first = await renderWithOrg(<RoutineEditor routine={null} isTemplate />)
    await first.user.type(screen.getByLabelText("Nombre"), "Rutina a medias")
    await new Promise((r) => setTimeout(r, 300))
    first.unmount()

    const { user } = await renderWithOrg(<RoutineEditor routine={null} isTemplate />)
    expect(screen.getByLabelText("Nombre")).toHaveValue("Rutina a medias")
    expect(screen.getByText("Recuperamos cambios que no guardaste.")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Descartarlos" }))
    expect(screen.getByLabelText("Nombre")).toHaveValue("")
    expect(screen.queryByText("Recuperamos cambios que no guardaste.")).not.toBeInTheDocument()
  })
})
