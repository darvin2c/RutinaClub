import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import { ArrowLeftIcon, MessageSquareIcon } from "lucide-react"
import { z } from "zod"
import { CheckinsTab } from "@/components/client/checkins-tab"
import { DietTab } from "@/components/client/diet-tab"
import { MealsTab } from "@/components/client/meals-tab"
import { ProgressTab } from "@/components/client/progress-tab"
import { RoutineTab } from "@/components/client/routine-tab"
import { SummaryTab } from "@/components/client/summary-tab"
import { WorkoutsTab } from "@/components/client/workouts-tab"
import { ClientStatePill } from "@/components/client-state"
import { MessageThread } from "@/components/message-thread"
import { NotificationsBell } from "@/components/notifications-bell"
import { ErrorState, LoadingRows, PageShell } from "@/components/page"
import { PersonAvatar } from "@/components/person-avatar"
import { buttonVariants } from "@/components/ui/button"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { isManager } from "@/lib/permissions"
import { useClient } from "@/lib/queries"
import { useOrg } from "@/lib/session"
import { cn } from "@/lib/utils"

const TABS = [
  { key: "resumen", label: "Resumen" },
  { key: "rutina", label: "Rutina" },
  { key: "dieta", label: "Dieta" },
  { key: "entrenamientos", label: "Entrenamientos" },
  { key: "comidas", label: "Comidas" },
  { key: "progreso", label: "Progreso" },
  { key: "checkins", label: "Check-ins" },
  { key: "mensajes", label: "Mensajes" },
] as const
type TabKey = (typeof TABS)[number]["key"]

export const Route = createFileRoute("/_app/clientes/$clientId")({
  validateSearch: z.object({
    tab: z
      .enum(["resumen", "rutina", "dieta", "entrenamientos", "comidas", "progreso", "checkins", "mensajes"])
      .optional()
      .catch(undefined),
  }),
  component: ClientPage,
})

function ClientPage() {
  const { clientId } = Route.useParams()
  const { tab = "resumen" } = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const client = useClient(clientId)
  const { role } = useOrg()

  function setTab(next: TabKey) {
    navigate({ search: { tab: next === "resumen" ? undefined : next }, replace: true })
  }

  return (
    <PageShell>
      <div className="flex items-center gap-2">
        <SidebarTrigger className="-ml-2 size-10 md:hidden" aria-label="Abrir menú" />
        <Link
          to="/clientes"
          className="flex items-center gap-1 font-semibold text-muted-foreground text-sm hover:text-foreground"
        >
          <ArrowLeftIcon className="size-4" aria-hidden />
          Clientes
        </Link>
        <NotificationsBell className="ml-auto" />
      </div>
      {client.isPending ? (
        <LoadingRows rows={5} />
      ) : client.isError ? (
        <ErrorState
          error={client.error}
          onRetry={() => client.refetch()}
          hint={
            isManager(role)
              ? undefined
              : "Solo ves a los clientes que tienes asignados. Si debería ser tuyo, pídeselo al dueño o a un administrador."
          }
          action={
            <Link to="/clientes" className={buttonVariants({ variant: "outline", size: "sm" })}>
              Volver a clientes
            </Link>
          }
        />
      ) : (
        <>
          <header className="flex flex-wrap items-center gap-3">
            <PersonAvatar name={client.data.person.name} image={client.data.person.image} className="size-12 text-sm" />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <h1 className="line-clamp-2 break-words font-bold text-[17px] tracking-tight md:text-2xl">
                {client.data.person.name}
              </h1>
              <span className="flex flex-wrap items-center gap-2 text-muted-foreground text-sm">
                <ClientStatePill client={client.data} />
                {client.data.person.email}
              </span>
            </div>
            <button type="button" className={buttonVariants({ variant: "outline" })} onClick={() => setTab("mensajes")}>
              <MessageSquareIcon />
              Escribir
            </button>
          </header>

          <div
            role="tablist"
            aria-label="Secciones del cliente"
            className="-mx-4 flex gap-1 overflow-x-auto border-b px-4 sm:-mx-6 sm:px-6"
          >
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                id={`tab-${t.key}`}
                aria-selected={tab === t.key}
                aria-controls={`panel-${t.key}`}
                tabIndex={tab === t.key ? 0 : -1}
                onClick={() => setTab(t.key)}
                onKeyDown={(e) => {
                  const i = TABS.findIndex((x) => x.key === t.key)
                  const next =
                    e.key === "ArrowRight"
                      ? TABS[(i + 1) % TABS.length]
                      : e.key === "ArrowLeft"
                        ? TABS[(i - 1 + TABS.length) % TABS.length]
                        : e.key === "Home"
                          ? TABS[0]
                          : e.key === "End"
                            ? TABS[TABS.length - 1]
                            : undefined
                  if (!next) return
                  e.preventDefault()
                  setTab(next.key)
                  document.getElementById(`tab-${next.key}`)?.focus()
                }}
                className={cn(
                  "-mb-px shrink-0 border-b-2 px-3 py-2 font-semibold text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  tab === t.key
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div
            key={tab}
            role="tabpanel"
            id={`panel-${tab}`}
            aria-labelledby={`tab-${tab}`}
            className="min-w-0 duration-200 animate-in fade-in-0"
          >
            {tab === "resumen" ? <SummaryTab client={client.data} /> : null}
            {tab === "rutina" ? <RoutineTab client={client.data} /> : null}
            {tab === "dieta" ? <DietTab client={client.data} /> : null}
            {tab === "entrenamientos" ? <WorkoutsTab clientId={clientId} /> : null}
            {tab === "comidas" ? <MealsTab clientId={clientId} /> : null}
            {tab === "progreso" ? <ProgressTab clientId={clientId} /> : null}
            {tab === "checkins" ? <CheckinsTab clientId={clientId} /> : null}
            {tab === "mensajes" ? (
              <MessageThread clientId={clientId} clientName={client.data.person.name} className="h-[60vh]" />
            ) : null}
          </div>
        </>
      )}
    </PageShell>
  )
}
