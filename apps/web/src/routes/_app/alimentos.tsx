import { useForm } from "@tanstack/react-form"
import { createFileRoute } from "@tanstack/react-router"
import { AppleIcon, PlusIcon, SearchIcon } from "lucide-react"
import { useRef, useState } from "react"
import { toast } from "sonner"
import { FieldShell, FormError, TextField } from "@/components/form"
import { NativeSelect } from "@/components/native-select"
import { EmptyState, ErrorState, LoadingRows, LoadMore, PageHeader, PageShell, Pill } from "@/components/page"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { errorMessage } from "@/lib/api"
import { type FoodForm, foodFormSchema, foodFormToInput } from "@/lib/food-form"
import { formatNumber } from "@/lib/format"
import { canEditDiets } from "@/lib/permissions"
import { useCreateFood, useExchangeGroups, useFoods } from "@/lib/queries"
import { useOrg } from "@/lib/session"
import { useDebounced } from "@/lib/use-debounced"
import { useSlashToSearch } from "@/lib/use-keys"
import { cn } from "@/lib/utils"

export const Route = createFileRoute("/_app/alimentos")({ component: FoodsPage })

function NewFoodDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const groups = useExchangeGroups()
  const create = useCreateFood()
  const form = useForm({
    defaultValues: {
      name: "",
      group: "",
      isDish: false,
      kcal: Number.NaN,
      proteinG: Number.NaN,
      carbsG: Number.NaN,
      fatG: Number.NaN,
      fiberG: null,
      portions: "",
    } as FoodForm,
    validators: { onSubmit: foodFormSchema },
    onSubmit: async ({ value, formApi }) => {
      const res = await create.mutateAsync(foodFormToInput(value)).catch(() => null)
      if (res) {
        toast.success("Alimento guardado")
        formApi.reset()
        onOpenChange(false)
      }
    },
  })
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Nuevo alimento</DialogTitle>
          <DialogDescription>Valores por 100 g. Solo lo ve tu organización.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            form.handleSubmit()
          }}
        >
          <form.Field name="name">
            {(f) => <TextField field={f} label="Nombre" placeholder="Pan de molde integral" />}
          </form.Field>
          <form.Field name="group">
            {(f) => (
              <FieldShell field={f} label="Grupo">
                <NativeSelect id={f.name} value={f.state.value} onChange={(e) => f.handleChange(e.target.value)}>
                  <option value="">Elige un grupo</option>
                  {(groups.data ?? []).map((g) => (
                    <option key={g.key} value={g.key}>
                      {g.name}
                    </option>
                  ))}
                </NativeSelect>
              </FieldShell>
            )}
          </form.Field>
          <form.Field name="isDish">
            {(f) => (
              <Label className="flex items-center gap-2 font-normal">
                <Checkbox checked={f.state.value} onCheckedChange={(v) => f.handleChange(v === true)} />
                Es un plato preparado
              </Label>
            )}
          </form.Field>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <form.Field name="kcal">{(f) => <TextField field={f} label="kcal" type="number" min={0} />}</form.Field>
            <form.Field name="proteinG">
              {(f) => <TextField field={f} label="Proteína" type="number" min={0} step={0.1} />}
            </form.Field>
            <form.Field name="carbsG">
              {(f) => <TextField field={f} label="Carbohid." type="number" min={0} step={0.1} />}
            </form.Field>
            <form.Field name="fatG">
              {(f) => <TextField field={f} label="Grasas" type="number" min={0} step={0.1} />}
            </form.Field>
            <form.Field name="fiberG">
              {(f) => (
                <FieldShell field={f} label="Fibra">
                  <Input
                    id={f.name}
                    type="number"
                    min={0}
                    step={0.1}
                    value={f.state.value ?? ""}
                    onChange={(e) => f.handleChange(e.target.value === "" ? null : e.target.valueAsNumber)}
                  />
                </FieldShell>
              )}
            </form.Field>
          </div>
          <form.Field name="portions">
            {(f) => (
              <FieldShell field={f} label="Porciones caseras" hint="Una por línea: «1 taza = 160». Opcional.">
                <Textarea
                  id={f.name}
                  rows={3}
                  value={f.state.value}
                  onChange={(e) => f.handleChange(e.target.value)}
                  onBlur={f.handleBlur}
                />
              </FieldShell>
            )}
          </form.Field>
          <FormError message={create.isError ? errorMessage(create.error) : null} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? "Guardando…" : "Guardar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function FoodsPage() {
  const searchInput = useRef<HTMLInputElement>(null)
  useSlashToSearch(searchInput)
  const { role } = useOrg()
  const [q, setQ] = useState("")
  const [group, setGroup] = useState("")
  const [dishes, setDishes] = useState(false)
  const [creating, setCreating] = useState(false)
  const debounced = useDebounced(q.trim())
  const groups = useExchangeGroups()
  const foods = useFoods(debounced, group, dishes)
  const groupName = (key: string) => groups.data?.find((g) => g.key === key)?.name ?? key

  return (
    <PageShell>
      <PageHeader
        title="Alimentos"
        subtitle="Tabla peruana del INS y los alimentos propios de tu organización. Valores por 100 g."
        actions={
          canEditDiets(role) ? (
            <Button onClick={() => setCreating(true)}>
              <PlusIcon />
              <span className="max-sm:sr-only">Nuevo alimento</span>
            </Button>
          ) : null
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex flex-[1_1_240px]">
          <SearchIcon className="absolute top-2.5 left-3 size-4 text-muted-foreground" aria-hidden />
          <Input
            ref={searchInput}
            aria-keyshortcuts="/"
            aria-label="Buscar alimento"
            placeholder="Buscar alimento o plato"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="pl-9"
          />
        </div>
        <NativeSelect aria-label="Grupo" value={group} onChange={(e) => setGroup(e.target.value)} className="w-44">
          <option value="">Todos los grupos</option>
          {(groups.data ?? []).map((g) => (
            <option key={g.key} value={g.key}>
              {g.name}
            </option>
          ))}
        </NativeSelect>
        <button
          type="button"
          aria-pressed={dishes}
          onClick={() => setDishes(!dishes)}
          className={cn(
            "h-8 rounded-full border px-3 font-semibold text-[13px]",
            dishes
              ? "border-primary-soft bg-primary-soft text-primary-soft-foreground"
              : "border-input bg-background hover:bg-muted",
          )}
        >
          Solo platos
        </button>
      </div>
      {foods.isPending ? (
        <LoadingRows rows={6} />
      ) : foods.isError ? (
        <ErrorState error={foods.error} onRetry={() => foods.refetch()} />
      ) : foods.items.length === 0 ? (
        <EmptyState icon={AppleIcon} title="No hay alimentos con esa búsqueda." />
      ) : (
        <>
          {/* Móvil: una tarjeta por alimento con sus macros. */}
          <ul className={cn("flex flex-col gap-2 md:hidden", foods.isFetching && "opacity-70")}>
            {foods.items.map((f) => (
              <li key={f.id} className="flex flex-col gap-1.5 rounded-xl border bg-card p-3">
                <span className="flex items-start justify-between gap-3">
                  <span className="flex flex-wrap items-center gap-1.5 font-semibold text-sm leading-snug">
                    {f.name}
                    {f.isDish ? <Pill tone="neutral">Plato</Pill> : null}
                    {f.orgId ? <Pill tone="neutral">Propio</Pill> : null}
                  </span>
                  <span className="shrink-0 font-bold text-sm tabular-nums">{formatNumber(f.per100g.kcal)} kcal</span>
                </span>
                <span className="text-muted-foreground text-xs">
                  {groupName(f.group)} · P {formatNumber(f.per100g.proteinG, 1)} g · C{" "}
                  {formatNumber(f.per100g.carbsG, 1)} g · G {formatNumber(f.per100g.fatG, 1)} g
                </span>
                {f.portions.length > 0 ? (
                  <span className="text-muted-foreground text-xs">
                    {f.portions.map((p) => `${p.label} = ${formatNumber(p.grams)} g`).join(" · ")}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
          <div
            className={cn(
              "hidden overflow-x-auto rounded-xl border bg-card md:block",
              foods.isFetching && "opacity-70",
            )}
          >
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="bg-muted text-left text-muted-foreground text-xs">
                  <th className="px-3 py-2.5 font-bold">Alimento</th>
                  <th className="px-3 py-2.5 font-bold">Grupo</th>
                  <th className="px-3 py-2.5 text-right font-bold">kcal</th>
                  <th className="px-3 py-2.5 text-right font-bold">Proteína</th>
                  <th className="px-3 py-2.5 text-right font-bold">Carbohid.</th>
                  <th className="px-3 py-2.5 text-right font-bold">Grasas</th>
                  <th className="px-3 py-2.5 font-bold">Porciones</th>
                </tr>
              </thead>
              <tbody>
                {foods.items.map((f) => (
                  <tr key={f.id} className="border-t">
                    <td className="px-3 py-2">
                      <span className="flex flex-wrap items-center gap-1.5 font-semibold">
                        {f.name}
                        {f.isDish ? <Pill tone="neutral">Plato</Pill> : null}
                        {f.orgId ? <Pill tone="neutral">Propio</Pill> : null}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">{groupName(f.group)}</td>
                    <td className="px-3 py-2 text-right font-bold tabular-nums">{formatNumber(f.per100g.kcal)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatNumber(f.per100g.proteinG, 1)} g</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatNumber(f.per100g.carbsG, 1)} g</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatNumber(f.per100g.fatG, 1)} g</td>
                    <td className="px-3 py-2 text-muted-foreground text-xs">
                      {f.portions.map((p) => `${p.label} = ${formatNumber(p.grams)} g`).join(" · ") || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <LoadMore
            hasMore={!!foods.hasNextPage}
            loading={foods.isFetchingNextPage}
            onMore={() => foods.fetchNextPage()}
            label="Mostrar más alimentos"
          />
        </>
      )}
      <p className="text-muted-foreground text-xs">
        Fuente: INS/CENAN, Tablas Peruanas de Composición de Alimentos 2023.
      </p>
      <NewFoodDialog open={creating} onOpenChange={setCreating} />
    </PageShell>
  )
}
