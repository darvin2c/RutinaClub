import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { InviteDialog } from "@/components/invite-dialog"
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
  it("invita a un profesional (entrenador por defecto) y muestra el enlace", async () => {
    const { user } = await renderWithOrg(<InviteDialog open onOpenChange={() => {}} />)
    await user.type(screen.getByLabelText("Correo"), "Nueva@Correo.pe")
    await user.click(screen.getByRole("button", { name: "Enviar invitación" }))
    const link = (await screen.findByLabelText("Enlace de la invitación")) as HTMLInputElement
    expect(link.value).toMatch(/\/invitacion\/inv_/)
    const inv = mock.ref.db.invitations.at(-1)
    expect(inv).toMatchObject({ email: "nueva@correo.pe", role: "trainer" })
  })

  it("desde el panel no se invitan clientes", async () => {
    await renderWithOrg(<InviteDialog open onOpenChange={() => {}} />)
    const roles = within(screen.getByLabelText("Rol"))
      .getAllByRole("option")
      .map((o) => o.textContent)
    expect(roles).toEqual(["Entrenador", "Nutricionista", "Administrador", "Dueño"])
  })
})
