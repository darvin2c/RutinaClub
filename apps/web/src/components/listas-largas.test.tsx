import { screen, waitFor } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { LoadMore } from "@/components/page"
import { useClients } from "@/lib/queries"
import { renderWithOrg } from "@/test/render"
import { mock } from "@/test/setup"

function ClientsHarness() {
  const clients = useClients("all", "")
  return (
    <div>
      <p>{`${clients.items.length} de ${clients.total} clientes`}</p>
      <LoadMore
        hasMore={!!clients.hasNextPage}
        loading={clients.isFetchingNextPage}
        onMore={() => clients.fetchNextPage()}
        label="Mostrar más clientes"
      />
    </div>
  )
}

describe("listas largas", () => {
  it("con 250 clientes carga de 100 en 100 hasta el final", async () => {
    const db = mock.ref.db
    const org = db.orgs[0]?.id as string
    for (let i = 0; i < 250; i++) {
      const id = `u_extra_${i}`
      db.users.push({ id, name: `Cliente ${i}`, email: `c${i}@demo.pe`, phone: null, image: null, password: "x" })
      db.members.push({
        orgId: org,
        userId: id,
        role: "client",
        clientStatus: "active",
        endsAt: null,
        membershipEndsAt: null,
        trainerId: null,
        nutritionistId: null,
        goal: null,
        heightCm: null,
        birthDate: null,
        sex: null,
        notes: null,
      })
    }
    const total = db.members.filter((m) => m.orgId === org && m.role === "client").length
    const { user } = await renderWithOrg(<ClientsHarness />)
    expect(await screen.findByText(`100 de ${total} clientes`)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Mostrar más clientes" }))
    expect(await screen.findByText(`200 de ${total} clientes`)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Mostrar más clientes" }))
    expect(await screen.findByText(`${total} de ${total} clientes`)).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole("button", { name: "Mostrar más clientes" })).toBeNull())
  })
})
