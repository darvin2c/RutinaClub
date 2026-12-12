import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import {
  ChartColumnIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  type LucideIcon,
  SparklesIcon,
  TriangleAlertIcon,
  UserPlusIcon,
  UsersRoundIcon,
} from "lucide-react"
import type { ReactNode } from "react"
import { z } from "zod"
import { AppHome } from "@/components/app-home"
import { EmptyState, ErrorState, PageHeader, PageShell, Panel } from "@/components/page"
import { PersonAvatar } from "@/components/person-avatar"
import { Button, buttonVariants } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import type { ReportsOverview, ReportsProfessional } from "@/lib/api-types"
import { ROLE_LABEL } from "@/lib/format"
import { canSee } from "@/lib/permissions"
import { useReportsOverview, useReportsProfessionals } from "@/lib/queries"
import {
  addDays,
  type Delta,
  formatMinutes,
  formatPct,
  formatRange,
  minutesDelta,
  PERIODS,
  type Period,
  periodRange,
  pointsDelta,
  shortDay,
  summaryTitle,
  todayIn,
  usersDelta,
} from "@/lib/report-format"
import { useOrg } from "@/lib/session"
import { cn } from "@/lib/utils"

export const Route = createFileRoute("/_app/")({
  validateSearch: z.object({
    period: z.enum(["week", "month", "quarter"]).optional().catch(undefined),
    from: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .catch(undefined),
  }),
  component: HomePage,
})

/** Dueño o administrador de un gimnasio: Reportes. El resto: su trabajo está en la app. */
function HomePage() {
  const { role, org } = useOrg()
  return canSee(role, org.kind, "reportes") ? <ReportsPage /> : <AppHome />
}

function ReportsPage() {
  const { org } = useOrg()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: "/" })
  const period: Period = search.period ?? "month"
  const overview = useReportsOverview(period, search.from)
  const pros = useReportsProfessionals(period, search.from)
  const today = todayIn(org.timezone)
  // Se calcula aquí (no con la respuesta): las flechas responden al instante aunque el período tarde en cargar.
  const range = periodRange(period, search.from ?? today)
  const canGoNext = range.to < today

  const go = (next: { period?: Period; from?: string }) =>
    navigate({ search: { period: next.period ?? period, from: next.from }, replace: false })

  // En el celular van debajo del título: al lado no caben.
  const controls = (
    <div className="flex items-center gap-1">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Período anterior"
        onClick={() => go({ from: addDays(range.from, -1) })}
      >
        <ChevronLeftIcon />
      </Button>
      <PeriodSwitch value={period} onChange={(p) => go({ period: p, from: search.from })} />
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Período siguiente"
        disabled={!canGoNext}
        onClick={() => {
          const next = addDays(range.to, 1)
          go({ from: next > today ? undefined : next })
        }}
      >
        <ChevronRightIcon />
      </Button>
    </div>
  )

  return (
    <PageShell>
      <PageHeader
        title="Reportes"
        subtitle={range ? formatRange(range, today) : <Skeleton className="h-5 w-56" />}
        actions={<div className="max-sm:hidden">{controls}</div>}
      />
      <div className="sm:hidden">{controls}</div>
      {overview.isPending ? (
        <ReportsSkeleton />
      ) : overview.isError ? (
        <ErrorState error={overview.error} onRetry={() => overview.refetch()} />
      ) : (
        <>
          <Kpis data={overview.data} period={period} />
          <div className="flex flex-wrap items-stretch gap-4">
            <WeeklyChart weeks={overview.data.weeklyCompliance} className="flex-[3_1_460px]" />
            <Summary data={overview.data} period={period} className="flex-[2_1_320px]" />
          </div>
        </>
      )}
      <Professionals query={pros} />
    </PageShell>
  )
}

function PeriodSwitch({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  return (
    <fieldset className="flex rounded-xl bg-secondary p-1">
      <legend className="sr-only">Período</legend>
      {PERIODS.map((p) => (
        <button
          key={p.value}
          type="button"
          aria-pressed={value === p.value}
          onClick={() => onChange(p.value)}
          className={cn(
            "h-8 rounded-lg px-3 font-semibold text-muted-foreground text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 sm:px-4",
            value === p.value ? "bg-card text-foreground shadow-xs" : "hover:text-foreground",
          )}
        >
          {p.label}
        </button>
      ))}
    </fieldset>
  )
}

function ReportsSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-4">
      <span className="sr-only">Cargando…</span>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(220px,100%),1fr))] gap-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[132px] rounded-xl" />
        ))}
      </div>
      <div className="flex flex-wrap gap-4">
        <Skeleton className="h-[300px] flex-[3_1_460px] rounded-xl" />
        <Skeleton className="h-[300px] flex-[2_1_320px] rounded-xl" />
      </div>
    </div>
  )
}

// ── Tarjetas ────────────────────────────────────────────────────────────────

function DeltaText({ delta }: { delta: Delta | null }) {
  if (!delta) return null
  return (
    <span
      data-tone={delta.tone}
      className={cn("font-semibold text-sm", delta.tone === "good" ? "text-success" : "text-danger")}
    >
      {delta.text}
    </span>
  )
}

function Kpi({ label, value, children }: { label: string; value: ReactNode; children?: ReactNode }) {
  return (
    <section aria-label={label} className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card p-5">
      <h2 className="font-semibold text-muted-foreground text-sm">{label}</h2>
      <p className="font-extrabold text-4xl tabular-nums tracking-tight">{value}</p>
      {children}
    </section>
  )
}

function Kpis({ data, period }: { data: ReportsOverview; period: Period }) {
  const p = data.proposals
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(220px,100%),1fr))] gap-4">
      <Kpi label="Usuarios activos" value={data.activeUsers.value}>
        <DeltaText delta={usersDelta(data.activeUsers.delta, period, data.previous.from)} />
      </Kpi>
      <Kpi
        label="Cumplimiento promedio"
        value={data.compliance.value === null ? "—" : formatPct(data.compliance.value)}
      >
        {data.compliance.value === null ? (
          <span className="text-muted-foreground text-sm">Sin sesiones planeadas</span>
        ) : (
          <DeltaText delta={pointsDelta(data.compliance.deltaPoints)} />
        )}
      </Kpi>
      <Kpi label="Propuestas de la IA revisadas" value={p.reviewed}>
        <span className="text-muted-foreground text-sm">
          {p.reviewed === 0
            ? "Ninguna en este período"
            : `${p.approved} ${p.approved === 1 ? "aprobada" : "aprobadas"} · ${p.edited} ${p.edited === 1 ? "editada" : "editadas"} · ${p.discarded} ${p.discarded === 1 ? "descartada" : "descartadas"}`}
        </span>
      </Kpi>
      <Kpi
        label="Tiempo hasta aprobar"
        value={data.timeToApprove.medianMinutes === null ? "—" : formatMinutes(data.timeToApprove.medianMinutes)}
      >
        {data.timeToApprove.medianMinutes === null ? (
          <span className="text-muted-foreground text-sm">Sin aprobaciones en este período</span>
        ) : (
          <DeltaText delta={minutesDelta(data.timeToApprove.deltaMinutes)} />
        )}
      </Kpi>
    </div>
  )
}

// ── Cumplimiento por semana ─────────────────────────────────────────────────

function WeeklyChart({ weeks, className }: { weeks: ReportsOverview["weeklyCompliance"]; className?: string }) {
  const last = weeks.length - 1
  return (
    <Panel
      title="Cumplimiento por semana"
      action={<span className="text-muted-foreground text-sm">% de sesiones hechas</span>}
      className={cn("gap-6 p-5", className)}
    >
      <ol aria-label="Cumplimiento por semana" className="flex min-h-56 flex-1 items-stretch gap-1 sm:gap-3">
        {weeks.map((w, i) => {
          const pct = w.pct === null ? null : Math.max(0, Math.min(100, Math.round(w.pct)))
          return (
            <li key={w.weekStart} className="flex min-w-0 flex-1 flex-col items-center gap-2">
              <span className="sr-only">
                Semana del {shortDay(w.weekStart)}: {pct === null ? "sin datos" : formatPct(pct)}
              </span>
              <div aria-hidden className="flex w-full flex-1 flex-col items-center justify-end gap-1.5">
                <span
                  className={cn(
                    "font-bold text-[13px] tabular-nums",
                    pct === null ? "text-muted-foreground" : i === last ? "text-foreground" : "text-foreground/80",
                  )}
                >
                  {pct === null ? "—" : pct}
                </span>
                {pct === null ? (
                  <span className="h-1 w-full rounded-full border border-dashed" />
                ) : (
                  <span
                    data-current={i === last || undefined}
                    className={cn(
                      "w-full rounded-t-lg rounded-b-sm",
                      i === last ? "bg-foreground" : "bg-muted-foreground/20",
                    )}
                    style={{ height: `${Math.max(pct, 2)}%` }}
                  />
                )}
              </div>
              <span
                aria-hidden
                className="whitespace-nowrap border-t pt-2 text-[10px] text-muted-foreground sm:text-[13px]"
              >
                {shortDay(w.weekStart)}
              </span>
            </li>
          )
        })}
      </ol>
    </Panel>
  )
}

// ── Resumen ─────────────────────────────────────────────────────────────────

/** Ícono de cada frase del resumen, por lo que cuenta. */
function bulletIcon(text: string): LucideIcon {
  const t = text.toLowerCase()
  if (t.includes("sin entrenar") || t.includes("riesgo") || t.includes("baja")) return TriangleAlertIcon
  if (t.includes("tarda") || t.includes("aprobar") || t.includes(" min") || t.includes(" h ")) return ClockIcon
  if (t.includes("catálogo") || t.includes("llegaron") || t.includes("nuevo")) return UserPlusIcon
  if (t.includes("cumplimiento")) return ChartColumnIcon
  return UsersRoundIcon
}

const plain = (t: string) =>
  t
    .trim()
    .replace(/[.\s]+$/, "")
    .toLowerCase()

/** Los puntos que no repiten el párrafo (la plantilla de la API arma el párrafo con los primeros). */
export function extraBullets(text: string, bullets: string[]) {
  const body = plain(text)
  return bullets.filter((b) => !body.includes(plain(b)))
}

function Summary({ data, period, className }: { data: ReportsOverview; period: Period; className?: string }) {
  const s = data.summary
  const bullets = s ? extraBullets(s.text, s.bullets) : []
  return (
    <section
      aria-label={summaryTitle(period)}
      className={cn("flex min-w-0 flex-col gap-4 rounded-xl border bg-card p-5", className)}
    >
      <h2 className="flex items-center gap-2 font-bold text-[13px] uppercase tracking-[0.08em]">
        <span aria-hidden className="size-2.5 rounded-[3px] bg-primary" />
        {summaryTitle(period)}
      </h2>
      {s ? (
        <>
          <p className="text-[15px] leading-relaxed">{s.text}</p>
          {bullets.length > 0 ? (
            <ul className="flex flex-col gap-3">
              {bullets.map((b) => {
                const Icon = bulletIcon(b)
                return (
                  <li key={b} className="flex gap-3 text-sm leading-relaxed">
                    <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span>{b}</span>
                  </li>
                )
              })}
            </ul>
          ) : null}
          {s.writtenBy === "luna" ? (
            <p className="mt-auto flex items-center gap-1.5 text-muted-foreground text-xs">
              <SparklesIcon className="size-3.5" aria-hidden />
              Redactado por la IA con los números de arriba.
            </p>
          ) : null}
        </>
      ) : (
        <EmptyState
          icon={ChartColumnIcon}
          title="Todavía no hay mucho que contar"
          description="Cuando tus clientes usen la app y tu equipo revise propuestas, aquí verás lo más importante del período."
          className="flex-1 border-0 py-6"
        />
      )}
    </section>
  )
}

// ── Por profesional ─────────────────────────────────────────────────────────

/** Los del equipo que atienden clientes; el dueño y los administradores, solo si tienen clientes o decisiones. */
export function professionalsToShow(rows: ReportsProfessional[]) {
  return rows.filter((r) => {
    if (r.role === "trainer" || r.role === "nutritionist") return true
    const p = r.proposals
    return r.clients > 0 || p.approved + p.edited + p.discarded > 0
  })
}

function Meter({ value }: { value: number | null }) {
  if (value === null) return <span className="text-muted-foreground text-sm">—</span>
  const pct = Math.max(0, Math.min(100, Math.round(value)))
  return (
    <span className="flex items-center gap-3">
      <span className="h-2 w-28 shrink-0 rounded-full bg-muted-foreground/15">
        <span className="block h-2 rounded-full bg-foreground" style={{ width: `${pct}%` }} />
      </span>
      <span className="w-11 text-sm tabular-nums">{formatPct(pct)}</span>
    </span>
  )
}

function StackedProposals({ p }: { p: ReportsProfessional["proposals"] }) {
  const total = p.approved + p.edited + p.discarded
  if (total === 0) return <span className="text-muted-foreground text-sm">—</span>
  const w = (n: number) => `${(n / total) * 100}%`
  return (
    <span className="flex items-center gap-3">
      <span
        className="flex h-2 w-36 shrink-0 overflow-hidden rounded-full bg-muted-foreground/15"
        title={`${p.approved} aprobadas · ${p.edited} editadas · ${p.discarded} descartadas`}
      >
        <span className="h-2 bg-foreground" style={{ width: w(p.approved) }} />
        <span className="h-2 bg-muted-foreground/60" style={{ width: w(p.edited) }} />
        <span className="h-2 bg-muted-foreground/25" style={{ width: w(p.discarded) }} />
      </span>
      <span className="text-sm tabular-nums">{total}</span>
      <span className="sr-only">
        ({p.approved} aprobadas, {p.edited} editadas, {p.discarded} descartadas)
      </span>
    </span>
  )
}

function Legend() {
  const item = (cls: string, label: string) => (
    <span className="flex items-center gap-1.5">
      <span aria-hidden className={cn("size-2.5 rounded-[3px]", cls)} />
      {label}
    </span>
  )
  return (
    <span className="flex flex-wrap items-center gap-x-4 gap-y-1 font-semibold text-muted-foreground text-sm max-sm:hidden">
      {item("bg-foreground", "Aprobadas")}
      {item("bg-muted-foreground/60", "Editadas")}
      {item("bg-muted-foreground/25", "Descartadas")}
    </span>
  )
}

function Professionals({ query }: { query: ReturnType<typeof useReportsProfessionals> }) {
  const rows = query.data ? professionalsToShow(query.data) : []
  const th = "whitespace-nowrap px-3 py-3 font-semibold text-muted-foreground text-sm"
  return (
    <Panel title="Por profesional" action={<Legend />} className="gap-2 p-5">
      {query.isPending ? (
        <div className="flex flex-col gap-2 pt-2" aria-busy="true">
          <span className="sr-only">Cargando…</span>
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={UsersRoundIcon}
          title="Aún no tienes profesionales"
          description="Invita a tus entrenadores y nutricionistas para ver cómo le va a cada uno."
          action={
            <Link to="/equipo" className={buttonVariants({ variant: "outline" })}>
              Ir a Equipo
            </Link>
          }
          className="border-0"
        />
      ) : (
        <>
          {/* En el celular, una ficha por profesional con los mismos números, sin tabla que desplazar. */}
          <ul className="-mx-1 flex flex-col md:hidden" aria-label="Profesionales">
            {rows.map((r) => (
              <li key={r.person.id} className="flex flex-col gap-3 border-b px-1 py-4 last:border-b-0">
                <span className="flex items-center gap-3">
                  <PersonAvatar name={r.person.name} image={r.person.image} className="size-10" />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-bold text-[15px]">{r.person.name}</span>
                    <span className="text-muted-foreground text-sm">
                      {ROLE_LABEL[r.role]} · {r.clients} {r.clients === 1 ? "cliente" : "clientes"}
                    </span>
                  </span>
                </span>
                <span className="grid grid-cols-[8.5rem_1fr] items-center gap-x-3 gap-y-2.5 text-sm">
                  <span className="text-muted-foreground">Cumplimiento</span>
                  <Meter value={r.compliance} />
                  <span className="text-muted-foreground">Propuestas</span>
                  <StackedProposals p={r.proposals} />
                  <span className="text-muted-foreground">Hasta aprobar</span>
                  <span className="text-[15px] tabular-nums">
                    {r.timeToApproveMedianMinutes === null ? "—" : formatMinutes(r.timeToApproveMedianMinutes)}
                  </span>
                  <span className="text-muted-foreground">Sin entrenar 7 días</span>
                  <span className="text-[15px] tabular-nums">{r.inactive7d}</span>
                </span>
              </li>
            ))}
          </ul>
          <div className="relative -mx-1 hidden overflow-x-auto md:block">
            <table className="w-full min-w-[860px] border-collapse text-left">
              <thead>
                <tr className="border-b">
                  <th className={cn(th, "pl-1")}>Profesional</th>
                  <th className={cn(th, "text-right")}>Clientes</th>
                  <th className={th}>Cumplimiento</th>
                  <th className={th}>Propuestas de la IA</th>
                  <th className={cn(th, "text-right")}>Tiempo hasta aprobar</th>
                  <th className={cn(th, "pr-1 text-right")}>Sin entrenar +7 días</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.person.id} className="border-b last:border-b-0">
                    <td className="py-3.5 pr-3 pl-1">
                      <span className="flex items-center gap-3">
                        <PersonAvatar name={r.person.name} image={r.person.image} className="size-10" />
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate font-bold text-[15px]">{r.person.name}</span>
                          <span className="text-muted-foreground text-sm">{ROLE_LABEL[r.role]}</span>
                        </span>
                      </span>
                    </td>
                    <td className="px-3 text-right text-[15px] tabular-nums">{r.clients}</td>
                    <td className="px-3">
                      <Meter value={r.compliance} />
                    </td>
                    <td className="px-3">
                      <StackedProposals p={r.proposals} />
                    </td>
                    <td className="px-3 text-right text-[15px] tabular-nums">
                      {r.timeToApproveMedianMinutes === null ? "—" : formatMinutes(r.timeToApproveMedianMinutes)}
                    </td>
                    <td className="pr-1 pl-3 text-right text-[15px] tabular-nums">{r.inactive7d}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Panel>
  )
}
