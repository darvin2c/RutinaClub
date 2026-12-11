import { useQueryClient } from "@tanstack/react-query"
import { CheckCheckIcon, ImagePlusIcon, SendIcon, XIcon } from "lucide-react"
import { type FormEvent, useEffect, useLayoutEffect, useRef, useState } from "react"
import { FormError } from "@/components/form"
import { ErrorState, LoadingRows } from "@/components/page"
import { PersonAvatar } from "@/components/person-avatar"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { errorMessage, fileUrl } from "@/lib/api"
import type { ChatMessage, ThreadRead } from "@/lib/api-types"
import { formatTime, ROLE_LABEL, shortName } from "@/lib/format"
import { liveAvailable, useEventStream } from "@/lib/live"
import {
  appendMessage,
  flattenMessages,
  type MessagePages,
  qk,
  useMarkRead,
  useMessages,
  useSendMessage,
} from "@/lib/queries"
import { useOrg } from "@/lib/session"
import { cn } from "@/lib/utils"

export const MAX_PHOTOS = 3
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024

const objectUrl = (f: File) => (typeof URL.createObjectURL === "function" ? URL.createObjectURL(f) : null)

/** Vista previa de un archivo local; libera la URL al quitarlo. */
function FilePreview({ file, alt, className }: { file: File; alt: string; className?: string }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    const url = objectUrl(file)
    setSrc(url)
    return () => {
      if (url) URL.revokeObjectURL(url)
    }
  }, [file])
  return src ? <img src={src} alt={alt} className={className} /> : <span className={cn("block bg-muted", className)} />
}

/** Qué fotos se pueden adjuntar y por qué no las demás. */
export function pickPhotos(current: File[], incoming: File[]): { photos: File[]; error: string | null } {
  const photos = [...current]
  let error: string | null = null
  for (const f of incoming) {
    if (!f.type.startsWith("image/")) error = "Solo se pueden adjuntar fotos."
    else if (f.size > MAX_PHOTO_BYTES) error = `${f.name} pesa más de 10 MB.`
    else if (photos.length >= MAX_PHOTOS) error = "Hasta 3 fotos por mensaje."
    else photos.push(f)
  }
  return { photos, error }
}

/** El hilo de un cliente con su equipo, en tiempo real (y cada 15 s si el tiempo real se corta). */
export function MessageThread({
  clientId,
  clientName,
  className,
}: {
  clientId: string
  clientName: string
  className?: string
}) {
  const { me, org, role } = useOrg()
  const qc = useQueryClient()
  const [live, setLive] = useState(false)
  const messages = useMessages(clientId, live)
  const send = useSendMessage(clientId)
  const markRead = useMarkRead(clientId)
  const [body, setBody] = useState("")
  const [photos, setPhotos] = useState<File[]>([])
  const [photoError, setPhotoError] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const list = flattenMessages(messages.data)
  const last = list.at(-1)

  const state = useEventStream(`/api/threads/${clientId}/stream?orgId=${encodeURIComponent(org.id)}`, {
    message: (data) => {
      const msg = data as ChatMessage
      appendMessage(qc, clientId, msg)
      qc.invalidateQueries({ queryKey: qk.threads })
    },
    read: (data) => {
      const r = data as ThreadRead
      qc.setQueryData<MessagePages>(qk.messages(clientId), (d) =>
        d
          ? {
              ...d,
              pages: d.pages.map((p) => ({
                ...p,
                items: p.items.map((m) =>
                  m.author.id !== r.person.id &&
                  m.createdAt <= r.lastReadAt &&
                  !(m.readBy ?? []).some((x) => x.id === r.person.id)
                    ? { ...m, readBy: [...(m.readBy ?? []), r.person] }
                    : m,
                ),
              })),
            }
          : d,
      )
    },
  })
  useEffect(() => setLive(state === "open"), [state])

  // Al llegar un mensaje de otra persona mientras miras el hilo: leído y al fondo.
  // biome-ignore lint/correctness/useExhaustiveDependencies: solo cuando cambia el último mensaje
  useEffect(() => {
    if (!messages.isSuccess) return
    if (last && last.author.id !== me.user.id && !last.id.startsWith("tmp-")) markRead.mutate()
    else if (!last) markRead.mutate()
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [last?.id, clientId, messages.isSuccess])

  // Una foto que termina de cargar no debe dejar el último mensaje fuera de vista.
  function stickToBottom() {
    const el = scrollRef.current
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 400) el.scrollTop = el.scrollHeight
  }

  // Al cargar mensajes anteriores, que no salte: se mantiene la distancia al fondo.
  const keepFromBottom = useRef<number | null>(null)
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el && keepFromBottom.current !== null) {
      el.scrollTop = el.scrollHeight - keepFromBottom.current
      keepFromBottom.current = null
    }
  })
  function loadOlder() {
    const el = scrollRef.current
    if (el) keepFromBottom.current = el.scrollHeight - el.scrollTop
    messages.fetchNextPage()
  }

  function addPhotos(files: FileList | null) {
    if (!files) return
    const r = pickPhotos(photos, [...files])
    setPhotos(r.photos)
    setPhotoError(r.error)
    if (fileRef.current) fileRef.current.value = ""
  }

  function submit(e?: FormEvent) {
    e?.preventDefault()
    const text = body.trim()
    if ((!text && photos.length === 0) || send.isPending) return
    const tempId = `tmp-${Date.now()}`
    const sending = photos
    // Se ve al instante; si falla, vuelve a la caja para reintentar.
    appendMessage(qc, clientId, {
      id: tempId,
      author: { id: me.user.id, name: me.user.name, role, image: me.user.image },
      body: text,
      photoUrls: sending.map(objectUrl).filter((u): u is string => !!u),
      readBy: [],
      createdAt: new Date().toISOString(),
    })
    setBody("")
    setPhotos([])
    setPhotoError(null)
    send.mutate(
      { body: text, photos: sending, tempId },
      {
        onError: () => {
          setBody((b) => b || text)
          setPhotos((p) => (p.length ? p : sending))
        },
      },
    )
  }

  // "Visto": bajo el último mensaje del equipo, cuando el cliente ya lo leyó.
  const lastTeam = [...list].reverse().find((m) => m.author.role !== "client")
  const seen = !!lastTeam && !lastTeam.id.startsWith("tmp-") && (lastTeam.readBy ?? []).some((p) => p.id === clientId)

  return (
    <div className={cn("flex min-h-[320px] flex-col overflow-hidden rounded-xl border bg-card", className)}>
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto p-4"
        role="log"
        aria-live="polite"
        aria-label={`Mensajes con ${clientName}`}
      >
        {messages.isPending ? (
          <LoadingRows rows={3} />
        ) : messages.isError ? (
          <ErrorState error={messages.error} onRetry={() => messages.refetch()} />
        ) : list.length === 0 ? (
          <p className="py-10 text-center text-muted-foreground text-sm">
            Aún no hay mensajes. Escríbele a {clientName}.
          </p>
        ) : (
          <>
            {messages.hasNextPage ? (
              <div className="mb-3 flex justify-center">
                <Button variant="ghost" size="sm" onClick={loadOlder} disabled={messages.isFetchingNextPage}>
                  {messages.isFetchingNextPage ? "Cargando…" : "Ver mensajes anteriores"}
                </Button>
              </div>
            ) : null}
            <ol className="flex flex-col">
              {threadRows(list, Date.now()).map((row) => {
                if (row.kind === "day")
                  return (
                    <li key={row.key} className="my-3 flex justify-center first:mt-0">
                      <span className="rounded-full bg-muted px-3 py-0.5 font-medium text-muted-foreground text-xs">
                        {row.label}
                      </span>
                    </li>
                  )
                const { m, first, last } = row
                const team = m.author.role !== "client"
                const mine = m.author.id === me.user.id
                const pending = m.id.startsWith("tmp-")
                const pics = m.photoUrls ?? []
                const who = mine ? "Tú" : team ? `${shortName(m.author.name)} · ${ROLE_LABEL[m.author.role]}` : null
                // Sangría de lo que va arriba y abajo del globo, para alinearlo con él y no con la cara.
                const inset = team ? "pr-9" : "pl-9"
                return (
                  <li
                    key={m.id}
                    data-testid="chat-message"
                    className={cn(
                      "flex max-w-[85%] flex-col gap-1 sm:max-w-[70%]",
                      team ? "items-end self-end" : "items-start self-start",
                      first ? "mt-3 first:mt-0" : "mt-0.5",
                      pending && "opacity-60",
                    )}
                  >
                    {first && who ? (
                      <span className={cn("px-1 font-medium text-muted-foreground text-xs", inset)}>{who}</span>
                    ) : null}
                    <div className={cn("flex min-w-0 items-end gap-2", team && "flex-row-reverse")}>
                      {/* La cara va junto al último globo de cada tanda; los demás dejan su espacio. */}
                      {last ? (
                        <PersonAvatar name={m.author.name} image={m.author.image} className="size-7 text-[10px]" />
                      ) : (
                        <span className="w-7 shrink-0" aria-hidden />
                      )}
                      <div className={cn("flex min-w-0 flex-col gap-1", team ? "items-end" : "items-start")}>
                        {pics.length ? (
                          <div className={cn("grid gap-1", pics.length > 1 ? "grid-cols-2" : "grid-cols-1")}>
                            {pics.map((src, i) => {
                              const url = fileUrl(src) ?? src
                              return (
                                <a
                                  key={src}
                                  href={url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="block overflow-hidden rounded-xl border bg-muted"
                                >
                                  <img
                                    src={url}
                                    alt={`Foto ${i + 1} de ${mine ? "tu mensaje" : m.author.name}`}
                                    loading="lazy"
                                    onLoad={stickToBottom}
                                    className="aspect-square w-40 max-w-full object-cover sm:w-48"
                                  />
                                </a>
                              )
                            })}
                          </div>
                        ) : null}
                        {m.body ? (
                          <p
                            className={cn(
                              "whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm",
                              team
                                ? cn(
                                    "bg-primary-fill font-semibold text-primary-fill-foreground",
                                    last && "rounded-br-md",
                                  )
                                : cn("bg-muted text-foreground", last && "rounded-bl-md"),
                            )}
                          >
                            {m.body}
                          </p>
                        ) : null}
                      </div>
                    </div>
                    {last || pending ? (
                      <span className={cn("px-1 text-muted-foreground text-xs tabular-nums", inset)}>
                        {pending ? "Enviando…" : formatTime(m.createdAt)}
                      </span>
                    ) : null}
                    {m.id === lastTeam?.id && seen ? (
                      <span className={cn("-mt-0.5 flex items-center gap-1 px-1 text-muted-foreground text-xs", inset)}>
                        <CheckCheckIcon className="size-3.5 text-primary" aria-hidden />
                        Visto por {shortName(clientName)}
                      </span>
                    ) : null}
                  </li>
                )
              })}
            </ol>
          </>
        )}
      </div>
      <form onSubmit={submit} className="flex flex-col gap-2 border-t p-3">
        {liveAvailable() && state === "connecting" && live === false && messages.isSuccess ? (
          <p className="text-muted-foreground text-xs" aria-live="polite">
            Reconectando… los mensajes nuevos pueden tardar unos segundos.
          </p>
        ) : null}
        <FormError message={send.isError ? errorMessage(send.error) : photoError} />
        {photos.length ? (
          <ul className="flex flex-wrap gap-2" aria-label="Fotos para enviar">
            {photos.map((f, i) => (
              <li key={`${f.name}-${f.lastModified}-${i}`} className="relative">
                <FilePreview
                  file={f}
                  alt={`Foto ${i + 1} para enviar`}
                  className="size-16 rounded-lg border object-cover"
                />
                <button
                  type="button"
                  aria-label={`Quitar foto ${i + 1}`}
                  onClick={() => setPhotos(photos.filter((_, j) => j !== i))}
                  className="-top-1.5 -right-1.5 absolute flex size-5 items-center justify-center rounded-full bg-foreground text-background"
                >
                  <XIcon className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex items-end gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => addPhotos(e.target.files)}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Adjuntar fotos"
            disabled={photos.length >= MAX_PHOTOS}
            onClick={() => fileRef.current?.click()}
          >
            <ImagePlusIcon />
          </Button>
          <Textarea
            aria-label="Escribe un mensaje"
            placeholder="Escribe un mensaje"
            rows={1}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onPaste={(e) => {
              const files = [...e.clipboardData.files]
              if (files.length) {
                e.preventDefault()
                const r = pickPhotos(photos, files)
                setPhotos(r.photos)
                setPhotoError(r.error)
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                submit()
              }
            }}
            className="max-h-32 min-h-9"
          />
          <Button
            type="submit"
            size="icon"
            aria-label="Enviar"
            disabled={send.isPending || (!body.trim() && photos.length === 0)}
          >
            <SendIcon />
          </Button>
        </div>
      </form>
    </div>
  )
}

const GROUP_MS = 5 * 60_000

type ThreadRow =
  | { kind: "day"; key: string; label: string }
  | { kind: "msg"; m: ChatMessage; first: boolean; last: boolean }

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`

/** "Hoy", "Ayer" o "Martes, 1 de diciembre" (con el año si no es el actual). */
export function dayLabel(value: string, now: number): string {
  const d = new Date(value)
  const today = new Date(now)
  const yesterday = new Date(now - 86_400_000)
  if (dayKey(d) === dayKey(today)) return "Hoy"
  if (dayKey(d) === dayKey(yesterday)) return "Ayer"
  const text = d.toLocaleDateString("es-PE", {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(d.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}),
  })
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Separadores por día y grupos de mensajes seguidos del mismo autor (menos de 5 min entre uno y otro). */
export function threadRows(list: ChatMessage[], now: number): ThreadRow[] {
  const rows: ThreadRow[] = []
  let prev: ChatMessage | null = null
  list.forEach((m, i) => {
    const day = dayKey(new Date(m.createdAt))
    const newDay = !prev || dayKey(new Date(prev.createdAt)) !== day
    if (newDay) rows.push({ kind: "day", key: `d-${day}`, label: dayLabel(m.createdAt, now) })
    const next = list[i + 1]
    const sameAs = (a: ChatMessage | null | undefined, b: ChatMessage) =>
      !!a &&
      a.author.id === b.author.id &&
      dayKey(new Date(a.createdAt)) === dayKey(new Date(b.createdAt)) &&
      Math.abs(new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()) < GROUP_MS
    rows.push({ kind: "msg", m, first: newDay || !sameAs(prev, m), last: !sameAs(next, m) })
    prev = m
  })
  return rows
}
