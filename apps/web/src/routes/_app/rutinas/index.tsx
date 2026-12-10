import { createFileRoute, Link } from "@tanstack/react-router"
import { DumbbellIcon, PlusIcon } from "lucide-react"
import { EmptyState, ErrorState, LoadingRows, PageHeader, PageShell } from "@/components/page"
import { buttonVariants } from "@/components/ui/button"
import { canEditRoutines } from "@/lib/permissions"
import { useRoutineTemplates } from "@/lib/queries"
import { useOrg } from "@/lib/session"

export const Route = createFileRoute("/_app/rutinas/")({ component: RoutinesPage })

function RoutinesPage() {
  const { role } = useOrg()
  const canEdit = canEditRoutines(role)
  const routines = useRoutineTemplates()
  const newButton = canEdit ? (
    <Link to="/rutinas/$routineId" params={{ routineId: "nueva" }} className={buttonVariants()}>
      <PlusIcon />
      <span className="max-sm:sr-only">Nueva rutina</span>
    </Link>
  ) : null

  return (
    <PageShell>
      <PageHeader title="Rutinas" subtitle="Plantillas para asignar a tus clientes." actions={newButton} />
      {routines.isPending ? (
        <LoadingRows rows={4} />
      ) : routines.isError ? (
        <ErrorState error={routines.error} onRetry={() => routines.refetch()} />
      ) : routines.data.length === 0 ? (
        <EmptyState
          icon={DumbbellIcon}
          title="Aún no hay plantillas"
          description="Arma una rutina con días y ejercicios y asígnala a quien quieras."
          action={newButton}
        />
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(280px,100%),1fr))] gap-3">
          {routines.data.map((r) => {
            const exercises = r.days.reduce((n, d) => n + d.exercises.length, 0)
            return (
              <li key={r.id}>
                <Link
                  to="/rutinas/$routineId"
                  params={{ routineId: r.id }}
                  className="flex h-full flex-col gap-1 rounded-xl border bg-card p-4 transition-colors hover:border-input"
                >
                  <span className="font-bold">{r.name}</span>
                  <span className="text-muted-foreground text-sm">
                    {r.days.length} {r.days.length === 1 ? "día" : "días"} · {exercises}{" "}
                    {exercises === 1 ? "ejercicio" : "ejercicios"}
                  </span>
                  {r.description ? (
                    <span className="line-clamp-2 text-muted-foreground text-xs">{r.description}</span>
                  ) : null}
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </PageShell>
  )
}
