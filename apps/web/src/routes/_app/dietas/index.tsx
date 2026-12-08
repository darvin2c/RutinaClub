import { createFileRoute, Link } from "@tanstack/react-router"
import { PlusIcon, SaladIcon } from "lucide-react"
import { EmptyState, ErrorState, LoadingRows, PageHeader, PageShell } from "@/components/page"
import { buttonVariants } from "@/components/ui/button"
import { formatNumber } from "@/lib/format"
import { canEditDiets } from "@/lib/permissions"
import { useDietTemplates } from "@/lib/queries"
import { useOrg } from "@/lib/session"

export const Route = createFileRoute("/_app/dietas/")({ component: DietsPage })

function DietsPage() {
  const { role } = useOrg()
  const diets = useDietTemplates()
  const newButton = canEditDiets(role) ? (
    <Link to="/dietas/$dietId" params={{ dietId: "nueva" }} className={buttonVariants()}>
      <PlusIcon />
      <span className="max-sm:sr-only">Nueva dieta</span>
    </Link>
  ) : null
  return (
    <PageShell>
      <PageHeader title="Dietas" subtitle="Plantillas con meta, comidas e intercambios." actions={newButton} />
      {diets.isPending ? (
        <LoadingRows rows={4} />
      ) : diets.isError ? (
        <ErrorState error={diets.error} onRetry={() => diets.refetch()} />
      ) : diets.data.length === 0 ? (
        <EmptyState
          icon={SaladIcon}
          title="Aún no hay plantillas"
          description="Arma una dieta con meta de kcal, comidas e intercambios por grupo."
          action={newButton}
        />
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(280px,100%),1fr))] gap-3">
          {diets.data.map((d) => (
            <li key={d.id}>
              <Link
                to="/dietas/$dietId"
                params={{ dietId: d.id }}
                className="flex h-full flex-col gap-1 rounded-xl border bg-card p-4 transition-colors hover:border-input"
              >
                <span className="font-bold">{d.name}</span>
                <span className="text-muted-foreground text-sm">
                  {formatNumber(d.kcalTarget)} kcal · {d.meals.length} {d.meals.length === 1 ? "comida" : "comidas"}
                </span>
                <span className="text-muted-foreground text-xs">
                  P {formatNumber(d.proteinG)} g · C {formatNumber(d.carbsG)} g · G {formatNumber(d.fatG)} g
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PageShell>
  )
}
