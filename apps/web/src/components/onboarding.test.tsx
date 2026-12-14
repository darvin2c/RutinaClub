import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router"
import { act, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import { brandReady, FirstSteps, firstSteps, isFreshOrg } from "@/components/first-steps"
import { districtSuggestions, recognizedDistrict } from "@/components/onboarding/district-input"
import { rowProblems } from "@/components/onboarding/team-invites"
import type { BillingSummary, Invitation, Org, TeamMember } from "@/lib/api-types"
import { DEFAULT_BRAND_COLOR } from "@/lib/brand"
import { orgOut } from "@/mocks/db"
import { createdMembership, wizardScreen } from "@/routes/crear-organizacion"
import { routeTree } from "@/routeTree.gen"
import { renderWithOrg } from "@/test/render"
import { mock } from "@/test/setup"

const NO_MONEY = /S\/|precio|monto|soles/i

describe("distrito", () => {
  it("sugiere distritos de Lima sin importar tildes ni alias", () => {
    expect(districtSuggestions("mira")).toEqual(["Miraflores", "San Juan de Miraflores"])
    expect(districtSuggestions("jesus")).toEqual(["Jesús María"])
    expect(districtSuggestions("surco")[0]).toBe("Santiago de Surco")
    expect(districtSuggestions("sjl")).toEqual(["San Juan de Lurigancho"])
    expect(districtSuggestions("san").length).toBe(6)
    expect(districtSuggestions("")).toEqual([])
  })
  it("reconoce el nombre o lo deja tal cual", () => {
    expect(recognizedDistrict("surco")).toBe("Santiago de Surco")
    expect(recognizedDistrict("  Jesús maría ")).toBe("Jesús María")
    expect(recognizedDistrict("Arequipa")).toBeNull()
  })
})

describe("invitar en el alta", () => {
  it("valida las filas: vacía, correo, repetido y ya invitado", () => {
    expect(rowProblems([{ email: "" }], [])).toEqual(["Escribe al menos un correo."])
    expect(rowProblems([{ email: "ana@x.pe" }, { email: "" }], [])).toEqual([null, null])
    expect(rowProblems([{ email: "ana" }], [])).toEqual(["Escribe un correo válido."])
    expect(rowProblems([{ email: "ana@x.pe" }, { email: "ANA@x.pe " }], [])).toEqual([
      null,
      "Este correo ya está en la lista.",
    ])
    expect(rowProblems([{ email: "luis@x.pe" }], ["Luis@x.pe"])).toEqual(["Ya le enviaste una invitación."])
  })
})

describe("pasos del alta", () => {
  const org = orgOut(mock.ref.db.orgs[0] as (typeof mock.ref.db.orgs)[number])
  const gym = { org, role: "owner" as const, clientStatus: null, disciplines: [] }
  const me = {
    user: { id: "u", name: "Ana", email: "a@x.pe", phone: null, image: null, emailVerified: true, platformRole: null },
    memberships: [gym],
    profileComplete: 0,
    clearance: null,
    pendingProfileQuestions: false,
  }
  it("sin organización creada: el camino o los datos; nunca la marca", () => {
    expect(wizardScreen({}, null)).toBe("camino")
    expect(wizardScreen({ tipo: "gym" }, null)).toBe("datos")
    expect(wizardScreen({ paso: 3, tipo: "gym" }, null)).toBe("datos")
  })
  it("con la organización creada: datos (para corregir), marca y equipo; el profesional no tiene equipo", () => {
    expect(wizardScreen({ paso: 1, org: org.id }, gym)).toBe("datos")
    expect(wizardScreen({ paso: 2, org: org.id }, gym)).toBe("marca")
    expect(wizardScreen({ paso: 3, org: org.id }, gym)).toBe("equipo")
    const pro = { ...gym, org: { ...org, kind: "trainer" as const } }
    expect(wizardScreen({ paso: 3, org: org.id }, pro)).toBe("marca")
  })
  it("solo vale una organización de la que es dueña", () => {
    expect(createdMembership(me, org.id)).toBe(gym)
    expect(createdMembership(me, "otra")).toBeNull()
    expect(createdMembership({ ...me, memberships: [{ ...gym, role: "trainer" as const }] }, org.id)).toBeNull()
  })
})

// ── Reportes de una organización nueva ─────────────────────────────────────

const billing = (over: Partial<BillingSummary> = {}): BillingSummary => ({
  month: "2026-12",
  closesOn: "2026-12-31",
  activeToday: 0,
  joinedThisMonth: 0,
  fromCatalogThisMonth: 0,
  billable: 0,
  breakdown: { activeAndUsed: 0, pausedAfterUse: 0, catalog: 0 },
  pendingInvitations: 0,
  history: [],
  ...over,
})
const member = (id: string, name: string, role: TeamMember["role"], clientsCount = 0): TeamMember => ({
  person: { id, name, email: `${id}@x.pe`, phone: null, image: null },
  role,
  title: null,
  clientsCount,
  disciplines: [],
  catalog: null,
  lastActiveAt: null,
})
const invitation = (email: string, role: Invitation["role"] = "trainer"): Invitation => ({
  id: email,
  email,
  channel: "email",
  name: null,
  phone: null,
  role,
  status: "pending",
  expiresAt: "2026-12-18T00:00:00Z",
  invitedBy: { id: "u", name: "Ana" },
})

describe("organización nueva", () => {
  const owner = member("u", "Ana Dueña", "owner")
  it("es nueva si nadie tiene clientes y nadie usó la app, en ningún mes", () => {
    expect(isFreshOrg([owner], billing())).toBe(true)
    expect(isFreshOrg([owner, member("d", "Diego", "trainer")], billing())).toBe(true)
    expect(isFreshOrg([owner, member("d", "Diego", "trainer", 2)], billing())).toBe(false)
    expect(isFreshOrg([owner], billing({ billable: 1 }))).toBe(false)
    expect(isFreshOrg([owner], billing({ history: [{ month: "2026-06", billable: 4, definition: "uso" }] }))).toBe(
      false,
    )
  })

  it("los primeros pasos reflejan lo que pasó", () => {
    const org = orgOut(mock.ref.db.orgs[0] as (typeof mock.ref.db.orgs)[number])
    const fresh: Org = { ...org, brand: { ...org.brand, color: DEFAULT_BRAND_COLOR, logoUrl: null } }
    expect(brandReady(fresh)).toBe(false)
    let steps = firstSteps(fresh, [owner], [])
    expect(steps.map((s) => s.done)).toEqual([true, false, false, false, false])

    const blue: Org = { ...fresh, brand: { ...fresh.brand, color: "#2563eb" } }
    steps = firstSteps(blue, [owner], [invitation("luis@x.pe"), invitation("vale@x.pe", "nutritionist")])
    expect(steps.map((s) => s.done)).toEqual([true, true, true, false, false])
    expect(steps[2]?.text).toBe("Invitaste a 2 profesionales.")
    expect(steps[3]?.text).toBe("Esperando que acepten: luis@x.pe, vale@x.pe.")

    steps = firstSteps(blue, [owner, member("l", "Luis Pérez", "trainer")], [invitation("vale@x.pe")])
    expect(steps.map((s) => s.done)).toEqual([true, true, true, true, false])
    expect(steps[3]?.text).toBe("Luis ya está en tu equipo. Falta 1.")
  })

  it("se ve la lista con su avance y las acciones, sin montos", async () => {
    ;(mock.ref.db.orgs[0] as (typeof mock.ref.db.orgs)[number]).brandColor = "#2563eb"
    const { container } = await renderWithOrg(
      <FirstSteps team={[member("u_owner", "Martín", "owner")]} invitations={[invitation("luis@x.pe")]} />,
    )
    expect(screen.getByRole("heading", { name: "Primeros pasos" })).toBeInTheDocument()
    expect(screen.getByRole("progressbar", { name: "Primeros pasos listos" })).toHaveAttribute("aria-valuenow", "3")
    expect(screen.getByText("3 de 5 listos")).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Listo: Invita a tus profesionales" })).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Pendiente: Tus profesionales se unen" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Ver Equipo" })).toHaveAttribute("href", "/equipo")
    expect(screen.getByRole("button", { name: "Invitar a otra persona" })).toBeInTheDocument()
    expect(screen.getByText(/Los reportes aparecen cuando tus clientes/)).toBeInTheDocument()
    expect(container.textContent).not.toMatch(NO_MONEY)
  })
})

// ── El alta completa, con las rutas de verdad ──────────────────────────────

async function renderApp(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const router = createRouter({
    routeTree,
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [path] }),
  })
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  await act(() => router.load())
  return { router, user: userEvent.setup() }
}

function newUser(id: string, name: string) {
  mock.ref.db.users.push({ id, name, email: `${id}@demo.pe`, phone: null, image: null, password: "demo1234" })
  mock.ref.session.userId = id
}

describe("alta de la organización", () => {
  // El flujo más largo de la suite (unos 2 s aquí): con margen para los runners lentos de la CI.
  it("gym: datos, marca y equipo; termina en Reportes con los primeros pasos", { timeout: 20_000 }, async () => {
    newUser("u_nueva", "Lucía Nueva")
    const { router, user } = await renderApp("/crear-organizacion")
    expect(await screen.findByRole("heading", { level: 1, name: "¿Cómo trabajas?" })).toBeInTheDocument()
    await user.click(screen.getByRole("link", { name: /Tengo un gym/ }))

    expect(await screen.findByRole("heading", { level: 1, name: "Cuéntanos de tu gym" })).toBeInTheDocument()
    expect(router.state.location.search).toMatchObject({ paso: 1, tipo: "gym" })
    // Sin datos no avanza.
    await user.click(screen.getByRole("button", { name: /Crear mi gym/ }))
    expect(await screen.findByText("Escribe el nombre de tu gym.")).toBeInTheDocument()

    await user.type(screen.getByLabelText("Nombre del gym"), "Gym Lucía")
    await user.type(screen.getByRole("combobox", { name: "Distrito" }), "surco")
    await user.click(await screen.findByRole("option", { name: /Santiago de Surco/ }))
    expect(screen.getByRole("combobox", { name: "Distrito" })).toHaveValue("Santiago de Surco")
    await user.click(screen.getByRole("button", { name: /Crear mi gym/ }))

    expect(await screen.findByRole("heading", { level: 1, name: "Ponle tu marca" })).toBeInTheDocument()
    const org = mock.ref.db.orgs.at(-1) as (typeof mock.ref.db.orgs)[number]
    expect(org).toMatchObject({ name: "Gym Lucía", kind: "gym", district: "Santiago de Surco" })
    expect(router.state.location.search).toMatchObject({ paso: 2, org: org.id })
    expect(router.state.location.search).not.toHaveProperty("equipo")
    await user.click(screen.getByRole("button", { name: "Azul" }))
    await user.click(screen.getByRole("button", { name: /Guardar y seguir/ }))

    expect(await screen.findByRole("heading", { level: 1, name: "Invita a tu equipo" })).toBeInTheDocument()
    expect(org.brandColor).toBe("#2563eb")
    await user.type(screen.getByLabelText("Correo de la persona 1"), "diego@gym.pe")
    // Arranca con una fila; la segunda se agrega.
    expect(screen.queryByLabelText("Correo de la persona 2")).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Agregar otra persona" }))
    await user.type(screen.getByLabelText("Correo de la persona 2"), "diego@gym.pe")
    await user.click(screen.getByRole("button", { name: /Enviar invitaciones/ }))
    expect(await screen.findByText("Este correo ya está en la lista.")).toBeInTheDocument()
    await user.clear(screen.getByLabelText("Correo de la persona 2"))
    await user.type(screen.getByLabelText("Correo de la persona 2"), "vale@gym.pe")
    await user.click(within(screen.getByRole("group", { name: "Rol de la persona 2" })).getByText("Nutricionista"))
    await user.click(screen.getByRole("button", { name: /Enviar invitaciones/ }))
    const sent = await screen.findByRole("list", { name: "Invitaciones enviadas" })
    await waitFor(() => expect(within(sent).getAllByRole("listitem")).toHaveLength(2))
    expect(within(sent).getByText("vale@gym.pe")).toBeInTheDocument()
    expect(within(sent).getByText(/Nutricionista/)).toBeInTheDocument()
    expect(within(sent).getAllByRole("button", { name: /Copiar el enlace/ })).toHaveLength(2)

    await user.click(screen.getByRole("button", { name: /Ir a mis reportes/ }))
    expect(await screen.findByRole("heading", { level: 1, name: "Reportes" })).toBeInTheDocument()
    expect(await screen.findByRole("heading", { name: "Primeros pasos" })).toBeInTheDocument()
    expect(screen.getByText("3 de 5 listos")).toBeInTheDocument()
    expect(screen.getByText("Esperando que acepten: diego@gym.pe, vale@gym.pe.")).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(NO_MONEY)
  })

  it("volver a los datos corrige la organización, no crea otra", async () => {
    newUser("u_vuelve", "Rosa Vuelve")
    const { user } = await renderApp("/crear-organizacion?paso=1&tipo=gym")
    await user.type(await screen.findByLabelText("Nombre del gym"), "Gym Rosa")
    await user.type(screen.getByRole("combobox", { name: "Distrito" }), "Arequipa")
    await user.click(screen.getByRole("button", { name: /Crear mi gym/ }))
    await screen.findByRole("heading", { level: 1, name: "Ponle tu marca" })
    const count = mock.ref.db.orgs.length
    expect(mock.ref.db.orgs.at(-1)?.district).toBe("Arequipa")

    await user.click(screen.getByRole("link", { name: "Atrás" }))
    expect(await screen.findByRole("heading", { level: 1, name: "Los datos de tu gym" })).toBeInTheDocument()
    const name = screen.getByLabelText("Nombre del gym")
    expect(name).toHaveValue("Gym Rosa")
    await user.clear(name)
    await user.type(name, "Gym Rosa Sur")
    await user.click(screen.getByRole("button", { name: /Guardar y seguir/ }))
    await screen.findByRole("heading", { level: 1, name: "Ponle tu marca" })
    expect(mock.ref.db.orgs).toHaveLength(count)
    expect(mock.ref.db.orgs.at(-1)?.name).toBe("Gym Rosa Sur")
  })

  it("profesional independiente: dos pasos y termina en su inicio", async () => {
    newUser("u_pro", "Karla Pro")
    const { user } = await renderApp("/crear-organizacion?paso=1&tipo=profesional")
    expect(await screen.findByRole("heading", { level: 1, name: "Tu espacio de trabajo" })).toBeInTheDocument()
    expect(screen.getAllByText("Paso 1 de 2").length).toBeGreaterThan(0)
    await user.type(screen.getByLabelText("Nombre de tu espacio"), "Coach Karla")
    await user.click(screen.getByRole("button", { name: /Crear mi espacio/ }))
    expect(await screen.findByText("Elige al menos una.")).toBeInTheDocument()
    await user.click(screen.getByRole("checkbox", { name: /Nutrición/ }))
    await user.click(screen.getByRole("button", { name: /Crear mi espacio/ }))

    expect(await screen.findByRole("heading", { level: 1, name: "Ponle tu marca" })).toBeInTheDocument()
    expect(mock.ref.db.orgs.at(-1)).toMatchObject({ name: "Coach Karla", kind: "trainer" })
    await user.click(screen.getByRole("button", { name: "Omitir por ahora" }))
    expect(await screen.findByRole("heading", { level: 1, name: "Hola, Karla" })).toBeInTheDocument()
    expect(screen.getByText(/desde ahí invitas a tus clientes/)).toBeInTheDocument()
  })

  it("quien no tiene organización puede salir o eliminar su cuenta", async () => {
    newUser("u_sola", "Sola Cuenta")
    await renderApp("/crear-organizacion")
    expect(await screen.findByRole("button", { name: "Cerrar sesión" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Eliminar mi cuenta" })).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "Volver al panel" })).not.toBeInTheDocument()
  })

  it("un cliente que entra al panel: le dice que lo suyo está en la app y puede crear su espacio", async () => {
    mock.ref.session.userId = "u_lucia"
    const { router } = await renderApp("/")
    expect(await screen.findByRole("heading", { level: 1, name: "¿Cómo trabajas?" })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe("/crear-organizacion")
    expect(screen.getByText(/Tu cuenta es de cliente: tu rutina y tu dieta están en la app\./)).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Tengo un gym/ })).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "Volver al panel" })).not.toBeInTheDocument()
  })

  it("quien ya tiene organización vuelve al panel", async () => {
    await renderApp("/crear-organizacion")
    expect(await screen.findByRole("heading", { level: 1, name: "Crea otra organización" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Volver al panel" })).toHaveAttribute("href", "/")
    expect(screen.queryByRole("button", { name: "Eliminar mi cuenta" })).not.toBeInTheDocument()
  })
})
