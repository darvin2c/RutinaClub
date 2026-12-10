import { useNavigate } from "@tanstack/react-router"
import {
  BellIcon,
  CalendarClockIcon,
  ClipboardCheckIcon,
  DumbbellIcon,
  type LucideIcon,
  MessageSquareIcon,
  SaladIcon,
} from "lucide-react"
import { useState } from "react"
import { PersonAvatar } from "@/components/person-avatar"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Skeleton } from "@/components/ui/skeleton"
import type { AppNotification, NotificationKind } from "@/lib/api-types"
import { relativeTime } from "@/lib/format"
import { notificationTarget, useMarkNotificationsRead, useNotifications } from "@/lib/notifications"
import { cn } from "@/lib/utils"

const ICON: Partial<Record<NotificationKind, LucideIcon>> = {
  message: MessageSquareIcon,
  checkin_submitted: ClipboardCheckIcon,
  checkin_reviewed: ClipboardCheckIcon,
  routine_assigned: DumbbellIcon,
  routine_changed: DumbbellIcon,
  workout_reminder: DumbbellIcon,
  diet_assigned: SaladIcon,
  diet_changed: SaladIcon,
  meal_reminder: SaladIcon,
  membership_expiring: CalendarClockIcon,
}

/** Campana con los avisos de la organización activa. */
export function NotificationsBell({ className }: { className?: string }) {
  const [open, setOpen] = useState(false)
  const list = useNotifications()
  const markRead = useMarkNotificationsRead()
  const navigate = useNavigate()
  const items = list.data?.pages.flatMap((p) => p.items) ?? []
  const unread = list.data?.pages[0]?.unreadCount ?? 0

  function openItem(n: AppNotification) {
    if (!n.readAt) markRead.mutate([n.id])
    const target = notificationTarget(n)
    setOpen(false)
    if (target) navigate(target as never)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className={cn("relative size-10 shrink-0 rounded-full", className)}
            aria-label={unread ? `Avisos: ${unread} sin leer` : "Avisos"}
          />
        }
      >
        <BellIcon className="size-5" />
        {unread > 0 ? (
          <span
            aria-hidden
            className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 font-bold text-[10px] text-white tabular-nums"
          >
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(92vw,380px)] gap-0 p-0">
        <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
          <h2 className="font-bold text-[15px]">Avisos</h2>
          {unread > 0 ? (
            <button
              type="button"
              className="font-semibold text-primary text-sm"
              onClick={() => markRead.mutate(undefined)}
            >
              Marcar todo como leído
            </button>
          ) : null}
        </div>
        <div className="max-h-[min(70vh,480px)] overflow-y-auto">
          {list.isPending ? (
            <div className="flex flex-col gap-2 p-4" aria-busy="true">
              <span className="sr-only">Cargando…</span>
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : list.isError ? (
            <div className="flex flex-col items-start gap-2 p-4 text-sm">
              <p className="text-danger">No se pudieron cargar los avisos.</p>
              <Button variant="outline" size="sm" onClick={() => list.refetch()}>
                Reintentar
              </Button>
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center gap-1 px-4 py-10 text-center">
              <BellIcon className="mb-1 size-6 text-muted-foreground" aria-hidden />
              <p className="font-semibold text-sm">Sin avisos</p>
              <p className="text-muted-foreground text-xs">
                Aquí verás mensajes nuevos, check-ins y membresías por vencer.
              </p>
            </div>
          ) : (
            <ul>
              {items.map((n) => {
                const Icon = ICON[n.kind] ?? BellIcon
                return (
                  <li key={n.id} className="border-b last:border-b-0">
                    <button
                      type="button"
                      onClick={() => openItem(n)}
                      className="flex w-full items-start gap-3 px-4 py-3 text-left outline-none hover:bg-muted focus-visible:bg-muted"
                    >
                      {n.person ? (
                        // La cara de quien trata el aviso, con el tipo de aviso en un círculo pequeño.
                        <span className="relative mt-0.5 shrink-0">
                          <PersonAvatar name={n.person.name} image={n.person.image} />
                          <span className="-right-1 -bottom-1 absolute flex size-4 items-center justify-center rounded-full bg-popover ring-2 ring-popover">
                            <Icon className="size-3 text-muted-foreground" aria-hidden />
                          </span>
                        </span>
                      ) : (
                        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary">
                          <Icon className="size-4 text-muted-foreground" aria-hidden />
                        </span>
                      )}
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className={cn("text-sm", n.readAt ? "font-medium" : "font-bold")}>{n.title}</span>
                        {n.body ? <span className="line-clamp-2 text-muted-foreground text-sm">{n.body}</span> : null}
                        <span className="text-muted-foreground text-xs">{relativeTime(n.createdAt)}</span>
                      </span>
                      {n.readAt ? null : (
                        <span className="mt-2 size-2 shrink-0 rounded-full bg-primary">
                          <span className="sr-only">Sin leer</span>
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          {list.hasNextPage ? (
            <div className="border-t p-2">
              <Button
                variant="ghost"
                className="w-full"
                disabled={list.isFetchingNextPage}
                onClick={() => list.fetchNextPage()}
              >
                {list.isFetchingNextPage ? "Cargando…" : "Ver avisos anteriores"}
              </Button>
            </div>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  )
}
