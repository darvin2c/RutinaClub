import type { Diet } from "@/lib/api-types"
import { exchangesMacros } from "@/lib/diet-draft"
import { formatNumber } from "@/lib/format"
import { useExchangeGroups } from "@/lib/queries"

export function DietView({ diet }: { diet: Diet }) {
  const groups = useExchangeGroups()
  const name = (key: string) => groups.data?.find((g) => g.key === key)?.name ?? key
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ["Meta", `${formatNumber(diet.kcalTarget)} kcal`],
          ["Proteína", `${formatNumber(diet.proteinG)} g`],
          ["Carbohidratos", `${formatNumber(diet.carbsG)} g`],
          ["Grasas", `${formatNumber(diet.fatG)} g`],
        ].map(([k, v]) => (
          <div key={k} className="flex flex-col rounded-xl border bg-card p-3">
            <span className="font-semibold text-muted-foreground text-xs">{k}</span>
            <span className="font-extrabold text-lg tabular-nums">{v}</span>
          </div>
        ))}
      </div>
      {diet.notes ? <p className="text-muted-foreground text-sm">{diet.notes}</p> : null}
      <div className="grid gap-3 lg:grid-cols-2">
        {[...diet.meals]
          .sort((a, b) => a.order - b.order)
          .map((m) => {
            const entries = Object.entries(m.exchanges).filter(([, n]) => n > 0)
            return (
              <section key={m.id} className="flex flex-col gap-1.5 rounded-xl border bg-card p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-bold text-[15px]">{m.name}</h3>
                  <span className="text-muted-foreground text-sm tabular-nums">{m.time}</span>
                </div>
                <p className="text-sm">
                  {entries.length === 0
                    ? "Sin intercambios."
                    : entries.map(([g, n]) => `${formatNumber(n, 1)} ${name(g).toLowerCase()}`).join(" · ")}
                </p>
                <span className="text-muted-foreground text-xs">
                  ~{formatNumber(exchangesMacros(m.exchanges).kcal)} kcal
                </span>
                {m.exampleMenu ? (
                  <p className="whitespace-pre-line text-muted-foreground text-sm">{m.exampleMenu}</p>
                ) : null}
              </section>
            )
          })}
      </div>
    </div>
  )
}
