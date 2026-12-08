import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { type FormEvent, useCallback, useId, useState } from "react"
import { FormError } from "@/components/form"
import { Panel } from "@/components/page"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { RestoredDraftNotice, UnsavedGuard } from "@/components/unsaved-guard"
import { errorMessage } from "@/lib/api"
import type { Diet, ExchangeGroup } from "@/lib/api-types"
import {
  type DietDraft,
  dietDraftSchema,
  dietExchangesMacros,
  dietToDraft,
  draftToDietInput,
  EXCHANGE_REFERENCE,
  emptyMeal,
  exchangesMacros,
  type MealDraft,
  macrosKcal,
} from "@/lib/diet-draft"
import { formatNumber } from "@/lib/format"
import { useExchangeGroups, useSaveDiet } from "@/lib/queries"
import { issuesOf, move } from "@/lib/routine-draft"
import { useOrg } from "@/lib/session"
import { useDraft } from "@/lib/use-draft"
import { cn } from "@/lib/utils"

function Num({
  id,
  label,
  value,
  onChange,
  step = 1,
  className,
}: {
  id: string
  label: string
  value: number
  onChange: (v: number) => void
  step?: number
  className?: string
}) {
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <Label htmlFor={id} className="font-semibold text-muted-foreground text-xs">
        {label}
      </Label>
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        min={0}
        step={step}
        value={Number.isNaN(value) ? "" : value}
        onChange={(e) => onChange(e.target.value === "" ? Number.NaN : Number(e.target.value))}
        className="tabular-nums"
      />
    </div>
  )
}

function MealCard({
  meal,
  index,
  count,
  groups,
  onChange,
  onMove,
  onRemove,
}: {
  meal: MealDraft
  index: number
  count: number
  groups: ExchangeGroup[]
  onChange: (m: MealDraft) => void
  onMove: (to: number) => void
  onRemove: () => void
}) {
  const sum = exchangesMacros(meal.exchanges)
  return (
    <section
      className="flex flex-col gap-3 rounded-xl border bg-card p-4"
      aria-label={meal.name || `Comida ${index + 1}`}
    >
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex min-w-[160px] flex-1 flex-col gap-1">
          <Label htmlFor={`meal-name-${meal.key}`} className="font-semibold text-muted-foreground text-xs">
            Comida
          </Label>
          <Input
            id={`meal-name-${meal.key}`}
            value={meal.name}
            onChange={(e) => onChange({ ...meal, name: e.target.value })}
            className="font-bold"
          />
        </div>
        <div className="flex w-28 flex-col gap-1">
          <Label htmlFor={`meal-time-${meal.key}`} className="font-semibold text-muted-foreground text-xs">
            Hora
          </Label>
          <Input
            id={`meal-time-${meal.key}`}
            type="time"
            value={meal.time}
            onChange={(e) => onChange({ ...meal, time: e.target.value })}
          />
        </div>
        <div className="flex gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Subir comida"
            disabled={index === 0}
            onClick={() => onMove(index - 1)}
          >
            <ArrowUpIcon />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Bajar comida"
            disabled={index === count - 1}
            onClick={() => onMove(index + 1)}
          >
            <ArrowDownIcon />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Quitar ${meal.name}`} onClick={onRemove}>
            <Trash2Icon />
          </Button>
        </div>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-semibold text-sm">Intercambios por grupo</legend>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2">
          {groups.map((g) => (
            <Num
              key={g.key}
              id={`meal-${meal.key}-${g.key}`}
              label={g.name}
              step={0.5}
              value={meal.exchanges[g.key] ?? 0}
              onChange={(v) => onChange({ ...meal, exchanges: { ...meal.exchanges, [g.key]: v } })}
            />
          ))}
        </div>
        <p className="text-muted-foreground text-xs" aria-live="polite">
          Suman unas <strong className="text-foreground">{formatNumber(sum.kcal)} kcal</strong> · P{" "}
          {formatNumber(sum.proteinG)} g · C {formatNumber(sum.carbsG)} g · G {formatNumber(sum.fatG)} g
        </p>
      </fieldset>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`meal-menu-${meal.key}`} className="font-semibold text-muted-foreground text-xs">
          Menú de ejemplo
        </Label>
        <Textarea
          id={`meal-menu-${meal.key}`}
          rows={2}
          value={meal.exampleMenu}
          placeholder="1 pan con palta y huevo, 1 taza de papaya…"
          onChange={(e) => onChange({ ...meal, exampleMenu: e.target.value })}
        />
      </div>
    </section>
  )
}

function Totals({ draft }: { draft: DietDraft }) {
  const sum = dietExchangesMacros(draft.meals)
  const macroKcal = macrosKcal(draft.proteinG, draft.carbsG, draft.fatG)
  const diff = sum.kcal - (draft.kcalTarget || 0)
  const pct = draft.kcalTarget ? Math.round((sum.kcal / draft.kcalTarget) * 100) : 0
  const near = draft.kcalTarget > 0 && Math.abs(diff) <= draft.kcalTarget * 0.1
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-muted p-3 text-sm" aria-live="polite">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-muted-foreground">Los intercambios suman</span>
        <span className="font-bold tabular-nums">
          {formatNumber(sum.kcal)} kcal <span className="font-normal text-muted-foreground">({pct}% de la meta)</span>
        </span>
      </div>
      <span className="h-1.5 rounded-full bg-secondary">
        <span className="block h-1.5 rounded-full bg-series-1" style={{ width: `${Math.min(100, pct)}%` }} />
      </span>
      <span className={cn("text-xs", near ? "text-success" : "text-muted-foreground")}>
        {draft.kcalTarget > 0
          ? near
            ? "Cerca de la meta (±10 %)."
            : diff > 0
              ? `Sobran ${formatNumber(diff)} kcal.`
              : `Faltan ${formatNumber(-diff)} kcal.`
          : ""}
      </span>
      <span className="text-muted-foreground text-xs">
        Proteína, carbohidratos y grasas de la meta suman {formatNumber(macroKcal)} kcal. Los intercambios usan valores
        de referencia: el detalle sale de la tabla de alimentos.
      </span>
    </div>
  )
}

export function DietEditor({
  diet,
  isTemplate,
  onSaved,
  onCancel,
}: {
  diet: Diet | null
  isTemplate: boolean
  onSaved?: (diet: Diet) => void
  onCancel?: () => void
}) {
  const uid = useId()
  const { org } = useOrg()
  const initial = useCallback(() => dietToDraft(diet), [diet])
  const { draft, setDraft, dirtyRef, restored, clear, discard } = useDraft<DietDraft>(
    `${org.id}:dieta:${diet?.id ?? "nueva"}`,
    initial,
  )
  const [issues, setIssues] = useState<string[]>([])
  const groupsQuery = useExchangeGroups()
  const groups: ExchangeGroup[] =
    groupsQuery.data ??
    Object.keys(EXCHANGE_REFERENCE).map((key) => ({ key, name: key.charAt(0).toUpperCase() + key.slice(1) }))
  const save = useSaveDiet()
  const set = (patch: Partial<DietDraft>) => setDraft((d) => ({ ...d, ...patch }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (save.isPending) return
    const parsed = dietDraftSchema.safeParse(draft)
    if (!parsed.success) {
      setIssues(issuesOf(parsed.error))
      return
    }
    setIssues([])
    const saved = await save.mutateAsync({ id: diet?.id, input: draftToDietInput(draft, isTemplate) }).catch(() => null)
    if (saved) {
      clear()
      onSaved?.(saved)
    }
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-3">
      <UnsavedGuard dirty={dirtyRef} keepsDraft />
      {restored ? <RestoredDraftNotice onDiscard={discard} /> : null}
      <Panel>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${uid}-diet-name`} className="font-semibold">
            Nombre
          </Label>
          <Input
            id={`${uid}-diet-name`}
            value={draft.name}
            placeholder="Déficit 1,900 kcal"
            onChange={(e) => set({ name: e.target.value })}
          />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Num
            id={`${uid}-diet-kcal`}
            label="Meta (kcal)"
            value={draft.kcalTarget}
            step={50}
            onChange={(v) => set({ kcalTarget: v })}
          />
          <Num
            id={`${uid}-diet-protein`}
            label="Proteína (g)"
            value={draft.proteinG}
            onChange={(v) => set({ proteinG: v })}
          />
          <Num
            id={`${uid}-diet-carbs`}
            label="Carbohidratos (g)"
            value={draft.carbsG}
            onChange={(v) => set({ carbsG: v })}
          />
          <Num id={`${uid}-diet-fat`} label="Grasas (g)" value={draft.fatG} onChange={(v) => set({ fatG: v })} />
        </div>
        <Totals draft={draft} />
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${uid}-diet-notes`} className="font-semibold">
            Notas
          </Label>
          <Textarea
            id={`${uid}-diet-notes`}
            rows={2}
            value={draft.notes}
            placeholder="Tomar 2 litros de agua, evitar frituras…"
            onChange={(e) => set({ notes: e.target.value })}
          />
        </div>
      </Panel>

      {draft.meals.map((meal, i) => (
        <MealCard
          key={meal.key}
          meal={meal}
          index={i}
          count={draft.meals.length}
          groups={groups}
          onChange={(m) => set({ meals: draft.meals.map((x, j) => (j === i ? m : x)) })}
          onMove={(to) => set({ meals: move(draft.meals, i, to) })}
          onRemove={() => set({ meals: draft.meals.filter((_, j) => j !== i) })}
        />
      ))}
      <Button
        type="button"
        variant="outline"
        className="self-start"
        onClick={() => set({ meals: [...draft.meals, emptyMeal(draft.meals.length)] })}
      >
        <PlusIcon />
        Agregar comida
      </Button>

      {issues.length > 0 ? (
        <ul role="alert" className="flex flex-col gap-1 rounded-lg bg-danger-soft px-3 py-2 text-danger text-sm">
          {issues.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      ) : null}
      <FormError message={save.isError ? errorMessage(save.error) : null} />
      <div className="sticky bottom-0 -mx-4 flex gap-2 border-t bg-canvas/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? "Guardando…" : "Guardar dieta"}
        </Button>
        {onCancel ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              discard()
              onCancel()
            }}
          >
            Cancelar
          </Button>
        ) : null}
      </div>
    </form>
  )
}
