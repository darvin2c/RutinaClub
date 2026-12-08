import { SendIcon } from "lucide-react"
import { type FormEvent, useEffect, useRef, useState } from "react"
import { FormError } from "@/components/form"
import { ErrorState, LoadingRows } from "@/components/page"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { errorMessage } from "@/lib/api"
import { formatDateTime, ROLE_LABEL } from "@/lib/format"
import { useMarkRead, useMessages, useSendMessage } from "@/lib/queries"
import { useOrg } from "@/lib/session"
import { cn } from "@/lib/utils"

/** El hilo de un cliente con su equipo. Se refresca cada 15 s mientras está abierto. */
export function MessageThread({
  clientId,
  clientName,
  className,
}: {
  clientId: string
  clientName: string
  className?: string
}) {
  const { me } = useOrg()
  const messages = useMessages(clientId)
  const send = useSendMessage(clientId)
  const markRead = useMarkRead(clientId)
  const [body, setBody] = useState("")
  const endRef = useRef<HTMLDivElement>(null)
  const count = messages.data?.length ?? 0
  const lastId = messages.data?.[count - 1]?.id

  // biome-ignore lint/correctness/useExhaustiveDependencies: marcar leído cuando llega un mensaje nuevo
  useEffect(() => {
    if (lastId === undefined && !messages.isSuccess) return
    markRead.mutate()
    endRef.current?.scrollIntoView?.({ block: "end" })
  }, [lastId, clientId])

  function submit(e?: FormEvent) {
    e?.preventDefault()
    const text = body.trim()
    if (!text || send.isPending) return
    send.mutate(text, { onSuccess: () => setBody("") })
  }

  return (
    <div className={cn("flex min-h-[320px] flex-col overflow-hidden rounded-xl border bg-card", className)}>
      <div
        className="min-h-0 flex-1 overflow-y-auto p-4"
        role="log"
        aria-live="polite"
        aria-label={`Mensajes con ${clientName}`}
      >
        {messages.isPending ? (
          <LoadingRows rows={3} />
        ) : messages.isError ? (
          <ErrorState error={messages.error} onRetry={() => messages.refetch()} />
        ) : count === 0 ? (
          <p className="py-10 text-center text-muted-foreground text-sm">
            Aún no hay mensajes. Escríbele a {clientName}.
          </p>
        ) : (
          <ol className="flex flex-col gap-2">
            {messages.data.map((m) => {
              const mine = m.author.id === me.user.id
              return (
                <li
                  key={m.id}
                  className={cn("flex max-w-[85%] flex-col gap-0.5", mine ? "self-end items-end" : "self-start")}
                >
                  <span className="px-1 text-muted-foreground text-xs">
                    {mine
                      ? "Tú"
                      : `${m.author.name}${m.author.role !== "client" ? ` · ${ROLE_LABEL[m.author.role]}` : ""}`}{" "}
                    · {formatDateTime(m.createdAt)}
                  </span>
                  <p
                    className={cn(
                      "whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm",
                      mine ? "rounded-br-md bg-secondary" : "rounded-bl-md border bg-background",
                    )}
                  >
                    {m.body}
                  </p>
                </li>
              )
            })}
          </ol>
        )}
        <div ref={endRef} />
      </div>
      <form onSubmit={submit} className="flex flex-col gap-2 border-t p-3">
        <FormError message={send.isError ? errorMessage(send.error) : null} />
        <div className="flex items-end gap-2">
          <Textarea
            aria-label="Escribe un mensaje"
            placeholder="Escribe un mensaje"
            rows={1}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                submit()
              }
            }}
            className="max-h-32 min-h-9"
          />
          <Button type="submit" size="icon" aria-label="Enviar" disabled={send.isPending || !body.trim()}>
            <SendIcon />
          </Button>
        </div>
      </form>
    </div>
  )
}
