import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router"
import { act, render } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactElement } from "react"
import { setActiveOrgId } from "@/lib/api"
import type { Me, Role } from "@/lib/api-types"
import { OrgContextForTests } from "@/lib/session"
import { orgOut } from "@/mocks/db"
import { mock } from "./setup"

/** Pinta con React Query y la organización demo activa, como `role`. */
export async function renderWithOrg(ui: ReactElement, { role = "owner" as Role, userId = "u_owner" } = {}) {
  const db = mock.ref.db
  const org = orgOut(db.orgs[0] as (typeof db.orgs)[number])
  const user = db.users.find((u) => u.id === userId) as (typeof db.users)[number]
  mock.ref.session.userId = userId
  setActiveOrgId(org.id)
  const me: Me = {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      image: user.image,
      emailVerified: true,
      platformRole: user.platformRole ?? null,
    },
    memberships: [{ org, role, clientStatus: null, disciplines: [] }],
    profileComplete: 0,
    clearance: null,
    pendingProfileQuestions: false,
  }
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const value = { me, org, role, memberships: me.memberships, switchOrg: () => {} }
  const router = createRouter({
    routeTree: createRootRoute({ component: () => ui }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  })
  await act(() => router.load())
  return {
    user: userEvent.setup(),
    queryClient,
    router,
    ...render(
      <QueryClientProvider client={queryClient}>
        <OrgContextForTests.Provider value={value}>
          <RouterProvider router={router} />
        </OrgContextForTests.Provider>
      </QueryClientProvider>,
    ),
  }
}
