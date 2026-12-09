import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import { ArrowLeftIcon, MessageSquareIcon } from "lucide-react"
import { z } from "zod"
import { MessageThread } from "@/components/message-thread"
import { EmptyState, ErrorState, LoadingRows, PageHeader, PageShell } from "@/components/page"
import { PersonAvatar } from "@/components/person-avatar"
import type { ChatMessage } from "@/lib/api-types"
import { formatDateTime } from "@/lib/format"
import { useThreads } from "@/lib/queries"
import { cn } from "@/lib/utils"

export const Route = createFileRoute("/_app/mensajes")({
  validateSearch: z.object({ cliente: z.string().optional().catch(undefined) }),
  component: InboxPage,
})

function InboxPage() {
  const { cliente } = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const threads = useThreads()
  const list = threads.data ?? []
  const selected = list.find((t) => t.client.id === cliente)
  const unreadCount = list.filter((t) => t.unread > 0).length

  return (
    <PageShell className={cliente ? "h-svh" : "lg:h-svh"}>
      <PageHeader
        title="Mensajes"
        subtitle={
          threads.data?.length
            ? unreadCount
              ? `${unreadCount} sin leer`
              : "Todo leído"
            : "Conversaciones con tus clientes"
        }
      />
      {threads.isPending ? (
        <LoadingRows rows={5} />
      ) : threads.isError ? (
        <ErrorState error={threads.error} onRetry={() => threads.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState
          icon={MessageSquareIcon}
          title="Aún no hay conversaciones"
          description="Cuando tus clientes te escriban, aparecen aquí."
        />
      ) : (
        <div className="flex min-h-0 flex-1 gap-3">
          <ul
            aria-label="Conversaciones"
            className={cn(
              "flex w-full flex-col overflow-y-auto rounded-xl border bg-card lg:w-80 lg:shrink-0",
              cliente && "max-lg:hidden",
            )}
          >
            {list.map((t) => (
              <li key={t.client.id}>
                <button
                  type="button"
                  aria-current={t.client.id === cliente ? "true" : undefined}
                  onClick={() => navigate({ search: { cliente: t.client.id } })}
                  className={cn(
                    "flex w-full items-center gap-3 border-b px-3 py-2.5 text-left last:border-b-0 hover:bg-muted",
                    t.client.id === cliente && "bg-secondary",
                  )}
                >
                  <PersonAvatar name={t.client.name} image={t.client.image} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className={cn("truncate text-sm", t.unread ? "font-extrabold" : "font-semibold")}>
                      {t.client.name}
                    </span>
                    <span className="truncate text-muted-foreground text-xs">
                      {t.lastMessage ? lastMessageText(t.lastMessage as ChatMessage) : "Sin mensajes"}
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-1">
                    {t.lastMessage ? (
                      <span className="text-[11px] text-muted-foreground">
                        {formatDateTime(t.lastMessage.createdAt)}
                      </span>
                    ) : null}
                    {t.unread > 0 ? (
                      <span className="rounded-full bg-primary-fill px-1.5 font-bold text-[11px] text-primary-fill-foreground">
                        {t.unread}
                        <span className="sr-only"> sin leer</span>
                      </span>
                    ) : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className={cn("flex min-w-0 flex-1 flex-col gap-2", !cliente && "max-lg:hidden")}>
            {cliente ? (
              <>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="flex items-center gap-1 font-semibold text-muted-foreground text-sm lg:hidden"
                    onClick={() => navigate({ search: {} })}
                  >
                    <ArrowLeftIcon className="size-4" aria-hidden />
                    Conversaciones
                  </button>
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    {selected ? (
                      <>
                        <PersonAvatar name={selected.client.name} image={selected.client.image} className="size-7" />
                        <span className="truncate font-bold text-sm">{selected.client.name}</span>
                      </>
                    ) : null}
                  </span>
                  <Link
                    to="/clientes/$clientId"
                    params={{ clientId: cliente }}
                    className="font-semibold text-primary text-sm"
                  >
                    Ver ficha
                  </Link>
                </div>
                <MessageThread
                  key={cliente}
                  clientId={cliente}
                  clientName={selected?.client.name ?? "el cliente"}
                  className="min-h-80 flex-1 lg:min-h-0"
                />
              </>
            ) : (
              <EmptyState icon={MessageSquareIcon} title="Elige una conversación" className="flex-1" />
            )}
          </div>
        </div>
      )}
    </PageShell>
  )
}

function lastMessageText(m: ChatMessage): string {
  if (m.body) return m.body
  const n = m.photoUrls?.length ?? 0
  return n > 1 ? `${n} fotos` : "Foto"
}
