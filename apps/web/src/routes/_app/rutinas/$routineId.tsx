import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import { ArrowLeftIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"
import { ConfirmButton } from "@/components/confirm-button"
import { ErrorState, LoadingRows, PageHeader, PageShell } from "@/components/page"
import { RoutineEditor } from "@/components/routine/routine-editor"
import { RoutineView } from "@/components/routine/routine-view"
import { canEditRoutines } from "@/lib/permissions"
import { useDeleteRoutine, useRoutine } from "@/lib/queries"
import { useOrg } from "@/lib/session"

export const Route = createFileRoute("/_app/rutinas/$routineId")({ component: RoutinePage })

function Back() {
  return (
    <Link
      to="/rutinas"
      className="flex items-center gap-1 self-start font-semibold text-muted-foreground text-sm hover:text-foreground"
    >
      <ArrowLeftIcon className="size-4" aria-hidden />
      Rutinas
    </Link>
  )
}

function RoutinePage() {
  const { routineId } = Route.useParams()
  const isNew = routineId === "nueva"
  const { role } = useOrg()
  const canEdit = canEditRoutines(role)
  const navigate = useNavigate()
  const routine = useRoutine(routineId, !isNew)
  const remove = useDeleteRoutine()

  if (isNew) {
    return (
      <PageShell>
        <Back />
        <PageHeader title="Nueva rutina" />
        <RoutineEditor
          routine={null}
          isTemplate
          onCancel={() => navigate({ to: "/rutinas" })}
          onSaved={(r) => {
            toast.success("Rutina guardada")
            navigate({ to: "/rutinas/$routineId", params: { routineId: r.id }, replace: true })
          }}
        />
      </PageShell>
    )
  }

  return (
    <PageShell>
      <Back />
      {routine.isPending ? (
        <LoadingRows rows={5} />
      ) : routine.isError ? (
        <ErrorState error={routine.error} onRetry={() => routine.refetch()} />
      ) : (
        <>
          <PageHeader
            title={routine.data.name}
            subtitle={`Plantilla · por ${routine.data.createdBy.name}`}
            actions={
              canEdit ? (
                <ConfirmButton
                  label="Eliminar"
                  icon={<Trash2Icon />}
                  title="¿Eliminar esta plantilla?"
                  description="Las rutinas ya asignadas a clientes no cambian."
                  confirmLabel="Eliminar"
                  pending={remove.isPending}
                  onConfirm={() =>
                    remove.mutate(routine.data.id, {
                      onSuccess: () => {
                        toast.success("Plantilla eliminada")
                        navigate({ to: "/rutinas" })
                      },
                      onError: (e) => toast.error(e.message),
                    })
                  }
                />
              ) : null
            }
          />
          {canEdit ? (
            <RoutineEditor
              key={routine.data.id}
              routine={routine.data}
              isTemplate
              onSaved={() => toast.success("Rutina guardada")}
            />
          ) : (
            <RoutineView routine={routine.data} />
          )}
        </>
      )}
    </PageShell>
  )
}
