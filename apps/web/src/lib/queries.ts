import {
  type InfiniteData,
  keepPreviousData,
  type QueryClient,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { api, apiPage, type Page } from "./api"
import type {
  ChatMessage,
  Checkin,
  ClientDetail,
  ClientFilter,
  ClientPatch,
  ClientRow,
  Dashboard,
  Diet,
  DietInput,
  ExchangeGroup,
  Exercise,
  ExerciseInput,
  Food,
  FoodInput,
  FoodLogDay,
  Invitation,
  Me,
  MePatch,
  Org,
  OrgPatch,
  Person,
  Progress,
  Role,
  Routine,
  RoutineInput,
  TeamMember,
  Thread,
  UsageMonth,
  Workout,
} from "./api-types"
import { meQueryKey } from "./session"

// Claves: el primer elemento nombra el recurso; al cambiar de organización se borra todo menos "me".
export const qk = {
  dashboard: ["dashboard"] as const,
  usage: ["usage"] as const,
  clients: (filter: ClientFilter, q: string) => ["clients", filter, q] as const,
  client: (id: string) => ["client", id] as const,
  team: ["team"] as const,
  invitations: ["invitations"] as const,
  exercises: (q: string, muscle: string, equipment: string) => ["exercises", q, muscle, equipment] as const,
  routines: ["routines"] as const,
  routine: (id: string) => ["routine", id] as const,
  clientRoutine: (clientId: string) => ["routines", "client", clientId] as const,
  diets: ["diets"] as const,
  diet: (id: string) => ["diet", id] as const,
  clientDiet: (clientId: string) => ["diets", "client", clientId] as const,
  foods: (q: string, group: string) => ["foods", q, group] as const,
  exchangeGroups: ["exchange-groups"] as const,
  workouts: (clientId: string) => ["workouts", clientId] as const,
  foodLogs: (clientId: string, date: string) => ["food-logs", clientId, date] as const,
  checkins: (clientId: string) => ["checkins", clientId] as const,
  progress: (clientId: string) => ["progress", clientId] as const,
  threads: ["threads"] as const,
  messages: (clientId: string) => ["messages", clientId] as const,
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

// ---------- Inicio ----------

export const useDashboard = () => useQuery({ queryKey: qk.dashboard, queryFn: () => api<Dashboard>("/api/dashboard") })
export const useUsage = (enabled: boolean) =>
  useQuery({
    queryKey: qk.usage,
    queryFn: () => api<UsageMonth[]>("/api/billing/usage", { query: { months: 6 } }),
    enabled,
  })

// ---------- Clientes ----------

export const useClients = (filter: ClientFilter, q: string, staffId?: string) =>
  usePagedList<ClientRow>([...qk.clients(filter, q), staffId ?? ""], "/api/clients", {
    status: filter,
    q,
    staffId,
    limit: 100,
  })

export const useClient = (id: string) =>
  useQuery({ queryKey: qk.client(id), queryFn: () => api<ClientDetail>(`/api/clients/${id}`) })

export function useUpdateClient(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (patch: ClientPatch) => api<ClientDetail>(`/api/clients/${id}`, { method: "PATCH", body: patch }),
    onSuccess: (data) => {
      qc.setQueryData(qk.client(id), data)
      qc.invalidateQueries({ queryKey: ["clients"] })
      qc.invalidateQueries({ queryKey: qk.dashboard })
    },
  })
}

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
      qc.invalidateQueries({ queryKey: qk.dashboard })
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

export function useRemoveMember() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (userId: string) => api<void>(`/api/team/${userId}`, { method: "DELETE" }),
    ...optimistic<TeamMember[], string>(qc, qk.team, (list, id) => list.filter((m) => m.person.id !== id), [
      ["clients"],
    ]),
  })
}

// ---------- Ejercicios ----------

export const useExercises = (q = "", muscle = "", equipment = "") =>
  useQuery({
    queryKey: qk.exercises(q, muscle, equipment),
    queryFn: () => api<Exercise[]>("/api/exercises", { query: { q, muscle, equipment } }),
    placeholderData: keepPreviousData,
  })

export function useSaveExercise() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: ExerciseInput }) =>
      id
        ? api<Exercise>(`/api/exercises/${id}`, { method: "PATCH", body: input })
        : api<Exercise>("/api/exercises", { method: "POST", body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["exercises"] }),
  })
}

export function useDeleteExercise() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api<void>(`/api/exercises/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["exercises"] }),
  })
}

// ---------- Rutinas ----------

export const useRoutineTemplates = () =>
  useQuery({ queryKey: qk.routines, queryFn: () => api<Routine[]>("/api/routines", { query: { templates: true } }) })

export const useRoutine = (id: string, enabled = true) =>
  useQuery({ queryKey: qk.routine(id), queryFn: () => api<Routine>(`/api/routines/${id}`), enabled })

/** La rutina activa del cliente (la API devuelve una lista; se toma la primera). */
export const useClientRoutine = (clientId: string) =>
  useQuery({
    queryKey: qk.clientRoutine(clientId),
    queryFn: async () => {
      const list = await api<Routine[] | Routine | null>("/api/routines", { query: { clientId } })
      return (Array.isArray(list) ? list[0] : list) ?? null
    },
  })

export function useSaveRoutine() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: RoutineInput }) =>
      id
        ? api<Routine>(`/api/routines/${id}`, { method: "PUT", body: input })
        : api<Routine>("/api/routines", { method: "POST", body: input }),
    onSuccess: (data) => {
      qc.setQueryData(qk.routine(data.id), data)
      qc.invalidateQueries({ queryKey: ["routines"] })
      qc.invalidateQueries({ queryKey: ["clients"] })
      if (data.clientId) qc.invalidateQueries({ queryKey: qk.client(data.clientId) })
    },
  })
}

export function useDeleteRoutine() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api<void>(`/api/routines/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["routines"] }),
  })
}

export function useAssignRoutine() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ routineId, clientId, startDate }: { routineId: string; clientId: string; startDate: string }) =>
      api<Routine>(`/api/routines/${routineId}/assign`, { method: "POST", body: { clientId, startDate } }),
    onSuccess: (data, vars) => {
      qc.setQueryData(qk.clientRoutine(vars.clientId), data)
      qc.invalidateQueries({ queryKey: qk.client(vars.clientId) })
      qc.invalidateQueries({ queryKey: ["clients"] })
    },
  })
}

// ---------- Dietas y alimentos ----------

export const useDietTemplates = () =>
  useQuery({ queryKey: qk.diets, queryFn: () => api<Diet[]>("/api/diets", { query: { templates: true } }) })

export const useDiet = (id: string, enabled = true) =>
  useQuery({ queryKey: qk.diet(id), queryFn: () => api<Diet>(`/api/diets/${id}`), enabled })

export const useClientDiet = (clientId: string) =>
  useQuery({
    queryKey: qk.clientDiet(clientId),
    queryFn: async () => {
      const list = await api<Diet[] | Diet | null>("/api/diets", { query: { clientId } })
      return (Array.isArray(list) ? list[0] : list) ?? null
    },
  })

export function useSaveDiet() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: DietInput }) =>
      id
        ? api<Diet>(`/api/diets/${id}`, { method: "PUT", body: input })
        : api<Diet>("/api/diets", { method: "POST", body: input }),
    onSuccess: (data) => {
      qc.setQueryData(qk.diet(data.id), data)
      qc.invalidateQueries({ queryKey: ["diets"] })
      qc.invalidateQueries({ queryKey: ["clients"] })
      if (data.clientId) qc.invalidateQueries({ queryKey: qk.client(data.clientId) })
    },
  })
}

export function useDeleteDiet() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api<void>(`/api/diets/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["diets"] }),
  })
}

export function useAssignDiet() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ dietId, clientId, startDate }: { dietId: string; clientId: string; startDate: string }) =>
      api<Diet>(`/api/diets/${dietId}/assign`, { method: "POST", body: { clientId, startDate } }),
    onSuccess: (data, vars) => {
      qc.setQueryData(qk.clientDiet(vars.clientId), data)
      qc.invalidateQueries({ queryKey: qk.client(vars.clientId) })
      qc.invalidateQueries({ queryKey: ["clients"] })
    },
  })
}

export const useExchangeGroups = () =>
  useQuery({
    queryKey: qk.exchangeGroups,
    queryFn: () => api<ExchangeGroup[]>("/api/exchange-groups"),
    staleTime: Number.POSITIVE_INFINITY,
  })

export const useFoods = (q: string, group: string, dishes = false, enabled = true) =>
  usePagedList<Food>(
    [...qk.foods(q, group), dishes],
    "/api/foods",
    { q, group, dishes: dishes || undefined, limit: 50 },
    enabled,
  )

export function useCreateFood() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: FoodInput) => api<Food>("/api/foods", { method: "POST", body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["foods"] }),
  })
}

// ---------- Seguimiento ----------

export const useWorkouts = (clientId: string) =>
  usePagedList<Workout>(qk.workouts(clientId), "/api/workouts", { clientId, limit: 20 })

export const useFoodLogs = (clientId: string, date: string) =>
  useQuery({
    queryKey: qk.foodLogs(clientId, date),
    queryFn: () => api<FoodLogDay>("/api/food-logs", { query: { clientId, date } }),
    placeholderData: keepPreviousData,
  })

export const useCheckins = (clientId: string) =>
  useQuery({ queryKey: qk.checkins(clientId), queryFn: () => api<Checkin[]>("/api/checkins", { query: { clientId } }) })

export function useReviewCheckin(clientId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, comment }: { id: string; comment: string }) =>
      api<Checkin>(`/api/checkins/${id}/review`, { method: "POST", body: { comment } }),
    ...optimistic<Checkin[], { id: string; comment: string }>(
      qc,
      qk.checkins(clientId),
      (list, v) => {
        const me = qc.getQueryData<Me | null>(meQueryKey)
        const by = { id: me?.user.id ?? "", name: me?.user.name ?? "" }
        return list.map((c) =>
          c.id === v.id ? { ...c, review: { comment: v.comment, by, at: new Date().toISOString() } } : c,
        )
      },
      [qk.client(clientId), qk.dashboard],
    ),
  })
}

export const useProgress = (clientId: string) =>
  useQuery({ queryKey: qk.progress(clientId), queryFn: () => api<Progress>("/api/progress", { query: { clientId } }) })

// ---------- Mensajes ----------

export const useThreads = () =>
  useQuery({ queryKey: qk.threads, queryFn: () => api<Thread[]>("/api/threads"), refetchInterval: 15_000 })

export type MessagePages = InfiniteData<Page<ChatMessage>, string | undefined>

/** El hilo por páginas: la primera es la más reciente; `X-Next-Cursor` trae la anterior. */
export const useMessages = (clientId: string, live = false) =>
  useInfiniteQuery({
    queryKey: qk.messages(clientId),
    queryFn: ({ pageParam }) =>
      apiPage<ChatMessage>(`/api/threads/${clientId}/messages`, { query: { limit: 50, cursor: pageParam } }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    // Con tiempo real no hace falta preguntar; si se corta, cada 15 s.
    refetchInterval: live ? false : 15_000,
  })

/** Los mensajes en orden cronológico (de la página más antigua cargada a la más reciente). */
export const flattenMessages = (data: InfiniteData<Page<ChatMessage>, unknown> | undefined): ChatMessage[] =>
  data ? [...data.pages].reverse().flatMap((p) => p.items) : []

/** Suma un mensaje al final del hilo, sin repetir (puede llegar por el stream y por la respuesta). */
export function appendMessage(qc: QueryClient, clientId: string, msg: ChatMessage, replaceId?: string) {
  qc.setQueryData<MessagePages>(qk.messages(clientId), (d) => {
    if (!d) return d
    const pages = d.pages.map((p) => ({ ...p, items: p.items.filter((m) => m.id !== msg.id && m.id !== replaceId) }))
    const [first, ...rest] = pages
    return { ...d, pages: [{ ...(first ?? { nextCursor: null }), items: [...(first?.items ?? []), msg] }, ...rest] }
  })
}

export function removeMessage(qc: QueryClient, clientId: string, id: string) {
  qc.setQueryData<MessagePages>(qk.messages(clientId), (d) =>
    d ? { ...d, pages: d.pages.map((p) => ({ ...p, items: p.items.filter((m) => m.id !== id) })) } : d,
  )
}

export type OutgoingMessage = { body: string; photos: File[] }

export function useSendMessage(clientId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ body, photos }: OutgoingMessage & { tempId: string }) => {
      if (photos.length === 0)
        return api<ChatMessage>(`/api/threads/${clientId}/messages`, { method: "POST", body: { body } })
      const form = new FormData()
      form.append("body", body)
      for (const p of photos) form.append("photos", p)
      return api<ChatMessage>(`/api/threads/${clientId}/messages`, { method: "POST", body: form })
    },
    onSuccess: (msg, v) => {
      appendMessage(qc, clientId, msg, v.tempId)
      qc.invalidateQueries({ queryKey: qk.threads })
    },
    onError: (_e, v) => removeMessage(qc, clientId, v.tempId),
  })
}

export function useMarkRead(clientId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api<void>(`/api/threads/${clientId}/read`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.threads }),
  })
}

/**
 * Cambio optimista sobre una lista en caché: se ve al instante, vuelve atrás si falla
 * y al final se pide de nuevo lo real (y las consultas relacionadas).
 */
type Query = Record<string, string | number | boolean | null | undefined>

/**
 * Lista larga por páginas (`X-Next-Cursor`): `items` trae todo lo cargado y `fetchNextPage`
 * pide lo siguiente con el mismo filtro.
 */
function usePagedList<T>(key: readonly unknown[], path: string, query: Query, enabled = true) {
  const q = useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam }) => apiPage<T>(path, { query: { ...query, cursor: pageParam } }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    enabled,
  })
  return Object.assign(q, {
    items: q.data?.pages.flatMap((p) => p.items) ?? [],
    /** El total que manda la API (`X-Total-Count`), si lo manda. */
    total: q.data?.pages[0]?.total,
  })
}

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
