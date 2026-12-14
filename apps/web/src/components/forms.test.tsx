import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { InviteDialog } from "@/components/invite-dialog"
import { TeamClients } from "@/components/team-clients"
import { SidebarProvider } from "@/components/ui/sidebar"
import { useTeam } from "@/lib/queries"
import { SettingsContent } from "@/routes/_app/ajustes"
import { MemberActions } from "@/routes/_app/equipo"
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

describe("Ajustes", () => {
  it("guarda el distrito y los interruptores de pedidos de cambio y del catálogo, apagados de fábrica", async () => {
    const { user } = await renderWithOrg(
      <SidebarProvider>
        <SettingsContent />
      </SidebarProvider>,
    )
    const swaps = screen.getByRole("switch", { name: /Reemplazos simples de equipo/ })
    const catalog = screen.getByRole("switch", { name: /Recibir clientes del catálogo/ })
    expect(swaps).not.toBeChecked()
    expect(screen.getByRole("button", { name: "Guardar" })).toBeDisabled()
    await user.click(swaps)
    await user.click(catalog)
    const district = screen.getByLabelText("Distrito")
    await user.clear(district)
    await user.type(district, "surco")
    await user.click(screen.getByRole("button", { name: "Guardar" }))
    // La demo trae el catálogo prendido: el clic lo apaga.
    await waitFor(() =>
      expect(mock.ref.db.orgs[0]).toMatchObject({
        autoApproveEquipmentSwaps: true,
        catalogEnabled: false,
        district: "Santiago de Surco",
      }),
    )
  })

  it("el espacio de un profesional no tiene el catálogo del gym", async () => {
    ;(mock.ref.db.orgs[0] as { kind: string }).kind = "trainer"
    await renderWithOrg(
      <SidebarProvider>
        <SettingsContent />
      </SidebarProvider>,
    )
    expect(screen.getByRole("switch", { name: /Reemplazos simples de equipo/ })).toBeInTheDocument()
    expect(screen.queryByRole("switch", { name: /Recibir clientes del catálogo/ })).toBeNull()
  })
})

describe("Asignar clientes (Equipo)", () => {
  function Harness() {
    const team = useTeam()
    return team.data ? <TeamClients team={team.data} /> : null
  }

  it("filtra los que no tienen nutricionista, asigna uno y sale del filtro; quitarlo lo deja sin asignar", async () => {
    const { user } = await renderWithOrg(<Harness />)
    await user.selectOptions(await screen.findByLabelText("Mostrar"), "missing:nutritionist")
    const select = (await screen.findAllByLabelText(/^Nutricionista de /))[0] as HTMLSelectElement
    const name = select.getAttribute("aria-label")?.replace("Nutricionista de ", "") as string
    const row = () =>
      mock.ref.db.members.find(
        (m) => m.role === "client" && mock.ref.db.users.find((u) => u.id === m.userId)?.name === name,
      )
    expect(row()?.nutritionistId).toBeNull()
    await user.selectOptions(select, "u_luis")
    await waitFor(() => expect(row()?.nutritionistId).toBe("u_luis"))
    await waitFor(() => expect(screen.queryByLabelText(`Nutricionista de ${name}`)).toBeNull())

    await user.selectOptions(screen.getByLabelText("Mostrar"), "all")
    const trainer = (await screen.findAllByLabelText(`Entrenador de ${name}`))[0] as HTMLSelectElement
    await user.selectOptions(trainer, "")
    await waitFor(() => expect(row()?.trainerId).toBeNull())
  })

  it("solo ofrece a quien puede atender esa parte", async () => {
    const { user } = await renderWithOrg(<Harness />)
    await user.selectOptions(await screen.findByLabelText("Mostrar"), "all")
    const trainer = (await screen.findAllByLabelText(/^Entrenador de /))[0] as HTMLSelectElement
    const values = [...trainer.options].map((o) => o.value)
    expect(values).toContain("u_diego")
    expect(values).not.toContain("u_luis")
  })
})

describe("Membresía y notas del cliente (Equipo)", () => {
  function Harness() {
    const team = useTeam()
    return team.data ? <TeamClients team={team.data} /> : null
  }
  const lucia = () => mock.ref.db.members.find((m) => m.userId === "u_lucia")

  it("pone hasta cuándo va su membresía y una nota del equipo; la lista lo muestra", async () => {
    const { user } = await renderWithOrg(<Harness />)
    await user.selectOptions(await screen.findByLabelText("Mostrar"), "all")
    const [edit] = await screen.findAllByRole("button", { name: /^Membresía y notas de Lucía/ })
    await user.click(edit as HTMLElement)
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByText(/Esto solo lo ve el equipo/)).toBeInTheDocument()
    const save = within(dialog).getByRole("button", { name: "Guardar" })
    expect(save).toBeDisabled()
    const notes = within(dialog).getByLabelText("Notas del equipo")
    await waitFor(() => expect(notes).toBeEnabled())
    await user.type(within(dialog).getByLabelText("Su membresía vence"), "2027-01-15")
    await user.type(notes, "Le cuesta madrugar")
    await user.click(save)
    await waitFor(() => expect(lucia()?.membershipEndsAt).toBe("2027-01-15"))
    expect(lucia()?.notes).toBe("Le cuesta madrugar")
    expect((await screen.findAllByText(/membresía hasta el 15 de enero de 2027/)).length).toBeGreaterThan(0)
  })

  it("quitar la fecha la deja sin aviso de vencimiento", async () => {
    ;(lucia() as { membershipEndsAt?: string | null }).membershipEndsAt = "2027-01-15"
    const { user } = await renderWithOrg(<Harness />)
    await user.selectOptions(await screen.findByLabelText("Mostrar"), "all")
    const [edit] = await screen.findAllByRole("button", { name: /^Membresía y notas de Lucía/ })
    await user.click(edit as HTMLElement)
    const dialog = await screen.findByRole("dialog")
    await user.click(within(dialog).getByRole("button", { name: "Quitar" }))
    await user.click(within(dialog).getByRole("button", { name: "Guardar" }))
    await waitFor(() => expect(lucia()?.membershipEndsAt).toBeNull())
  })
})

describe("Qué hace cada uno (Equipo)", () => {
  const member = (disciplines: ("training" | "nutrition")[]) => ({
    person: { id: "u_diego", name: "Diego Rojas", email: "diego@demo.pe", phone: null, image: null },
    role: "trainer" as const,
    clientsCount: 2,
    disciplines,
    title: null,
    catalog: null,
    lastActiveAt: null,
  })

  it("suma nutrición a quien entrena; la última no se puede quitar", async () => {
    const onDisciplines = vi.fn()
    const { user } = await renderWithOrg(
      <MemberActions
        member={member(["training"])}
        roleEditable
        onDisciplines={onDisciplines}
        onRole={vi.fn()}
        onRemove={vi.fn()}
      />,
    )
    await user.click(screen.getByRole("button", { name: "Acciones para Diego Rojas" }))
    expect(await screen.findByRole("menuitemcheckbox", { name: "Entrenamiento" })).toHaveAttribute(
      "aria-disabled",
      "true",
    )
    await user.click(screen.getByRole("menuitemcheckbox", { name: "Nutrición" }))
    expect(onDisciplines).toHaveBeenCalledWith(["training", "nutrition"])
  })

  it("al dueño (o a uno mismo) solo se le cambia qué hace, no el rol", async () => {
    const { user } = await renderWithOrg(
      <MemberActions
        member={member(["training", "nutrition"])}
        roleEditable={false}
        onDisciplines={vi.fn()}
        onRole={vi.fn()}
        onRemove={vi.fn()}
      />,
    )
    await user.click(screen.getByRole("button", { name: "Acciones para Diego Rojas" }))
    expect(await screen.findByRole("menuitemcheckbox", { name: "Nutrición" })).toBeInTheDocument()
    expect(screen.queryByText("Rol")).toBeNull()
    expect(screen.queryByText("Quitar del equipo")).toBeNull()
  })
})
