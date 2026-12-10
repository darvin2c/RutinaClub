import type { Routine } from "@/lib/api-types"
import { EQUIPMENT_LABEL, label, MUSCLE_LABEL } from "@/lib/format"
import { repsText, restText } from "@/lib/routine-draft"

/** La rutina para leer: días y ejercicios en orden. */
export function RoutineView({ routine }: { routine: Routine }) {
  const days = [...routine.days].sort((a, b) => a.order - b.order)
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {days.map((day) => (
        <section key={day.id} className="flex flex-col gap-1 rounded-xl border bg-card p-4">
          <h3 className="font-bold text-[15px]">{day.name}</h3>
          {day.exercises.length === 0 ? (
            <p className="text-muted-foreground text-sm">Sin ejercicios.</p>
          ) : (
            <ol className="flex flex-col">
              {[...day.exercises]
                .sort((a, b) => a.order - b.order)
                .map((e, i) => (
                  <li key={e.id} className="flex gap-2 border-t py-2 first:border-t-0">
                    <span className="w-5 text-right font-bold text-muted-foreground text-xs tabular-nums">{i + 1}</span>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="font-semibold text-sm">{e.exercise.name}</span>
                      <span className="text-muted-foreground text-xs">
                        {e.sets} × {repsText(e.repsMin, e.repsMax)} · descanso {restText(e.restSeconds)}
                        {e.targetWeightKg !== null ? ` · ${e.targetWeightKg} kg` : ""} ·{" "}
                        {label(MUSCLE_LABEL, e.exercise.primaryMuscle)},{" "}
                        {label(EQUIPMENT_LABEL, e.exercise.equipment).toLowerCase()}
                      </span>
                      {e.notes ? <span className="text-xs italic">{e.notes}</span> : null}
                    </div>
                  </li>
                ))}
            </ol>
          )}
        </section>
      ))}
    </div>
  )
}
