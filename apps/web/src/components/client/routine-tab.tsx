import { DumbbellIcon, PencilIcon, RepeatIcon } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { AssignDialog } from "@/components/assign-dialog"
import { EmptyState, ErrorState, LoadingRows } from "@/components/page"
import { RoutineEditor } from "@/components/routine/routine-editor"
import { RoutineView } from "@/components/routine/routine-view"
import { Button } from "@/components/ui/button"
import type { ClientDetail } from "@/lib/api-types"
import { formatDate } from "@/lib/format"
import { canEditRoutines } from "@/lib/permissions"
import { useAssignRoutine, useClientRoutine, useRoutineTemplates } from "@/lib/queries"
import { useOrg } from "@/lib/session"

export function RoutineTab({ client }: { client: ClientDetail }) {
  const { role } = useOrg()
  const canEdit = canEditRoutines(role)
  const routine = useClientRoutine(client.person.id)
  const [assigning, setAssigning] = useState(false)
  const [editing, setEditing] = useState(false)
  const templates = useRoutineTemplates()
  const assign = useAssignRoutine()

  const assignDialog = canEdit ? (
    <AssignDialog
      open={assigning}
      onOpenChange={(o) => {
        setAssigning(o)
        if (!o) assign.reset()
      }}
      title="Asignar rutina"
      description={`${client.person.name} recibe una copia: lo que cambies en la suya no toca la plantilla.`}
      templates={templates.data ?? []}
      loading={templates.isPending}
      pending={assign.isPending}
      error={assign.error}
      onAssign={(routineId, startDate) =>
        assign.mutate(
          { routineId, clientId: client.person.id, startDate },
          {
            onSuccess: () => {
              setAssigning(false)
              toast.success("Rutina asignada")
            },
          },
        )
      }
    />
  ) : null

  if (routine.isPending) return <LoadingRows rows={4} />
  if (routine.isError) return <ErrorState error={routine.error} onRetry={() => routine.refetch()} />

  const current = routine.data
  if (!current) {
    return (
      <>
        <EmptyState
          icon={DumbbellIcon}
          title="Sin rutina asignada"
          description="Elige una plantilla y la fecha en que empieza."
          action={
            canEdit ? (
              <Button onClick={() => setAssigning(true)}>
                <RepeatIcon />
                Asignar plantilla
              </Button>
            ) : null
          }
        />
        {assignDialog}
      </>
    )
  }

  if (editing) {
    return (
      <RoutineEditor
        routine={current}
        isTemplate={false}
        onCancel={() => setEditing(false)}
        onSaved={() => {
          setEditing(false)
          toast.success("Rutina guardada")
        }}
      />
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-[1_1_260px] flex-col">
          <h2 className="font-bold text-[15px]">{current.name}</h2>
          <span className="text-muted-foreground text-sm">
            {current.startDate ? `Desde el ${formatDate(current.startDate)}` : "Sin fecha de inicio"} · por{" "}
            {current.createdBy.name}
          </span>
        </div>
        {canEdit ? (
          <>
            <Button variant="outline" onClick={() => setAssigning(true)}>
              <RepeatIcon />
              Cambiar por plantilla
            </Button>
            <Button onClick={() => setEditing(true)}>
              <PencilIcon />
              Editar la suya
            </Button>
          </>
        ) : null}
      </div>
      {current.description ? <p className="text-muted-foreground text-sm">{current.description}</p> : null}
      <RoutineView routine={current} />
      {assignDialog}
    </div>
  )
}
