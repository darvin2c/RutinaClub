import { useForm } from "@tanstack/react-form"
import { createFileRoute } from "@tanstack/react-router"
import { ActivityIcon, PencilIcon, PlusIcon, SearchIcon, Trash2Icon, VideoIcon } from "lucide-react"
import { useRef, useState } from "react"
import { toast } from "sonner"
import { z } from "zod"
import { ConfirmButton } from "@/components/confirm-button"
import { FieldShell, FormError, TextField } from "@/components/form"
import { NativeSelect } from "@/components/native-select"
import { EmptyState, ErrorState, LoadingRows, PageHeader, PageShell, Pill } from "@/components/page"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { errorMessage } from "@/lib/api"
import { EQUIPMENT, type Exercise, type ExerciseInput, LEVELS, type Level, MUSCLES } from "@/lib/api-types"
import { EQUIPMENT_LABEL, LEVEL_LABEL, label, MUSCLE_LABEL } from "@/lib/format"
import { canEditRoutines } from "@/lib/permissions"
import { useDeleteExercise, useExercises, useSaveExercise } from "@/lib/queries"
import { useOrg } from "@/lib/session"
import { useDebounced } from "@/lib/use-debounced"
import { useSlashToSearch } from "@/lib/use-keys"

export const Route = createFileRoute("/_app/ejercicios")({ component: ExercisesPage })

export const exerciseFormSchema = z.object({
  name: z.string().trim().min(2, "Escribe el nombre."),
  primaryMuscle: z.enum(MUSCLES, "Elige el músculo principal."),
  secondaryMuscles: z.array(z.string()),
  equipment: z.enum(EQUIPMENT, "Elige el equipo."),
  level: z.enum(LEVELS),
  instructions: z.string().trim().min(1, "Escribe al menos un paso."),
  tips: z.string(),
  mediaUrl: z.union([z.literal(""), z.url("Escribe un enlace válido (https://…).")]),
})
type ExerciseForm = z.infer<typeof exerciseFormSchema>

const lines = (text: string) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)

export function exerciseFormToInput(v: ExerciseForm): ExerciseInput {
  return {
    name: v.name.trim(),
    primaryMuscle: v.primaryMuscle,
    secondaryMuscles: v.secondaryMuscles.filter((m) => m !== v.primaryMuscle),
    equipment: v.equipment,
    level: v.level,
    instructions: lines(v.instructions),
    tips: lines(v.tips),
    mediaUrl: v.mediaUrl || null,
  }
}

function ExerciseFormDialog({
  exercise,
  open,
  onOpenChange,
}: {
  exercise: Exercise | null
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const save = useSaveExercise()
  const form = useForm({
    defaultValues: {
      name: exercise?.name ?? "",
      primaryMuscle: (exercise?.primaryMuscle ?? "pecho") as ExerciseForm["primaryMuscle"],
      secondaryMuscles: exercise?.secondaryMuscles ?? [],
      equipment: (exercise?.equipment ?? "mancuernas") as ExerciseForm["equipment"],
      level: (exercise?.level ?? "principiante") as Level,
      instructions: exercise?.instructions.join("\n") ?? "",
      tips: exercise?.tips.join("\n") ?? "",
      mediaUrl: exercise?.mediaUrl ?? "",
    } as ExerciseForm,
    validators: { onSubmit: exerciseFormSchema },
    onSubmit: async ({ value }) => {
      const res = await save.mutateAsync({ id: exercise?.id, input: exerciseFormToInput(value) }).catch(() => null)
      if (res) {
        toast.success("Ejercicio guardado")
        onOpenChange(false)
      }
    },
  })
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{exercise ? "Editar ejercicio" : "Nuevo ejercicio"}</DialogTitle>
          <DialogDescription>Solo lo ve tu organización.</DialogDescription>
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
            {(f) => <TextField field={f} label="Nombre" placeholder="Press inclinado con mancuernas" />}
          </form.Field>
          <div className="grid grid-cols-2 gap-3">
            <form.Field name="primaryMuscle">
              {(f) => (
                <FieldShell field={f} label="Músculo principal">
                  <NativeSelect
                    id={f.name}
                    value={f.state.value}
                    onChange={(e) => f.handleChange(e.target.value as ExerciseForm["primaryMuscle"])}
                  >
                    {MUSCLES.map((m) => (
                      <option key={m} value={m}>
                        {MUSCLE_LABEL[m]}
                      </option>
                    ))}
                  </NativeSelect>
                </FieldShell>
              )}
            </form.Field>
            <form.Field name="equipment">
              {(f) => (
                <FieldShell field={f} label="Equipo">
                  <NativeSelect
                    id={f.name}
                    value={f.state.value}
                    onChange={(e) => f.handleChange(e.target.value as ExerciseForm["equipment"])}
                  >
                    {EQUIPMENT.map((m) => (
                      <option key={m} value={m}>
                        {EQUIPMENT_LABEL[m]}
                      </option>
                    ))}
                  </NativeSelect>
                </FieldShell>
              )}
            </form.Field>
            <form.Field name="level">
              {(f) => (
                <FieldShell field={f} label="Nivel">
                  <NativeSelect
                    id={f.name}
                    value={f.state.value}
                    onChange={(e) => f.handleChange(e.target.value as Level)}
                  >
                    {LEVELS.map((m) => (
                      <option key={m} value={m}>
                        {LEVEL_LABEL[m]}
                      </option>
                    ))}
                  </NativeSelect>
                </FieldShell>
              )}
            </form.Field>
          </div>
          <form.Field name="secondaryMuscles">
            {(f) => (
              <fieldset className="flex flex-col gap-1.5">
                <legend className="mb-1 font-semibold text-sm">Músculos secundarios</legend>
                <div className="flex flex-wrap gap-1.5">
                  {MUSCLES.map((m) => {
                    const on = f.state.value.includes(m)
                    return (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={on}
                        onClick={() =>
                          f.handleChange(on ? f.state.value.filter((x) => x !== m) : [...f.state.value, m])
                        }
                        className={`h-7 rounded-full border px-2.5 font-semibold text-xs ${on ? "border-primary-soft bg-primary-soft text-primary-soft-foreground" : "border-input bg-background"}`}
                      >
                        {MUSCLE_LABEL[m]}
                      </button>
                    )
                  })}
                </div>
              </fieldset>
            )}
          </form.Field>
          <form.Field name="instructions">
            {(f) => (
              <FieldShell field={f} label="Pasos" hint="Un paso por línea.">
                <Textarea
                  id={f.name}
                  rows={4}
                  value={f.state.value}
                  onChange={(e) => f.handleChange(e.target.value)}
                  onBlur={f.handleBlur}
                />
              </FieldShell>
            )}
          </form.Field>
          <form.Field name="tips">
            {(f) => (
              <FieldShell field={f} label="Consejos" hint="Uno por línea. Opcional.">
                <Textarea id={f.name} rows={2} value={f.state.value} onChange={(e) => f.handleChange(e.target.value)} />
              </FieldShell>
            )}
          </form.Field>
          <form.Field name="mediaUrl">
            {(f) => (
              <TextField field={f} label="Video o imagen (enlace)" type="url" placeholder="https://" hint="Opcional." />
            )}
          </form.Field>
          <FormError message={save.isError ? errorMessage(save.error) : null} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? "Guardando…" : "Guardar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function ExerciseDetail({ exercise, onClose }: { exercise: Exercise | null; onClose: () => void }) {
  return (
    <Dialog open={!!exercise} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        {exercise ? (
          <>
            <DialogHeader>
              <DialogTitle>{exercise.name}</DialogTitle>
              <DialogDescription>
                {label(MUSCLE_LABEL, exercise.primaryMuscle)} · {label(EQUIPMENT_LABEL, exercise.equipment)} ·{" "}
                {label(LEVEL_LABEL, exercise.level)}
              </DialogDescription>
            </DialogHeader>
            {exercise.mediaUrl ? (
              <a
                href={exercise.mediaUrl}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-2 font-semibold text-primary text-sm"
              >
                <VideoIcon className="size-4" aria-hidden />
                Ver demostración
              </a>
            ) : (
              <div className="flex h-28 items-center justify-center rounded-xl bg-muted text-muted-foreground text-sm">
                Demostración próximamente
              </div>
            )}
            {exercise.secondaryMuscles.length > 0 ? (
              <p className="text-sm">
                <span className="text-muted-foreground">También trabaja: </span>
                {exercise.secondaryMuscles.map((m) => label(MUSCLE_LABEL, m)).join(", ")}
              </p>
            ) : null}
            <div className="flex flex-col gap-1">
              <h3 className="font-bold text-sm">Cómo se hace</h3>
              <ol className="list-decimal pl-5 text-sm">
                {exercise.instructions.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            </div>
            {exercise.tips.length > 0 ? (
              <div className="flex flex-col gap-1">
                <h3 className="font-bold text-sm">Consejos</h3>
                <ul className="list-disc pl-5 text-sm">
                  {exercise.tips.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            <p className="text-muted-foreground text-xs">
              Fuente: {exercise.source} · {exercise.license}
            </p>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function ExercisesPage() {
  const searchInput = useRef<HTMLInputElement>(null)
  useSlashToSearch(searchInput)
  const { role } = useOrg()
  const canEdit = canEditRoutines(role)
  const [q, setQ] = useState("")
  const [muscle, setMuscle] = useState("")
  const [equipment, setEquipment] = useState("")
  const [mine, setMine] = useState(false)
  const debounced = useDebounced(q.trim())
  const exercises = useExercises(debounced, muscle, equipment)
  const remove = useDeleteExercise()
  const [editing, setEditing] = useState<Exercise | "new" | null>(null)
  const [viewing, setViewing] = useState<Exercise | null>(null)
  const list = (exercises.data ?? []).filter((e) => !mine || e.orgId)

  return (
    <PageShell>
      <PageHeader
        title="Ejercicios"
        subtitle="Biblioteca de easyGym y los ejercicios propios de tu organización."
        actions={
          canEdit ? (
            <Button onClick={() => setEditing("new")}>
              <PlusIcon />
              <span className="max-sm:sr-only">Nuevo ejercicio</span>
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
            aria-label="Buscar ejercicio"
            placeholder="Buscar ejercicio"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="pl-9"
          />
        </div>
        <NativeSelect aria-label="Músculo" value={muscle} onChange={(e) => setMuscle(e.target.value)} className="w-44">
          <option value="">Todos los músculos</option>
          {MUSCLES.map((m) => (
            <option key={m} value={m}>
              {MUSCLE_LABEL[m]}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label="Equipo"
          value={equipment}
          onChange={(e) => setEquipment(e.target.value)}
          className="w-40"
        >
          <option value="">Todo el equipo</option>
          {EQUIPMENT.map((m) => (
            <option key={m} value={m}>
              {EQUIPMENT_LABEL[m]}
            </option>
          ))}
        </NativeSelect>
        <button
          type="button"
          aria-pressed={mine}
          onClick={() => setMine(!mine)}
          className={`h-8 rounded-full border px-3 font-semibold text-[13px] ${mine ? "border-primary-soft bg-primary-soft text-primary-soft-foreground" : "border-input bg-background hover:bg-muted"}`}
        >
          Solo propios
        </button>
      </div>
      {exercises.isPending ? (
        <LoadingRows rows={6} />
      ) : exercises.isError ? (
        <ErrorState error={exercises.error} onRetry={() => exercises.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState
          icon={ActivityIcon}
          title={mine ? "Aún no tienes ejercicios propios" : "No hay ejercicios con esa búsqueda."}
          action={
            mine && canEdit ? (
              <Button onClick={() => setEditing("new")}>
                <PlusIcon />
                Nuevo ejercicio
              </Button>
            ) : null
          }
        />
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(300px,100%),1fr))] gap-3">
          {list.map((ex) => (
            <li key={ex.id} className="flex items-start gap-2 rounded-xl border bg-card p-3">
              <button
                type="button"
                onClick={() => setViewing(ex)}
                className="flex min-w-0 flex-1 flex-col items-start gap-1 text-left"
              >
                <span className="font-bold text-sm hover:underline">{ex.name}</span>
                <span className="text-muted-foreground text-xs">
                  {label(MUSCLE_LABEL, ex.primaryMuscle)} · {label(EQUIPMENT_LABEL, ex.equipment)} ·{" "}
                  {label(LEVEL_LABEL, ex.level)}
                </span>
                {ex.orgId ? <Pill tone="neutral">Propio</Pill> : null}
              </button>
              {ex.orgId && canEdit ? (
                <div className="flex shrink-0">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Editar ${ex.name}`}
                    onClick={() => setEditing(ex)}
                  >
                    <PencilIcon />
                  </Button>
                  <ConfirmButton
                    variant="ghost"
                    size="icon-sm"
                    icon={<Trash2Icon />}
                    ariaLabel={`Eliminar ${ex.name}`}
                    title={`¿Eliminar «${ex.name}»?`}
                    description="Las rutinas que ya lo usan lo conservan."
                    confirmLabel="Eliminar"
                    onConfirm={() =>
                      remove.mutate(ex.id, {
                        onSuccess: () => toast.success("Ejercicio eliminado"),
                        onError: (e) => toast.error(errorMessage(e)),
                      })
                    }
                  />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {editing ? (
        <ExerciseFormDialog
          key={editing === "new" ? "new" : editing.id}
          exercise={editing === "new" ? null : editing}
          open
          onOpenChange={(o) => !o && setEditing(null)}
        />
      ) : null}
      <ExerciseDetail exercise={viewing} onClose={() => setViewing(null)} />
    </PageShell>
  )
}
