import { CheckCircle2Icon, ClipboardCheckIcon } from "lucide-react"
import { type FormEvent, useState } from "react"
import { toast } from "sonner"
import { FormError } from "@/components/form"
import { EmptyState, ErrorState, LoadingRows, Pill } from "@/components/page"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { errorMessage, fileUrl } from "@/lib/api"
import type { Checkin } from "@/lib/api-types"
import { formatDate, formatDateTime, formatNumber, MEASUREMENT_LABEL } from "@/lib/format"
import { useCheckins, useReviewCheckin } from "@/lib/queries"
import { useOrg } from "@/lib/session"
import { useDraft } from "@/lib/use-draft"

const emptyComment = () => ""

function ReviewForm({ checkin, clientId }: { checkin: Checkin; clientId: string }) {
  const { org } = useOrg()
  // Borrador: si el guardado falla (la revisión se muestra al instante), el comentario no se pierde.
  const { draft: comment, setDraft: setComment, clear } = useDraft(`${org.id}:revision:${checkin.id}`, emptyComment)
  const [error, setError] = useState<string | null>(null)
  const review = useReviewCheckin(clientId)
  function submit(e: FormEvent) {
    e.preventDefault()
    if (!comment.trim()) {
      setError("Escribe un comentario para el cliente.")
      return
    }
    setError(null)
    // La revisión se muestra al instante y este formulario se desmonta: la promesa sí llega igual.
    review
      .mutateAsync({ id: checkin.id, comment: comment.trim() })
      .then(() => {
        clear()
        toast.success("Check-in revisado")
      })
      .catch((err) => toast.error(`No se guardó la revisión. ${errorMessage(err)}`))
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-2" noValidate>
      <label htmlFor={`review-${checkin.id}`} className="font-semibold text-sm">
        Tu comentario
      </label>
      <Textarea
        id={`review-${checkin.id}`}
        rows={2}
        value={comment}
        placeholder="¡Bien! Bajaste 1 cm de cintura. Sigue así."
        onChange={(e) => setComment(e.target.value)}
      />
      <FormError message={error ?? (review.isError ? errorMessage(review.error) : null)} />
      <Button type="submit" className="self-start" disabled={review.isPending}>
        {review.isPending ? "Guardando…" : "Marcar revisado"}
      </Button>
    </form>
  )
}

export function CheckinsTab({ clientId }: { clientId: string }) {
  const checkins = useCheckins(clientId)
  if (checkins.isPending) return <LoadingRows rows={4} />
  if (checkins.isError) return <ErrorState error={checkins.error} onRetry={() => checkins.refetch()} />
  if (checkins.data.length === 0)
    return (
      <EmptyState
        icon={ClipboardCheckIcon}
        title="Aún no envía check-ins"
        description="Los envía desde la app con su peso, medidas y fotos."
      />
    )
  const sorted = [...checkins.data].sort(
    (a, b) => (a.review ? 1 : 0) - (b.review ? 1 : 0) || b.date.localeCompare(a.date),
  )
  return (
    <ul className="flex flex-col gap-3">
      {sorted.map((c) => (
        <li
          key={c.id}
          className="flex flex-col gap-3 rounded-xl border bg-card p-4"
          aria-label={`Check-in del ${formatDate(c.date)}`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold">{formatDate(c.date, { weekday: "long" })}</span>
            <span className="flex-1" />
            {c.review ? <Pill tone="success">Revisado</Pill> : <Pill tone="warning">Por revisar</Pill>}
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
            {c.weightKg !== null ? (
              <div>
                <dt className="text-muted-foreground text-xs">Peso</dt>
                <dd className="font-bold tabular-nums">{formatNumber(c.weightKg, 1)} kg</dd>
              </div>
            ) : null}
            {c.bodyFatPct !== null ? (
              <div>
                <dt className="text-muted-foreground text-xs">Grasa</dt>
                <dd className="font-bold tabular-nums">{formatNumber(c.bodyFatPct, 1)} %</dd>
              </div>
            ) : null}
            {Object.entries(c.measurements).map(([k, v]) => (
              <div key={k}>
                <dt className="text-muted-foreground text-xs">{MEASUREMENT_LABEL[k] ?? k}</dt>
                <dd className="font-bold tabular-nums">{formatNumber(v, 1)} cm</dd>
              </div>
            ))}
          </dl>
          {c.note ? <p className="rounded-lg bg-muted px-3 py-2 text-sm">“{c.note}”</p> : null}
          {c.photoUrls.length > 0 ? (
            <ul className="flex gap-2">
              {c.photoUrls.map((u) => {
                const src = fileUrl(u) ?? ""
                return (
                  <li key={u}>
                    <a href={src} target="_blank" rel="noreferrer">
                      <img src={src} alt="Foto del check-in" className="h-28 w-21 rounded-lg object-cover" />
                    </a>
                  </li>
                )
              })}
            </ul>
          ) : null}
          {c.review ? (
            <p className="flex items-start gap-2 text-sm">
              <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
              <span>
                <strong>{c.review.by.name}</strong>: {c.review.comment}
                <span className="block text-muted-foreground text-xs">{formatDateTime(c.review.at)}</span>
              </span>
            </p>
          ) : (
            <ReviewForm checkin={c} clientId={clientId} />
          )}
        </li>
      ))}
    </ul>
  )
}
