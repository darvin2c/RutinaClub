import { CameraIcon, ChevronLeftIcon, ChevronRightIcon, UtensilsIcon } from "lucide-react"
import { useState } from "react"
import { EmptyState, ErrorState, LoadingRows, Panel } from "@/components/page"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { fileUrl } from "@/lib/api"
import type { FoodLog, Macros } from "@/lib/api-types"
import { formatNumber, todayISO } from "@/lib/format"
import { useFoodLogs } from "@/lib/queries"

export function shiftDay(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number]
  const next = new Date(y, m - 1, d + days)
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-${String(next.getDate()).padStart(2, "0")}`
}

function MacroCell({ label, value, target, unit }: { label: string; value: number; target?: number; unit: string }) {
  const pct = target ? Math.min(100, Math.round((value / target) * 100)) : null
  return (
    <div className="flex flex-col gap-1">
      <span className="font-semibold text-muted-foreground text-xs">{label}</span>
      <span className="font-bold tabular-nums">
        {formatNumber(value)}
        {target ? <span className="font-normal text-muted-foreground"> / {formatNumber(target)}</span> : null} {unit}
      </span>
      {pct !== null ? (
        <span className="h-1.5 rounded-full bg-secondary">
          <span className="block h-1.5 rounded-full bg-series-1" style={{ width: `${pct}%` }} />
        </span>
      ) : null}
    </div>
  )
}

function Totals({ totals, targets }: { totals: Macros; targets: Macros | null }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <MacroCell label="Calorías" value={totals.kcal} target={targets?.kcal} unit="kcal" />
      <MacroCell label="Proteína" value={totals.proteinG} target={targets?.proteinG} unit="g" />
      <MacroCell label="Carbohidratos" value={totals.carbsG} target={targets?.carbsG} unit="g" />
      <MacroCell label="Grasas" value={totals.fatG} target={targets?.fatG} unit="g" />
    </div>
  )
}

export function MealsTab({ clientId }: { clientId: string }) {
  const [date, setDate] = useState(todayISO())
  const logs = useFoodLogs(clientId, date)
  const byMeal = new Map<string, FoodLog[]>()
  for (const e of logs.data?.entries ?? []) byMeal.set(e.mealName, [...(byMeal.get(e.mealName) ?? []), e])

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Button variant="outline" size="icon" aria-label="Día anterior" onClick={() => setDate(shiftDay(date, -1))}>
          <ChevronLeftIcon />
        </Button>
        <Input
          type="date"
          aria-label="Día"
          value={date}
          max={todayISO()}
          onChange={(e) => e.target.value && setDate(e.target.value)}
          className="w-44"
        />
        <Button
          variant="outline"
          size="icon"
          aria-label="Día siguiente"
          disabled={date >= todayISO()}
          onClick={() => setDate(shiftDay(date, 1))}
        >
          <ChevronRightIcon />
        </Button>
      </div>
      {logs.isPending ? (
        <LoadingRows rows={4} />
      ) : logs.isError ? (
        <ErrorState error={logs.error} onRetry={() => logs.refetch()} />
      ) : (
        <>
          <Panel>
            <Totals totals={logs.data.totals} targets={logs.data.targets} />
          </Panel>
          {logs.data.entries.length === 0 ? (
            <EmptyState icon={UtensilsIcon} title="No registró comidas este día" />
          ) : (
            [...byMeal.entries()].map(([meal, entries]) => (
              <Panel key={meal} title={meal}>
                <ul className="flex flex-col">
                  {entries.map((e) => {
                    const photo = fileUrl(e.photoUrl)
                    return (
                      <li key={e.id} className="flex items-center gap-3 border-t py-2 first:border-t-0">
                        {photo ? (
                          <a href={photo} target="_blank" rel="noreferrer" className="shrink-0">
                            <img
                              src={photo}
                              alt={`Foto de ${e.food.name}`}
                              className="size-14 rounded-lg object-cover"
                            />
                          </a>
                        ) : null}
                        <div className="flex min-w-0 flex-1 flex-col">
                          <span className="flex items-center gap-1.5 font-semibold text-sm">
                            {e.food.name}
                            {e.source === "photo" ? (
                              <CameraIcon className="size-3.5 text-muted-foreground" aria-label="Desde foto" />
                            ) : null}
                          </span>
                          <span className="text-muted-foreground text-xs">
                            {formatNumber(e.grams)} g · P {formatNumber(e.macros.proteinG)} · C{" "}
                            {formatNumber(e.macros.carbsG)} · G {formatNumber(e.macros.fatG)}
                          </span>
                        </div>
                        <span className="font-bold text-sm tabular-nums">{formatNumber(e.macros.kcal)} kcal</span>
                      </li>
                    )
                  })}
                </ul>
              </Panel>
            ))
          )}
        </>
      )}
    </div>
  )
}
