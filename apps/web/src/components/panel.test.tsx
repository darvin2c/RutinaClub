import { render, screen, waitFor, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { AccountUsersCard, breakdownText } from "@/components/account-users"
import { AppHome } from "@/components/app-home"
import { navItemsFor } from "@/components/app-sidebar"
import { SidebarProvider } from "@/components/ui/sidebar"
import { CatalogPill, staffInvitations } from "@/routes/_app/equipo"
import { extraBullets, professionalsToShow } from "@/routes/_app/index"
import { renderWithOrg } from "@/test/render"
import { mock } from "@/test/setup"

describe("menú del panel", () => {
  const labels = (items: { label: string }[]) => items.map((i) => i.label)
  it("el dueño de un gimnasio: Reportes y Equipo; abajo Marca y Ajustes", () => {
    const nav = navItemsFor("owner", "gym")
    expect(labels(nav.main)).toEqual(["Reportes", "Equipo"])
    expect(labels(nav.bottom)).toEqual(["Marca", "Ajustes"])
  })
  it("entrenador o nutricionista: solo Inicio (su trabajo está en la app)", () => {
    expect(labels(navItemsFor("trainer", "gym").main)).toEqual(["Inicio"])
    expect(navItemsFor("nutritionist", "gym").bottom).toEqual([])
  })
  it("el dueño de un espacio de profesional: Inicio, Marca y Ajustes", () => {
    const nav = navItemsFor("owner", "trainer")
    expect(labels(nav.main)).toEqual(["Inicio"])
    expect(labels(nav.bottom)).toEqual(["Marca", "Ajustes"])
  })
})

describe("Usuarios de tu cuenta", () => {
  it("muestra los conteos sin montos y la lista del mes carga por páginas", async () => {
    const { user, container } = await renderWithOrg(<AccountUsersCard />)
    expect(await screen.findByText("Activos hoy")).toBeInTheDocument()
    expect(screen.getByText(/^Usaron la app en /)).toBeInTheDocument()
    expect(screen.getByText("Invitados sin entrar")).toBeInTheDocument()
    expect(screen.getByText(/Pagas por cada usuario que usó la app en el mes/)).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/S\/|precio|monto|soles/i)

    await user.click(screen.getByRole("button", { name: "Ver usuarios del mes" }))
    const list = await screen.findByRole("list", { name: "Usuarios del mes" })
    expect(within(list).getAllByRole("listitem")).toHaveLength(50)
    expect(within(list).getAllByText("Catálogo").length).toBeGreaterThan(0)
    await user.click(screen.getByRole("button", { name: "Cargar más" }))
    const total = mock.ref.db.usage.length
    await waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength(total))
    expect(screen.queryByRole("button", { name: "Cargar más" })).not.toBeInTheDocument()
  })

  it("desglose en una línea", () => {
    expect(breakdownText({ activeAndUsed: 80, pausedAfterUse: 1, catalog: 3 })).toBe(
      "80 activos y con uso · 1 pausado después de usar · 3 del catálogo",
    )
  })
})

describe("inicio de quien no ve Reportes", () => {
  it("el entrenador ve que su trabajo está en la app, con Mi cuenta y sin usuarios de la cuenta", async () => {
    await renderWithOrg(
      <SidebarProvider>
        <AppHome />
      </SidebarProvider>,
      { role: "trainer", userId: "u_diego" },
    )
    expect(
      screen.getByRole("heading", { name: "Tu trabajo con clientes está en la app Rutina Club" }),
    ).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Mi cuenta" })).toHaveAttribute("href", "/cuenta")
    expect(screen.getByText("diego@demo.pe")).toBeInTheDocument()
    expect(screen.queryByText("Usuarios de tu cuenta")).not.toBeInTheDocument()
  })
})

describe("Equipo", () => {
  it("pastilla del catálogo", () => {
    const { container, rerender } = render(<CatalogPill catalog={{ visible: true, rating: 4.9 }} />)
    expect(container).toHaveTextContent("Visible · 4,9")
    rerender(<CatalogPill catalog={{ visible: false, rating: 4.2 }} />)
    expect(container).toHaveTextContent("Oculto")
    rerender(<CatalogPill catalog={null} />)
    expect(container).toHaveTextContent("—")
  })

  it("las invitaciones pendientes del panel son solo del equipo", () => {
    const base = { channel: "email" as const, name: null, phone: null, expiresAt: "", invitedBy: { id: "u", name: "" } }
    const list = staffInvitations([
      { ...base, id: "a", email: "a@x.pe", role: "client", status: "pending" },
      { ...base, id: "b", email: "b@x.pe", role: "trainer", status: "pending" },
      { ...base, id: "c", email: "c@x.pe", role: "nutritionist", status: "canceled" },
    ])
    expect(list.map((i) => i.id)).toEqual(["b"])
  })

  it("Por profesional: el dueño solo si tiene clientes o decisiones", () => {
    const row = (role: "owner" | "trainer", clients: number) => ({
      person: { id: role, name: role, image: null, email: "" },
      role,
      clients,
      compliance: null,
      proposals: { approved: 0, edited: 0, discarded: 0 },
      timeToApproveMedianMinutes: null,
      inactive7d: 0,
    })
    expect(professionalsToShow([row("owner", 0), row("trainer", 0)]).map((r) => r.role)).toEqual(["trainer"])
    expect(professionalsToShow([row("owner", 2)]).map((r) => r.role)).toEqual(["owner"])
  })
})

describe("extraBullets", () => {
  it("no repite en los puntos lo que ya dice el párrafo", () => {
    const text = "7 personas usaron la app este mes. Cumplimiento: 68 %. El equipo decidió 16 propuestas."
    expect(
      extraBullets(text, [
        "7 personas usaron la app este mes.",
        "Cumplimiento: 68 %",
        "2 clientes no entrenan hace 7 días.",
      ]),
    ).toEqual(["2 clientes no entrenan hace 7 días."])
  })
})
