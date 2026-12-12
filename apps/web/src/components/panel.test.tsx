import { render, screen, waitFor, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { AccountUsersCard, breakdownText } from "@/components/account-users"
import { AppHome } from "@/components/app-home"
import { navItemsFor } from "@/components/app-sidebar"
import { SidebarProvider } from "@/components/ui/sidebar"
import { minutesDelta, pointsDelta, usersDelta } from "@/lib/report-format"
import { CatalogPill, staffInvitations } from "@/routes/_app/equipo"
import { DeltaPill, extraBullets, Highlight, professionalsToShow, WeeklyChart } from "@/routes/_app/index"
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
    expect(screen.getByText("Es lo que se cobra este mes")).toBeInTheDocument()
    expect(screen.getByText(/Cuenta quien abrió la app al menos un día del mes/)).toBeInTheDocument()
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
      title: null,
      clients,
      compliance: null,
      dietCompliance: null,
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

describe("píldora de variación", () => {
  it("sube en verde, baja en rojo, y en tiempo hasta aprobar bajar es verde", () => {
    const { container, rerender } = render(<DeltaPill delta={usersDelta(7)} />)
    const pill = () => container.firstElementChild as HTMLElement
    expect(pill()).toHaveTextContent("Subió 7")
    expect(pill()).toHaveAttribute("data-tone", "good")
    expect(pill()).toHaveAttribute("data-direction", "up")
    rerender(<DeltaPill delta={pointsDelta(-15) as NonNullable<ReturnType<typeof pointsDelta>>} />)
    expect(pill()).toHaveTextContent("Bajó 15 puntos")
    expect(pill()).toHaveAttribute("data-tone", "bad")
    rerender(<DeltaPill delta={minutesDelta(-25) as NonNullable<ReturnType<typeof minutesDelta>>} />)
    expect(pill()).toHaveTextContent("Bajó 25 min")
    expect(pill()).toHaveAttribute("data-tone", "good")
    expect(pill()).toHaveAttribute("data-direction", "down")
    rerender(<DeltaPill delta={usersDelta(0)} />)
    expect(pill()).toHaveTextContent("igual")
    expect(pill()).toHaveAttribute("data-tone", "neutral")
  })
})

describe("destacados del resumen", () => {
  const face = (id: string, name: string) => ({ id, name, image: null })
  const ago = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()

  it("el que tarda en aprobar enlaza a Equipo con esa persona", async () => {
    await renderWithOrg(
      <ul>
        <Highlight
          h={{
            kind: "slow_approval",
            text: "Valeria tarda 5 h en aprobar sus propuestas.",
            professional: face("u_val", "Valeria Torres"),
            medianMinutes: 300,
          }}
        />
      </ul>,
    )
    const link = screen.getByRole("link", { name: /Valeria tarda 5 h/ })
    expect(link).toHaveAttribute("href", "/equipo?persona=u_val")
    expect(link).toHaveTextContent("Ver a Valeria en Equipo")
  })

  it("clientes sin entrenar: quiénes, con quién, hace cuánto; 3 a la vista y «Ver todos»", async () => {
    const { user } = await renderWithOrg(
      <ul>
        <Highlight
          h={{
            kind: "idle_clients",
            text: "4 clientes llevan más de 7 días sin entrenar.",
            clients: [
              { client: face("c1", "Jorge Vásquez"), professional: face("p1", "Diego Ramos"), lastWorkoutAt: ago(10) },
              { client: face("c2", "Lucía Paz"), professional: null, lastWorkoutAt: null },
              { client: face("c3", "Marco Ríos"), professional: face("p1", "Diego Ramos"), lastWorkoutAt: ago(8) },
              { client: face("c4", "Rosa Díaz"), professional: face("p2", "Karla Mendoza"), lastWorkoutAt: ago(9) },
            ],
          }}
        />
      </ul>,
    )
    const list = screen.getByRole("list", { name: "Clientes sin entrenar" })
    expect(within(list).getAllByRole("listitem")).toHaveLength(3)
    const jorge = within(list).getAllByRole("listitem")[0] as HTMLElement
    expect(jorge).toHaveTextContent("Jorge Vásquez · con Diego")
    expect(jorge).toHaveTextContent("Último entrenamiento hace 10 días")
    expect(within(list).getAllByRole("listitem")[1]).toHaveTextContent("Sin entrenar aún")
    expect(within(list).getAllByRole("listitem")[1]).not.toHaveTextContent("con")
    expect(screen.queryByRole("link")).not.toBeInTheDocument()

    const more = screen.getByRole("button", { name: "Ver todos (4)" })
    expect(more).toHaveAttribute("aria-expanded", "false")
    await user.click(more)
    expect(within(list).getAllByRole("listitem")).toHaveLength(4)
    expect(screen.getByRole("button", { name: "Ver menos" })).toHaveAttribute("aria-expanded", "true")
  })
})

describe("cumplimiento por semana", () => {
  const weeks = [
    { weekStart: "2026-11-23", pct: null, done: 0, planned: 0 },
    { weekStart: "2026-11-30", pct: 80, done: 16, planned: 20 },
    { weekStart: "2026-12-07", pct: 74, done: 12, planned: 16.4 },
  ]

  it("cada barra dice hechas de planeadas; la semana sin dato es una barra fantasma con «—»", async () => {
    const { user } = await renderWithOrg(<WeeklyChart weeks={weeks} />)
    const bars = within(screen.getByRole("list", { name: "Cumplimiento por semana" })).getAllByRole("button")
    expect(bars).toHaveLength(3)
    expect(bars[0]).toHaveAccessibleName("Semana del 23 nov · sin sesiones planeadas")
    expect(bars[0]).toHaveTextContent("—")
    expect(bars[2]).toHaveAccessibleName("Semana del 7 dic · 12 de 16 sesiones · 74 % (la última)")
    expect(bars[2]).toHaveAttribute("data-current")
    // El promedio cuenta solo las semanas con dato: (80 + 74) / 2.
    expect(screen.getByText("Promedio de las semanas con dato: 77 %")).toBeInTheDocument()

    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
    await user.hover(bars[1] as HTMLElement)
    expect(screen.getByRole("tooltip")).toHaveTextContent("Semana del 30 nov16 de 20 sesiones · 80 %")
    await user.unhover(bars[1] as HTMLElement)
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
    // Con el teclado: el foco lo abre, Escape lo cierra.
    await user.tab()
    expect(screen.getByRole("tooltip")).toHaveTextContent("sin sesiones planeadas")
    await user.keyboard("{Escape}")
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
  })
})
