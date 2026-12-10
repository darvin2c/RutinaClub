import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import { ArrowLeftIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"
import { ConfirmButton } from "@/components/confirm-button"
import { DietEditor } from "@/components/diet/diet-editor"
import { DietView } from "@/components/diet/diet-view"
import { ErrorState, LoadingRows, PageHeader, PageShell } from "@/components/page"
import { canEditDiets } from "@/lib/permissions"
import { useDeleteDiet, useDiet } from "@/lib/queries"
import { useOrg } from "@/lib/session"

export const Route = createFileRoute("/_app/dietas/$dietId")({ component: DietPage })

function Back() {
  return (
    <Link
      to="/dietas"
      className="flex items-center gap-1 self-start font-semibold text-muted-foreground text-sm hover:text-foreground"
    >
      <ArrowLeftIcon className="size-4" aria-hidden />
      Dietas
    </Link>
  )
}

function DietPage() {
  const { dietId } = Route.useParams()
  const isNew = dietId === "nueva"
  const { role } = useOrg()
  const canEdit = canEditDiets(role)
  const navigate = useNavigate()
  const diet = useDiet(dietId, !isNew)
  const remove = useDeleteDiet()

  if (isNew) {
    return (
      <PageShell>
        <Back />
        <PageHeader title="Nueva dieta" />
        <DietEditor
          diet={null}
          isTemplate
          onCancel={() => navigate({ to: "/dietas" })}
          onSaved={(d) => {
            toast.success("Dieta guardada")
            navigate({ to: "/dietas/$dietId", params: { dietId: d.id }, replace: true })
          }}
        />
      </PageShell>
    )
  }
  return (
    <PageShell>
      <Back />
      {diet.isPending ? (
        <LoadingRows rows={5} />
      ) : diet.isError ? (
        <ErrorState error={diet.error} onRetry={() => diet.refetch()} />
      ) : (
        <>
          <PageHeader
            title={diet.data.name}
            subtitle="Plantilla"
            actions={
              canEdit ? (
                <ConfirmButton
                  label="Eliminar"
                  icon={<Trash2Icon />}
                  title="¿Eliminar esta plantilla?"
                  description="Las dietas ya asignadas a clientes no cambian."
                  confirmLabel="Eliminar"
                  pending={remove.isPending}
                  onConfirm={() =>
                    remove.mutate(diet.data.id, {
                      onSuccess: () => {
                        toast.success("Plantilla eliminada")
                        navigate({ to: "/dietas" })
                      },
                      onError: (e) => toast.error(e.message),
                    })
                  }
                />
              ) : null
            }
          />
          {canEdit ? (
            <DietEditor
              key={diet.data.id}
              diet={diet.data}
              isTemplate
              onSaved={() => toast.success("Dieta guardada")}
            />
          ) : (
            <DietView diet={diet.data} />
          )}
        </>
      )}
    </PageShell>
  )
}
