import { DumbbellIcon } from "lucide-react"
import { EmptyState, ErrorState, LoadingRows, LoadMore, Pill } from "@/components/page"
import type { Routine, Workout } from "@/lib/api-types"
import { formatDateTime, formatNumber } from "@/lib/format"
import { useClientRoutine, useWorkouts } from "@/lib/queries"

/** Las series agrupadas por ejercicio, en el orden en que se hicieron. */
export function groupSets(workout: Workout, routine: Routine | null | undefined) {
  const names = new Map<string, string>()
  for (const day of routine?.days ?? []) for (const e of day.exercises) names.set(e.id, e.exercise.name)
  const groups = new Map<string, { name: string; sets: Workout["sets"] }>()
  for (const s of [...workout.sets].sort((a, b) => a.setNumber - b.setNumber)) {
    const g = groups.get(s.routineExerciseId) ?? { name: names.get(s.routineExerciseId) ?? "Ejercicio", sets: [] }
    g.sets.push(s)
    groups.set(s.routineExerciseId, g)
  }
  return [...groups.values()]
}

function duration(w: Workout) {
  if (!w.finishedAt) return null
  const min = Math.round((new Date(w.finishedAt).getTime() - new Date(w.startedAt).getTime()) / 60000)
  return `${min} min`
}

export function WorkoutsTab({ clientId }: { clientId: string }) {
  const workouts = useWorkouts(clientId)
  const routine = useClientRoutine(clientId)
  if (workouts.isPending) return <LoadingRows rows={4} />
  if (workouts.isError) return <ErrorState error={workouts.error} onRetry={() => workouts.refetch()} />
  if (workouts.items.length === 0)
    return (
      <EmptyState
        icon={DumbbellIcon}
        title="Aún no registra entrenamientos"
        description="Aparecen aquí cuando entrena con la app."
      />
    )
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-3">
        {workouts.items.map((w) => {
          const done = w.sets.filter((s) => s.done).length
          return (
            <li key={w.id} className="flex flex-col gap-2 rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold">{w.dayName}</span>
                <span className="text-muted-foreground text-sm">{formatDateTime(w.startedAt)}</span>
                {duration(w) ? <span className="text-muted-foreground text-sm">· {duration(w)}</span> : null}
                <span className="flex-1" />
                {w.finishedAt ? (
                  <Pill tone="neutral">
                    {done}/{w.sets.length} series
                  </Pill>
                ) : (
                  <Pill tone="warning">En curso</Pill>
                )}
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {groupSets(w, routine.data).map((g) => (
                  <div key={g.name + g.sets[0]?.id} className="flex flex-col gap-1">
                    <span className="font-semibold text-sm">{g.name}</span>
                    <ol className="flex flex-wrap gap-1.5">
                      {g.sets.map((s) => (
                        <li
                          key={s.id}
                          className={`rounded-md px-2 py-0.5 text-xs tabular-nums ${s.done ? "bg-secondary" : "border border-dashed text-muted-foreground"}`}
                          title={s.done ? "Hecha" : "No hecha"}
                        >
                          {s.weightKg !== null
                            ? `${formatNumber(s.weightKg, 1)} kg × ${s.reps ?? "—"}`
                            : `${s.reps ?? "—"} rep`}
                        </li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            </li>
          )
        })}
      </ul>
      <LoadMore
        hasMore={!!workouts.hasNextPage}
        loading={workouts.isFetchingNextPage}
        onMore={() => workouts.fetchNextPage()}
        label="Ver entrenamientos anteriores"
      />
    </div>
  )
}
