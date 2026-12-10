import { PencilIcon, RepeatIcon, SaladIcon } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { AssignDialog } from "@/components/assign-dialog"
import { DietEditor } from "@/components/diet/diet-editor"
import { DietView } from "@/components/diet/diet-view"
import { EmptyState, ErrorState, LoadingRows } from "@/components/page"
import { Button } from "@/components/ui/button"
import type { ClientDetail } from "@/lib/api-types"
import { formatDate } from "@/lib/format"
import { canEditDiets } from "@/lib/permissions"
import { useAssignDiet, useClientDiet, useDietTemplates } from "@/lib/queries"
import { useOrg } from "@/lib/session"

export function DietTab({ client }: { client: ClientDetail }) {
  const { role } = useOrg()
  // El entrenador edita dietas solo si el cliente no tiene nutricionista.
  const canEdit = canEditDiets(role) && !(role === "trainer" && client.nutritionist)
  const diet = useClientDiet(client.person.id)
  const templates = useDietTemplates()
  const assign = useAssignDiet()
  const [assigning, setAssigning] = useState(false)
  const [editing, setEditing] = useState(false)

  const dialog = canEdit ? (
    <AssignDialog
      open={assigning}
      onOpenChange={(o) => {
        setAssigning(o)
        if (!o) assign.reset()
      }}
      title="Asignar dieta"
      description={`${client.person.name} recibe una copia: lo que cambies en la suya no toca la plantilla.`}
      templates={templates.data ?? []}
      loading={templates.isPending}
      pending={assign.isPending}
      error={assign.error}
      onAssign={(dietId, startDate) =>
        assign.mutate(
          { dietId, clientId: client.person.id, startDate },
          {
            onSuccess: () => {
              setAssigning(false)
              toast.success("Dieta asignada")
            },
          },
        )
      }
    />
  ) : null

  if (diet.isPending) return <LoadingRows rows={4} />
  if (diet.isError) return <ErrorState error={diet.error} onRetry={() => diet.refetch()} />
  const current = diet.data
  if (!current) {
    return (
      <>
        <EmptyState
          icon={SaladIcon}
          title="Sin dieta asignada"
          description={
            canEdit ? "Elige una plantilla y la fecha en que empieza." : "Su nutricionista le asigna la dieta."
          }
          action={
            canEdit ? (
              <Button onClick={() => setAssigning(true)}>
                <RepeatIcon />
                Asignar plantilla
              </Button>
            ) : null
          }
        />
        {dialog}
      </>
    )
  }
  if (editing) {
    return (
      <DietEditor
        diet={current}
        isTemplate={false}
        onCancel={() => setEditing(false)}
        onSaved={() => {
          setEditing(false)
          toast.success("Dieta guardada")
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
            {current.startDate ? `Desde el ${formatDate(current.startDate)}` : "Sin fecha de inicio"}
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
      <DietView diet={current} />
      {dialog}
    </div>
  )
}
