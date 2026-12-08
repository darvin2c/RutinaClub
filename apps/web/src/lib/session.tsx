import { type QueryClient, queryOptions, useQuery, useQueryClient } from "@tanstack/react-query"
import { createContext, type ReactNode, useCallback, useContext, useLayoutEffect, useMemo, useState } from "react"
import { ApiError, api, setActiveOrgId } from "./api"
import type { Me, Membership, Org, Role } from "./api-types"
import { applyBrandColor } from "./brand"
import { isStaff } from "./permissions"

export const meQueryKey = ["me"] as const

/** Quién soy; null sin sesión. */
export const meQueryOptions = queryOptions({
  queryKey: meQueryKey,
  queryFn: async (): Promise<Me | null> => {
    try {
      return await api<Me>("/api/me", { org: false })
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return null
      throw e
    }
  },
  staleTime: 60_000,
})

export function useMe() {
  return useQuery(meQueryOptions)
}

const ORG_KEY = "easygym.org"

function readStoredOrg(): string | null {
  try {
    return localStorage.getItem(ORG_KEY)
  } catch {
    return null
  }
}
function storeOrg(id: string) {
  try {
    localStorage.setItem(ORG_KEY, id)
  } catch {
    // sin almacenamiento: se elige la primera
  }
}

/** Las organizaciones donde la persona es del equipo (el panel no es para clientes). */
export function staffMemberships(me: Me | null | undefined): Membership[] {
  return (me?.memberships ?? []).filter((m) => isStaff(m.role))
}

export function pickMembership(memberships: Membership[], preferred: string | null): Membership | null {
  return memberships.find((m) => m.org.id === preferred) ?? memberships[0] ?? null
}

type OrgContextValue = {
  me: Me
  org: Org
  role: Role
  memberships: Membership[]
  switchOrg: (orgId: string) => void
}

const OrgContext = createContext<OrgContextValue | null>(null)

export function OrgProvider({ me, children }: { me: Me; children: ReactNode }) {
  const queryClient = useQueryClient()
  const memberships = staffMemberships(me)
  const [preferred, setPreferred] = useState(readStoredOrg)
  const current = pickMembership(memberships, preferred)
  // Antes de que los hijos pidan datos: la cabecera X-Org-Id ya apunta a la organización activa.
  if (current) setActiveOrgId(current.org.id)

  useLayoutEffect(() => {
    applyBrandColor(current?.org.brand.color)
  }, [current?.org.brand.color])

  const switchOrg = useCallback(
    (orgId: string) => {
      storeOrg(orgId)
      setActiveOrgId(orgId)
      setPreferred(orgId)
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" })
    },
    [queryClient],
  )

  const value = useMemo(
    () => (current ? { me, org: current.org, role: current.role, memberships, switchOrg } : null),
    [me, current, memberships, switchOrg],
  )
  if (!value) return null
  return <OrgContext.Provider value={value}>{children}</OrgContext.Provider>
}

export function useOrg(): OrgContextValue {
  const ctx = useContext(OrgContext)
  if (!ctx) throw new Error("useOrg fuera de OrgProvider")
  return ctx
}

/** Para pruebas: un contexto sin pasar por la API. */
export const OrgContextForTests = OrgContext
export { storeOrg }

/** Vuelve a pedir `/api/me` ya (tras entrar, crear cuenta u organización, aceptar una invitación). */
export function refreshMe(queryClient: QueryClient) {
  return queryClient.fetchQuery({ ...meQueryOptions, staleTime: 0 })
}
