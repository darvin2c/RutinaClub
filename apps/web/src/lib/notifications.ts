import { type InfiniteData, useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { useCallback } from "react"
import { toast } from "sonner"
import { api } from "./api"
import type { AppNotification, NotificationPage } from "./api-types"
import { useEventStream } from "./live"
import { useOrg } from "./session"

export const notificationsKey = (orgId: string) => ["notifications", orgId] as const

/** Los avisos de la organización activa, del más nuevo al más antiguo, por páginas. */
export function useNotifications() {
  const { org } = useOrg()
  return useInfiniteQuery({
    queryKey: notificationsKey(org.id),
    queryFn: ({ pageParam }) =>
      api<NotificationPage>("/api/notifications", {
        query: { limit: 20, cursor: pageParam, orgId: org.id },
        org: false,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    // Respaldo si el tiempo real se corta.
    refetchInterval: 60_000,
  })
}

type Pages = InfiniteData<NotificationPage, string | undefined>

function patchPages(data: Pages | undefined, fn: (page: NotificationPage, i: number) => NotificationPage) {
  return data ? { ...data, pages: data.pages.map(fn) } : data
}

export function useMarkNotificationsRead() {
  const qc = useQueryClient()
  const { org } = useOrg()
  const key = notificationsKey(org.id)
  return useMutation({
    mutationFn: (ids?: string[]) =>
      api<{ unreadCount: number }>("/api/notifications/read", {
        method: "POST",
        body: ids ? { ids } : { orgId: org.id },
        org: false,
      }),
    onMutate: async (ids) => {
      await qc.cancelQueries({ queryKey: key })
      const before = qc.getQueryData<Pages>(key)
      const now = new Date().toISOString()
      const hit = (n: AppNotification) => !n.readAt && (!ids || ids.includes(n.id))
      const marked = before?.pages.flatMap((p) => p.items).filter(hit).length ?? 0
      qc.setQueryData<Pages>(key, (d) =>
        patchPages(d, (p) => ({
          ...p,
          unreadCount: Math.max(0, p.unreadCount - marked),
          items: p.items.map((n) => (hit(n) ? { ...n, readAt: now } : n)),
        })),
      )
      return { before }
    },
    onError: (_e, _v, ctx) => qc.setQueryData(key, ctx?.before),
    onSuccess: (res) =>
      qc.setQueryData<Pages>(key, (d) => patchPages(d, (p) => ({ ...p, unreadCount: res.unreadCount }))),
  })
}

/**
 * El aviso trata de un cliente (mensaje, check-in, propuesta de la IA): se atiende en la app Rutina Club, el panel
 * no tiene esas pantallas.
 */
export const opensInApp = (n: AppNotification) => !!n.data.clientId

/**
 * Tiempo real de avisos (una sola vez, en el layout del panel): suma el aviso a la bandeja,
 * y muestra un toast.
 */
export function useNotificationsLive() {
  const qc = useQueryClient()
  const { org } = useOrg()

  const onNotification = useCallback(
    (data: unknown) => {
      const n = data as AppNotification
      if (n.org && n.org.id !== org.id) return
      qc.setQueryData<Pages>(notificationsKey(org.id), (d) =>
        patchPages(d, (p, i) =>
          i === 0
            ? {
                ...p,
                unreadCount: p.unreadCount + (n.readAt ? 0 : 1),
                items: p.items.some((x) => x.id === n.id) ? p.items : [n, ...p.items],
              }
            : p,
        ),
      )
      toast(n.title, { description: n.body || undefined })
    },
    [qc, org.id],
  )

  return useEventStream("/api/notifications/stream", { notification: onNotification })
}
