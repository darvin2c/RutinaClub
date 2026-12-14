import type { AdminReview, ReviewDecision } from "@easygym/shared/api-ia-types"
import {
  keepPreviousData,
  type QueryClient,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { api, apiPage } from "./api"
import type {
  BillingSummary,
  BillingUser,
  ClientDetail,
  ClientPatch,
  ClientRow,
  ClientsQuery,
  Discipline,
  Invitation,
  Me,
  MePatch,
  Org,
  OrgPatch,
  Person,
  ReportsOverview,
  ReportsProfessional,
  Role,
  TeamMember,
} from "./api-types"
import type { Period } from "./report-format"
import { meQueryKey } from "./session"

// Claves: el primer elemento nombra el recurso; al cambiar de organización se borra todo menos "me".
export const qk = {
  team: ["team"] as const,
  invitations: ["invitations"] as const,
  reports: (period: Period, from: string | undefined) => ["reports", "overview", period, from ?? ""] as const,
  reportsPros: (period: Period, from: string | undefined) => ["reports", "professionals", period, from ?? ""] as const,
  billing: ["billing", "summary"] as const,
  billingUsers: ["billing", "users"] as const,
  clients: (filter: ClientsQuery) => ["clients", filter] as const,
  client: (userId: string) => ["clients", "detail", userId] as const,
}

// ---------- Organización ----------

export function useUpdateOrg() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (patch: OrgPatch) => api<Org>("/api/orgs/current", { method: "PATCH", body: patch }),
    onSuccess: () => qc.invalidateQueries({ queryKey: meQueryKey }),
  })
}

export function useUploadLogo() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData()
      form.append("file", file)
      return api<Org>("/api/orgs/current/logo", { method: "POST", body: form })
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: meQueryKey }),
  })
}

export function useDeleteLogo() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api<Org>("/api/orgs/current/logo", { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: meQueryKey }),
  })
}

/** El dueño pasa la organización a alguien del equipo; queda como administrador. */
export function useTransferOrg() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (userId: string) =>
      api<{ ok: true }>("/api/orgs/current/transfer", { method: "POST", body: { userId } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: meQueryKey })
      qc.invalidateQueries({ queryKey: qk.team })
    },
  })
}

/** El dueño elimina la organización escribiendo su nombre exacto. */
export function useDeleteOrg() {
  return useMutation({
    mutationFn: (confirmName: string) => api<void>("/api/orgs/current", { method: "DELETE", body: { confirmName } }),
  })
}

// ---------- Mi cuenta ----------

export function useUpdateMe() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (patch: MePatch) => api<Person>("/api/me", { method: "PATCH", body: patch, org: false }),
    onSuccess: () => qc.invalidateQueries({ queryKey: meQueryKey }),
  })
}

/**
 * Foto de perfil (`PUT`/`DELETE /api/me/photo`). Tu cara también va en el equipo, los hilos, los mensajes y los
 * avisos que ya están en caché: al cambiarla se vuelve a pedir todo.
 */
function usePhotoMutation<V>(mutationFn: (v: V) => Promise<Person>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: (person) => {
      qc.setQueryData<Me>(meQueryKey, (old) => (old ? { ...old, user: { ...old.user, image: person.image } } : old))
      qc.invalidateQueries()
    },
  })
}

export const useUploadMyPhoto = () =>
  usePhotoMutation((file: File) => {
    const form = new FormData()
    form.append("file", file)
    return api<Person>("/api/me/photo", { method: "PUT", body: form, org: false })
  })

export const useDeleteMyPhoto = () =>
  usePhotoMutation(() => api<Person>("/api/me/photo", { method: "DELETE", org: false }))

// ---------- Equipo e invitaciones ----------

export const useTeam = () => useQuery({ queryKey: qk.team, queryFn: () => api<TeamMember[]>("/api/team") })
export const useInvitations = (enabled = true) =>
  useQuery({ queryKey: qk.invitations, queryFn: () => api<Invitation[]>("/api/invitations"), enabled })

export function useInvite() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: { email: string; role: Role }) =>
      api<{ invitation: Invitation; link: string | null }>("/api/invitations", { method: "POST", body: input }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.invitations })
    },
  })
}

export function useCancelInvitation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api<void>(`/api/invitations/${id}`, { method: "DELETE" }),
    ...optimistic<Invitation[], string>(qc, qk.invitations, (list, id) => list.filter((i) => i.id !== id)),
  })
}

/** Reenviar: 7 días más (y otro enlace si fue por enlace). */
export function useResendInvitation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) =>
      api<{ invitation: Invitation; link: string | null }>(`/api/invitations/${id}/resend`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.invitations }),
  })
}

export function useChangeRole() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: Role }) =>
      api<unknown>(`/api/team/${userId}`, { method: "PATCH", body: { role } }),
    ...optimistic<TeamMember[], { userId: string; role: Role }>(qc, qk.team, (list, v) =>
      list.map((m) => (m.person.id === v.userId ? { ...m, role: v.role } : m)),
    ),
  })
}

/** Qué hace en el equipo: entrenamiento, nutrición o las dos (el catálogo muestra su perfil con esto). */
export function useChangeDisciplines() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ userId, disciplines }: { userId: string; disciplines: Discipline[] }) =>
      api<unknown>(`/api/team/${userId}`, { method: "PATCH", body: { disciplines } }),
    ...optimistic<TeamMember[], { userId: string; disciplines: Discipline[] }>(qc, qk.team, (list, v) =>
      list.map((m) => (m.person.id === v.userId ? { ...m, disciplines: v.disciplines } : m)),
    ),
  })
}

export function useRemoveMember() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (userId: string) => api<void>(`/api/team/${userId}`, { method: "DELETE" }),
    ...optimistic<TeamMember[], string>(qc, qk.team, (list, id) => list.filter((m) => m.person.id !== id), [
      ["reports"],
    ]),
  })
}

// ---------- Clientes: quién los atiende (§12) ----------

/** Los clientes activos de la organización con su entrenador y su nutricionista, en páginas de 50. */
export const useClients = (filter: ClientsQuery) =>
  useInfiniteQuery({
    queryKey: qk.clients(filter),
    queryFn: ({ pageParam }) =>
      apiPage<ClientRow>("/api/clients", {
        query: { status: "active", ...filter, q: filter.q || undefined, limit: 50, cursor: pageParam },
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  })

/** Asigna o quita al entrenador o al nutricionista de un cliente; refresca la lista, el equipo y Reportes. */
export function useAssignClient() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ userId, patch }: { userId: string; patch: Pick<ClientPatch, "trainerId" | "nutritionistId"> }) =>
      api<ClientRow>(`/api/clients/${userId}`, { method: "PATCH", body: patch }),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["clients"] })
      qc.invalidateQueries({ queryKey: qk.team })
      qc.invalidateQueries({ queryKey: ["reports"] })
    },
  })
}

/** Un cliente con sus notas del equipo (las que el cliente no ve). */
export const useClientDetail = (userId: string, enabled = true) =>
  useQuery({
    queryKey: qk.client(userId),
    queryFn: () => api<ClientDetail>(`/api/clients/${userId}`),
    enabled,
  })

/** El vencimiento de su membresía y las notas del equipo. */
export function useUpdateClient() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ userId, patch }: { userId: string; patch: Pick<ClientPatch, "membershipEndsAt" | "notes"> }) =>
      api<ClientRow>(`/api/clients/${userId}`, { method: "PATCH", body: patch }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["clients"] }),
  })
}

// ---------- Reportes (§12.1) ----------

export const useReportsOverview = (period: Period, from: string | undefined, enabled = true) =>
  useQuery({
    queryKey: qk.reports(period, from),
    queryFn: () => api<ReportsOverview>("/api/reports/overview", { query: { period, from } }),
    placeholderData: keepPreviousData,
    enabled,
  })

export const useReportsProfessionals = (period: Period, from: string | undefined, enabled = true) =>
  useQuery({
    queryKey: qk.reportsPros(period, from),
    queryFn: () => api<ReportsProfessional[]>("/api/reports/professionals", { query: { period, from } }),
    placeholderData: keepPreviousData,
    enabled,
  })

// ---------- Usuarios de la cuenta (§10.2) ----------

export const useBillingSummary = (enabled = true) =>
  useQuery({ queryKey: qk.billing, queryFn: () => api<BillingSummary>("/api/billing/summary"), enabled })

/** Quiénes usaron la app en el mes, por orden de primer uso (`X-Next-Cursor`). */
export const useBillingUsers = (enabled = true) =>
  useInfiniteQuery({
    queryKey: qk.billingUsers,
    queryFn: ({ pageParam }) => apiPage<BillingUser>("/api/billing/users", { query: { limit: 50, cursor: pageParam } }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
  })

/**
 * Cambio optimista sobre una lista en caché: se ve al instante, vuelve atrás si falla
 * y al final se pide de nuevo lo real (y las consultas relacionadas).
 */
function optimistic<T, V>(
  qc: QueryClient,
  key: readonly unknown[],
  apply: (data: T, vars: V) => T,
  related: (readonly unknown[])[] = [],
) {
  return {
    onMutate: async (vars: V) => {
      await qc.cancelQueries({ queryKey: key })
      const before = qc.getQueryData<T>(key)
      if (before !== undefined) qc.setQueryData<T>(key, apply(before, vars))
      return { before }
    },
    onError: (_e: unknown, _v: V, ctx: { before: T | undefined } | undefined) => {
      if (ctx?.before !== undefined) qc.setQueryData(key, ctx.before)
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: key })
      for (const k of related) qc.invalidateQueries({ queryKey: k })
    },
  }
}

// ─── Revisión de reseñas (equipo de Rutina Club, `platformRole = "staff"`) ──────────────────────

export type ReviewQueue = "held" | "published" | "removed"

/** Reseñas del catálogo por estado; las retenidas primero las que esperan a una persona. Sin organización. */
export const useAdminReviews = (status: ReviewQueue) =>
  useInfiniteQuery({
    queryKey: ["admin", "reviews", status] as const,
    queryFn: ({ pageParam }) =>
      apiPage<AdminReview>("/api/admin/reviews", { org: false, query: { status, limit: 30, cursor: pageParam } }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  })

/** Publica o quita una reseña con el porqué; refresca las tres colas. */
export function useDecideReview() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...input }: ReviewDecision & { id: string }) =>
      api(`/api/admin/reviews/${id}/decide`, { method: "POST", org: false, body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "reviews"] }),
  })
}
