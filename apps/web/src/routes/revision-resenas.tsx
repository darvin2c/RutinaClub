import type { AdminReview, ReviewTag } from "@easygym/shared/api-ia-types"
import { useQueryClient } from "@tanstack/react-query"
import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router"
import { FlagIcon, LogOutIcon, MessageSquareQuoteIcon, ShieldAlertIcon, StarIcon } from "lucide-react"
import { useId, useState } from "react"
import { toast } from "sonner"
import { z } from "zod"
import { RutinaClubLogo } from "@/components/brand/rutina-club-logo"
import { FormError } from "@/components/form"
import { EmptyState, ErrorState, LoadingRows, LoadMore, Pill } from "@/components/page"
import { Button, buttonVariants } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { errorMessage } from "@/lib/api"
import { authClient } from "@/lib/auth-client"
import { formatDateTime } from "@/lib/format"
import { type ReviewQueue, useAdminReviews, useDecideReview } from "@/lib/queries"
import { meQueryOptions, staffMemberships, useMe } from "@/lib/session"

const searchSchema = z.object({
  estado: z.enum(["retenidas", "publicadas", "quitadas"]).optional().catch(undefined),
})

/** Revisión de reseñas del catálogo: solo el equipo de Rutina Club (`platformRole = "staff"`), sin organización. */
export const Route = createFileRoute("/revision-resenas")({
  validateSearch: searchSchema,
  beforeLoad: async ({ context, location }) => {
    const me = await context.queryClient.ensureQueryData(meQueryOptions)
    if (!me) throw redirect({ to: "/entrar", search: { redirect: location.href } })
    if (me.user.platformRole !== "staff") throw redirect({ to: "/" })
  },
  component: ReviewsPage,
})

const QUEUE: Record<NonNullable<z.infer<typeof searchSchema>["estado"]>, ReviewQueue> = {
  retenidas: "held",
  publicadas: "published",
  quitadas: "removed",
}

const TAG_LABEL: Record<ReviewTag, string> = {
  responde_rapido: "Responde rápido",
  explica_bien: "Explica bien",
  planes_a_medida: "Planes a mi medida",
  me_motiva: "Me motiva",
}

const EMPTY: Record<ReviewQueue, { title: string; description: string }> = {
  held: { title: "Nada por revisar", description: "Cuando una reseña quede retenida, aparece aquí." },
  published: { title: "Aún no hay reseñas publicadas", description: "Las que se ven en el catálogo aparecen aquí." },
  removed: { title: "No hay reseñas quitadas", description: "Las que quites aparecen aquí, por si cambias de idea." },
}

function ReviewsPage() {
  const me = useMe()
  const { estado = "retenidas" } = Route.useSearch()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const hasPanel = me.data ? staffMemberships(me.data).length > 0 : false

  async function signOut() {
    await authClient.signOut().catch(() => undefined)
    queryClient.clear()
    navigate({ to: "/entrar" })
  }

  return (
    <main className="marca-plataforma colores-plataforma flex min-h-svh flex-col bg-canvas text-foreground">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-16 w-full max-w-3xl items-center gap-3 px-4 sm:px-8">
          <RutinaClubLogo className="h-6 shrink-0" />
          <div className="ml-auto flex items-center gap-1">
            {hasPanel ? (
              <Link to="/" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                Ir al panel
              </Link>
            ) : null}
            <Button variant="ghost" size="sm" onClick={signOut}>
              <LogOutIcon className="size-4" aria-hidden />
              Salir
            </Button>
          </div>
        </div>
      </header>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 pt-6 pb-12 sm:px-8 sm:pt-10">
        <header className="flex flex-col gap-1.5">
          <h1 className="font-bold text-2xl tracking-tight">Reseñas del catálogo</h1>
          <p className="max-w-prose text-muted-foreground text-sm leading-relaxed">
            Una reseña retenida no se ve en el catálogo ni cuenta en las estrellas hasta que decidas. Cada decisión
            lleva un porqué, que queda guardado.
          </p>
        </header>
        <Tabs
          value={estado}
          onValueChange={(v) => navigate({ to: "/revision-resenas", search: { estado: v as typeof estado } })}
        >
          <TabsList>
            <TabsTrigger value="retenidas">Retenidas</TabsTrigger>
            <TabsTrigger value="publicadas">Publicadas</TabsTrigger>
            <TabsTrigger value="quitadas">Quitadas</TabsTrigger>
          </TabsList>
        </Tabs>
        <ReviewQueueList status={QUEUE[estado]} />
      </div>
    </main>
  )
}

/** Una cola (retenidas, publicadas o quitadas), con «Mostrar más». */
export function ReviewQueueList({ status }: { status: ReviewQueue }) {
  const reviews = useAdminReviews(status)
  const items = reviews.data?.pages.flatMap((p) => p.items) ?? []
  if (reviews.isPending) return <LoadingRows rows={3} />
  if (reviews.isError) return <ErrorState error={reviews.error} onRetry={() => reviews.refetch()} />
  if (items.length === 0) return <EmptyState icon={MessageSquareQuoteIcon} {...EMPTY[status]} />
  return (
    <>
      <ul className="flex flex-col gap-3">
        {items.map((r) => (
          <li key={r.id}>
            <ReviewCard review={r} />
          </li>
        ))}
      </ul>
      <LoadMore
        hasMore={!!reviews.hasNextPage}
        loading={reviews.isFetchingNextPage}
        onMore={() => reviews.fetchNextPage()}
      />
    </>
  )
}

function Stars({ value }: { value: number }) {
  return (
    <span className="flex items-center gap-0.5" role="img" aria-label={`${value} de 5 estrellas`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <StarIcon
          key={n}
          aria-hidden
          className={n <= value ? "size-4 fill-warning text-warning" : "size-4 text-muted-foreground/40"}
        />
      ))}
    </span>
  )
}

function ReviewCard({ review: r }: { review: AdminReview }) {
  const [deciding, setDeciding] = useState<"published" | "removed" | null>(null)
  const pro = r.professional.name || "el profesional"
  return (
    <article className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Stars value={r.stars} />
        <p className="min-w-0 text-sm">
          <span className="font-bold">{r.author.displayName}</span>
          <span className="text-muted-foreground"> sobre </span>
          <span className="font-bold">{pro}</span>
        </p>
        <span className="text-muted-foreground text-xs sm:ml-auto">{formatDateTime(r.createdAt)}</span>
      </div>
      {r.queued || r.reports > 0 || r.moderation?.reason ? (
        <div className="flex flex-wrap gap-1.5">
          {r.queued ? <Pill tone="warning">Espera a una persona</Pill> : null}
          {r.reports > 0 ? (
            <Pill tone="danger">
              <FlagIcon className="mr-1 size-3" aria-hidden />
              {r.reports === 1 ? "1 reporte" : `${r.reports} reportes`}
            </Pill>
          ) : null}
          {r.moderation?.reason ? (
            <Pill tone="neutral">
              <ShieldAlertIcon className="mr-1 size-3" aria-hidden />
              Revisión automática: {r.moderation.reason}
            </Pill>
          ) : null}
        </div>
      ) : null}
      {r.comment ? (
        <blockquote className="border-l-2 pl-3 text-[15px] leading-relaxed">{r.comment}</blockquote>
      ) : (
        <p className="text-muted-foreground text-sm">Sin comentario: solo estrellas.</p>
      )}
      {r.tags.length ? (
        <div className="flex flex-wrap gap-1.5">
          {r.tags.map((t) => (
            <Pill key={t} tone="neutral">
              {TAG_LABEL[t] ?? t}
            </Pill>
          ))}
        </div>
      ) : null}
      {r.reply ? (
        <p className="rounded-lg bg-muted px-3 py-2 text-sm">
          <span className="font-bold">Respuesta de {pro}: </span>
          {r.reply.text}
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
        {r.status !== "removed" ? (
          <Button variant="destructive" onClick={() => setDeciding("removed")}>
            Quitar
          </Button>
        ) : null}
        {r.status !== "published" ? <Button onClick={() => setDeciding("published")}>Publicar</Button> : null}
      </div>
      <DecideDialog review={r} decision={deciding} onClose={() => setDeciding(null)} />
    </article>
  )
}

const NOTE_MAX = 300

function DecideDialog({
  review: r,
  decision,
  onClose,
}: {
  review: AdminReview
  decision: "published" | "removed" | null
  onClose: () => void
}) {
  const uid = useId()
  const decide = useDecideReview()
  const [note, setNote] = useState("")
  const [missing, setMissing] = useState(false)
  const pro = r.professional.name || "el profesional"
  const publish = decision === "published"

  function close() {
    setNote("")
    setMissing(false)
    decide.reset()
    onClose()
  }

  return (
    <Dialog open={decision !== null} onOpenChange={(o) => (o ? null : close())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {publish ? "Publicar" : "Quitar"} la reseña de {r.author.displayName}
          </DialogTitle>
          <DialogDescription>
            {publish
              ? `Se ve en el catálogo y cuenta en las estrellas de ${pro}. Sus reportes quedan resueltos.`
              : `Deja de verse en el catálogo y no cuenta en las estrellas de ${pro}.`}
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (!decision) return
            if (!note.trim()) return setMissing(true)
            decide.mutate(
              { id: r.id, status: decision, note: note.trim() },
              {
                onSuccess: () => {
                  toast.success(publish ? "Reseña publicada" : "Reseña quitada")
                  close()
                },
              },
            )
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${uid}-note`} className="font-bold">
              Por qué
            </Label>
            <Textarea
              id={`${uid}-note`}
              value={note}
              onChange={(e) => {
                setNote(e.target.value.slice(0, NOTE_MAX))
                setMissing(false)
              }}
              aria-invalid={missing || undefined}
              aria-describedby={`${uid}-hint`}
              placeholder={publish ? "Los reportes no se sostienen." : "Insulta al profesional."}
              rows={3}
            />
            <p id={`${uid}-hint`} className="text-muted-foreground text-xs">
              Queda guardado con la reseña.
            </p>
            <FormError message={missing ? "Escribe por qué." : null} />
          </div>
          <FormError message={decide.isError ? errorMessage(decide.error) : null} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Cancelar
            </Button>
            <Button type="submit" variant={publish ? "default" : "destructive"} disabled={decide.isPending}>
              {decide.isPending ? "Guardando…" : publish ? "Publicar" : "Quitar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
