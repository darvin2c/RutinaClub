import { LineChartIcon, TrophyIcon } from "lucide-react"
import { useState } from "react"
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { EmptyState, ErrorState, LoadingRows, Panel } from "@/components/page"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { fileUrl } from "@/lib/api"
import { formatDate, formatDayMonth, formatNumber, MEASUREMENT_LABEL } from "@/lib/format"
import { useProgress } from "@/lib/queries"

const SERIES = "var(--series-1)"

function Chart({ data, unit, label }: { data: { date: string; value: number }[]; unit: string; label: string }) {
  if (data.length === 0) return <p className="py-6 text-center text-muted-foreground text-sm">Sin datos todavía.</p>
  return (
    <div className="h-56 w-full" role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={formatDayMonth}
            tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            domain={[(min: number) => Math.floor(min - 1), (max: number) => Math.ceil(max + 1)]}
            allowDecimals={false}
            tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
            tickFormatter={(v: number) => formatNumber(v)}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            formatter={(v) => [`${formatNumber(Number(v), 1)} ${unit}`, label]}
            labelFormatter={(d) => formatDate(String(d))}
            contentStyle={{ borderRadius: 10, border: "1px solid var(--border)", fontSize: 12 }}
          />
          <Line
            type="monotone"
            dataKey="value"
            stroke={SERIES}
            strokeWidth={2}
            dot={{ r: 3, fill: SERIES }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

export function ProgressTab({ clientId }: { clientId: string }) {
  const progress = useProgress(clientId)
  const [measure, setMeasure] = useState("waistCm")
  if (progress.isPending) return <LoadingRows rows={5} />
  if (progress.isError) return <ErrorState error={progress.error} onRetry={() => progress.refetch()} />
  const p = progress.data
  const empty = p.weight.length === 0 && p.measurements.length === 0 && p.records.length === 0 && p.photos.length === 0
  if (empty)
    return (
      <EmptyState
        icon={LineChartIcon}
        title="Aún no hay progreso"
        description="Aparece cuando envía check-ins y entrena."
      />
    )

  const keys = Object.keys(MEASUREMENT_LABEL).filter((k) => p.measurements.some((m) => typeof m[k] === "number"))
  const measureKey = keys.includes(measure) ? measure : (keys[0] ?? measure)
  const measureData = p.measurements
    .filter((m) => typeof m[measureKey] === "number")
    .map((m) => ({ date: String(m.date), value: Number(m[measureKey]) }))
  const first = p.weight[0]
  const last = p.weight[p.weight.length - 1]

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 lg:grid-cols-2">
        <Panel
          title="Peso"
          action={
            first && last && p.weight.length > 1 ? (
              <span className="text-muted-foreground text-sm tabular-nums">
                {formatNumber(last.kg, 1)} kg ({last.kg - first.kg > 0 ? "+" : ""}
                {formatNumber(last.kg - first.kg, 1)})
              </span>
            ) : null
          }
        >
          <Chart data={p.weight.map((w) => ({ date: w.date, value: w.kg }))} unit="kg" label="Peso en el tiempo" />
        </Panel>
        <Panel
          title="Medidas"
          action={
            keys.length > 1 ? (
              <ToggleGroup
                value={[measureKey]}
                onValueChange={(v: unknown[]) => v[0] && setMeasure(String(v[0]))}
                aria-label="Medida"
                size="sm"
                variant="outline"
              >
                {keys.map((k) => (
                  <ToggleGroupItem key={k} value={k} className="px-2 text-xs">
                    {MEASUREMENT_LABEL[k]}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            ) : null
          }
        >
          <Chart data={measureData} unit="cm" label={`${MEASUREMENT_LABEL[measureKey] ?? "Medida"} en el tiempo`} />
        </Panel>
      </div>

      {p.measurements.length > 0 ? (
        <Panel title="Todas las medidas (cm)">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-sm">
              <thead>
                <tr className="text-left text-muted-foreground text-xs">
                  <th className="py-1.5 pr-3 font-bold">Fecha</th>
                  {keys.map((k) => (
                    <th key={k} className="py-1.5 pr-3 font-bold">
                      {MEASUREMENT_LABEL[k]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...p.measurements].reverse().map((m) => (
                  <tr key={String(m.date)} className="border-t">
                    <td className="py-1.5 pr-3">{formatDate(String(m.date))}</td>
                    {keys.map((k) => (
                      <td key={k} className="py-1.5 pr-3 tabular-nums">
                        {typeof m[k] === "number" ? formatNumber(Number(m[k]), 1) : "—"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      ) : null}

      <div className="grid gap-3 lg:grid-cols-2">
        <Panel title="Récords">
          {p.records.length === 0 ? (
            <p className="text-muted-foreground text-sm">Sin récords todavía.</p>
          ) : (
            <ul className="flex flex-col">
              {p.records.map((r) => (
                <li key={r.exercise.id} className="flex items-center gap-3 border-t py-2 first:border-t-0">
                  <TrophyIcon className="size-4 text-muted-foreground" aria-hidden />
                  <span className="line-clamp-2 min-w-0 flex-1 font-semibold text-sm">{r.exercise.name}</span>
                  <span className="font-bold text-sm tabular-nums">
                    {formatNumber(r.weightKg, 1)} kg × {r.reps}
                  </span>
                  <span className="text-muted-foreground text-xs">{formatDate(r.date)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Fotos">
          {p.photos.length === 0 ? (
            <p className="text-muted-foreground text-sm">Sin fotos todavía.</p>
          ) : (
            <ul className="grid grid-cols-3 gap-2">
              {p.photos.map((ph) => {
                const src = fileUrl(ph.url) ?? ""
                return (
                  <li key={ph.url} className="flex flex-col gap-1">
                    <a href={src} target="_blank" rel="noreferrer">
                      <img
                        src={src}
                        alt={`Foto del ${formatDate(ph.date)}`}
                        className="aspect-[3/4] w-full rounded-lg object-cover"
                      />
                    </a>
                    <span className="text-muted-foreground text-xs">{formatDate(ph.date)}</span>
                  </li>
                )
              })}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  )
}
