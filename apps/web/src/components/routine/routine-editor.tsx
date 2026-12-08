import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { type FormEvent, useCallback, useId, useState } from "react"
import { ExerciseDemoButton } from "@/components/exercise-demo"
import { FormError } from "@/components/form"
import { Panel } from "@/components/page"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { RestoredDraftNotice, UnsavedGuard } from "@/components/unsaved-guard"
import { errorMessage } from "@/lib/api"
import type { Routine } from "@/lib/api-types"
import { EQUIPMENT_LABEL, label, MUSCLE_LABEL } from "@/lib/format"
import { useSaveRoutine } from "@/lib/queries"
import {
  type DayDraft,
  draftToInput,
  type ExerciseDraft,
  emptyDay,
  exerciseDraft,
  issuesOf,
  move,
  type RoutineDraft,
  routineDraftSchema,
  routineToDraft,
} from "@/lib/routine-draft"
import { useOrg } from "@/lib/session"
import { useDraft } from "@/lib/use-draft"
import { ExercisePicker } from "./exercise-picker"

function NumberInput({
  label: text,
  value,
  onChange,
  step = 1,
  min = 0,
  nullable = false,
  className,
}: {
  label: string
  value: number | null
  onChange: (v: number | null) => void
  step?: number
  min?: number
  nullable?: boolean
  className?: string
}) {
  return (
    <label className={`flex flex-col gap-1 ${className ?? ""}`}>
      <span className="font-semibold text-muted-foreground text-xs">{text}</span>
      <Input
        type="number"
        inputMode="decimal"
        min={min}
        step={step}
        value={value === null || Number.isNaN(value) ? "" : value}
        placeholder={nullable ? "—" : undefined}
        onChange={(e) => {
          const raw = e.target.value
          onChange(raw === "" ? (nullable ? null : Number.NaN) : Number(raw))
        }}
        className="h-8 px-2 tabular-nums"
      />
    </label>
  )
}

function ExerciseRow({
  ex,
  index,
  count,
  onChange,
  onMove,
  onRemove,
}: {
  ex: ExerciseDraft
  index: number
  count: number
  onChange: (patch: Partial<ExerciseDraft>) => void
  onMove: (to: number) => void
  onRemove: () => void
}) {
  return (
    <li className="flex flex-col gap-2 border-t py-3 first:border-t-0">
      <div className="flex items-start gap-2">
        <span className="mt-0.5 w-5 text-right font-bold text-muted-foreground text-xs tabular-nums">{index + 1}</span>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="font-semibold text-sm leading-snug">{ex.exercise.name}</span>
          <span className="text-muted-foreground text-xs">
            {label(MUSCLE_LABEL, ex.exercise.primaryMuscle)} · {label(EQUIPMENT_LABEL, ex.exercise.equipment)}
          </span>
        </div>
        <div className="flex shrink-0 gap-0.5">
          <ExerciseDemoButton demo={ex.exercise.demo3d} name={ex.exercise.name} />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Subir ${ex.exercise.name}`}
            disabled={index === 0}
            onClick={() => onMove(index - 1)}
          >
            <ArrowUpIcon />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Bajar ${ex.exercise.name}`}
            disabled={index === count - 1}
            onClick={() => onMove(index + 1)}
          >
            <ArrowDownIcon />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Quitar ${ex.exercise.name}`}
            onClick={onRemove}
          >
            <Trash2Icon />
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 pl-7 sm:grid-cols-5">
        <NumberInput label="Series" value={ex.sets} min={1} onChange={(v) => onChange({ sets: v ?? Number.NaN })} />
        <NumberInput
          label="Reps mín."
          value={ex.repsMin}
          min={1}
          onChange={(v) => onChange({ repsMin: v ?? Number.NaN })}
        />
        <NumberInput
          label="Reps máx."
          value={ex.repsMax}
          min={1}
          onChange={(v) => onChange({ repsMax: v ?? Number.NaN })}
        />
        <NumberInput
          label="Descanso (s)"
          value={ex.restSeconds}
          step={15}
          onChange={(v) => onChange({ restSeconds: v ?? Number.NaN })}
        />
        <NumberInput
          label="Peso (kg)"
          value={ex.targetWeightKg}
          step={0.5}
          nullable
          onChange={(v) => onChange({ targetWeightKg: v })}
        />
        <label className="col-span-2 flex flex-col gap-1 sm:col-span-5">
          <span className="font-semibold text-muted-foreground text-xs">Nota</span>
          <Input
            value={ex.notes}
            placeholder="Técnica, tempo, cuidado con la rodilla…"
            onChange={(e) => onChange({ notes: e.target.value })}
            className="h-8 px-2"
          />
        </label>
      </div>
    </li>
  )
}

function DayCard({
  day,
  index,
  count,
  onChange,
  onMove,
  onRemove,
  onAddExercise,
}: {
  day: DayDraft
  index: number
  count: number
  onChange: (day: DayDraft) => void
  onMove: (to: number) => void
  onRemove: () => void
  onAddExercise: () => void
}) {
  const setExercises = (exercises: ExerciseDraft[]) => onChange({ ...day, exercises })
  return (
    <section className="flex flex-col gap-2 rounded-xl border bg-card p-4" aria-label={day.name || `Día ${index + 1}`}>
      <div className="flex items-center gap-2">
        <Input
          aria-label={`Nombre del día ${index + 1}`}
          value={day.name}
          onChange={(e) => onChange({ ...day, name: e.target.value })}
          className="h-9 flex-1 font-bold"
        />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Subir día"
          disabled={index === 0}
          onClick={() => onMove(index - 1)}
        >
          <ArrowUpIcon />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Bajar día"
          disabled={index === count - 1}
          onClick={() => onMove(index + 1)}
        >
          <ArrowDownIcon />
        </Button>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Quitar ${day.name}`} onClick={onRemove}>
          <Trash2Icon />
        </Button>
      </div>
      {day.exercises.length === 0 ? (
        <p className="py-2 text-muted-foreground text-sm">Sin ejercicios todavía.</p>
      ) : (
        <ol>
          {day.exercises.map((ex, i) => (
            <ExerciseRow
              key={ex.key}
              ex={ex}
              index={i}
              count={day.exercises.length}
              onChange={(patch) => setExercises(day.exercises.map((e, j) => (j === i ? { ...e, ...patch } : e)))}
              onMove={(to) => setExercises(move(day.exercises, i, to))}
              onRemove={() => setExercises(day.exercises.filter((_, j) => j !== i))}
            />
          ))}
        </ol>
      )}
      <Button type="button" variant="outline" size="sm" className="self-start" onClick={onAddExercise}>
        <PlusIcon />
        Agregar ejercicio
      </Button>
    </section>
  )
}

/** Editor de rutina: plantilla (sin cliente) o la copia de un cliente. */
export function RoutineEditor({
  routine,
  isTemplate,
  onSaved,
  onCancel,
}: {
  routine: Routine | null
  isTemplate: boolean
  onSaved?: (routine: Routine) => void
  onCancel?: () => void
}) {
  const uid = useId()
  const { org } = useOrg()
  const initial = useCallback(() => routineToDraft(routine), [routine])
  const { draft, setDraft, dirtyRef, restored, clear, discard } = useDraft<RoutineDraft>(
    `${org.id}:rutina:${routine?.id ?? "nueva"}`,
    initial,
  )
  const [issues, setIssues] = useState<string[]>([])
  const [pickerFor, setPickerFor] = useState<number | null>(null)
  const save = useSaveRoutine()

  const setDays = (days: DayDraft[]) => setDraft((d) => ({ ...d, days }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (save.isPending) return
    const parsed = routineDraftSchema.safeParse(draft)
    if (!parsed.success) {
      setIssues(issuesOf(parsed.error))
      return
    }
    setIssues([])
    const saved = await save.mutateAsync({ id: routine?.id, input: draftToInput(draft, isTemplate) }).catch(() => null)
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
          <Label htmlFor={`${uid}-routine-name`} className="font-semibold">
            Nombre
          </Label>
          <Input
            id={`${uid}-routine-name`}
            value={draft.name}
            placeholder="Hipertrofia 4 días"
            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${uid}-routine-description`} className="font-semibold">
            Descripción
          </Label>
          <Textarea
            id={`${uid}-routine-description`}
            rows={2}
            value={draft.description}
            placeholder="Para quién es y cómo progresar."
            onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
          />
        </div>
      </Panel>

      {draft.days.map((day, i) => (
        <DayCard
          key={day.key}
          day={day}
          index={i}
          count={draft.days.length}
          onChange={(next) => setDays(draft.days.map((d, j) => (j === i ? next : d)))}
          onMove={(to) => setDays(move(draft.days, i, to))}
          onRemove={() => setDays(draft.days.filter((_, j) => j !== i))}
          onAddExercise={() => setPickerFor(i)}
        />
      ))}
      <Button
        type="button"
        variant="outline"
        className="self-start"
        onClick={() => setDays([...draft.days, emptyDay(draft.days.length + 1)])}
      >
        <PlusIcon />
        Agregar día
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
          {save.isPending ? "Guardando…" : "Guardar rutina"}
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

      <ExercisePicker
        open={pickerFor !== null}
        onOpenChange={(open) => !open && setPickerFor(null)}
        onPick={(exercise) => {
          if (pickerFor === null) return
          const i = pickerFor
          setDays(
            draft.days.map((d, j) => (j === i ? { ...d, exercises: [...d.exercises, exerciseDraft(exercise)] } : d)),
          )
          setPickerFor(null)
        }}
      />
    </form>
  )
}
