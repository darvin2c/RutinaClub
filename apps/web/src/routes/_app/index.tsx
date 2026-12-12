import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChartColumnIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  EqualIcon,
  type LucideIcon,
  SparklesIcon,
  TriangleAlertIcon,
  UserPlusIcon,
  UsersRoundIcon,
} from "lucide-react"
import { type ReactNode, useState } from "react"
import { z } from "zod"
import { AppHome } from "@/components/app-home"
import { FirstSteps, isFreshOrg } from "@/components/first-steps"
import { EmptyState, ErrorState, PageHeader, PageShell, Panel } from "@/components/page"
import { PersonAvatar } from "@/components/person-avatar"
import { Button, buttonVariants } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import type { ReportHighlight, ReportsOverview, ReportsProfessional } from "@/lib/api-types"
import { ROLE_LABEL } from "@/lib/format"
import { canSee } from "@/lib/permissions"
import { useBillingSummary, useInvitations, useReportsOverview, useReportsProfessionals, useTeam } from "@/lib/queries"
import {
  addDays,
  type Delta,
  formatMinutes,
  formatPct,
  formatRange,
  lastWorkout,
  minutesDelta,
  PERIODS,
  type Period,
  periodRange,
  pointsDelta,
  previousLabel,
  shortDay,
  summaryTitle,
  todayIn,
  usersDelta,
  weekDetail,
  weeklyAverage,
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

/**
 * Reportes, o los primeros pasos si la organización es nueva (nadie con clientes, nadie usó la app). Se espera a
 * saberlo para no mostrar ceros un instante.
 */
function ReportsPage() {
  const team = useTeam()
  const billing = useBillingSummary()
  const invitations = useInvitations()
  const fresh = team.data && billing.data ? isFreshOrg(team.data, billing.data) : null
  const failed = team.isError || billing.isError
  if (fresh === null && !failed) {
    return (
      <PageShell>
        <PageHeader title="Reportes" subtitle={<Skeleton className="h-5 w-56" />} />
        <ReportsSkeleton />
      </PageShell>
    )
  }
  if (fresh) {
    return (
      <PageShell>
        <PageHeader title="Reportes" subtitle="Tu gym está listo. Con estos pasos llegan tus primeros números." />
        {invitations.isPending ? (
          <ReportsSkeleton />
        ) : (
          <FirstSteps team={team.data ?? []} invitations={invitations.data ?? []} />
        )}
      </PageShell>
    )
  }
  return <Reports />
}

function Reports() {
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
      <Professionals query={pros} past={canGoNext} />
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
            "h-8 rounded-lg px-3 font-semibold text-sm outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 sm:px-4",
            value === p.value
              ? "bg-primary-fill text-primary-fill-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground",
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

const DELTA_TONE = {
  good: "bg-success-soft text-success",
  bad: "bg-danger-soft text-danger",
  neutral: "bg-secondary text-muted-foreground",
} as const

/** La variación como píldora: flecha hacia donde va, verde si es buena noticia, roja si no; «igual» en gris. */
export function DeltaPill({ delta }: { delta: Delta }) {
  const Icon = delta.direction === "up" ? ArrowUpIcon : delta.direction === "down" ? ArrowDownIcon : EqualIcon
  return (
    <span
      data-tone={delta.tone}
      data-direction={delta.direction ?? "same"}
      className={cn(
        "inline-flex items-center gap-0.5 whitespace-nowrap rounded-full py-0.5 pr-2 pl-1.5 font-bold text-[13px] tabular-nums",
        DELTA_TONE[delta.tone],
      )}
    >
      <Icon className="size-3.5" strokeWidth={2.75} aria-hidden />
      {delta.direction ? <span className="sr-only">{delta.direction === "up" ? "Subió" : "Bajó"} </span> : null}
      {delta.text}
    </span>
  )
}

/** La píldora y, al lado, contra qué se compara («vs. 1–11 nov»); `note`, una aclaración discreta debajo. */
function Comparison({ delta, against, note }: { delta: Delta | null; against: string; note?: string }) {
  return (
    <span className="flex flex-col gap-1.5">
      {delta ? (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <DeltaPill delta={delta} />
          <span className="text-muted-foreground text-sm">{against}</span>
        </span>
      ) : (
        <span className="text-muted-foreground text-sm">Sin datos para comparar</span>
      )}
      {note ? <span className="text-muted-foreground text-xs">{note}</span> : null}
    </span>
  )
}

function Kpi({ label, value, children }: { label: string; value: ReactNode; children?: ReactNode }) {
  // En el celular van de a dos: el título reserva dos líneas para que las cifras queden a la misma altura.
  return (
    <section aria-label={label} className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4 sm:p-5">
      <h2 className="font-semibold text-muted-foreground text-sm max-sm:min-h-10">{label}</h2>
      <p className="font-bold font-marca text-[2.25rem] tabular-nums leading-none tracking-tight sm:text-[2.75rem]">
        {value}
      </p>
      <div className="mt-auto min-h-6">{children}</div>
    </section>
  )
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`
}

function Kpis({ data, period }: { data: ReportsOverview; period: Period }) {
  const p = data.proposals
  const against = previousLabel(period, data.previous)
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
      <Kpi label="Usuarios activos" value={data.activeUsers.value}>
        <Comparison delta={usersDelta(data.activeUsers.delta)} against={against} />
      </Kpi>
      <Kpi label="Retención" value={data.retention.value === null ? "—" : formatPct(data.retention.value)}>
        <span className="text-muted-foreground text-sm">
          {data.retention.value === null
            ? "Nadie usó la app el período anterior"
            : `${data.retention.kept} de ${data.retention.of} del período anterior siguen`}
        </span>
      </Kpi>
      <Kpi
        label="Cumplimiento del entrenamiento"
        value={data.compliance.value === null ? "—" : formatPct(data.compliance.value)}
      >
        {data.compliance.value === null ? (
          <span className="text-muted-foreground text-sm">Sin sesiones planeadas</span>
        ) : (
          <Comparison delta={pointsDelta(data.compliance.deltaPoints)} against={against} />
        )}
      </Kpi>
      <Kpi
        label="Cumplimiento de la dieta"
        value={data.dietCompliance.value === null ? "—" : formatPct(data.dietCompliance.value)}
      >
        {data.dietCompliance.value === null ? (
          <span className="text-muted-foreground text-sm">Nadie tiene dieta todavía</span>
        ) : (
          <Comparison delta={pointsDelta(data.dietCompliance.deltaPoints)} against={against} />
        )}
      </Kpi>
      <Kpi label="Propuestas de la IA revisadas" value={p.reviewed}>
        {p.reviewed === 0 ? (
          <span className="text-muted-foreground text-sm">Ninguna en este período</span>
        ) : (
          <span className="flex flex-col gap-2">
            <ProposalsBar p={p} className="w-full" />
            <span className="text-muted-foreground text-sm">
              {plural(p.approved, "aprobada", "aprobadas")} · {plural(p.edited, "editada", "editadas")} ·{" "}
              {plural(p.discarded, "descartada", "descartadas")}
            </span>
          </span>
        )}
      </Kpi>
      <Kpi
        label="Tiempo hasta aprobar"
        value={data.timeToApprove.medianMinutes === null ? "—" : formatMinutes(data.timeToApprove.medianMinutes)}
      >
        {data.timeToApprove.medianMinutes === null ? (
          <span className="text-muted-foreground text-sm">Sin aprobaciones en este período</span>
        ) : (
          <Comparison delta={minutesDelta(data.timeToApprove.deltaMinutes)} against={against} note="Menos es mejor." />
        )}
      </Kpi>
    </div>
  )
}

// ── Cumplimiento por semana ─────────────────────────────────────────────────

type Week = ReportsOverview["weeklyCompliance"][number]

/** «19 oct», «26», «2 nov»: el mes solo en la primera semana y cuando cambia. */
const compactDay = (day: string, prev?: string) =>
  prev && prev.slice(0, 7) === day.slice(0, 7) ? String(Number(day.slice(8, 10))) : shortDay(day)

/** Dónde se abre el detalle de una barra: pegado al borde en las de los extremos para no salirse. */
function tooltipAlign(i: number, count: number) {
  if (i < 2) return "left-0"
  if (i >= count - 2) return "right-0"
  return "left-1/2 -translate-x-1/2"
}

export function WeeklyChart({ weeks, className }: { weeks: Week[]; className?: string }) {
  const [active, setActive] = useState<number | null>(null)
  const last = weeks.length - 1
  const avg = weeklyAverage(weeks)
  // Arriba de cada columna queda sitio para la cifra (pt-7) y abajo para la fecha (h-7): la línea del promedio
  // y las barras comparten la misma escala 0–100 del área de en medio.
  return (
    <Panel
      title="Cumplimiento por semana"
      action={<span className="text-muted-foreground text-sm">% de sesiones hechas</span>}
      className={cn("gap-4 p-5", className)}
    >
      <div className="flex min-h-64 flex-1 gap-2">
        <div className="relative flex min-w-0 flex-1">
          {avg !== null ? (
            <div aria-hidden className="pointer-events-none absolute inset-x-0 top-7 bottom-7 z-10">
              <span
                data-testid="weekly-average-line"
                className="absolute inset-x-0 border-foreground/45 border-t-[1.5px] border-dashed"
                style={{ bottom: `${avg}%` }}
              />
            </div>
          ) : null}
          <ol aria-label="Cumplimiento por semana" className="flex min-w-0 flex-1 gap-1 sm:gap-3">
            {weeks.map((w, i) => {
              const pct = w.pct === null ? null : Math.max(0, Math.min(100, Math.round(w.pct)))
              const current = i === last
              const open = active === i
              return (
                <li key={w.weekStart} className="relative flex min-w-0 flex-1 flex-col pt-7">
                  <button
                    type="button"
                    aria-label={`${weekDetail(w)}${current ? " (la última)" : ""}`}
                    data-current={current || undefined}
                    onMouseEnter={() => setActive(i)}
                    onMouseLeave={() => setActive((a) => (a === i ? null : a))}
                    onFocus={() => setActive(i)}
                    onBlur={() => setActive((a) => (a === i ? null : a))}
                    onClick={() => setActive(i)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") setActive(null)
                    }}
                    className="group/bar relative flex-1 rounded-t-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    {pct === null ? (
                      <span
                        aria-hidden
                        className="absolute inset-0 flex items-center justify-center rounded-t-lg border border-border border-dashed font-semibold text-[13px] text-muted-foreground"
                      >
                        —
                      </span>
                    ) : (
                      <>
                        <span
                          aria-hidden
                          className={cn(
                            "absolute inset-x-0 bottom-0 rounded-t-lg rounded-b-sm transition-colors",
                            current
                              ? "bg-primary-fill group-hover/bar:bg-primary-fill-hover"
                              : "bg-muted-foreground/20 group-hover/bar:bg-muted-foreground/30 dark:bg-muted-foreground/35 dark:group-hover/bar:bg-muted-foreground/50",
                          )}
                          style={{ height: `${Math.max(pct, 2)}%` }}
                        />
                        <span
                          aria-hidden
                          className={cn(
                            "absolute left-1/2 z-20 -translate-x-1/2 rounded bg-card px-1 text-center text-[13px] tabular-nums",
                            current ? "font-extrabold text-primary" : "font-semibold text-muted-foreground",
                          )}
                          style={{ bottom: `calc(${pct}% + 4px)` }}
                        >
                          {pct}
                        </span>
                      </>
                    )}
                    {open ? (
                      <span
                        role="tooltip"
                        className={cn(
                          "absolute z-30 flex w-max max-w-48 flex-col rounded-lg border bg-popover px-2.5 py-1.5 text-left text-popover-foreground text-xs shadow-md",
                          tooltipAlign(i, weeks.length),
                        )}
                        style={{ bottom: pct === null ? "55%" : `calc(${pct}% + 26px)` }}
                      >
                        <span className="font-bold">Semana del {shortDay(w.weekStart)}</span>
                        <span className="text-muted-foreground">{weekDetail(w).split(" · ").slice(1).join(" · ")}</span>
                      </span>
                    ) : null}
                  </button>
                  <span
                    aria-hidden
                    className={cn(
                      "flex h-7 items-end justify-center whitespace-nowrap border-t text-[11px] sm:text-[13px]",
                      current ? "font-bold text-foreground" : "text-muted-foreground",
                    )}
                  >
                    <span className="max-sm:hidden">{shortDay(w.weekStart)}</span>
                    {/* En el celular no caben 8 fechas enteras: el mes solo cuando cambia. */}
                    <span className="sm:hidden">{compactDay(w.weekStart, weeks[i - 1]?.weekStart)}</span>
                  </span>
                </li>
              )
            })}
          </ol>
        </div>
        {avg !== null ? (
          <div aria-hidden className="relative w-12 shrink-0 sm:w-16">
            <span className="absolute inset-x-0 top-7 bottom-7">
              <span
                className="absolute left-0 flex translate-y-1/2 flex-col leading-tight"
                style={{ bottom: `${avg}%` }}
              >
                <span className="text-[11px] text-muted-foreground">Promedio</span>
                <span className="font-bold text-[13px] tabular-nums">{formatPct(avg)}</span>
              </span>
            </span>
          </div>
        ) : null}
      </div>
      {avg !== null ? <p className="sr-only">Promedio de las semanas con dato: {formatPct(avg)}</p> : null}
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

const HIGHLIGHT_ICON: Record<ReportHighlight["kind"], { icon: LucideIcon; tone: string }> = {
  slow_approval: { icon: ClockIcon, tone: "bg-warning-soft text-warning" },
  idle_clients: { icon: TriangleAlertIcon, tone: "bg-warning-soft text-warning" },
  catalog: { icon: UserPlusIcon, tone: "bg-primary-soft text-primary-soft-foreground" },
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name

/** Cuántos clientes sin entrenar se ven antes de «Ver todos». */
const IDLE_VISIBLE = 3

function IdleClients({ clients }: { clients: Extract<ReportHighlight, { kind: "idle_clients" }>["clients"] }) {
  const { org } = useOrg()
  const [all, setAll] = useState(false)
  const now = new Date()
  const shown = all ? clients : clients.slice(0, IDLE_VISIBLE)
  return (
    <div className="flex flex-col gap-1">
      <ul aria-label="Clientes sin entrenar" className="flex flex-col">
        {shown.map((c) => (
          <li key={c.client.id} className="flex items-center gap-2.5 py-1.5">
            <PersonAvatar name={c.client.name} image={c.client.image} className="size-7 text-[10px]" />
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="truncate font-semibold text-sm">
                {c.client.name}
                {c.professional ? (
                  <span className="font-normal text-muted-foreground"> · con {firstName(c.professional.name)}</span>
                ) : null}
              </span>
              <span className="text-muted-foreground text-xs">{lastWorkout(c.lastWorkoutAt, now, org.timezone)}</span>
            </span>
          </li>
        ))}
      </ul>
      {clients.length > IDLE_VISIBLE ? (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll((v) => !v)}
          className="self-start rounded-md font-semibold text-primary text-sm outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {all ? "Ver menos" : `Ver todos (${clients.length})`}
        </button>
      ) : null}
    </div>
  )
}

export function Highlight({ h }: { h: ReportHighlight }) {
  const { icon: Icon, tone } = HIGHLIGHT_ICON[h.kind]
  const icon = (
    <span aria-hidden className={cn("flex size-7 shrink-0 items-center justify-center rounded-lg", tone)}>
      <Icon className="size-4" />
    </span>
  )
  if (h.kind === "slow_approval") {
    return (
      <li>
        <Link
          to="/equipo"
          search={{ persona: h.professional.id }}
          className="group/link -mx-2 flex items-start gap-3 rounded-lg px-2 py-2 outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {icon}
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-sm leading-relaxed">{h.text}</span>
            <span className="flex items-center gap-1 font-semibold text-primary text-sm">
              Ver a {firstName(h.professional.name)} en Equipo
              <ChevronRightIcon className="size-4 transition-transform group-hover/link:translate-x-0.5" aria-hidden />
            </span>
          </span>
        </Link>
      </li>
    )
  }
  return (
    <li className="flex items-start gap-3 py-2">
      {icon}
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="text-sm leading-relaxed">{h.text}</span>
        {h.kind === "idle_clients" && h.clients.length > 0 ? <IdleClients clients={h.clients} /> : null}
      </span>
    </li>
  )
}

function Summary({ data, period, className }: { data: ReportsOverview; period: Period; className?: string }) {
  const s = data.summary
  const highlights = s?.highlights ?? []
  // Los puntos en texto plano solo si la API no mandó destacados.
  const bullets = s && highlights.length === 0 ? extraBullets(s.text, s.bullets) : []
  return (
    <section
      aria-label={summaryTitle(period)}
      className={cn("flex min-w-0 flex-col gap-4 rounded-xl border bg-card p-5", className)}
    >
      <h2 className="flex items-center gap-2 font-bold text-[13px] uppercase tracking-[0.08em]">
        <span aria-hidden className="size-2.5 rounded-[3px] bg-primary-fill" />
        {summaryTitle(period)}
      </h2>
      {s ? (
        <>
          <p className="text-[15px] leading-relaxed">{s.text}</p>
          {highlights.length > 0 ? (
            <ul aria-label="Para revisar" className="flex flex-col divide-y border-t">
              {highlights.map((h) => (
                <Highlight key={h.kind} h={h} />
              ))}
            </ul>
          ) : bullets.length > 0 ? (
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
        <span className="block h-2 rounded-full bg-primary-fill" style={{ width: `${pct}%` }} />
      </span>
      <span className="w-11 text-sm tabular-nums">{formatPct(pct)}</span>
    </span>
  )
}

const PROPOSAL_COLORS = {
  approved: "bg-foreground/80",
  edited: "bg-foreground/40",
  discarded: "bg-muted-foreground/20",
} as const

/** Aprobadas, editadas y descartadas en una barra apilada, en grafito: el color del gym queda para el cumplimiento. */
function ProposalsBar({ p, className }: { p: ReportsProfessional["proposals"]; className?: string }) {
  const total = p.approved + p.edited + p.discarded
  const w = (n: number) => `${total ? (n / total) * 100 : 0}%`
  return (
    <span
      aria-hidden
      className={cn("flex h-2 shrink-0 overflow-hidden rounded-full bg-muted-foreground/15", className)}
    >
      <span className={cn("h-2", PROPOSAL_COLORS.approved)} style={{ width: w(p.approved) }} />
      <span className={cn("h-2", PROPOSAL_COLORS.edited)} style={{ width: w(p.edited) }} />
      <span className={cn("h-2", PROPOSAL_COLORS.discarded)} style={{ width: w(p.discarded) }} />
    </span>
  )
}

function StackedProposals({ p }: { p: ReportsProfessional["proposals"] }) {
  const total = p.approved + p.edited + p.discarded
  if (total === 0) return <span className="text-muted-foreground text-sm">—</span>
  return (
    <span className="flex items-center gap-3">
      <ProposalsBar p={p} className="w-36" />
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
      {item(PROPOSAL_COLORS.approved, "Aprobadas")}
      {item(PROPOSAL_COLORS.edited, "Editadas")}
      {item(PROPOSAL_COLORS.discarded, "Descartadas")}
    </span>
  )
}

/** Clientes sin entrenar 7 días: en tono de aviso si hay alguno. */
function Idle({ n }: { n: number }) {
  return <span className={cn("text-[15px] tabular-nums", n > 0 && "font-bold text-warning")}>{n}</span>
}

/**
 * `past`: el período ya terminó. «Sin entrenar +7 días» siempre es el estado de hoy, así que entonces lo dice.
 */
function Professionals({ query, past }: { query: ReturnType<typeof useReportsProfessionals>; past: boolean }) {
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
                      {r.title ?? ROLE_LABEL[r.role]} · {r.clients} {r.clients === 1 ? "cliente" : "clientes"}
                    </span>
                  </span>
                </span>
                <span className="grid grid-cols-[8.5rem_1fr] items-center gap-x-3 gap-y-2.5 text-sm">
                  <span className="text-muted-foreground">Entrenamiento</span>
                  <Meter value={r.compliance} />
                  <span className="text-muted-foreground">Dieta</span>
                  <Meter value={r.dietCompliance} />
                  <span className="text-muted-foreground">Propuestas</span>
                  <StackedProposals p={r.proposals} />
                  <span className="text-muted-foreground">Hasta aprobar</span>
                  <span className="text-[15px] tabular-nums">
                    {r.timeToApproveMedianMinutes === null ? "—" : formatMinutes(r.timeToApproveMedianMinutes)}
                  </span>
                  <span className="text-muted-foreground">Sin entrenar 7 días{past ? " (hoy)" : ""}</span>
                  <Idle n={r.inactive7d} />
                </span>
              </li>
            ))}
          </ul>
          <div className="relative -mx-1 hidden overflow-x-auto md:block">
            <table className="w-full min-w-[1000px] border-collapse text-left">
              <thead>
                <tr className="border-b">
                  <th className={cn(th, "pl-1")}>Profesional</th>
                  <th className={cn(th, "text-right")}>Clientes</th>
                  <th className={th}>Entrenamiento</th>
                  <th className={th}>Dieta</th>
                  <th className={th}>Propuestas de la IA</th>
                  <th className={cn(th, "text-right")}>Tiempo hasta aprobar</th>
                  <th className={cn(th, "pr-1 text-right")}>Sin entrenar +7 días{past ? " (hoy)" : ""}</th>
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
                          <span className="text-muted-foreground text-sm">{r.title ?? ROLE_LABEL[r.role]}</span>
                        </span>
                      </span>
                    </td>
                    <td className="px-3 text-right text-[15px] tabular-nums">{r.clients}</td>
                    <td className="px-3">
                      <Meter value={r.compliance} />
                    </td>
                    <td className="px-3">
                      <Meter value={r.dietCompliance} />
                    </td>
                    <td className="px-3">
                      <StackedProposals p={r.proposals} />
                    </td>
                    <td className="px-3 text-right text-[15px] tabular-nums">
                      {r.timeToApproveMedianMinutes === null ? "—" : formatMinutes(r.timeToApproveMedianMinutes)}
                    </td>
                    <td className="pr-1 pl-3 text-right">
                      <Idle n={r.inactive7d} />
                    </td>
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
