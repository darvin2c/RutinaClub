import { PlusIcon, SearchIcon } from "lucide-react"
import { useState } from "react"
import { ExerciseThumb } from "@/components/exercise-demo"
import { NativeSelect } from "@/components/native-select"
import { EmptyState, ErrorState, LoadingRows } from "@/components/page"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { EQUIPMENT, type Exercise, MUSCLES } from "@/lib/api-types"
import { EQUIPMENT_LABEL, label, MUSCLE_LABEL } from "@/lib/format"
import { useExercises } from "@/lib/queries"
import { useDebounced } from "@/lib/use-debounced"

/** Buscar en la biblioteca y elegir un ejercicio. */
export function ExercisePicker({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onPick: (exercise: Exercise) => void
}) {
  const [q, setQ] = useState("")
  const [muscle, setMuscle] = useState("")
  const [equipment, setEquipment] = useState("")
  const debounced = useDebounced(q.trim())
  const exercises = useExercises(debounced, muscle, equipment)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Agregar ejercicio</DialogTitle>
          <DialogDescription>Busca en la biblioteca y toca para agregarlo al día.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <div className="relative flex">
            <SearchIcon className="absolute top-2.5 left-3 size-4 text-muted-foreground" aria-hidden />
            <Input
              autoFocus
              aria-label="Buscar ejercicio"
              placeholder="Buscar ejercicio"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="pl-9"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <NativeSelect aria-label="Músculo" value={muscle} onChange={(e) => setMuscle(e.target.value)}>
              <option value="">Todos los músculos</option>
              {MUSCLES.map((m) => (
                <option key={m} value={m}>
                  {MUSCLE_LABEL[m]}
                </option>
              ))}
            </NativeSelect>
            <NativeSelect aria-label="Equipo" value={equipment} onChange={(e) => setEquipment(e.target.value)}>
              <option value="">Todo el equipo</option>
              {EQUIPMENT.map((m) => (
                <option key={m} value={m}>
                  {EQUIPMENT_LABEL[m]}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          {exercises.isPending ? (
            <LoadingRows rows={5} />
          ) : exercises.isError ? (
            <ErrorState error={exercises.error} onRetry={() => exercises.refetch()} />
          ) : exercises.data.length === 0 ? (
            <EmptyState icon={SearchIcon} title="No hay ejercicios con esa búsqueda." />
          ) : (
            <ul className="flex flex-col">
              {exercises.data.map((ex) => (
                <li key={ex.id}>
                  <button
                    type="button"
                    onClick={() => onPick(ex)}
                    className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                  >
                    <ExerciseThumb demo={ex.demo3d} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="font-semibold text-sm">{ex.name}</span>
                      <span className="text-muted-foreground text-xs">
                        {label(MUSCLE_LABEL, ex.primaryMuscle)} · {label(EQUIPMENT_LABEL, ex.equipment)}
                        {ex.orgId ? " · Propio" : ""}
                      </span>
                    </span>
                    <PlusIcon className="size-4 text-primary" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
